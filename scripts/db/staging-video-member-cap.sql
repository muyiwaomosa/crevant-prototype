-- STAGING ONLY: sets the video each member may keep (ops.media_settings.video_member_cap_bytes, added by 20270130700000,
-- SP-PRODUCT-007 extended video) to 3 GiB, as the founder approved for Staging on Dec 23. Member Production keeps the
-- migration's default (1 GiB, unchanged since 20261213000000) until the founder decides its own allowance; this file
-- refuses to run there (its identity marker, env_identity, exists only in member Production).
--
-- Paste the whole file into the Staging project's SQL editor (Supabase dashboard, project kpudeppgokpjhvaqrprn, SQL
-- Editor) and run it, or: psql "<staging url>" -X -q -v ON_ERROR_STOP=1 -f scripts/db/staging-video-member-cap.sql
-- It refuses, changing nothing, on member Production or where 20270130700000 is not applied. Running it twice is
-- harmless. Records the change in ops.media_admin_events and changes nothing else. To undo, roll back 20270130700000
-- (which removes the setting), or set the value back to 1073741824 the same way.

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $$
declare
  v_cap constant bigint := 3221225472; -- 3 GiB
begin
  if to_regnamespace('env_identity') is not null then
    raise exception 'refused, nothing changed: this is member Production (its identity marker exists). The 3 GB allowance is for Staging only';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null
     or not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130700000')
     or not exists (select 1 from pg_attribute where attrelid = 'ops.media_settings'::regclass and attname = 'video_member_cap_bytes' and not attisdropped) then
    raise exception 'refused, nothing changed: 20270130700000 (SP-PRODUCT-007 extended video) is not applied here';
  end if;
  update ops.media_settings set video_member_cap_bytes = v_cap, updated_at = pg_catalog.now(), updated_by = 'founder:staging-video-member-cap'
  where id;
  insert into ops.media_admin_events (actor, action, detail)
  values ('founder:staging-video-member-cap', 'settings_changed', 'video per member 3 GB (Staging, SP-PRODUCT-007 extended video)');
  raise notice 'APPLIED: each member may keep 3 GB of video on Staging';
end $$;

commit;

select video_member_cap_bytes as video_per_member_bytes from ops.media_settings where id;
