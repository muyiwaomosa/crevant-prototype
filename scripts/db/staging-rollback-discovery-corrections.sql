-- Staging only: undoes 20261231000000 (Discover corrections, SP-GAM-002
-- section 10). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-discovery-corrections-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discovery-corrections.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING DISCOVERY CORRECTIONS' -f ...
--
-- Restores public.app_discover_people exactly as 20261124000000 wrote it
-- (people search by username and display name only), with its comment from
-- 20261123000000, and removes the migration record. The migration created
-- nothing and stored nothing, so nothing else changes: every member, profile,
-- topic and post is kept. Refuses, changing nothing, if the record is missing,
-- the function is not the one 20261231000000 wrote, or a later migration
-- exists.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING DISCOVERY CORRECTIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING DISCOVERY CORRECTIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231000000')
     or to_regprocedure('public.app_discover_people(text, text, integer)') is null
     or position('social.creator_topics' in (select prosrc from pg_proc where oid = to_regprocedure('public.app_discover_people(text, text, integer)'))) = 0 then
    raise exception 'refused: expected objects are missing (20261231000000 discovery corrections), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- People search exactly as 20261124000000 wrote it.
create or replace function public.app_discover_people(p_query text default null, p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, username text, display_name text, identity text, bio text, follow_reason text,
  topics text[], shared_topics integer, post_count bigint, follower_count bigint,
  followed_by_me boolean, in_my_clique boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_q text := nullif(lower(pg_catalog.btrim(coalesce(p_query, ''))), '');
  v_topic text := nullif(lower(pg_catalog.btrim(coalesce(p_topic, ''))), '');
begin
  return query
  select p.id, p.username, p.display_name,
         case when d.hidden_at is null then d.identity end,
         case when d.hidden_at is null then d.bio end,
         case when d.hidden_at is null then d.follow_reason end,
         case when d.hidden_at is null then
           coalesce((select array_agg(m.topic order by t.sort_order)
                     from social.member_topics m join social.topics t on t.slug = m.topic
                     where m.user_id = p.id and t.active), '{}')
         else '{}'::text[] end,
         case when d.hidden_at is null then
           (select count(*)::integer from social.member_topics m
            join social.member_topics mine on mine.topic = m.topic and mine.user_id = v_uid
            join social.topics t on t.slug = m.topic and t.active
            where m.user_id = p.id)
         else 0 end as shared,
         (select count(*) from social.posts s where s.author_id = p.id and s.deleted_at is null),
         (select count(*) from social.follows f where f.creator_id = p.id),
         exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = p.id),
         exists (select 1 from social.clique_members c where c.fan_id = v_uid and c.creator_id = p.id and c.removed_at is null)
  from social.visible_members p
  left join social.profile_details d on d.user_id = p.id
  where p.id <> v_uid
    and (v_q is null
         or pg_catalog.strpos(p.username, v_q) > 0
         or pg_catalog.strpos(lower(p.display_name), v_q) > 0)
    and (v_topic is null or (d.hidden_at is null and exists (
         select 1 from social.member_topics m join social.topics t on t.slug = m.topic and t.active
         where m.user_id = p.id and m.topic = v_topic)))
  order by shared desc,
           (select max(s.created_at) from social.posts s where s.author_id = p.id and s.deleted_at is null) desc nulls last,
           p.username
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

comment on function public.app_discover_people(text, text, integer) is 'Other visible members, by name and topic, shared interests first.';

delete from supabase_migrations.schema_migrations where version = '20261231000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: people search is as 20261124000000 wrote it (username and display name only), every member, profile and post was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
