-- Legacy booking RPCs accept caller-supplied identity and amounts. Only the trusted backend may invoke them.
revoke all on function public.book_ride_seats(uuid,uuid,integer,numeric,text,text) from public,anon,authenticated;
grant execute on function public.book_ride_seats(uuid,uuid,integer,numeric,text,text) to service_role;
alter function public.book_ride_seats(uuid,uuid,integer,numeric,text,text) set search_path=public,pg_temp;
revoke all on function public.cancel_booking(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cancel_booking(uuid,uuid) to service_role;
alter function public.cancel_booking(uuid,uuid) set search_path=public,pg_temp;
revoke all on function public.sweep_expired_payment_holds() from public,anon,authenticated;
grant execute on function public.sweep_expired_payment_holds() to service_role;
alter function public.sweep_expired_payment_holds() set search_path=public,pg_temp;