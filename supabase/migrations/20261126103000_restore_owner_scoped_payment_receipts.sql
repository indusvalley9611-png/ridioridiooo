-- Payment records are created only by the verified backend/webhook path.
-- The owner-only RLS policy already restricts SELECT to auth.uid() = user_id;
-- restore the table privilege removed by the direct-write hardening migration
-- so legitimate users can read their own receipt history without gaining any
-- INSERT, UPDATE, or DELETE capability.
grant select on table public.payments to authenticated;

revoke insert, update, delete, truncate, references, trigger
  on table public.payments from anon, authenticated;
