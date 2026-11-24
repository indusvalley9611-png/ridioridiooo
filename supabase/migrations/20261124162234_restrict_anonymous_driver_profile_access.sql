REVOKE ALL PRIVILEGES ON TABLE public.driver_public_profiles FROM anon, PUBLIC;
GRANT SELECT ON TABLE public.driver_public_profiles TO authenticated;
