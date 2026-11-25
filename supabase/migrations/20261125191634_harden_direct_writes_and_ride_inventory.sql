-- Forward-only hardening for the canonical production sequence.
-- Direct passenger booking writes use the vetted RPCs; payment writes stay server-only.

begin;

revoke all on table public.carpool_bookings from public, anon, authenticated;
grant select on table public.carpool_bookings to authenticated;

revoke all on table public.payments from public, anon, authenticated;

revoke all on table public.driver_profiles from public, anon;
grant select, insert, update on table public.driver_profiles to authenticated;

revoke all on table public.rides from public, anon, authenticated;
grant select on table public.rides to anon, authenticated;
grant insert, update on table public.rides to authenticated;

-- A driver may publish initial seats/fare. Subsequent inventory and price
-- changes must be controlled by a server-side workflow so bookings cannot be
-- silently repriced or inventory restored/sold through the Data API.
create or replace function nexora_security.guard_ride_inventory_and_fare()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and tg_op = 'UPDATE' then
    if new.price_per_seat is distinct from old.price_per_seat
       or new.total_seats is distinct from old.total_seats
       or new.available_seats is distinct from old.available_seats then
      raise exception using errcode = '42501',
        message = 'Ride fare and seat inventory are server-managed.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function nexora_security.guard_ride_inventory_and_fare() from public, anon, authenticated;
drop trigger if exists trg_guard_ride_inventory_and_fare on public.rides;
create trigger trg_guard_ride_inventory_and_fare
  before update on public.rides
  for each row execute function nexora_security.guard_ride_inventory_and_fare();

-- These names were left alongside the canonical active/owner and own-driver
-- policies, causing duplicate permissive checks. The retained policies cover
-- the same intended select/update workflows.
drop policy if exists rides_select_active_or_own on public.rides;
drop policy if exists rides_select_booked on public.rides;
drop policy if exists rides_update_own on public.rides;

-- Remove only exact non-unique duplicates confirmed in staging. Do not remove
-- primary keys, unique constraints, or query-specific indexes.
drop index if exists public.idx_bookings_ride;
drop index if exists public.idx_bookings_user;
drop index if exists public.idx_rides_driver;

commit;
