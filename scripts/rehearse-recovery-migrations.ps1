[CmdletBinding()]
param(
    [string]$ContainerName = 'supabase_db_NEXORA-RESTORE-TEST',
    [string]$BackupDirectory = 'C:\Users\GOKUL\AppData\Local\NEXORA-PRIVATE-BACKUP'
)

$ErrorActionPreference = 'Stop'

function Fail([string]$message) {
    Write-Error "FAIL: $message"
    exit 1
}

function Invoke-SocketPsql([string]$sql) {
    $sql | & docker exec -i $ContainerName psql -X -v ON_ERROR_STOP=1 -h /var/run/postgresql -U supabase_admin -d postgres -At
    if ($LASTEXITCODE -ne 0) { throw 'socket-only psql command failed' }
}

function Get-Baseline() {
    $values = Invoke-SocketPsql @'
select 'public_tables=' || count(*) from pg_tables where schemaname = 'public';
select 'public_policies=' || count(*) from pg_policies where schemaname = 'public';
select 'migration_rows=' || count(*) from supabase_migrations.schema_migrations;
'@
    return @($values | Where-Object { $_ -match '^(public_tables|public_policies|migration_rows)=' })
}

function Test-BackupManifest() {
    $manifest = Join-Path $BackupDirectory 'backup-checksums-final.csv'
    if (-not (Test-Path -LiteralPath $manifest)) { Fail 'backup checksum manifest is missing' }
    $entries = Import-Csv -LiteralPath $manifest
    if (-not $entries -or $entries.Count -lt 8) { Fail 'backup checksum manifest is incomplete' }
    foreach ($entry in $entries) {
        if (-not $entry.Path -or -not $entry.Hash -or -not (Test-Path -LiteralPath $entry.Path)) { Fail 'backup checksum entry is invalid' }
        $actual = (Get-FileHash -LiteralPath $entry.Path -Algorithm SHA256).Hash
        if ($actual -ne $entry.Hash) { Fail "backup checksum mismatch: $([IO.Path]::GetFileName($entry.Path))" }
    }
}

$container = docker inspect $ContainerName 2>$null | ConvertFrom-Json
if (-not $container -or -not $container[0].State.Running) { Fail "recovery container '$ContainerName' is not running" }
if ($container[0].Name -ne "/$ContainerName") { Fail 'unexpected recovery container name' }
if (@($container[0].NetworkSettings.Networks.psobject.Properties).Count -ne 0) { Fail 'recovery container has a Docker network attached' }

$tcpOpen = Test-NetConnection -ComputerName 127.0.0.1 -Port 55432 -InformationLevel Quiet -WarningAction SilentlyContinue
if ($tcpOpen) { Fail 'host TCP port 55432 is reachable' }
$listenAddresses = @(Invoke-SocketPsql 'show listen_addresses') | Select-Object -First 1
if ($listenAddresses -and $listenAddresses.Trim().Length -ne 0) { Fail "PostgreSQL TCP listening is enabled: $listenAddresses" }

try {
    Test-BackupManifest
    $before = Get-Baseline

    $migrationPaths = @(
        'supabase/migrations/20261124183000_critical_security_booking_integrity.sql',
        'supabase/migrations/20261125104216_persist_driver_kyc_review_details.sql',
        'supabase/migrations/20261125114500_passenger_contact_privacy_and_india_booking.sql',
        'supabase/migrations/20261125140000_verified_driver_authorization.sql',
        'supabase/migrations/20261125150000_guard_driver_review_metadata.sql',
        'supabase/migrations/20261125191634_harden_direct_writes_and_ride_inventory.sql',
        'supabase/migrations/20261126103000_restore_owner_scoped_payment_receipts.sql',
        'supabase/migrations/20261126110000_guard_ride_market_ownership.sql',
        'supabase/migrations/20261126113000_restore_participant_ride_visibility.sql',
        'supabase/migrations/20261126190621_legacy_booking_least_privilege.sql'
    ) | ForEach-Object { Join-Path $PSScriptRoot "..\$_" }
    foreach ($path in $migrationPaths) { if (-not (Test-Path -LiteralPath $path)) { Fail "candidate migration missing: $path" } }

    $body = foreach ($path in $migrationPaths) {
        $sql = Get-Content -LiteralPath $path -Raw
        # Candidate files may contain a top-level transaction. Strip only standalone
        # wrappers so this outer transaction remains rollback-only.
        $sql -replace '(?im)^\s*begin\s*;\s*$', '' -replace '(?im)^\s*commit\s*;\s*$', ''
    }
    $rehearsal = @"
begin;
$($body -join "`n")
select 'assert_country=' || exists (select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='country_code');
select 'assert_idempotency=' || exists (select 1 from information_schema.columns where table_schema='public' and table_name='carpool_bookings' and column_name='idempotency_key');
select 'assert_booking_rpc=' || exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='book_india_community_seats');
select 'assert_review_trigger=' || exists (select 1 from pg_trigger where tgname='trg_guard_driver_review_metadata' and not tgisinternal);
select 'assert_driver_rls=' || relrowsecurity from pg_class where oid='public.driver_profiles'::regclass;
select 'assert_ride_rls=' || relrowsecurity from pg_class where oid='public.rides'::regclass;
select 'assert_booking_public_execute=' || not has_function_privilege('public', 'public.book_india_community_seats(uuid,integer,text,text,text)', 'execute');
select 'assert_booking_authenticated_execute=' || has_function_privilege('authenticated', 'public.book_india_community_seats(uuid,integer,text,text,text)', 'execute');
select 'assert_helper_public_execute=' || not has_function_privilege('public', 'nexora_security.has_verified_driver_phone(text)', 'execute');
select 'assert_helper_search_path=' || coalesce((select array_to_string(proconfig, ',') like '%search_path=%' from pg_proc where oid='nexora_security.has_verified_driver_phone(text)'::regprocedure), false);
select 'assert_review_invoker=' || not prosecdef from pg_proc where oid='nexora_security.guard_driver_review_metadata()'::regprocedure;
select 'assert_driver_required=' || (select is_nullable = 'NO' from information_schema.columns where table_schema='public' and table_name='rides' and column_name='driver_id');
select 'assert_inventory_trigger=' || exists (select 1 from pg_trigger where tgname='trg_guard_ride_inventory_and_fare' and not tgisinternal);
select 'assert_no_booking_insert=' || not has_table_privilege('authenticated', 'public.carpool_bookings', 'insert');
select 'assert_no_payment_write=' || not has_table_privilege('authenticated', 'public.payments', 'update');
select 'assert_ride_public_select=' || has_table_privilege('anon', 'public.rides', 'select');
select 'assert_no_duplicate_booking_index=' || (to_regclass('public.idx_bookings_ride') is null);
select 'assert_legacy_booking_read_only=' || (has_table_privilege('authenticated','public.bookings','SELECT') and not has_table_privilege('anon','public.bookings','SELECT') and not has_table_privilege('authenticated','public.bookings','INSERT') and not has_table_privilege('authenticated','public.bookings','UPDATE') and not has_table_privilege('authenticated','public.bookings','DELETE'));
select 'assert_no_client_maintenance=' || not exists (
  select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  cross join (values ('anon'),('authenticated')) roles(role_name)
  cross join (values ('TRUNCATE'),('REFERENCES'),('TRIGGER')) privileges(privilege)
  where n.nspname='public' and c.relkind in ('r','p')
    and has_table_privilege(role_name,c.oid,privilege)
);
rollback;
"@
    $result = Invoke-SocketPsql $rehearsal
    $resultText = $result -join "`n"
    foreach ($assertion in @(
        'assert_country','assert_idempotency','assert_booking_rpc','assert_review_trigger',
        'assert_driver_rls','assert_ride_rls','assert_booking_public_execute',
        'assert_booking_authenticated_execute','assert_helper_public_execute',
        'assert_helper_search_path','assert_review_invoker','assert_driver_required'
        ,'assert_inventory_trigger','assert_no_booking_insert','assert_no_payment_write',
        'assert_ride_public_select','assert_no_duplicate_booking_index',
        'assert_legacy_booking_read_only','assert_no_client_maintenance'
    )) {
        if ($resultText -notmatch "(?m)^$assertion=(?:t|true)\s*$") { Fail "rehearsal assertion failed: $assertion" }
    }
    $after = Get-Baseline
    if (Compare-Object $before $after) { Fail 'rollback did not restore the baseline catalog counts' }
    Write-Output "PASS: isolated rollback-only migration rehearsal completed; $($before -join ', ')"
} catch {
    Write-Error "FAIL: rollback-only rehearsal stopped: $($_.Exception.Message)"
    exit 1
}
