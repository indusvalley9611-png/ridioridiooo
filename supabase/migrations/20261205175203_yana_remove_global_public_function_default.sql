-- PostgreSQL's built-in default is PUBLIC EXECUTE for newly created functions.
-- Remove it globally for functions created by the migration owner.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
