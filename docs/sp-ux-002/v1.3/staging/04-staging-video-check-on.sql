-- STAGING ONLY. SP-UX-002 v1.3 founder acceptance step 5 (Dec 10, 2026): the hosted video composer check.
-- Paste the whole file into the Supabase SQL editor of the Staging project (kpudeppgokpjhvaqrprn) and press Run.
-- One transaction: it does everything below or nothing. Running it again is harmless.
--
-- What it does (nothing else):
--   0. Refuses, changing nothing, on member Production (env_identity.marker) or without exactly one founder account.
--   1. Sets the project video storage cap to 50 GB (docs/VIDEO.md, the documented value) only if none is set yet,
--      through public.app_founder_set_video_cap as the founder (recorded).
--   2. Turns video_posts on through public.app_founder_set_switch as the founder, each recorded with the
--      reason "SP-UX-002 v1.3 Staging video regression (Dec 10, 2026)". Left alone if already on.
-- Photos are not touched: their Staging gates (six processing checks, egress thresholds, the Staging founder-only
-- audience, which is not the Production pilot configuration) stay as they are;
-- the Staging photo composer check is run by the founder (README.md, step 6).
-- Spends nothing; no new infrastructure: the post-videos bucket and the post-media function are already on Staging.
-- Undo once the hosted run has finished: 05-staging-video-check-off.sql.
begin;
set local lock_timeout = '10s';

do $$
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused, nothing changed: this is the member Production database; this file is for Staging only';
  end if;
  if (select count(*) from ops.member_access where cohort = 'founder') <> 1 then
    raise exception 'refused, nothing changed: expected exactly one founder account';
  end if;
end $$;

select set_config('request.jwt.claims',
  json_build_object('sub', (select user_id from ops.member_access where cohort = 'founder'), 'role', 'authenticated')::text, true) is not null
  as acting_as_founder;
do $$
declare
  f text;
begin
  if (select video_storage_cap_bytes from ops.media_settings limit 1) is null then
    execute 'set local role authenticated';
    perform public.app_founder_set_video_cap(50);
    execute 'reset role';
  end if;
  foreach f in array array['video_posts'] loop
    if not ops.feature_on(f) then
      execute 'set local role authenticated';
      perform public.app_founder_set_switch(f, true, 'SP-UX-002 v1.3 Staging video regression (Dec 10, 2026)');
      execute 'reset role';
    end if;
  end loop;
end $$;
select set_config('request.jwt.claims', '', true) is not null as founder_session_ended;

select ops.feature_on('video_posts') as video_posts_on,
       (select video_storage_cap_bytes / 1073741824 from ops.media_settings limit 1) as video_cap_gb;
commit;
