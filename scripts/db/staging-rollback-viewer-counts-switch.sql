-- Staging only: undoes 20261231600000 (SP-UX-001 migration M3, the
-- post_viewer_counts privacy switch). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-viewer-counts-switch-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-viewer-counts-switch.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING VIEWER COUNTS SWITCH' -f ...
--
-- Restores public.app_post_viewer_counts exactly as 20261231500000 wrote it
-- (with its comment and privileges), removes the post_viewer_counts switch,
-- restores the switch list as 20261231500000 left it, and removes the
-- migration record. The migration stored nothing else, so every member,
-- post, view and switch history entry is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, or the post_viewer_counts switch is on or was
-- ever changed (its history is kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING VIEWER COUNTS SWITCH' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING VIEWER COUNTS SWITCH';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231600000')
     or to_regclass('ops.feature_switches') is null
     or not exists (select 1 from ops.feature_switches where feature = 'post_viewer_counts')
     or to_regprocedure('public.app_post_viewer_counts(uuid[])') is null
     or to_regprocedure('social.post_viewer_counts(uuid[])') is null
     or position('ops.feature_on(''post_viewer_counts'')' in (select prosrc from pg_proc where oid = to_regprocedure('public.app_post_viewer_counts(uuid[])'))) = 0 then
    raise exception 'refused: expected objects are missing (20261231600000 viewer counts switch), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231600000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'post_viewer_counts'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'post_viewer_counts') then
    raise exception 'refused, nothing changed: the post_viewer_counts switch was changed (its history is kept)';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

-- Viewer counts exactly as 20261231500000 wrote them.
create or replace function public.app_post_viewer_counts(p_posts uuid[])
returns table (post_id uuid, viewers bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_visible uuid[];
begin
  if pg_catalog.cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  -- What the caller may see: the rules of app_post (visible_members reads the caller's blocks).
  select coalesce(pg_catalog.array_agg(s.id), '{}') into v_visible
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.id = any (p_posts) and s.deleted_at is null and v_uid is not null;
  return query
  select c.post_id, c.viewers
  from social.post_viewer_counts(v_visible) c
  where c.viewers >= 5;
end;
$$;
comment on function public.app_post_viewer_counts(uuid[]) is 'Unique viewers of up to 100 posts the signed-in member may see (live, by a visible member: no block either way, not suspended, not hidden), only at 5 viewers or more; nothing for any other post. Viewers, not views. Never a member id (UX-23, decision F3, 20261231500000).';
revoke all on function public.app_post_viewer_counts(uuid[]) from public, anon;
grant execute on function public.app_post_viewer_counts(uuid[]) to authenticated;

-- The switch and the switch list as 20261231500000 left them.
delete from ops.feature_switches where feature = 'post_viewer_counts';
alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores', 'profile_covers'));

delete from supabase_migrations.schema_migrations where version = '20261231600000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the viewer counts switch is removed and app_post_viewer_counts is 20261231500000''s again; every other record was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
