-- Staging only: undoes 20270128800000 (SP-PRODUCT-004A: recorded @mentions follow deletion, keeping moderation
-- evidence; suggestions rank only the caller's own Clique first). Never run it against a Production project. Tested
-- locally by scripts/db/rollback-sp004-mention-cleanup-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp004-mention-cleanup.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 MENTION CLEANUP' -f ...
--
-- Drops the four deletion triggers and ops.mentions_follow_deletion, ops.release_mentions, ops.mention_item_deleted and
-- ops.mention_item_held; puts back ops.purge_expired_report_data exactly as 20261124000000 wrote it and
-- public.app_mention_suggestions exactly as 20270127900000 wrote it (same grants); and removes the migration record.
-- Mention rows the migration or its triggers already released stay released (they named deleted content, which
-- Notifications never shows); rows kept as evidence or for hidden items stay as they are. After this, deleting a post or
-- comment leaves its rows, as before. Every member, post, comment, report and ledger is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP004 MENTION CLEANUP' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP004 MENTION CLEANUP';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270128800000')
     or to_regprocedure('ops.mention_item_held(text, uuid)') is null
     or to_regprocedure('ops.mention_item_deleted(text, uuid)') is null
     or to_regprocedure('ops.release_mentions(text, uuid)') is null
     or to_regprocedure('ops.mentions_follow_deletion()') is null
     or to_regprocedure('public.app_mention_suggestions(text, integer)') is null
     or to_regclass('social.mentions') is null
     or (select count(*) from pg_trigger where tgname in ('mentions_follow_deletion', 'mentions_follow_removal') and not tgisinternal
           and tgrelid in ('social.posts'::regclass, 'social.comments'::regclass)) <> 4
     or position('ops.release_mentions(' in pg_get_functiondef('ops.purge_expired_report_data(integer)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270128800000 mention cleanup), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270128800000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('ops.mention_item_held(text, uuid)'::regprocedure, 'ops.mention_item_deleted(text, uuid)'::regprocedure,
                        'ops.release_mentions(text, uuid)'::regprocedure, 'ops.mentions_follow_deletion()'::regprocedure,
                        'ops.purge_expired_report_data(integer)'::regprocedure)
      and p.prosrc ~ '(mention_item_held|mention_item_deleted|release_mentions|mentions_follow_deletion)\(') then
    raise exception 'refused, nothing changed: another function uses an object of 20270128800000';
  end if;
end $$;

lock table social.posts, social.comments, social.mentions, ops.content_reports in share row exclusive mode;

drop trigger mentions_follow_deletion on social.posts;
drop trigger mentions_follow_deletion on social.comments;
drop trigger mentions_follow_removal on social.posts;
drop trigger mentions_follow_removal on social.comments;

-- The retention purge, exactly as 20261124000000 wrote it (it had no comment).
create or replace function ops.purge_expired_report_data(p_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if p_days is null or p_days < 1 then
    raise exception 'purge refused: the retention period must be at least one day';
  end if;
  update ops.content_reports r
  set snapshot = null, details = null, data_purged_at = pg_catalog.now()
  where r.status <> 'open' and not r.legal_hold and r.data_purged_at is null
    and r.resolved_at < pg_catalog.now() - pg_catalog.make_interval(days => p_days);
  get diagnostics n = row_count;
  if n > 0 then
    insert into ops.moderation_actions (actor_label, action, note)
    values ('retention', 'retention_purge', pg_catalog.format('%s resolved report(s) older than %s days: details and snapshot erased', n, p_days));
  end if;
  return n;
end;
$$;
comment on function ops.purge_expired_report_data(integer) is null;

drop function ops.mentions_follow_deletion();
drop function ops.release_mentions(text, uuid);
drop function ops.mention_item_deleted(text, uuid);
drop function ops.mention_item_held(text, uuid);

-- Suggestions, exactly as 20270127900000 wrote them.
create or replace function public.app_mention_suggestions(p_query text default '', p_limit integer default 8)
returns table (user_id uuid, username text, display_name text, connected boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_q text := pg_catalog.ltrim(pg_catalog.lower(pg_catalog.btrim(coalesce(p_query, ''))), '@');
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 8);
begin
  if not ops.feature_on('mentions') or v_q !~ '^[a-z0-9_ ]{0,30}$' then
    return;
  end if;
  return query
  with ranked as (
    select v.id, v.username, v.display_name,
           case when exists (select 1 from social.clique_members c
                             where c.removed_at is null
                               and ((c.fan_id = v_uid and c.creator_id = v.id) or (c.creator_id = v_uid and c.fan_id = v.id))) then 1
                when exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = v.id) then 2
                when exists (select 1 from social.follows f where f.creator_id = v_uid and f.follower_id = v.id) then 3
                else 4 end as rank
    from social.visible_members v
    where v.id <> v_uid
      and (v_q = '' or v.username like v_q || '%' or pg_catalog.lower(v.display_name) like v_q || '%'
           or pg_catalog.lower(v.display_name) like '% ' || v_q || '%')
  )
  select r.id, r.username, r.display_name, r.rank < 4
  from ranked r
  where v_q <> '' or r.rank < 4
  order by r.rank, r.username
  limit v_limit;
end;
$$;
comment on function public.app_mention_suggestions(text, integer) is 'SP-PRODUCT-004 B1 (20270127900000): up to 8 members to offer while writing @, matched on handle or name: the member''s Clique first, then people they follow, then their followers, then other visible members (only once something is typed). Only members the caller can see. Reads only; empty while mentions is off.';
revoke all on function public.app_mention_suggestions(text, integer) from public, anon;
grant execute on function public.app_mention_suggestions(text, integer) to authenticated;

delete from supabase_migrations.schema_migrations where version = '20270128800000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: recorded mentions no longer follow deletion, the retention purge is as 20261124000000 wrote it and suggestions as 20270127900000 wrote them; every member, post, comment, report, mention row still recorded and ledger was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
