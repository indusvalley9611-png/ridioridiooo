alter table public.profiles add column if not exists country_code text check (country_code in ('IN','FR'));
alter table public.profiles add column if not exists contact_phone text check (contact_phone is null or contact_phone ~ '^[+](91[6-9][0-9]{9}|33[67][0-9]{8})$');
alter table public.driver_profiles add column if not exists country_code text check (country_code in ('IN','FR'));
alter table public.driver_profiles add column if not exists kyc_details jsonb not null default '{}'::jsonb;
alter table public.carpool_bookings add column if not exists idempotency_key text;
create unique index if not exists carpool_bookings_user_idempotency_key_key on public.carpool_bookings(user_id,idempotency_key) where idempotency_key is not null;
create unique index if not exists carpool_bookings_stripe_payment_intent_id_key on public.carpool_bookings(stripe_payment_intent_id) where stripe_payment_intent_id is not null;
create unique index if not exists payments_transaction_id_key on public.payments(transaction_id) where transaction_id is not null;
create table if not exists public.payment_webhook_events (provider text not null check (provider='stripe'),event_id text not null,event_type text not null,received_at timestamptz not null default now(),primary key(provider,event_id));
alter table public.payment_webhook_events enable row level security;
revoke all on public.payment_webhook_events from public,anon,authenticated;
grant select,insert,update on public.payment_webhook_events to service_role;
alter table public.legal_documents add column if not exists legal_reviewed_at timestamptz;
alter table public.driver_profiles enable row level security;
alter table public.rides enable row level security;
alter table public.carpool_bookings enable row level security;
alter table public.profiles enable row level security;
create schema if not exists nexora_security;
revoke all on schema nexora_security from public,anon;
grant usage on schema nexora_security to authenticated;
create or replace function nexora_security.has_verified_driver_phone(p_country text) returns boolean language sql stable security definer set search_path='' as $$
select exists(select 1 from auth.users a where a.id=auth.uid() and not coalesce(a.is_anonymous,false) and a.phone_confirmed_at is not null and case p_country when 'IN' then regexp_replace(coalesce(a.phone,''),'[^0-9]','','g') ~ '^91[6-9][0-9]{9}$' when 'FR' then regexp_replace(coalesce(a.phone,''),'[^0-9]','','g') ~ '^33[67][0-9]{8}$' else false end);
$$;
revoke all on function nexora_security.has_verified_driver_phone(text) from public,anon;
grant execute on function nexora_security.has_verified_driver_phone(text) to authenticated;
create or replace function nexora_security.has_current_driver_consents(p_country text) returns boolean language sql stable security invoker set search_path='' as $$
select p_country in ('IN','FR') and auth.uid() is not null and not exists (
select 1 from (values ('driver_terms'),('privacy_policy')) required(doc_type)
where not exists (select 1 from public.driver_consents c join public.legal_documents d on d.id=c.document_id
where c.driver_id=auth.uid() and c.country_code=p_country and d.country_code=p_country and d.doc_type=required.doc_type and c.consent_type=required.doc_type and c.document_version=d.version and d.is_active and d.legal_reviewed_at is not null and d.legal_reviewed_at<=now() and d.effective_date<=current_date and d.language=case p_country when 'FR' then 'fr' else 'en' end and (d.title||' '||d.version||' '||left(d.content,600)) !~* '\m(draft|projet)\M'
and d.id=(select latest.id from public.legal_documents latest where latest.country_code=p_country and latest.doc_type=required.doc_type and latest.is_active and latest.effective_date<=current_date order by latest.effective_date desc,latest.created_at desc,latest.id desc limit 1)));
$$;
revoke all on function nexora_security.has_current_driver_consents(text) from public,anon;
grant execute on function nexora_security.has_current_driver_consents(text) to authenticated;
drop policy if exists yana_driver_insert_requirements on public.driver_profiles;
create policy yana_driver_insert_requirements on public.driver_profiles as restrictive for insert to authenticated with check (auth.uid()=user_id and verification_status='pending' and verified_at is null and nexora_security.has_verified_driver_phone(country_code) and nexora_security.has_current_driver_consents(country_code));
drop policy if exists yana_driver_update_requirements on public.driver_profiles;
create policy yana_driver_update_requirements on public.driver_profiles as restrictive for update to authenticated using (auth.uid()=user_id and verification_status in ('pending','rejected')) with check (auth.uid()=user_id and verification_status='pending' and verified_at is null and nexora_security.has_verified_driver_phone(country_code) and nexora_security.has_current_driver_consents(country_code));
drop policy if exists yana_driver_delete_deny on public.driver_profiles;
create policy yana_driver_delete_deny on public.driver_profiles as restrictive for delete to authenticated using(false);
drop policy if exists yana_ride_insert_eligible on public.rides;
create policy yana_ride_insert_eligible on public.rides as restrictive for insert to authenticated with check (driver_id=auth.uid() and nexora_security.has_verified_driver_phone(country_code) and nexora_security.has_current_driver_consents(country_code) and exists (select 1 from public.driver_profiles d where d.user_id=auth.uid() and d.country_code=rides.country_code and d.verification_status in ('approved','verified')));
drop policy if exists yana_booking_insert_server_only on public.carpool_bookings;
create policy yana_booking_insert_server_only on public.carpool_bookings as restrictive for insert to authenticated with check(false);
drop policy if exists yana_booking_update_server_only on public.carpool_bookings;
create policy yana_booking_update_server_only on public.carpool_bookings as restrictive for update to authenticated using(false) with check(false);
drop policy if exists yana_booking_delete_server_only on public.carpool_bookings;
create policy yana_booking_delete_server_only on public.carpool_bookings as restrictive for delete to authenticated using(false);
drop policy if exists yana_profiles_private on public.profiles;
create policy yana_profiles_private on public.profiles as restrictive for select to authenticated using(auth.uid()=id);
