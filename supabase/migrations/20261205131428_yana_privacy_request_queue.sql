-- Create missing production privacy queue; align and restrict staging's existing queue.
create table if not exists public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_type varchar not null check (request_type in ('data_export','data_deletion')),
  status varchar default 'pending' check (status in ('pending','processing','completed','rejected')),
  notes text,
  created_at timestamptz default now(),
  completed_at timestamptz
);
alter table public.privacy_requests alter column status set not null;
alter table public.privacy_requests alter column created_at set not null;
alter table public.privacy_requests add constraint yana_privacy_request_notes_limit check (notes is null or char_length(notes) <= 500);
alter table public.privacy_requests enable row level security;
drop policy if exists "Users can view own privacy requests" on public.privacy_requests;
drop policy if exists "Users can create privacy requests" on public.privacy_requests;
revoke all on public.privacy_requests from public, anon, authenticated;
grant select on public.privacy_requests to authenticated;
grant insert (user_id, request_type, status, notes) on public.privacy_requests to authenticated;
grant select, insert, update, delete on public.privacy_requests to service_role;
create policy yana_privacy_owner_read on public.privacy_requests for select to authenticated
using ((select auth.uid()) = user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false') = 'false');
create policy yana_privacy_owner_submit on public.privacy_requests for insert to authenticated
with check ((select auth.uid()) = user_id and coalesce((select auth.jwt()->>'is_anonymous'),'false') = 'false' and status = 'pending' and completed_at is null);
create index if not exists yana_privacy_user_created_idx on public.privacy_requests(user_id, created_at desc);
create index if not exists yana_privacy_pending_idx on public.privacy_requests(created_at) where status = 'pending';
