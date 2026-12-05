-- No client role needs direct execution of public trigger helpers.
-- RPCs retain their explicit authenticated/service_role grants.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;

-- Functions created by future migrations must not inherit PUBLIC execution.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
