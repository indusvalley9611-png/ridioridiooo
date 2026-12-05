-- Lock down advisor findings and legal acceptance records.
alter view public.driver_public_profiles set (security_invoker=true);
alter function public.handle_new_user() set search_path=public,pg_temp;
alter function public.trg_enforce_france_ride_cost_cap() set search_path=public,pg_temp;
alter function public.trg_restore_seats_on_cancellation() set search_path=public,pg_temp;
revoke all on function public.handle_new_user() from public,anon,authenticated;
revoke insert,update,delete,truncate on public.legal_documents from public,anon,authenticated;
revoke update,delete,truncate on public.driver_consents from public,anon,authenticated;
revoke insert,update,delete,truncate on public.payments from public,anon,authenticated;
revoke insert,update,delete,truncate on public.carpool_bookings from public,anon,authenticated;
grant select,insert,update on public.payment_webhook_events to service_role;
drop policy if exists "Service role manages payment webhook events" on public.payment_webhook_events;
create policy "Service role manages payment webhook events" on public.payment_webhook_events for all to service_role using(true) with check(true);
revoke all on public.france_driver_stripe_accounts from public,anon,authenticated;
grant select,insert,update,delete on public.france_driver_stripe_accounts to service_role;
drop policy if exists "Service role manages France Stripe accounts" on public.france_driver_stripe_accounts;
create policy "Service role manages France Stripe accounts" on public.france_driver_stripe_accounts for all to service_role using(true) with check(true);