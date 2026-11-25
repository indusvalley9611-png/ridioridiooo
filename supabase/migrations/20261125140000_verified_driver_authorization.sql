-- Preserve the existing driver mobile verification policy at the database boundary.
-- Requires the critical security, KYC detail and passenger-contact migrations first.
-- The private helper exposes only a boolean for the calling user's confirmed phone.
create schema if not exists nexora_security;
revoke all on schema nexora_security from public, anon;
grant usage on schema nexora_security to authenticated;
create or replace function nexora_security.has_verified_driver_phone(p_country text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users a
    where a.id=auth.uid() and not coalesce(a.is_anonymous,false)
      and a.phone_confirmed_at is not null
      and case p_country
        when 'IN' then regexp_replace(coalesce(a.phone,''),'[^0-9]','','g') ~ '^91[6-9][0-9]{9}$'
        when 'FR' then regexp_replace(coalesce(a.phone,''),'[^0-9]','','g') ~ '^33[67][0-9]{8}$'
        else false end
  );
$$;
revoke all on function nexora_security.has_verified_driver_phone(text) from public, anon;
grant execute on function nexora_security.has_verified_driver_phone(text) to authenticated;

-- Restrictive policies supplement (not replace) ownership and pending/approval policies.
drop policy if exists "Driver KYC requires verified mobile" on public.driver_profiles;
create policy "Driver KYC requires verified mobile" on public.driver_profiles
  as restrictive for insert to authenticated
  with check (nexora_security.has_verified_driver_phone(country_code) and verification_status='pending');

drop policy if exists "Driver KYC changes require re-review" on public.driver_profiles;
create policy "Driver KYC changes require re-review" on public.driver_profiles
  as restrictive for update to authenticated
  using (verification_status in ('pending','rejected') and nexora_security.has_verified_driver_phone(country_code))
  with check (verification_status='pending' and nexora_security.has_verified_driver_phone(country_code));

drop policy if exists "Publishing requires verified mobile" on public.rides;
create policy "Publishing requires verified mobile" on public.rides
  as restrictive for insert to authenticated
  with check (nexora_security.has_verified_driver_phone(country_code));

-- New submissions use fresh document paths. Existing evidence is immutable to clients.
-- Server-side retention/deletion workflows remain privileged and must be audited.
drop policy if exists "KYC document uploads require verified mobile" on storage.objects;
create policy "KYC document uploads require verified mobile" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'driver-documents' or
    nexora_security.has_verified_driver_phone('IN') or nexora_security.has_verified_driver_phone('FR'));

drop policy if exists "KYC documents cannot be overwritten by clients" on storage.objects;
create policy "KYC documents cannot be overwritten by clients" on storage.objects
  as restrictive for update to authenticated, anon
  using (bucket_id <> 'driver-documents')
  with check (bucket_id <> 'driver-documents');

drop policy if exists "KYC documents cannot be deleted by clients" on storage.objects;
create policy "KYC documents cannot be deleted by clients" on storage.objects
  as restrictive for delete to authenticated, anon
  using (bucket_id <> 'driver-documents');

-- Keep the existing passenger email-or-phone rule, zero fees and seat-locking logic.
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
    return v_booking;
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



