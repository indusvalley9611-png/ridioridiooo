-- Forward-only correction; apply to staging and verify before production.
create or replace function public.book_india_community_seats(
  p_ride_id uuid,
  p_seats integer,
  p_passenger_name text,
  p_passenger_phone text,
  p_idempotency_key text
)
returns public.carpool_bookings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_ride public.rides%rowtype;
  v_booking public.carpool_bookings%rowtype;
begin
  if v_user_id is null or p_seats is null or p_seats < 1 or p_seats > 6
     or p_idempotency_key is null or length(p_idempotency_key) not between 1 and 128 then
    raise exception 'Invalid booking request.';
  end if;

  if not exists (
    select 1 from auth.users u join public.profiles p on p.id=u.id
    where u.id=v_user_id and not coalesce(u.is_anonymous,false) and p.country_code='IN'
      and p_passenger_phone ~ '^[+]91[6-9][0-9]{9}$'
      and ((u.phone_confirmed_at is not null and regexp_replace(coalesce(u.phone,''),'[^0-9]','','g') = substr(p_passenger_phone,2))
        or (u.email_confirmed_at is not null and u.email is not null and p.contact_phone=p_passenger_phone))
  ) then raise exception 'Verified account and valid saved India contact number required.'; end if;
  if p_passenger_name is null or length(btrim(p_passenger_name)) not between 1 and 120 then raise exception 'Valid passenger name required.'; end if;

  select * into v_booking
  from public.carpool_bookings
  where user_id = v_user_id and idempotency_key = p_idempotency_key;
  if found then
    if v_booking.ride_id is distinct from p_ride_id
       or v_booking.seats_booked is distinct from p_seats
       or v_booking.passenger_name is distinct from p_passenger_name
       or v_booking.passenger_phone is distinct from p_passenger_phone then
      raise exception 'Idempotency key belongs to a different booking request.';
    end if;
    return v_booking;
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.status <> 'active' or v_ride.country_code <> 'IN' or v_ride.currency <> 'INR' then
    raise exception 'India ride is unavailable.';
  end if;

  -- See the France hold RPC above: re-check after the row lock to make
  -- simultaneous retries return the original booking instead of conflicting.
  select * into v_booking from public.carpool_bookings
  where user_id = v_user_id and idempotency_key = p_idempotency_key;
  if found then
    if v_booking.ride_id is distinct from p_ride_id
       or v_booking.seats_booked is distinct from p_seats
       or v_booking.passenger_name is distinct from p_passenger_name
       or v_booking.passenger_phone is distinct from p_passenger_phone then
      raise exception 'Idempotency key belongs to a different booking request.';
    end if;
    return v_booking;
  end if;

  if v_ride.departure_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
    raise exception 'Ride departure time is invalid.';
  end if;
  if (v_ride.departure_date + v_ride.departure_time::time) at time zone 'Asia/Kolkata' <= now() then
    raise exception 'Ride has already departed.';
  end if;

  -- Do not sell seats on a ride whose driver's phone or approval is no longer valid.
  if not exists (
    select 1 from public.driver_profiles d
    join auth.users a on a.id=d.user_id
    where d.user_id=v_ride.driver_id and d.country_code='IN'
      and d.verification_status in ('approved','verified')
      and a.phone_confirmed_at is not null and not coalesce(a.is_anonymous,false)
      and regexp_replace(coalesce(a.phone,''),'[^0-9]','','g') ~ '^91[6-9][0-9]{9}$'
  ) then raise exception 'India driver is not eligible.'; end if;

  if v_ride.driver_id = v_user_id or v_ride.available_seats < p_seats then
    raise exception 'India ride cannot be booked.';
  end if;
  update public.rides set available_seats = available_seats - p_seats, updated_at = now()
  where id = p_ride_id;
  insert into public.carpool_bookings (
    ride_id, user_id, booking_code, boarding_pin, passenger_name, passenger_phone,
    seats_booked, total_amount, country_code, payment_status, status, idempotency_key
  ) values (
    p_ride_id, v_user_id,
    'IN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    lpad((floor(random() * 10000))::integer::text, 4, '0'),
    p_passenger_name, p_passenger_phone, p_seats, v_ride.price_per_seat * p_seats,
    'IN', 'free_community', 'confirmed', p_idempotency_key
  ) returning * into v_booking;
  return v_booking;
end;
$$;
revoke all on function public.book_india_community_seats(uuid, integer, text, text, text)
  from public, anon;
grant execute on function public.book_india_community_seats(uuid, integer, text, text, text)
  to authenticated;

