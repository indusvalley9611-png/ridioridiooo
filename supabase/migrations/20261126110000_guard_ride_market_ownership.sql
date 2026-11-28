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
