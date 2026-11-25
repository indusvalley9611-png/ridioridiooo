-- Day 1 launch hardening. Reviewed against production schema on 2026-11-24.
-- Apply to a Supabase development branch first; do not apply directly to production.

begin;

-- Persist the selected operating market so server policies can prevent a
-- verified driver from publishing rides in the other country.
alter table public.profiles
  add column if not exists country_code text check (country_code in ('IN', 'FR'));
alter table public.driver_profiles
  add column if not exists country_code text check (country_code in ('IN', 'FR'));
create index if not exists driver_profiles_country_code_idx
  on public.driver_profiles (country_code);

-- Durable, replay-safe identifiers for payment and booking operations.
alter table public.carpool_bookings
  add column if not exists idempotency_key text;

create unique index if not exists carpool_bookings_user_idempotency_key_key
  on public.carpool_bookings (user_id, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists carpool_bookings_stripe_payment_intent_id_key
  on public.carpool_bookings (stripe_payment_intent_id)
  where stripe_payment_intent_id is not null;

create unique index if not exists payments_transaction_id_key
  on public.payments (transaction_id)
  where transaction_id is not null;

create table if not exists public.payment_webhook_events (
  provider text not null check (provider in ('stripe')),
  event_id text not null,
  event_type text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

alter table public.payment_webhook_events enable row level security;
revoke all on table public.payment_webhook_events from public, anon, authenticated;
grant select, insert, update on table public.payment_webhook_events to service_role;
drop policy if exists "Service role manages payment webhook events" on public.payment_webhook_events;
create policy "Service role manages payment webhook events"
  on public.payment_webhook_events for all to service_role
  using (true) with check (true);

-- The admin and driver notification flows use this table. Keep it private to
-- the recipient; service_role writes moderation notifications server-side.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.notifications enable row level security;
revoke all on table public.notifications from public, anon;
grant select, update on table public.notifications to authenticated;
grant select, insert, update on table public.notifications to service_role;
create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
drop policy if exists "Users can view own notifications" on public.notifications;
create policy "Users can view own notifications"
  on public.notifications for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users can mark own notifications read" on public.notifications;
create policy "Users can mark own notifications read"
  on public.notifications for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Make the view obey the permissions of the requesting user.
alter view public.driver_public_profiles set (security_invoker = true);

-- Keep the France Connect table private while giving the privileged backend a
-- narrow, explicit policy.  Without a policy Supabase reports the table as an
-- RLS configuration gap even though ordinary roles have no table privileges.
grant select, insert, update, delete on table public.france_driver_stripe_accounts to service_role;
drop policy if exists "Service role manages France Stripe accounts"
  on public.france_driver_stripe_accounts;
create policy "Service role manages France Stripe accounts"
  on public.france_driver_stripe_accounts
  for all to service_role
  using (true)
  with check (true);

-- Fix all advisor-reported mutable SECURITY DEFINER search paths.
alter function public.book_ride_seats(uuid, uuid, integer, numeric, text, text)
  set search_path = public, pg_temp;
alter function public.cancel_booking(uuid, uuid)
  set search_path = public, pg_temp;
alter function public.handle_new_user()
  set search_path = public, pg_temp;
alter function public.trg_enforce_france_ride_cost_cap()
  set search_path = public, pg_temp;
alter function public.trg_restore_seats_on_cancellation()
  set search_path = public, pg_temp;

-- These legacy SECURITY DEFINER functions must never be directly callable from
-- PostgREST by anonymous or ordinary authenticated users.
revoke all on function public.book_ride_seats(uuid, uuid, integer, numeric, text, text)
  from public, anon, authenticated;
revoke all on function public.cancel_booking(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.handle_new_user()
  from public, anon, authenticated;
grant execute on function public.book_ride_seats(uuid, uuid, integer, numeric, text, text)
  to service_role;
grant execute on function public.cancel_booking(uuid, uuid) to service_role;

-- Sweep updates bookings once; the existing cancellation trigger restores seats.
-- The old function also updated rides directly, producing double restoration.
create or replace function public.sweep_expired_payment_holds()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  update public.carpool_bookings
  set status = 'cancelled', payment_status = 'expired', updated_at = now()
  where status = 'pending_payment'
    and expires_at is not null
    and expires_at < now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.sweep_expired_payment_holds() from public, anon, authenticated;
grant execute on function public.sweep_expired_payment_holds() to service_role;

-- The France API invokes this only with its service-role credential. The lock
-- prevents two concurrent requests from overbooking the same ride.
create or replace function public.create_france_payment_hold(
  p_ride_id uuid,
  p_user_id uuid,
  p_seats integer,
  p_passenger_name text,
  p_passenger_phone text,
  p_total_amount numeric,
  p_advance_amount numeric,
  p_stripe_payment_intent_id text,
  p_idempotency_key text
)
returns public.carpool_bookings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ride public.rides%rowtype;
  v_booking public.carpool_bookings%rowtype;
begin
  if p_seats < 1 or p_seats > 6 or p_idempotency_key is null or length(p_idempotency_key) > 128 then
    raise exception 'Invalid booking request.';
  end if;

  select * into v_booking from public.carpool_bookings
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    return v_booking;
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.status <> 'active' or v_ride.country_code <> 'FR' or v_ride.currency <> 'EUR' then
    raise exception 'France ride is unavailable.';
  end if;

  -- A concurrent retry may have passed the first lookup before the original
  -- transaction committed. Re-check after taking the ride lock so the unique
  -- idempotency index never becomes the user-visible error path.
  select * into v_booking from public.carpool_bookings
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    return v_booking;
  end if;

  if v_ride.driver_id = p_user_id or v_ride.available_seats < p_seats then
    raise exception 'France ride cannot be booked.';
  end if;

  update public.rides
  set available_seats = available_seats - p_seats, updated_at = now()
  where id = p_ride_id;

  insert into public.carpool_bookings (
    ride_id, user_id, booking_code, boarding_pin, passenger_name, passenger_phone,
    seats_booked, total_amount, advance_amount, remaining_due, platform_fee,
    country_code, payment_status, stripe_payment_intent_id, expires_at, status, idempotency_key
  ) values (
    p_ride_id, p_user_id,
    'FR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    lpad((floor(random() * 10000))::integer::text, 4, '0'),
    p_passenger_name, p_passenger_phone, p_seats, p_total_amount, p_advance_amount,
    p_total_amount - p_advance_amount, p_advance_amount, 'FR', 'unpaid',
    p_stripe_payment_intent_id, now() + interval '15 minutes', 'pending_payment', p_idempotency_key
  ) returning * into v_booking;
  return v_booking;
end;
$$;
revoke all on function public.create_france_payment_hold(uuid, uuid, integer, text, text, numeric, numeric, text, text)
  from public, anon, authenticated;
grant execute on function public.create_france_payment_hold(uuid, uuid, integer, text, text, numeric, numeric, text, text)
  to service_role;

-- The webhook receipt, booking transition and financial ledger entry must be
-- one transaction. Otherwise an API crash after storing the receipt causes all
-- Stripe retries to be ignored while the customer has still been charged.
create or replace function public.process_france_stripe_payment_webhook(
  p_event_id text,
  p_event_type text,
  p_payment_intent_id text,
  p_amount_cents integer
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.carpool_bookings%rowtype;
  v_receipt_inserted boolean := false;
begin
  if coalesce(length(p_event_id), 0) = 0
     or coalesce(length(p_payment_intent_id), 0) = 0
     or p_amount_cents < 0 then
    raise exception 'Invalid Stripe webhook payload.';
  end if;

  insert into public.payment_webhook_events (provider, event_id, event_type)
  values ('stripe', p_event_id, p_event_type)
  on conflict (provider, event_id) do nothing
  returning true into v_receipt_inserted;
  if not coalesce(v_receipt_inserted, false) then
    return 'duplicate';
  end if;

  select * into v_booking
  from public.carpool_bookings
  where stripe_payment_intent_id = p_payment_intent_id
  for update;
  if not found or v_booking.country_code <> 'FR' then
    raise exception 'No France booking matches this payment intent.';
  end if;
  if p_amount_cents <> round(v_booking.advance_amount * 100)::integer then
    raise exception 'Stripe amount does not match the booking advance.';
  end if;

  if v_booking.status = 'cancelled' then
    -- A payment can settle just as an unpaid hold is cancelled. Do not revive
    -- the ride; record the charge and force an operator-visible refund queue.
    update public.carpool_bookings
    set payment_status = 'refund_pending_admin', updated_at = now()
    where id = v_booking.id;
  else
    update public.carpool_bookings
    set status = 'confirmed', payment_status = 'paid', expires_at = null, updated_at = now()
    where id = v_booking.id;
  end if;

  insert into public.payments (
    booking_id, user_id, amount, currency, payment_method, status, transaction_id
  ) values (
    v_booking.id::text, v_booking.user_id::text, v_booking.advance_amount,
    'EUR', 'stripe_advance', 'completed', p_payment_intent_id
  ) on conflict (transaction_id) where transaction_id is not null do nothing;

  return 'processed';
end;
$$;
revoke all on function public.process_france_stripe_payment_webhook(text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.process_france_stripe_payment_webhook(text, text, text, integer)
  to service_role;

-- India is a free community-cost-sharing market. Authenticated users call this
-- limited RPC; it derives the passenger from auth.uid(), locks the ride and
-- never accepts a client-supplied payment state or country.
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
  if v_user_id is null or p_seats < 1 or p_seats > 6
     or p_idempotency_key is null or length(p_idempotency_key) > 128 then
    raise exception 'Invalid booking request.';
  end if;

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

-- India cancellation is also server-authoritative. The caller can cancel only
-- their own active India booking; the existing cancellation trigger restores
-- seats exactly once when the status changes to cancelled.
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

-- Remove accidental broad access to PII and to inactive rides, then recreate
-- exact ownership policies. Service-role backend access continues to bypass RLS.
drop policy if exists "Public profiles are readable by authenticated users" on public.profiles;
drop policy if exists "Users can edit own profile" on public.profiles;
create policy "Users can edit own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "Drivers can submit/update own KYC" on public.driver_profiles;
drop policy if exists "Drivers can view own KYC details" on public.driver_profiles;
create policy "Drivers can view own KYC details"
  on public.driver_profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "Drivers can create own KYC request"
  on public.driver_profiles for insert to authenticated
  with check ((select auth.uid()) = user_id and verification_status = 'pending');
create policy "Drivers can update own KYC request"
  on public.driver_profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and verification_status = 'pending');

drop policy if exists "Active rides are searchable by everyone" on public.rides;
drop policy if exists "Active rides are viewable by anyone" on public.rides;
create policy "Active rides are viewable by anyone"
  on public.rides for select to public using (status = 'active');
drop policy if exists "Authenticated users can insert rides" on public.rides;
drop policy if exists "Verified drivers can publish rides" on public.rides;
create policy "Verified drivers can publish rides"
  on public.rides for insert to authenticated
  with check (
    (select auth.uid()) = driver_id
    and exists (
      select 1 from public.driver_profiles dp
      where dp.user_id = (select auth.uid())
        and dp.verification_status in ('approved', 'verified')
        and dp.country_code = public.rides.country_code
    )
  );
drop policy if exists "Drivers can update own rides" on public.rides;
drop policy if exists "Drivers can update their own rides" on public.rides;
create policy "Drivers can update their own rides"
  on public.rides for update to authenticated
  using ((select auth.uid()) = driver_id) with check ((select auth.uid()) = driver_id);

drop policy if exists "Vehicles are viewable by all authenticated users" on public.vehicles;

drop policy if exists "Users can create own bookings" on public.carpool_bookings;
drop policy if exists "Users can update own bookings" on public.carpool_bookings;
drop policy if exists "Users can view own bookings" on public.carpool_bookings;
create policy "Users can view own bookings"
  on public.carpool_bookings for select to authenticated using ((select auth.uid()) = user_id);

-- Foreign-key lookup indexes reported by the Supabase performance advisor.
create index if not exists bookings_passenger_id_idx on public.bookings (passenger_id);
create index if not exists bookings_ride_id_idx on public.bookings (ride_id);
create index if not exists carpool_bookings_ride_id_idx on public.carpool_bookings (ride_id);
create index if not exists carpool_bookings_user_id_idx on public.carpool_bookings (user_id);
create index if not exists driver_consents_document_id_idx on public.driver_consents (document_id);
create index if not exists driver_consents_driver_id_idx on public.driver_consents (driver_id);
create index if not exists reviews_driver_id_idx on public.reviews (driver_id);
create index if not exists reviews_passenger_id_idx on public.reviews (passenger_id);
create index if not exists reviews_ride_id_idx on public.reviews (ride_id);
create index if not exists rides_driver_id_idx on public.rides (driver_id);
create index if not exists rides_vehicle_id_idx on public.rides (vehicle_id);
create index if not exists vehicles_driver_id_idx on public.vehicles (driver_id);

commit;


