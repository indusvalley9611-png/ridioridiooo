"""Free isolated Supabase-policy smoke test for CI.

This deliberately uses the ephemeral PostgreSQL service from GitHub Actions,
not the connected production Supabase project.  It supplies the small baseline
schema that exists in the hosted project's pre-existing migrations, applies
the launch-hardening migration, and exercises the India authorization and
booking invariants through PostgreSQL roles and RLS.
"""

from __future__ import annotations

import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from pathlib import Path

import psycopg2
from psycopg2 import sql
from psycopg2.extensions import parse_dsn
from psycopg2.extras import register_uuid

register_uuid()

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "supabase/migrations/20261124162234_restrict_anonymous_driver_profile_access.sql"
FORWARD_MIGRATIONS = (
    ROOT / "supabase/migrations/20261124183000_critical_security_booking_integrity.sql",
    ROOT / "supabase/migrations/20261125114500_passenger_contact_privacy_and_india_booking.sql",
    ROOT / "supabase/migrations/20261125140000_verified_driver_authorization.sql",
    ROOT / "supabase/migrations/20261125150000_guard_driver_review_metadata.sql",
    ROOT / "supabase/migrations/20261125191634_harden_direct_writes_and_ride_inventory.sql",
    ROOT / "supabase/migrations/20261126103000_restore_owner_scoped_payment_receipts.sql",
    ROOT / "supabase/migrations/20261126110000_guard_ride_market_ownership.sql",
    ROOT / "supabase/migrations/20261126113000_restore_participant_ride_visibility.sql",
    ROOT / "supabase/migrations/20261128195145_yana_align_india_booking_and_contact_rpcs.sql",
    ROOT / "supabase/migrations/20261129080000_guard_india_booking_retry_payload_and_departure.sql",
    ROOT / "supabase/migrations/20261205155019_harden_india_booking_rpc_search_path.sql",
    ROOT / "supabase/migrations/20261205173627_yana_revoke_unneeded_anon_grants.sql",
    ROOT / "supabase/migrations/20261205173720_yana_revoke_public_function_execute.sql",
    ROOT / "supabase/migrations/20261205175203_yana_remove_global_public_function_default.sql",
)

ADMIN_DSN = os.environ.get(
    "SUPABASE_SMOKE_ADMIN_DATABASE_URL",
    "postgresql://nexora:nexora_ci_password@localhost:5432/postgres",
)
TARGET_DSN = os.environ.get(
    "SUPABASE_SMOKE_DATABASE_URL",
    "postgresql://nexora:nexora_ci_password@localhost:5432/nexora_supabase_smoke",
)


def dsn_database(dsn: str, database: str) -> str:
    prefix, _, _ = dsn.rpartition("/")
    return f"{prefix}/{database}"


def ensure_database() -> None:
    # This fixture creates schema objects and synthetic users. Never point it
    # at a hosted database, including staging or production.
    admin = parse_dsn(ADMIN_DSN)
    target = parse_dsn(TARGET_DSN)
    for settings, database in ((admin, "postgres"), (target, "nexora_supabase_smoke")):
        if (settings.get("host") not in {"localhost", "127.0.0.1", "::1"}
                or settings.get("dbname") != database
                or any(key in settings for key in ("hostaddr", "service", "servicefile"))):
            raise RuntimeError("Smoke tests require the dedicated loopback PostgreSQL fixture.")
    if any(admin.get(key) != target.get(key) for key in ("host", "port", "user")):
        raise RuntimeError("Smoke admin and test DSNs must use the same local PostgreSQL instance.")
    target_database = target["dbname"]
    connection = psycopg2.connect(ADMIN_DSN)
    try:
        connection.autocommit = True
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1 FROM pg_database WHERE datname = %s", (target_database,))
            if cursor.fetchone() is None:
                cursor.execute(sql.SQL("CREATE DATABASE {}\n").format(sql.Identifier(target_database)))
    finally:
        connection.close()


BASELINE = r"""
create extension if not exists pgcrypto;
create schema if not exists auth;
do $nexora$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'postgres') then create role postgres superuser; end if;
end $nexora$;
create table if not exists auth.users (id uuid primary key, phone text, phone_confirmed_at timestamptz, email text, email_confirmed_at timestamptz, is_anonymous boolean default false);
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to public;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id), country_code text, full_name text not null default 'Smoke User', contact_phone text
);
alter table public.profiles enable row level security;
grant select, insert, update on public.profiles to authenticated, service_role;
create policy "Public profiles are readable by authenticated users"
  on public.profiles for select to authenticated using (true);
create policy "Users can edit own profile"
  on public.profiles for update to authenticated using (true) with check (true);

create schema if not exists storage;
grant usage on schema storage to authenticated, anon, service_role;
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null
);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated, service_role;
create policy smoke_storage_owner on storage.objects for all to authenticated
  using (split_part(name,'/',1)=auth.uid()::text)
  with check (split_part(name,'/',1)=auth.uid()::text);

create table if not exists public.driver_profiles (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
  license_number text not null default 'SYNTHETIC-CI',
  country_code text, verification_status text not null default 'pending',
  rating numeric(3,2) default 5.00, trips_completed integer default 0, verified_at timestamptz
);
alter table public.driver_profiles enable row level security;
grant select, insert, update on public.driver_profiles to authenticated, service_role;
create policy "Drivers can submit/update own KYC"
  on public.driver_profiles for all to authenticated using (true) with check (true);
create policy "Drivers can view own KYC details"
  on public.driver_profiles for select to authenticated using (true);

create table if not exists public.france_driver_stripe_accounts (
  driver_profile_id uuid not null references public.driver_profiles(id),
  livemode boolean not null,
  stripe_account_id text not null,
  primary key (driver_profile_id, livemode),
  unique (livemode, stripe_account_id)
);
alter table public.france_driver_stripe_accounts enable row level security;

create table if not exists public.vehicles (id uuid primary key default gen_random_uuid(), driver_id uuid);
create table if not exists public.bookings (id uuid primary key default gen_random_uuid(), passenger_id uuid, ride_id uuid);
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(), driver_id uuid, passenger_id uuid, ride_id uuid
);
create table if not exists public.driver_consents (
  id uuid primary key default gen_random_uuid(), driver_id uuid, document_id uuid
);

create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(), driver_id uuid references auth.users(id),
  origin_city text not null default 'Pune', origin_spot text not null default 'Station', destination_city text not null default 'Mumbai', destination_spot text not null default 'Station', departure_date date not null default current_date+1, departure_time text not null default '09:00',
  vehicle_id uuid, country_code text not null, currency text not null,
  status text not null default 'active', total_seats integer not null default 3,
  available_seats integer not null default 3,
  price_per_seat numeric not null default 100, updated_at timestamptz not null default now()
);
alter table public.rides enable row level security;
grant select, insert, update on public.rides to anon, authenticated, service_role;
create policy "Active rides are searchable by everyone"
  on public.rides for select using (status = 'active');
create policy "Authenticated users can insert rides"
  on public.rides for insert to authenticated with check (true);
create policy "Drivers can update own rides"
  on public.rides for update to authenticated using (true) with check (true);

create table if not exists public.carpool_bookings (
  id uuid primary key default gen_random_uuid(), ride_id uuid references public.rides(id),
  user_id uuid references auth.users(id), booking_code text not null unique,
  boarding_pin text not null, passenger_name text not null, passenger_phone text not null,
  seats_booked integer not null, total_amount numeric not null, advance_amount numeric not null default 0,
  remaining_due numeric not null default 0, platform_fee numeric not null default 0,
  country_code text not null, payment_status text not null, stripe_payment_intent_id text,
  expires_at timestamptz, status text not null default 'confirmed',
  idempotency_key text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.carpool_bookings enable row level security;
grant select, insert, update on public.carpool_bookings to authenticated, service_role;
create policy "Users can create own bookings"
  on public.carpool_bookings for insert to authenticated with check (true);
create policy "Users can update own bookings"
  on public.carpool_bookings for update to authenticated using (true) with check (true);
create policy "Users can view own bookings"
  on public.carpool_bookings for select to authenticated using (true);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(), booking_id text, user_id text,
  amount numeric, currency text, payment_method text, status text, transaction_id text
);
alter table public.payments enable row level security;
grant select, insert on public.payments to authenticated, service_role;
create policy "Users can view own payment transactions" on public.payments
  for select to authenticated using ((select auth.uid())::text = user_id);

create or replace view public.driver_public_profiles as
  select user_id, country_code, verification_status from public.driver_profiles;
grant select on public.driver_public_profiles to authenticated, anon;

create or replace function public.book_ride_seats(uuid, uuid, integer, numeric, text, text)
returns void language plpgsql as $$ begin return; end $$;
create or replace function public.cancel_booking(uuid, uuid)
returns void language plpgsql as $$ begin return; end $$;
create or replace function public.handle_new_user()
returns trigger language plpgsql as $$ begin return new; end $$;
create or replace function public.trg_enforce_france_ride_cost_cap()
returns trigger language plpgsql as $$ begin return new; end $$;
create or replace function public.trg_restore_seats_on_cancellation()
returns trigger language plpgsql as $$ begin return new; end $$;

-- The production trigger restores seats exactly once on a status transition.
create or replace function public.smoke_restore_seats()
returns trigger language plpgsql as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.rides set available_seats = available_seats + new.seats_booked where id = new.ride_id;
  end if;
  return new;
end $$;
create trigger smoke_restore_seats_after_cancel
after update of status on public.carpool_bookings
for each row execute function public.smoke_restore_seats();
"""


def execute(connection, statement: str, *params):
    with connection.cursor() as cursor:
        cursor.execute(statement, params)
        return cursor.fetchall() if cursor.description else None


def expect_error(connection, statement: str, *params, code: str = "42501", message: str | None = None) -> None:
    execute(connection, "SAVEPOINT expected_denial")
    try:
        execute(connection, statement, *params)
    except psycopg2.Error as exc:
        execute(connection, "ROLLBACK TO SAVEPOINT expected_denial")
        execute(connection, "RELEASE SAVEPOINT expected_denial")
        assert exc.pgcode == code, f"Unexpected SQLSTATE {exc.pgcode}; expected {code}"
        if message is not None:
            assert message in str(exc), f"Expected rejection reason: {message}"
        return
    execute(connection, "ROLLBACK TO SAVEPOINT expected_denial")
    execute(connection, "RELEASE SAVEPOINT expected_denial")
    raise AssertionError(f"Expected database rejection: {statement}")


def assume(connection, role: str, user_id: uuid.UUID | None = None) -> None:
    execute(connection, f"set role {role}")
    if user_id is not None:
        execute(connection, "select set_config('request.jwt.claim.sub', %s, true)", str(user_id))


def main() -> None:
    ensure_database()
    with psycopg2.connect(TARGET_DSN) as connection:
        connection.autocommit = False
        execute(connection, BASELINE)
        with connection.cursor() as cursor:
            cursor.execute(MIGRATION.read_text(encoding="utf-8"))
            for migration in FORWARD_MIGRATIONS:
                cursor.execute(migration.read_text(encoding="utf-8"))
        connection.commit()

        # Verify the anonymous role is read-only for the two public discovery paths.
        for table in ("profiles", "carpool_bookings", "driver_profiles", "driver_consents", "vehicles", "payments", "reviews"):
            for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
                assert execute(connection, "select has_table_privilege('anon', %s, %s)", f"public.{table}", privilege) == [(False,)], (table, privilege)
        assert execute(connection, "select has_table_privilege('anon','public.driver_public_profiles','SELECT')") == [(False,)], "Anonymous driver profile view access"
        assert execute(connection, "select has_table_privilege('anon','public.rides','SELECT')") == [(True,)]
        for privilege in ("INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
            assert execute(connection, "select has_table_privilege('anon','public.rides',%s)", privilege) == [(False,)], privilege
        assert execute(connection, "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon',p.oid,'EXECUTE')") == [(0,)], "Anonymous public function execution"
        for signature in (
            "public.book_india_community_seats(uuid,integer,text,text,text)",
            "public.cancel_india_community_booking(uuid)",
            "public.get_confirmed_ride_passenger_contacts(uuid)",
        ):
            assert execute(connection, "select has_function_privilege('authenticated',%s,'EXECUTE')", signature) == [(True,)], signature
            assert execute(connection, "select has_function_privilege('service_role',%s,'EXECUTE')", signature) == [(True,)], signature
            assert execute(connection, "select has_function_privilege('anon',%s,'EXECUTE')", signature) == [(False,)], signature
            assert execute(
                connection,
                "select not exists (select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid=to_regprocedure(%s) and a.grantee=0 and a.privilege_type='EXECUTE')",
                signature,
            ) == [(True,)], f"PUBLIC EXECUTE remains on {signature}"
            assert execute(
                connection,
                "select coalesce(proconfig, ARRAY[]::text[]) @> ARRAY['search_path=\"\"']::text[] from pg_proc where oid=to_regprocedure(%s)",
                signature,
            ) == [(True,)], f"SECURITY DEFINER search_path is not empty for {signature}"

        # Future objects created by the migration owner must not inherit anon grants.
        execute(connection, "set role postgres")
        execute(connection, "create table public.smoke_future_anon_guard (id integer)")
        execute(connection, "alter table public.smoke_future_anon_guard enable row level security")
        execute(connection, "create sequence public.smoke_future_anon_sequence")
        execute(connection, "create function public.smoke_future_anon_function() returns integer language sql as 'select 1'")
        execute(connection, "reset role")
        for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"):
            assert execute(connection, "select has_table_privilege('anon','public.smoke_future_anon_guard',%s)", privilege) == [(False,)], privilege
        for privilege in ("USAGE", "SELECT", "UPDATE"):
            assert execute(connection, "select has_sequence_privilege('anon','public.smoke_future_anon_sequence',%s)", privilege) == [(False,)], privilege
        assert execute(connection, "select has_function_privilege('anon','public.smoke_future_anon_function()','EXECUTE')") == [(False,)]

        driver = uuid.uuid4()
        passenger = uuid.uuid4()
        other_passenger = uuid.uuid4()
        for user_id in (driver, passenger, other_passenger):
            execute(connection, "insert into auth.users (id) values (%s)", user_id)
        execute(connection, "update auth.users set phone='919876543210', phone_confirmed_at=now() where id=%s", driver)
        execute(connection, "update auth.users set email='passenger@example.invalid', email_confirmed_at=now() where id=%s", passenger)
        execute(connection, "insert into public.profiles (id, country_code, contact_phone) values (%s, 'IN', '+919999999999'), (%s, 'IN', '+919888888888')", passenger, other_passenger)
        driver_profile_id = uuid.uuid4()
        execute(connection, "insert into public.driver_profiles (id, user_id, country_code, verification_status) values (%s, %s, 'IN', 'approved')", driver_profile_id, driver)
        ride = uuid.uuid4()
        execute(
            connection,
            "insert into public.rides (id, driver_id, country_code, currency, available_seats, price_per_seat) values (%s, %s, 'IN', 'INR', 2, 100)",
            ride,
            driver,
        )
        connection.commit()

        # Payment ledger writes are privileged; owners alone can read receipts.
        receipt = uuid.uuid4()
        execute(connection, "insert into public.payments(id,user_id,amount,currency,status) values (%s,%s,1,'EUR','completed')", receipt, str(passenger))
        connection.commit()
        assume(connection, "authenticated", passenger)
        assert execute(connection, "select id from public.payments where id=%s", receipt) == [(receipt,)]
        assume(connection, "authenticated", other_passenger)
        assert execute(connection, "select id from public.payments where id=%s", receipt) == []
        expect_error(connection, "insert into public.payments(user_id,amount,currency,status) values (%s,1,'EUR','completed')", str(other_passenger))
        expect_error(connection, "update public.payments set amount=2 where id=%s", receipt)
        expect_error(connection, "delete from public.payments where id=%s", receipt)
        assume(connection, "anon")
        expect_error(connection, "select id from public.payments where id=%s", receipt)
        assume(connection, "authenticated", passenger)
        expect_error(connection, "insert into public.carpool_bookings(ride_id,user_id,booking_code,boarding_pin,passenger_name,passenger_phone,seats_booked,total_amount,country_code,payment_status) values (%s,%s,'DIRECT','0000','P','+919999999999',1,100,'IN','unpaid')", ride, passenger)
        connection.rollback()

        # A driver can edit ordinary ride details but not fare or inventory.
        assume(connection, "authenticated", driver)
        for column, value in (("driver_id", other_passenger), ("country_code", "FR"),
                              ("currency", "EUR"), ("price_per_seat", 101),
                              ("total_seats", 9), ("available_seats", 9)):
            expect_error(connection, f"update public.rides set {column}=%s where id=%s", value, ride,
                         message="Ride ownership, market, fare and seat inventory are server-managed.")
        assert execute(connection, "update public.rides set status='in_progress' where id=%s returning id", ride) == [(ride,)]
        connection.rollback()

        # Anonymous callers must not have EXECUTE privileges on protected RPCs.
        for signature in (
            "public.book_india_community_seats(uuid,integer,text,text,text)",
            "public.cancel_india_community_booking(uuid)",
            "public.get_confirmed_ride_passenger_contacts(uuid)",
            "public.book_ride_seats(uuid,uuid,integer,numeric,text,text)",
            "public.cancel_booking(uuid,uuid)",
            "nexora_security.has_verified_driver_phone(text)",
        ):
            assert execute(connection, "select has_function_privilege('anon', %s, 'EXECUTE')", signature) == [(False,)], signature
        connection.rollback()

        # Direct API calls cannot bypass the verified-phone driver requirement.
        assume(connection, "authenticated", passenger)
        expect_error(
            connection,
            "insert into public.driver_profiles (user_id, country_code, verification_status) values (%s, 'IN', 'pending')",
            passenger,
        )
        assume(connection, "authenticated", passenger)
        expect_error(
            connection,
            "insert into storage.objects (bucket_id, name) values ('driver-documents', %s)",
            str(passenger) + "/license.pdf",
        )
        assume(connection, "authenticated", driver)
        doc_name = str(driver) + "/license.pdf"
        execute(connection, "insert into storage.objects (bucket_id, name) values ('driver-documents', %s)", doc_name)
        assert execute(connection, "update storage.objects set name = %s where name = %s returning id", str(driver) + "/changed.pdf", doc_name) == []
        assert execute(connection, "delete from storage.objects where name = %s returning id", doc_name) == []
        assert execute(connection, "update public.driver_profiles set verification_status='pending' where id=%s returning id", driver_profile_id) == []
        # Approved and phone-verified driver can publish in India, not abroad.
        assert execute(connection, "insert into public.rides (driver_id, country_code, currency, available_seats, price_per_seat) values (%s,'IN','INR',1,100) returning id", driver)
        connection.rollback()

        # Passenger sees only their own profile and cannot insert a notification.
        assume(connection, "authenticated", passenger)
        assert execute(connection, "select id from public.profiles order by id") == [(passenger,)]
        expect_error(
            connection,
            "insert into public.notifications (user_id, title, message, type) values (%s, 'x', 'x', 'x')",
            passenger,
        )
        assume(connection, "authenticated", passenger)
        booked = execute(
            connection,
            "select id, seats_booked from public.book_india_community_seats(%s, 1, 'Passenger', '+919999999999', 'smoke-key')",
            ride,
        )[0]
        replayed = execute(
            connection,
            "select id, seats_booked from public.book_india_community_seats(%s, 1, 'Passenger', '+919999999999', 'smoke-key')",
            ride,
        )[0]
        assert booked == replayed, "idempotent retry created a different booking"
        expect_error(
            connection,
            "select * from public.book_india_community_seats(%s, 2, 'Different passenger', '+919999999999', 'smoke-key')",
            ride,
            code="P0001",
            message="Idempotency key belongs to a different booking request.",
        )
        assert execute(connection, "select available_seats from public.rides where id = %s", ride) == [(1,)]
        connection.commit()
        assume(connection, "authenticated", driver)
        assert execute(connection, "select passenger_phone, phone_verified from public.get_confirmed_ride_passenger_contacts(%s)", ride) == [("+919999999999", False)]
        connection.rollback()
        assume(connection, "authenticated", other_passenger)
        assert execute(connection, "select * from public.get_confirmed_ride_passenger_contacts(%s)", ride) == []
        assert execute(connection, "select id from public.carpool_bookings where id=%s", booked[0]) == []
        expect_error(connection, "select * from public.cancel_india_community_booking(%s)", booked[0], code="P0001", message="Booking not found.")
        assume(connection, "authenticated", other_passenger)
        expect_error(connection, "select * from public.book_india_community_seats(%s, 1, 'Other', '+919888888888', 'unverified')", ride, code="P0001", message="Verified account and valid saved India contact number required.")
        assume(connection, "authenticated", passenger)
        expect_error(connection, "select * from public.book_india_community_seats(%s, 1, 'Passenger', '+919777777777', 'wrong-contact')", ride, code="P0001", message="Verified account and valid saved India contact number required.")
        assume(connection, "authenticated", passenger)
        expect_error(
            connection,
            "select * from public.book_india_community_seats(%s, 2, 'Passenger', '+919999999999', 'overbook-key')",
            ride,
            code="P0001", message="India ride cannot be booked.",
        )
        assume(connection, "authenticated", passenger)
        cancelled = execute(connection, "select id, status from public.cancel_india_community_booking(%s)", booked[0])[0]
        assert cancelled[1] == "cancelled"
        assert execute(connection, "select available_seats from public.rides where id = %s", ride) == [(2,)]
        execute(connection, "select * from public.cancel_india_community_booking(%s)", booked[0])
        assert execute(connection, "select available_seats from public.rides where id = %s", ride) == [(2,)]
        connection.rollback()

        # A driver may submit only pending KYC and may publish only in their market.
        assume(connection, "authenticated", driver)
        expect_error(
            connection,
            "insert into public.driver_profiles (user_id, country_code, verification_status) values (%s, 'IN', 'approved')",
            driver,
        )
        assume(connection, "authenticated", driver)
        pending_id = uuid.uuid4()
        execute(connection, "insert into public.driver_profiles (id, user_id, country_code, verification_status) values (%s, %s, 'IN', 'pending')", pending_id, driver)
        expect_error(connection, "update public.driver_profiles set verification_status = 'approved' where id = %s", pending_id)
        assume(connection, "authenticated", driver)
        expect_error(
            connection,
            "insert into public.rides (driver_id, country_code, currency, available_seats, price_per_seat) values (%s, 'FR', 'EUR', 2, 10)",
            driver,
        )
        connection.rollback()

        # A fresh, phone-verified applicant cannot forge trust metadata on insert or update.
        execute(connection, "reset role")
        applicant = uuid.uuid4()
        execute(connection, "insert into auth.users (id, phone, phone_confirmed_at) values (%s, %s, now())", applicant, "919876543219")
        connection.commit()
        for column, value in (("rating", "4.99"), ("trips_completed", "99"), ("verified_at", "now()")):
            assume(connection, "authenticated", applicant)
            expect_error(connection, f"insert into public.driver_profiles (user_id,country_code,{column}) values (%s,'IN',{value})", applicant, message="Driver review metadata is server-managed.")
        assume(connection, "authenticated", applicant)
        applicant_profile = execute(connection, "insert into public.driver_profiles (user_id,country_code) values (%s,'IN') returning id", applicant)[0][0]
        execute(connection, "reset role")
        connection.commit()
        for column, value in (("rating", "4.99"), ("trips_completed", "99"), ("verified_at", "now()")):
            assume(connection, "authenticated", applicant)
            expect_error(connection, f"update public.driver_profiles set {column}={value} where id=%s", applicant_profile, message="Driver review metadata is server-managed.")
        assume(connection, "authenticated", applicant)
        assert execute(connection, "update public.driver_profiles set verification_status='pending' where id=%s returning id", applicant_profile) == [(applicant_profile,)]
        connection.rollback()
        execute(connection, "reset role")
        execute(connection, "set role service_role")
        assert execute(connection, "update public.driver_profiles set rating=4.50,trips_completed=1,verified_at=now() where id=%s returning id", applicant_profile) == [(applicant_profile,)]
        connection.rollback()
        execute(connection, "reset role")

        # Actual parallel sessions compete for the final seat, using separate
        # synthetic email-verified accounts and distinct idempotency keys.
        execute(connection, "reset role")
        contenders = [uuid.uuid4(), uuid.uuid4()]
        phones = ["+919777777771", "+919777777772"]
        for index, contender in enumerate(contenders):
            execute(connection, "insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())", contender, f"race{index}@example.invalid")
            execute(connection, "insert into public.profiles (id, country_code, contact_phone) values (%s,'IN',%s)", contender, phones[index])
        race_ride = uuid.uuid4()
        execute(connection, "insert into public.rides (id,driver_id,country_code,currency,available_seats,price_per_seat) values (%s,%s,'IN','INR',1,100)", race_ride, driver)
        connection.commit()
        barrier = Barrier(2)

        def compete(index):
            with psycopg2.connect(TARGET_DSN) as contender_conn:
                assume(contender_conn, "authenticated", contenders[index])
                barrier.wait(timeout=10)
                try:
                    execute(contender_conn, "select id from public.book_india_community_seats(%s,1,'Race passenger',%s,%s)", race_ride, phones[index], f"race-{index}")
                    contender_conn.commit()
                    return True
                except psycopg2.Error as exc:
                    contender_conn.rollback()
                    if "India ride cannot be booked" not in str(exc):
                        raise
                    return False

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(compete, range(2)))
        assert sorted(results) == [False, True], results
        assert execute(connection, "select available_seats from public.rides where id=%s", race_ride) == [(0,)]
        assert execute(connection, "select count(*) from public.carpool_bookings where ride_id=%s", race_ride) == [(1,)]
        connection.commit()

        # France Connect credentials remain inaccessible to ordinary users;
        # only the privileged backend can manage them.
        assume(connection, "authenticated", passenger)
        expect_error(
            connection,
            "select * from public.france_driver_stripe_accounts",
        )
        assume(connection, "service_role")
        execute(
            connection,
            "insert into public.france_driver_stripe_accounts (driver_profile_id, livemode, stripe_account_id) values (%s, false, 'acct_smoke')",
            driver_profile_id,
        )
        connection.commit()

        # The service/admin role can write moderation notifications.
        assume(connection, "service_role")
        execute(connection, "insert into public.notifications (user_id, title, message, type) values (%s, 'KYC', 'reviewed', 'kyc')", driver)
        connection.commit()

    print("Supabase migration smoke: PASS (isolated PostgreSQL; RLS, India booking, retry, concurrent final-seat race, cancellation, verified-mobile KYC, immutable documents, country publishing)")


if __name__ == "__main__":
    main()

