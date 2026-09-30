-- Admissions Supabase Cron foundation.
-- Enables only the scheduler/networking extensions required for later
-- Vault-backed HTTP worker invocation. Does not schedule jobs, store
-- secrets, call net.http_post, or change Admissions/Academics/Placement data.

-- pg_cron must live in pg_catalog on hosted Supabase.
create extension if not exists pg_cron with schema pg_catalog;

-- pg_net registers objects in the net schema; install into extensions.
create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;
