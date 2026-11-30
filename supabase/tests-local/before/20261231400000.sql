-- TEST ONLY (throwaway databases): two accounts that exist before
-- 20261231400000, to prove its backfill (supabase/tests-local/440_ux_baseline.sql).
--   ...0ae0440b0001 finished first-time setup (onboarded): backfilled as welcomed
--   ...0ae0440b0002 never finished setup: no milestone
\set ON_ERROR_STOP on
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ae0440b' || n)::uuid, 'uxbf-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002']) n;
reset role;
update public.profiles p set username = v.u, display_name = v.d
from (values ('0001', 'uxbf_onboarded', 'Uxbf Onboarded'), ('0002', 'uxbf_midsetup', 'Uxbf Midsetup')) v(n, u, d)
where p.id = ('00000000-0000-4000-8000-0ae0440b' || v.n)::uuid;
insert into social.profile_details (user_id, onboarded_at) values
  ('00000000-0000-4000-8000-0ae0440b0001', '2026-11-20 10:00:00+00'),
  ('00000000-0000-4000-8000-0ae0440b0002', null);
