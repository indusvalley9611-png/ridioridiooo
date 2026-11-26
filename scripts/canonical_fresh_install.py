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
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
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
            connection.rollback()
            cursor.execute("select to_regclass('public.rides') is null, to_regnamespace('auth') is null")
            assert all(cursor.fetchone()), "Fresh-install transaction did not roll back"
            connection.rollback()
    print(f"PASS canonical_fresh_install migrations={len(names)} public_tables={tables} policies={policies} rollback=true")


if __name__ == "__main__":
    main()
