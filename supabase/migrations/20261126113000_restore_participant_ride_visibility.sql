-- PostgreSQL UPDATE needs SELECT visibility of the resulting row. Drivers
-- retain access to their inactive rides; passengers retain booked-ride access.
create policy rides_select_driver_or_booked
on public.rides for select to authenticated
using (
  driver_id = (select auth.uid())
  or exists (
    select 1 from public.carpool_bookings b
    where b.ride_id = rides.id and b.user_id = (select auth.uid())
  )
);
