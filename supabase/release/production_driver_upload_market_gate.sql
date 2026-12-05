-- PRODUCTION ONLY. Keep real French driver identity uploads closed until transfer and legal review.
-- Verified Indian accounts retain the existing owner-only upload path.
-- This policy does not permit an upload by itself and does not change avatar access.
create policy yana_production_driver_upload_market_gate on storage.objects
as restrictive for insert to authenticated
with check (bucket_id <> 'driver-documents' or (select nexora_security.has_verified_driver_phone('IN')));
