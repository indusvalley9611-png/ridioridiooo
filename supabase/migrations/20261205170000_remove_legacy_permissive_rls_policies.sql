-- Remove obsolete permissive policies that bypass newer server-side eligibility guards.
-- PostgreSQL combines permissive policies with OR; a restrictive false policy
-- does not neutralize a separate permissive allow policy.
-- Preserve the current active-ride discovery path and explicit eligibility guards.

-- Booking mutations must go through the transactional server-side RPC.
drop policy if exists "Users can create own bookings" on public.carpool_bookings;
drop policy if exists "Users can update own bookings" on public.carpool_bookings;

-- KYC writes must satisfy the current phone, consent and pending-state guards.
drop policy if exists "Drivers can submit/update own KYC" on public.driver_profiles;
drop policy if exists "Drivers can create own KYC request" on public.driver_profiles;
drop policy if exists "Drivers can update own KYC request" on public.driver_profiles;
drop policy if exists "Driver KYC requires verified mobile" on public.driver_profiles;
drop policy if exists "Driver KYC changes require re-review" on public.driver_profiles;

-- Ride publishing must satisfy the consolidated driver eligibility guard.
drop policy if exists "Authenticated users can insert rides" on public.rides;
drop policy if exists "Verified drivers can publish rides" on public.rides;
drop policy if exists "Publishing requires verified mobile" on public.rides;

-- Active rides remain visible through the public active-only policy.
drop policy if exists "Active rides are searchable by everyone" on public.rides;

-- Remove duplicate equivalent update policies.
drop policy if exists "Drivers can update own rides" on public.rides;

-- Private profile rows must not be exposed by the older authenticated-wide policy.
drop policy if exists "Public profiles are readable by authenticated users" on public.profiles;

-- Vehicle registration identifiers must not be readable by every authenticated user.
-- The existing owner-scoped ALL policy still lets each driver manage their own vehicle.
drop policy if exists "Vehicles are viewable by all authenticated users" on public.vehicles;
