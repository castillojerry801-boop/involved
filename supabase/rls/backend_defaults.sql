BEGIN;
SET LOCAL lock_timeout = '5s';

-- Limit new postgres-owned tables in public to backend access by default.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

-- Keep the existing signup trigger and its owner. Its only table reference
-- is explicitly qualified as public.profiles.
ALTER FUNCTION public.handle_new_user() SET search_path = '';
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO supabase_auth_admin;
COMMIT;
