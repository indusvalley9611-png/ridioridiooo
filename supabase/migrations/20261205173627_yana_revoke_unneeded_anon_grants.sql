-- Anonymous visitors only need read-only access to active rides and active legal documents.
-- Remove anonymous writes across the exposed public schema, and remove reads from private user/booking data.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM anon;

REVOKE ALL PRIVILEGES ON TABLE
  public.profiles,
  public.carpool_bookings,
  public.driver_profiles,
  public.driver_consents,
  public.vehicles,
  public.payments,
  public.reviews
FROM anon;

-- Public RPC execution is not required by the guest experience.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- Apply the same least-privilege defaults to future objects created by migrations as postgres.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon;
