"""Validate the reviewed production-compatible baseline and forward sequence.

The DSN is restricted to a dedicated loopback database; never point this at a
hosted project. Supabase-owned auth/storage objects are stubbed separately.
"""
from __future__ import annotations

import os
import hashlib
from pathlib import Path

import psycopg2
from psycopg2.extensions import parse_dsn

ROOT = Path(__file__).resolve().parents[1]
DSN = os.environ.get("CANONICAL_FRESH_DATABASE_URL", "")

PLATFORM = """
create schema auth;
create table auth.users (
  id uuid primary key, phone text, phone_confirmed_at timestamptz,
  email text, email_confirmed_at timestamptz, is_anonymous boolean default false
);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claim', true), '')::jsonb, '{}'::jsonb) $$;
do $nexora$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='postgres') then create role postgres superuser; end if;
end $nexora$;
grant usage on schema auth to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(),
  bucket_id text, name text, owner text);
create function storage.foldername(text) returns text[] language sql immutable as
$$ select string_to_array($1, '/') $$;
"""


def main() -> None:
    settings = parse_dsn(DSN)
    if settings.get("host") not in {"localhost", "127.0.0.1", "::1"} or settings.get("dbname") != "nexora_canonical_fresh":
        raise RuntimeError("Canonical fresh install requires the dedicated loopback CI database")
    if any(key in settings for key in ("hostaddr", "service", "servicefile")):
        raise RuntimeError("Connection indirection is prohibited")
    # schema.sql and the 20261115/20261122 files describe a different,
    # overlapping historical development lineage. Their effects are reconciled
    # in docs/CANONICAL_MIGRATION_RECONCILIATION.md, not replayed here.
    names = (
        "20261124162234_restrict_anonymous_driver_profile_access.sql",
        "20261124163403_france_driver_stripe_accounts.sql",
        "20261124183000_critical_security_booking_integrity.sql",
        "20261125104216_persist_driver_kyc_review_details.sql",
        "20261125114500_passenger_contact_privacy_and_india_booking.sql",
        "20261125140000_verified_driver_authorization.sql",
        "20261125150000_guard_driver_review_metadata.sql",
        "20261125191634_harden_direct_writes_and_ride_inventory.sql",
        "20261126103000_restore_owner_scoped_payment_receipts.sql",
        "20261126110000_guard_ride_market_ownership.sql",
        "20261126113000_restore_participant_ride_visibility.sql",
        "20261126190621_legacy_booking_least_privilege.sql",
        "20261128194645_yana_launch_schema_and_consent_gates.sql",
        "20261128194748_yana_restrict_legacy_booking_rpcs.sql",
        "20261128194957_yana_advisor_and_legal_record_hardening.sql",
        "20261128195145_yana_align_india_booking_and_contact_rpcs.sql",
        "20261129080000_guard_india_booking_retry_payload_and_departure.sql",
        "20261205173627_yana_revoke_unneeded_anon_grants.sql",
        "20261205173720_yana_revoke_public_function_execute.sql",
        "20261205175203_yana_remove_global_public_function_default.sql",
        "20261218000000_yana_profiles_owner_read.sql",
    )
    migration_dir = ROOT / "supabase/migrations"
    stages = [ROOT / "supabase/canonical_production_baseline.sql", *(migration_dir / name for name in names)]
    for stage in stages:
        if not stage.is_file():
            raise RuntimeError(f"Missing canonical stage: {stage.name}")
    recorded_md5 = {
        names[0]: "be684cc89ed6b38b5a6227703c65376f",
        names[1]: "bc33b0eb338daa8e849a4941be678c3c",
    }
    for name, expected in recorded_md5.items():
        observed = hashlib.md5((migration_dir / name).read_text(encoding="utf-8").strip().encode()).hexdigest()
        if observed != expected:
            raise RuntimeError(f"Recorded production migration body drifted: {name}")
    with psycopg2.connect(DSN) as connection:
        with connection.cursor() as cursor:
            cursor.execute(PLATFORM)
            # These reviewed files have a single outer BEGIN/COMMIT pair.
            # Remove only those exact standalone wrappers so the whole fresh
            # install can really roll back in this dedicated fixture.
            wrapped = {names[2], names[6], names[7]}
            for stage in stages:
                body = stage.read_text(encoding="utf-8")
                lines = body.splitlines()
                boundaries = [(i, line.strip().lower()) for i, line in enumerate(lines)
                              if line.strip().lower() in {"begin;", "commit;", "rollback;"}]
                if stage.name in wrapped:
                    assert [value for _, value in boundaries] == ["begin;", "commit;"], stage.name
                    remove = {i for i, _ in boundaries}
                    body = "\n".join(line for i, line in enumerate(lines) if i not in remove)
                else:
                    assert not boundaries, f"Unexpected transaction wrapper: {stage.name}"
                if stage.name == "20261126190621_legacy_booking_least_privilege.sql":
                    cursor.execute("select has_table_privilege(\'service_role\',\'public.bookings\',\'INSERT\'), "
                                   "has_table_privilege(\'service_role\',\'public.bookings\',\'UPDATE\')")
                    service_before = cursor.fetchone()
                try:
                    cursor.execute(body)
                except psycopg2.Error as exc:
                    connection.rollback()
                    print(f"FAIL canonical_fresh_install file={stage.name} sqlstate={exc.pgcode} object={exc.diag.table_name or exc.diag.constraint_name or 'n/a'}")
                    raise SystemExit(1) from None
            cursor.execute("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")
            tables = cursor.fetchone()[0]
            cursor.execute("select count(*) from pg_policies where schemaname='public'")
            policies = cursor.fetchone()[0]
            assert tables >= 11 and policies >= 20
            cursor.execute("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity")
            assert cursor.fetchone()[0] == 0, "Public table without RLS"
            cursor.execute("select has_table_privilege('authenticated','public.payments','SELECT'), has_table_privilege('authenticated','public.payments','UPDATE'), has_table_privilege('authenticated','public.carpool_bookings','INSERT')")
            payment_read, payment_write, booking_write = cursor.fetchone()
            assert payment_read and not payment_write and not booking_write

            # Guest access is limited to read-only active ride discovery.
            for table in ("profiles", "carpool_bookings", "driver_profiles", "driver_consents", "vehicles", "payments", "reviews"):
                for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
                    cursor.execute("select has_table_privilege('anon',%s,%s)", (f"public.{table}", privilege))
                    assert not cursor.fetchone()[0], f"Anonymous privilege remains: {table} {privilege}"
            cursor.execute("select has_table_privilege('anon','public.rides','SELECT')")
            assert cursor.fetchone()[0], "Guest active-ride discovery was removed"
            for privilege in ("INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
                cursor.execute("select has_table_privilege('anon','public.rides',%s)", (privilege,))
                assert not cursor.fetchone()[0], f"Anonymous ride write remains: {privilege}"
            cursor.execute("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon',p.oid,'EXECUTE')")
            assert cursor.fetchone()[0] == 0, "Anonymous public function execution remains"
            for signature in (
                "public.book_india_community_seats(uuid,integer,text,text,text)",
                "public.cancel_india_community_booking(uuid)",
                "public.get_confirmed_ride_passenger_contacts(uuid)",
            ):
                cursor.execute("select has_function_privilege('authenticated',%s,'EXECUTE')", (signature,))
                assert cursor.fetchone()[0], f"Authenticated RPC was accidentally revoked: {signature}"

            # Verify future objects created by the migration owner inherit no anon privileges.
            cursor.execute("set role postgres")
            cursor.execute("create table public.smoke_future_anon_guard (id integer)")
            cursor.execute("alter table public.smoke_future_anon_guard enable row level security")
            cursor.execute("create sequence public.smoke_future_anon_sequence")
            cursor.execute("create function public.smoke_future_anon_function() returns integer language sql as 'select 1'")
            cursor.execute("reset role")
            for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
                cursor.execute("select has_table_privilege('anon','public.smoke_future_anon_guard',%s)", (privilege,))
                assert not cursor.fetchone()[0], f"Future table inherited anon {privilege}"
            for privilege in ("USAGE", "SELECT", "UPDATE"):
                cursor.execute("select has_sequence_privilege('anon','public.smoke_future_anon_sequence',%s)", (privilege,))
                assert not cursor.fetchone()[0], f"Future sequence inherited anon {privilege}"
            cursor.execute("select has_function_privilege('anon','public.smoke_future_anon_function()','EXECUTE')")
            assert not cursor.fetchone()[0], "Future function inherited anon execution"

            cursor.execute("select to_regprocedure('public.book_india_community_seats(uuid,integer,text,text,text)') is not null, to_regclass('public.payment_webhook_events') is not null, to_regclass('public.france_driver_stripe_accounts') is not null")
            assert all(cursor.fetchone())
            # Check the exact enabled triggers installed by the reviewed migrations,
            # including their target relation and function, rather than legacy names.
            for table, trigger, function in (
                ("public.rides", "trg_guard_ride_inventory_and_fare",
                 "nexora_security.guard_ride_inventory_and_fare()"),
                ("public.driver_profiles", "trg_guard_driver_review_metadata",
                 "nexora_security.guard_driver_review_metadata()"),
            ):
                cursor.execute(
                    "select exists (select 1 from pg_trigger where tgrelid=%s::regclass "
                    "and tgname=%s and tgfoid=%s::regprocedure and tgenabled in ('O','A') "
                    "and not tgisinternal)", (table, trigger, function)
                )
                assert cursor.fetchone()[0], f"Missing enabled guard: {trigger}"
            # Verify the promoted forward migration, including service grants.
            cursor.execute(
                "select has_table_privilege('service_role','public.bookings','INSERT'), "
                "has_table_privilege('service_role','public.bookings','UPDATE')"
            )
            assert cursor.fetchone() == service_before, "Service booking grants changed"
            for role in ("anon", "authenticated"):
                for privilege in ("INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
                    cursor.execute("select has_table_privilege(%s,'public.bookings',%s)", (role, privilege))
                    assert not cursor.fetchone()[0], f"Unexpected legacy booking grant: {role} {privilege}"
            cursor.execute("select has_table_privilege('anon','public.bookings','SELECT')")
            assert not cursor.fetchone()[0], "Anonymous legacy booking reads"
            cursor.execute(
                "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace "
                "cross join (values ('anon'),('authenticated')) roles(role_name) "
                "cross join (values ('TRUNCATE'),('REFERENCES'),('TRIGGER')) privileges(privilege) "
                "where n.nspname='public' and c.relkind in ('r','p') "
                "and has_table_privilege(role_name,c.oid,privilege)"
            )
            assert cursor.fetchone()[0] == 0, "Unexpected table maintenance privileges"
            # Launch migrations must retain restricted legacy RPCs and consent writes.
            for signature in (
                "public.book_ride_seats(uuid,uuid,integer,numeric,text,text)",
                "public.cancel_booking(uuid,uuid)",
                "public.sweep_expired_payment_holds()",
            ):
                for role in ("anon", "authenticated"):
                    cursor.execute("select has_function_privilege(%s,%s,'EXECUTE')", (role, signature))
                    assert not cursor.fetchone()[0], f"Legacy RPC exposed: {signature} {role}"
                cursor.execute("select has_function_privilege('service_role',%s,'EXECUTE')", (signature,))
                assert cursor.fetchone()[0], f"Service RPC unavailable: {signature}"
            for table, privileges in (
                ("legal_documents", ("INSERT", "UPDATE", "DELETE")),
                ("driver_consents", ("UPDATE", "DELETE")),
            ):
                for privilege in privileges:
                    cursor.execute("select has_table_privilege('authenticated',%s,%s)",
                                   (f"public.{table}", privilege))
                    assert not cursor.fetchone()[0], f"Protected legal write: {table} {privilege}"
            cursor.execute("select nexora_security.has_current_driver_consents('IN'), nexora_security.has_current_driver_consents('FR')")
            assert cursor.fetchone() == (False, False), "Missing identity must not satisfy consent"
            cursor.execute("select gen_random_uuid(), gen_random_uuid(), gen_random_uuid()")
            driver, passenger, stranger = cursor.fetchone()
            for identity in (driver, passenger, stranger):
                cursor.execute("insert into auth.users (id) values (%s)", (identity,))
                cursor.execute("insert into public.profiles (id,full_name,country_code) values (%s,'Synthetic CI identity','IN')", (identity,))
            cursor.execute(
                "insert into public.rides (driver_id,origin_city,origin_spot,destination_city,destination_spot,"
                "departure_date,departure_time,price_per_seat,total_seats,available_seats,country_code,currency) "
                "values (%s,'Test origin','Test pickup','Test destination','Test dropoff',"
                "current_date+1,'12:00',100,2,1,'IN','INR') returning id", (driver,)
            )
            ride = cursor.fetchone()[0]
            cursor.execute(
                "insert into public.bookings (ride_id,passenger_id,total_price,booking_code,boarding_pin) "
                "values (%s,%s,100,'CI-LEGACY-BOOKING','0000') returning id", (ride, passenger)
            )
            booking = cursor.fetchone()[0]
            cursor.execute("update auth.users set phone='+919999999991',phone_confirmed_at=now() where id=%s", (passenger,))
            cursor.execute("insert into public.carpool_bookings (ride_id,user_id,booking_code,boarding_pin,passenger_name,passenger_phone,seats_booked,total_amount,idempotency_key,payment_status) values (%s,%s,'CI-RETRY','0000','Synthetic CI identity','+919999999991',1,100,'ci-retry','free_community') returning id", (ride, passenger))
            retry_booking = cursor.fetchone()[0]
            cursor.execute("update public.rides set departure_date=current_date-1 where id=%s", (ride,))
            cursor.execute("set local role authenticated")
            for identity, expected in ((driver, 1), (passenger, 1), (stranger, 0)):
                cursor.execute("select set_config('request.jwt.claim.sub',%s,true)", (identity,))
                cursor.execute("select count(*) from public.bookings where id=%s", (booking,))
                assert cursor.fetchone()[0] == expected, "Legacy booking participant visibility failed"
            cursor.execute("select set_config('request.jwt.claim.sub',%s,true)", (passenger,))
            cursor.execute("select id from public.book_india_community_seats(%s,1,'Synthetic CI identity','+919999999991','ci-retry')", (ride,))
            assert cursor.fetchone()[0] == retry_booking, "Identical retry must return original booking"
            for seats, key, reason in ((2, 'ci-retry', 'Idempotency key'), (1, 'ci-new', 'already departed')):
                cursor.execute("savepoint expected_denial")
                try:
                    cursor.execute("select public.book_india_community_seats(%s,%s,'Synthetic CI identity','+919999999991',%s)", (ride, seats, key))
                except psycopg2.Error as exc:
                    assert exc.pgcode == 'P0001' and reason in str(exc), "Unexpected denial reason"
                    cursor.execute("rollback to savepoint expected_denial")
                else:
                    raise AssertionError("Unsafe booking request accepted")
                finally:
                    cursor.execute("release savepoint expected_denial")
            cursor.execute("reset role")
            print("PASS legacy_booking_least_privilege (isolated; not deployed)")
            connection.rollback()
            cursor.execute("select to_regclass('public.rides') is null, to_regnamespace('auth') is null")
            assert all(cursor.fetchone()), "Fresh-install transaction did not roll back"
            connection.rollback()
    print(f"PASS canonical_fresh_install migrations={len(names)} public_tables={tables} policies={policies} rollback=true")


if __name__ == "__main__":
    main()
