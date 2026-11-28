-- Protect server-managed driver trust metadata from direct client writes.
-- Requires verified-driver authorization migration first.
-- Candidate migration: apply only after reviewed backup/restore and staging validation.
begin;

create or replace function nexora_security.guard_driver_review_metadata()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Direct Data API clients must not forge ratings, trip totals or approval dates.
  -- Privileged service-role/admin review workflows retain their existing access.
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.rating is distinct from 5.00::numeric
         or new.trips_completed is distinct from 0
         or new.verified_at is not null then
        raise exception using errcode = '42501',
          message = 'Driver review metadata is server-managed.';
      end if;
    elsif new.rating is distinct from old.rating
       or new.trips_completed is distinct from old.trips_completed
       or new.verified_at is distinct from old.verified_at then
      raise exception using errcode = '42501',
        message = 'Driver review metadata is server-managed.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function nexora_security.guard_driver_review_metadata() from public, anon, authenticated;
drop trigger if exists trg_guard_driver_review_metadata on public.driver_profiles;
create trigger trg_guard_driver_review_metadata
  before insert or update on public.driver_profiles
  for each row execute function nexora_security.guard_driver_review_metadata();

commit;
