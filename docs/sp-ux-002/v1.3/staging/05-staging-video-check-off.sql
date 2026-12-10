-- STAGING ONLY. SP-UX-002 v1.3 founder acceptance step 5 (Dec 10, 2026): the undo of 04-staging-video-check-on.sql, after the hosted run.
-- Paste the whole file into the Supabase SQL editor of the Staging project (kpudeppgokpjhvaqrprn) and press Run.
-- One transaction: it does everything below or nothing. Running it again is harmless.
--
-- What it does (nothing else): turns video_posts off again through public.app_founder_set_switch as the
-- founder, recorded with the reason "SP-UX-002 v1.3 Staging video regression done". The storage cap stays
-- (it only limits uploads). The test post is already deleted by the hosted run.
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
  foreach f in array array['video_posts'] loop
    if ops.feature_on(f) then
      execute 'set local role authenticated';
      perform public.app_founder_set_switch(f, false, 'SP-UX-002 v1.3 Staging video regression done');
      execute 'reset role';
    end if;
  end loop;
end $$;
select set_config('request.jwt.claims', '', true) is not null as founder_session_ended;

select ops.feature_on('video_posts') as video_posts_on;
commit;
