-- Persist the submitted KYC document references and review details.
alter table public.driver_profiles add column if not exists kyc_details jsonb not null default '{}'::jsonb;
-- Only administrators with a server-managed role may read another driver's private documents.
drop policy if exists "KYC administrators read private documents" on storage.objects;
create policy "KYC administrators read private documents" on storage.objects
  for select to authenticated
  using (bucket_id = 'driver-documents' and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
