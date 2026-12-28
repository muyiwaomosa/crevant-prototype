-- Staging only: undoes 20270130900000 (SP-PRODUCT-007 Clique strip performance: the stored visual first flag). Never run
-- it against a Production project. Tested locally by scripts/db/rollback-sp007-clique-fast-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp007-clique-fast.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 CLIQUE FAST' -f ...
--
-- Puts back public.app_unseen_creators exactly as 20270130500000 wrote it (its comment and grants are unchanged by
-- 20270130900000), drops the triggers posts_listable, reactions_listable and official_listable, their functions,
-- social.post_listable_rule, the index posts_listable_by_author and the column social.posts.listable, and removes the
-- migration record. Every member, post, take, view, ledger row and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses the column or its rule.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP007 CLIQUE FAST' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP007 CLIQUE FAST';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130900000')
     or to_regprocedure('social.post_listable_rule(uuid)') is null
     or to_regprocedure('social.posts_listable_set()') is null
     or to_regprocedure('social.reactions_listable_set()') is null
     or to_regprocedure('social.official_listable_set()') is null
     or to_regclass('social.posts_listable_by_author') is null
     or not exists (select 1 from pg_attribute a where a.attrelid = 'social.posts'::regclass and a.attname = 'listable' and not a.attisdropped)
     or position('s.listable' in pg_get_functiondef('public.app_unseen_creators()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270130900000 SP-PRODUCT-007 Clique strip performance), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130900000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_unseen_creators()'::regprocedure, 'social.post_listable_rule(uuid)'::regprocedure,
                        'social.posts_listable_set()'::regprocedure, 'social.reactions_listable_set()'::regprocedure,
                        'social.official_listable_set()'::regprocedure)
      and (p.prosrc ~ '\mpost_listable_rule\M' or p.prosrc ~ '\mlistable\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270130900000';
  end if;
end $$;

-- The Clique strip, exactly as 20270130500000 wrote it.
create or replace function public.app_unseen_creators()
returns table (
  id uuid, username text, display_name text, in_my_clique boolean,
  unseen_count integer, latest_unseen_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  select p.id, p.username, p.display_name, (m.fan_id is not null), u.n::integer, u.latest
  from social.follows f
  join social.visible_members p on p.id = f.creator_id
  left join social.clique_members m on m.fan_id = v_uid and m.creator_id = f.creator_id and m.removed_at is null
  cross join lateral (
    -- At most 10 per creator: enough to show 9+, and it bounds the work.
    select count(*) as n, max(x.created_at) as latest
    from (
      select s.created_at
      from social.posts s
      where s.author_id = f.creator_id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.created_at >= f.followed_at
        and not exists (select 1 from social.post_views v where v.viewer_id = v_uid and v.post_id = s.id)
      order by s.created_at desc
      limit 10
    ) x
  ) u
  where f.follower_id = v_uid and u.n > 0
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = f.creator_id)
  order by (m.fan_id is null), u.latest desc, p.id;
end;
$$;

drop trigger official_listable on social.official_account;
drop trigger reactions_listable on social.reactions;
drop trigger posts_listable on social.posts;
drop function social.official_listable_set();
drop function social.reactions_listable_set();
drop function social.posts_listable_set();
drop function social.post_listable_rule(uuid);
drop index social.posts_listable_by_author;
alter table social.posts drop column listable;

delete from supabase_migrations.schema_migrations where version = '20270130900000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_unseen_creators is as 20270130500000 wrote it; the stored flag, its rule, triggers and index are gone; everything recorded is kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
