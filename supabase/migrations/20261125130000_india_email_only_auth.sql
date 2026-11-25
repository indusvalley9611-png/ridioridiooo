-- India-only account policy: verified email and self-declared mobile.
-- Existing phone-only accounts are preserved; no silent account linking or identity conversion.
create schema if not exists nexora_private;
revoke all on schema nexora_private from public, anon;
grant usage on schema nexora_private to authenticated;
create or replace function nexora_private.has_india_email_contact()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users a join public.profiles p on p.id=a.id
    where a.id=auth.uid() and not coalesce(a.is_anonymous,false)
      and a.email_confirmed_at is not null and nullif(a.email,'') is not null
      and p.country_code='IN' and p.contact_phone ~ '^[+]91[6-9][0-9]{9}$'
  );
$$;
revoke all on function nexora_private.has_india_email_contact() from public, anon;
grant execute on function nexora_private.has_india_email_contact() to authenticated;

-- Restrictive policies are ANDed with existing ownership, pending-status and approved-driver checks.
drop policy if exists "India email account required for KYC insert" on public.driver_profiles;
create policy "India email account required for KYC insert" on public.driver_profiles
  as restrictive for insert to authenticated
  with check (country_code <> 'IN' or nexora_private.has_india_email_contact());
drop policy if exists "India email account required for KYC update" on public.driver_profiles;
create policy "India email account required for KYC update" on public.driver_profiles
  as restrictive for update to authenticated
  using (country_code <> 'IN' or nexora_private.has_india_email_contact())
  with check (country_code <> 'IN' or nexora_private.has_india_email_contact());
drop policy if exists "India email account required for ride publishing" on public.rides;
create policy "India email account required for ride publishing" on public.rides
  as restrictive for insert to authenticated
  with check (country_code <> 'IN' or nexora_private.has_india_email_contact());
drop policy if exists "India email account required for ride changes" on public.rides;
create policy "India email account required for ride changes" on public.rides
  as restrictive for update to authenticated
  using (true)
  with check (country_code <> 'IN' or nexora_private.has_india_email_contact());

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

  if not nexora_private.has_india_email_contact() or not exists (
    select 1 from public.profiles p where p.id=v_user_id and p.contact_phone=p_passenger_phone
  ) then raise exception 'Verified email and valid saved India contact number required.'; end if;
  if p_passenger_name is null or length(btrim(p_passenger_name)) not between 1 and 120 then raise exception 'Valid passenger name required.'; end if;

  select * into v_booking
  from public.carpool_bookings
  where user_id = v_user_id and idempotency_key = p_idempotency_key;
  if found then
    return v_booking;
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.status <> 'active' or v_ride.country_code <> 'IN' or v_ride.currency <> 'INR' then
    raise exception 'India ride is unavailable.';
  end if;

  if not exists (
    select 1 from auth.users a join public.profiles p on p.id=a.id
    join public.driver_profiles d on d.user_id=a.id
    where a.id=v_ride.driver_id and a.email_confirmed_at is not null
      and nullif(a.email,'') is not null and not coalesce(a.is_anonymous,false)
      and p.country_code='IN' and p.contact_phone ~ '^[+]91[6-9][0-9]{9}$'
      and d.country_code='IN' and d.verification_status in ('approved','verified')
  ) then raise exception 'Driver is not eligible for India rides.'; end if;

  -- See the France hold RPC above: re-check after the row lock to make
  -- simultaneous retries return the original booking instead of conflicting.
  select * into v_booking from public.carpool_bookings
  where user_id = v_user_id and idempotency_key = p_idempotency_key;
  if found then
    return v_booking;
  end if;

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



-- No public booking-row access, no boarding PIN, only confirmed active-trip contacts.
create or replace function public.get_confirmed_ride_passenger_contacts(p_ride_id uuid)
returns table(booking_id uuid, passenger_name text, passenger_phone text, phone_verified boolean, seats_booked integer)
language sql stable security definer set search_path = ''
as $$
  select b.id, b.passenger_name, b.passenger_phone,
    coalesce(u.phone_confirmed_at is not null and regexp_replace(coalesce(u.phone,''),'[^0-9]','','g') = regexp_replace(b.passenger_phone,'[^0-9]','','g'),false),
    b.seats_booked
  from public.carpool_bookings b
  join public.rides r on r.id=b.ride_id
  join auth.users u on u.id=b.user_id
  where r.id=p_ride_id and r.driver_id=auth.uid() and r.status in ('active','in_progress')
    and b.status in ('confirmed','boarded') and b.country_code='IN' and r.country_code='IN'
    and b.passenger_phone ~ '^[+]91[6-9][0-9]{9}$'
    and exists (select 1 from public.driver_profiles d join auth.users a on a.id=d.user_id
      where d.user_id=auth.uid() and d.country_code=r.country_code
        and d.verification_status in ('approved','verified') and a.email_confirmed_at is not null and nullif(a.email,'') is not null
        and nexora_private.has_india_email_contact()
        and not coalesce(a.is_anonymous,false))
  order by b.created_at;
$$;
revoke all on function public.get_confirmed_ride_passenger_contacts(uuid) from public, anon;
grant execute on function public.get_confirmed_ride_passenger_contacts(uuid) to authenticated;

-- Passenger may see assigned driver's contact only during a confirmed active India booking.
create or replace function public.get_booked_india_driver_contact(p_booking_id uuid)
returns table(contact_phone text, phone_verified boolean)
language sql stable security definer set search_path = ''
as $$
  select p.contact_phone, coalesce(a.phone_confirmed_at is not null and
    regexp_replace(coalesce(a.phone,''),'[^0-9]','','g')=substr(p.contact_phone,2),false)
  from public.carpool_bookings b join public.rides r on r.id=b.ride_id
  join public.profiles p on p.id=r.driver_id join auth.users a on a.id=r.driver_id
  where b.id=p_booking_id and b.user_id=auth.uid()
    and nexora_private.has_india_email_contact()
    and b.status in ('confirmed','boarded') and r.status in ('active','in_progress')
    and b.country_code='IN' and r.country_code='IN' and p.country_code='IN'
    and p.contact_phone ~ '^[+]91[6-9][0-9]{9}$'
    and a.email_confirmed_at is not null and nullif(a.email,'') is not null and not coalesce(a.is_anonymous,false)
    and exists (select 1 from public.driver_profiles d where d.user_id=r.driver_id
      and d.country_code='IN' and d.verification_status in ('approved','verified'));
$$;
revoke all on function public.get_booked_india_driver_contact(uuid) from public, anon;
grant execute on function public.get_booked_india_driver_contact(uuid) to authenticated;
