-- Query-driven indexes: country-scoped active rides, own booking history,
-- ride passenger lookup, driver consent and payment receipt lookup.
-- Apply regular CREATE INDEX only to the current empty launch tables.
create index if not exists yana_rides_active_country_created_idx on public.rides(country_code, created_at desc) where status='active';
create index if not exists rides_driver_id_idx on public.rides(driver_id);
create index if not exists rides_vehicle_id_idx on public.rides(vehicle_id);
create index if not exists yana_carpool_bookings_user_country_created_idx on public.carpool_bookings(user_id,country_code,created_at desc);
create index if not exists carpool_bookings_ride_id_idx on public.carpool_bookings(ride_id);
create index if not exists yana_driver_consents_driver_document_idx on public.driver_consents(driver_id,document_id);
create index if not exists driver_consents_document_id_idx on public.driver_consents(document_id);
create index if not exists idx_payments_user on public.payments(user_id);