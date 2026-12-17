-- Profile reads require an owner-scoped permissive policy alongside yana_profiles_private.
create policy yana_profiles_owner_read on public.profiles
  as permissive for select to authenticated
  using ((select auth.uid()) = id);
