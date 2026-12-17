"""Rehearse only the recorded production lineage and proposed guard patch.

Uses synthetic schema in the dedicated loopback CI database and rolls back.
Never connect this runner to a hosted database.
"""
import os
from pathlib import Path

import psycopg2
from psycopg2.extensions import parse_dsn

from canonical_fresh_install import PLATFORM

ROOT = Path(__file__).resolve().parents[1]


def main():
    dsn = os.environ.get("CANONICAL_FRESH_DATABASE_URL", "")
    settings = parse_dsn(dsn)
    assert settings.get("host") in {"localhost", "127.0.0.1", "::1"}
    assert settings.get("dbname") == "nexora_canonical_fresh"
    assert not any(k in settings for k in ("hostaddr", "service", "servicefile"))
    names = [
        "20261124162234_restrict_anonymous_driver_profile_access.sql",
        "20261124163403_france_driver_stripe_accounts.sql",
        "20261128194645_yana_launch_schema_and_consent_gates.sql",
        "20261128194748_yana_restrict_legacy_booking_rpcs.sql",
        "20261128194957_yana_advisor_and_legal_record_hardening.sql",
        "20261128195145_yana_align_india_booking_and_contact_rpcs.sql",
    ]
    with psycopg2.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(PLATFORM)
            cur.execute((ROOT / "supabase/canonical_production_baseline.sql").read_text())
            for name in names:
                cur.execute((ROOT / "supabase/migrations" / name).read_text())
            # Reproduce the fail-closed production safeguard, preserving it.
            cur.execute("create policy yana_launch_guard_insert on public.driver_profiles as restrictive for insert to authenticated with check(false)")
            cur.execute("create policy yana_launch_guard_update on public.driver_profiles as restrictive for update to authenticated using(false) with check(false)")
            cur.execute("create policy yana_launch_guard_delete on public.driver_profiles as restrictive for delete to authenticated using(false)")
            cur.execute("select to_regprocedure('public.cancel_india_community_booking(uuid)') is null")
            assert cur.fetchone()[0], "Fixture must reproduce missing cancellation RPC"
            patch = (ROOT / "supabase/release/production_guard_alignment.sql").read_text()
            cur.execute(patch)
            cur.execute(patch)  # Incremental patch is safe to retry.
            for table, trigger in (("rides", "trg_guard_ride_inventory_and_fare"), ("driver_profiles", "trg_guard_driver_review_metadata")):
                cur.execute("select count(*) from pg_trigger where tgrelid=%s::regclass and tgname=%s and tgenabled='O'", (f"public.{table}", trigger))
                assert cur.fetchone()[0] == 1
            cur.execute("select count(*) from pg_policies where tablename='driver_profiles' and policyname like 'yana_launch_guard_%' and permissive='RESTRICTIVE'")
            assert cur.fetchone()[0] == 3, "Production safeguard was removed"
            for role, allowed in (("anon", False), ("authenticated", True)):
                cur.execute("select has_function_privilege(%s,'public.cancel_india_community_booking(uuid)','EXECUTE')", (role,))
                assert cur.fetchone()[0] == allowed
            cur.execute("select has_table_privilege('authenticated','public.payments','SELECT'),has_table_privilege('authenticated','public.payments','UPDATE')")
            assert cur.fetchone() == (True, False)
            cur.execute("select gen_random_uuid(),gen_random_uuid(),gen_random_uuid()")
            driver, passenger, stranger = cur.fetchone()
            for identity in (driver, passenger, stranger):
                cur.execute("insert into auth.users(id) values(%s)", (identity,))
                cur.execute("insert into public.profiles(id,full_name,country_code) values(%s,'Synthetic alignment test','IN')", (identity,))
            cur.execute("insert into public.rides(driver_id,origin_city,origin_spot,destination_city,destination_spot,departure_date,departure_time,price_per_seat,total_seats,available_seats,country_code,currency) values(%s,'Synthetic','A','Synthetic','B',current_date+1,'12:00',100,2,1,'IN','INR') returning id", (driver,))
            ride = cur.fetchone()[0]
            cur.execute("insert into public.carpool_bookings(ride_id,user_id,booking_code,boarding_pin,passenger_name,passenger_phone,seats_booked,total_amount,country_code,payment_status) values(%s,%s,'ALIGN-TEST','0000','Synthetic','+919999999991',1,100,'IN','free_community') returning id", (ride, passenger))
            booking = cur.fetchone()[0]
            cur.execute('drop policy if exists "Public profiles are readable by authenticated users" on public.profiles')
            cur.execute("set local role authenticated")
            cur.execute("select set_config('request.jwt.claim.sub',%s,true)", (passenger,))
            cur.execute("select id from public.profiles")
            assert cur.fetchall() == [], "Fixture must reproduce missing owner access"
            cur.execute("reset role")
            cur.execute("select has_table_privilege('anon','public.profiles','SELECT')")
            anon_before = cur.fetchone()
            owner_read = ROOT / "supabase/migrations" / "20261217191321_yana_profiles_owner_read.sql"
            cur.execute(owner_read.read_text())
            cur.execute("select has_table_privilege('anon','public.profiles','SELECT')")
            assert cur.fetchone() == anon_before, "Migration changed anonymous grants"
            cur.execute("set local role authenticated")
            cur.execute("select id from public.profiles")
            assert cur.fetchall() == [(passenger,)], "Profile access must be limited to the signed-in owner"
            cur.execute("select set_config('request.jwt.claim.sub',%s,true)", (stranger,))
            cur.execute("savepoint denial")
            try:
                cur.execute("select public.cancel_india_community_booking(%s)", (booking,))
            except psycopg2.Error as exc:
                assert exc.pgcode == 'P0001'
                cur.execute("rollback to savepoint denial")
            else:
                raise AssertionError("Cross-user cancellation allowed")
            cur.execute("release savepoint denial")
            cur.execute("select set_config('request.jwt.claim.sub',%s,true)", (passenger,))
            for _ in range(2):
                cur.execute("select status from public.cancel_india_community_booking(%s)", (booking,))
                assert cur.fetchone()[0] == 'cancelled'
            cur.execute("reset role")
            cur.execute("select available_seats from public.rides where id=%s", (ride,))
            assert cur.fetchone()[0] == 2, "Cancellation did not restore seats exactly once"
            conn.rollback()
            cur.execute("select to_regclass('public.rides') is null, to_regnamespace('auth') is null")
            assert all(cur.fetchone()), "Rehearsal did not roll back"
            conn.rollback()
    print("PASS production alignment: recorded lineage, guard installation, retry, permissions, safeguard preservation, rollback")


if __name__ == "__main__":
    main()
