-- Candidate incremental production alignment. No legal activation or guard removal.
-- Validate against the current production lineage before applying to hosted projects.
-- Close the gap between staging's existing market guard and the reviewed
-- production forward sequence. The trigger installed by the preceding
-- migration is replaced in place; backend/service-role workflows are intact.
create or replace function nexora_security.guard_ride_inventory_and_fare()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and tg_op = 'UPDATE' then
    if new.driver_id is distinct from old.driver_id
       or new.country_code is distinct from old.country_code
       or new.currency is distinct from old.currency
       or new.price_per_seat is distinct from old.price_per_seat
       or new.total_seats is distinct from old.total_seats
       or new.available_seats is distinct from old.available_seats then
      raise exception using errcode = '42501',
        message = 'Ride ownership, market, fare and seat inventory are server-managed.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function nexora_security.guard_ride_inventory_and_fare() from public, anon, authenticated;

drop trigger if exists trg_guard_ride_inventory_and_fare on public.rides;
create trigger trg_guard_ride_inventory_and_fare before update on public.rides
for each row execute function nexora_security.guard_ride_inventory_and_fare();
-- Protect server-managed driver trust metadata from direct client writes.
-- Requires verified-driver authorization migration first.
-- Candidate migration: apply only after reviewed backup/restore and staging validation.

create or replace function nexora_security.guard_driver_review_metadata()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Direct Data API clients must not forge ratings, trip totals or approval dates.
  -- Privileged service-role/admin review workflows retain their existing access.
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.rating is distinct from 5.00::numeric
         or new.trips_completed is distinct from 0
         or new.verified_at is not null then
        raise exception using errcode = '42501',
          message = 'Driver review metadata is server-managed.';
      end if;
    elsif new.rating is distinct from old.rating
       or new.trips_completed is distinct from old.trips_completed
       or new.verified_at is distinct from old.verified_at then
      raise exception using errcode = '42501',
        message = 'Driver review metadata is server-managed.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function nexora_security.guard_driver_review_metadata() from public, anon, authenticated;
drop trigger if exists trg_guard_driver_review_metadata on public.driver_profiles;
create trigger trg_guard_driver_review_metadata
  before insert or update on public.driver_profiles
  for each row execute function nexora_security.guard_driver_review_metadata();


create or replace function public.cancel_india_community_booking(
  p_booking_id uuid
)
returns public.carpool_bookings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_booking public.carpool_bookings%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select * into v_booking
  from public.carpool_bookings
  where id = p_booking_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Booking not found.';
  end if;
  if v_booking.country_code <> 'IN' then
    raise exception 'Only India community bookings can use this operation.';
  end if;
  if v_booking.status = 'completed' then
    raise exception 'Completed bookings cannot be cancelled.';
  end if;
  if v_booking.status = 'cancelled' then
    return v_booking;
  end if;

  update public.carpool_bookings
  set status = 'cancelled', updated_at = now()
  where id = v_booking.id;

  select * into v_booking from public.carpool_bookings where id = p_booking_id;
  return v_booking;
end;
$$;
revoke all on function public.cancel_india_community_booking(uuid)
  from public, anon;
grant execute on function public.cancel_india_community_booking(uuid)
  to authenticated;
-- Payment records are created only by the verified backend/webhook path.
-- The owner-only RLS policy already restricts SELECT to auth.uid() = user_id;
-- restore the table privilege removed by the direct-write hardening migration
-- so legitimate users can read their own receipt history without gaining any
-- INSERT, UPDATE, or DELETE capability.
grant select on table public.payments to authenticated;

revoke insert, update, delete, truncate, references, trigger
  on table public.payments from anon, authenticated;
