-- Forward-only least-privilege correction, reviewed against production and staging.
-- Match the staging legacy-booking access model; keep service-role privileges.
-- The current application uses carpool_bookings and the backend private schema;
-- this legacy public table contained no production rows when reviewed.

revoke all on table public.bookings from public, anon, authenticated;
grant select on table public.bookings to authenticated;
alter table public.bookings enable row level security;
drop policy if exists "Passengers can create bookings via authenticated role" on public.bookings;
drop policy if exists "Passengers or Drivers can cancel booking" on public.bookings;
drop policy if exists "Passengers can view own bookings" on public.bookings;
drop policy if exists "Participants can read legacy bookings" on public.bookings;
create policy "Participants can read legacy bookings" on public.bookings
  for select to authenticated
  using ((select auth.uid()) = passenger_id or exists (
    select 1 from public.rides r
    where r.id = bookings.ride_id and r.driver_id = (select auth.uid())
  ));

revoke truncate, references, trigger on all tables in schema public
  from public, anon, authenticated;
