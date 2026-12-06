-- Staging only: undoes 20270121000000 (SP-ACT-001 R2.2 to R2.4, Splitpost-
-- managed sample creators). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-sample-creators-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sample-creators.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SAMPLE CREATORS' -f scripts/db/staging-rollback-sample-creators.sql
--
-- Restores social.listed_members and social.visible_members exactly as
-- 20261225000000 wrote them; removes the sample actor guard triggers (22
-- tables) and the two ledger guards, public.app_sample_creators, the ops and
-- social helpers, the registry, record, queue, switch, log and status view;
-- removes the migration record. Every member, post, follow, Clique, point and
-- switch is kept.
--
-- Refuses, changing nothing, if the record or its objects are missing, a
-- later migration is recorded, anything was recorded under it (a sample
-- account, a recorded action, a queued post, a publishing attempt, the switch
-- changed), a pg_cron job still calls the worker, or another function uses
-- its objects. A sample account's posts are real posts: once one exists,
-- removing the registry would turn it into an unlabelled account, so the
-- rollback refuses instead.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  v_cron boolean := false;
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SAMPLE CREATORS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SAMPLE CREATORS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270121000000')
     or to_regclass('ops.managed_accounts') is null or to_regclass('ops.sample_post_queue') is null
     or to_regclass('ops.sample_actions') is null or to_regclass('ops.sample_publish_log') is null
     or to_regclass('ops.sample_publishing') is null or to_regclass('ops.sample_queue_status') is null
     or to_regprocedure('public.app_sample_creators()') is null or to_regprocedure('ops.is_sample(uuid)') is null
     or to_regprocedure('ops.publish_due_sample_posts(integer)') is null then
    raise exception 'refused: expected objects are missing (20270121000000 sample creators), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270121000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.managed_accounts) or exists (select 1 from ops.sample_actions)
     or exists (select 1 from ops.sample_post_queue) or exists (select 1 from ops.sample_publish_log) then
    raise exception 'refused, nothing changed: sample accounts, recorded actions, queued posts or publishing attempts exist';
  end if;
  if exists (select 1 from ops.sample_publishing s where not s.paused or s.updated_by <> 'migration') then
    raise exception 'refused, nothing changed: the sample publishing switch was changed';
  end if;
  if to_regclass('cron.job') is not null then
    execute 'select exists (select 1 from cron.job j where j.command ~ ''publish_due_sample_posts'')' into v_cron;
  end if;
  if v_cron then
    raise exception 'refused, nothing changed: a pg_cron job still calls ops.publish_due_sample_posts (remove it with scripts/db/schedule-sample-publishing.sql)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and not (n.nspname = 'ops' and p.proname in ('is_sample', 'sample_check_actor', 'sample_topic_valid', 'sample_purpose_valid', 'sample_actor_guard',
                                                   'provision_sample_creator', 'retire_sample_creator', 'sample_publish_one', 'publish_due_sample_posts',
                                                   'sample_queue_add', 'sample_queue_pause', 'sample_queue_resume', 'sample_creator_pause',
                                                   'sample_post_cancel', 'sample_post_replace', 'sample_post_requeue', 'sample_daily_shortfall'))
      and not (n.nspname = 'sim' and p.proname = 'sample_award_guard')
      and not (n.nspname = 'social' and p.proname = 'sample_creator_details')
      and not (n.nspname = 'public' and p.proname = 'app_sample_creators')
      and p.prosrc ~ '\m(is_sample|managed_accounts|sample_post_queue|sample_publishing|sample_publish_log|sample_actions|sample_queue_status|app_sample_creators|sample_creator_details|publish_due_sample_posts|sample_publish_one|sample_queue_add|sample_actor_guard|sample_award_guard)\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270121000000';
  end if;
end $$;

-- The guards.
do $$
declare
  t text;
begin
  foreach t in array array['social.follows', 'social.follow_events', 'social.clique_members', 'intent.support_intents', 'social.post_views',
                           'social.post_opens', 'sim.reading_sessions', 'sim.reading_qualifications', 'sim.video_sessions', 'social.likes',
                           'social.comments', 'social.reposts', 'social.saves', 'social.shares', 'ops.registration_links', 'ops.registrations',
                           'ops.creator_links', 'ops.invitations', 'sim.share_links', 'sim.share_opens', 'ops.member_access', 'social.official_account'] loop
    execute format('drop trigger aa_sample_actor_guard on %s', t);
  end loop;
end $$;
drop trigger points_ledger_not_sample on sim.points_ledger;
drop trigger loyalty_ledger_not_sample on sim.loyalty_ledger;

-- The member views exactly as 20261225000000 wrote them.
create or replace view social.listed_members as
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.member_access a on a.user_id = p.id
  where p.username is not null and p.display_name is not null
    and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now())
  union all
  select p.id, p.username, p.display_name
  from public.profiles p
  join social.official_account o on o.user_id = p.id
  where p.username is not null and p.display_name is not null;
comment on view social.listed_members is 'Members with a complete profile and active, unexpired pilot membership, and the official Splitpost account, before blocks and suspensions. Only for reporting and moderation.';

create or replace view social.visible_members as
  select p.id, p.username, p.display_name
  from public.profiles p
  join ops.member_access a on a.user_id = p.id
  where p.username is not null and p.display_name is not null
    and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now())
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
                       or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
    and (p.id = auth.uid()
         or not exists (select 1 from ops.enforcements e
                        where e.member_id = p.id and e.level = 'suspension'
                          and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                          and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id)))
  union all
  -- The official account: the same block and suspension rules, no membership.
  select p.id, p.username, p.display_name
  from public.profiles p
  join social.official_account o on o.user_id = p.id
  where p.username is not null and p.display_name is not null
    and not exists (select 1 from social.blocks b
                    where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
                       or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
    and not exists (select 1 from ops.enforcements e
                    where e.member_id = p.id and e.level = 'suspension'
                      and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                      and not exists (select 1 from ops.enforcement_lifts x where x.enforcement_id = e.id));
comment on view social.visible_members is 'Members others may see or interact with: a complete profile, active pilot membership (or the official Splitpost account), no block either way with the signed-in member, and not suspended.';

-- Its functions, then its view and tables.
drop function public.app_sample_creators();
drop function ops.sample_daily_shortfall(date);
drop view ops.sample_queue_status;
drop function ops.sample_post_requeue(text, bigint, text);
drop function ops.sample_post_replace(text, bigint, text, text);
drop function ops.sample_post_cancel(text, bigint, text);
drop function ops.sample_creator_pause(text, uuid, boolean, text);
drop function ops.sample_queue_resume(text, text);
drop function ops.sample_queue_pause(text, text);
drop function ops.sample_queue_add(text, text, text, jsonb, text);
drop function ops.publish_due_sample_posts(integer);
drop function ops.sample_publish_one(ops.sample_post_queue);
drop function ops.retire_sample_creator(text, uuid, text);
drop function ops.provision_sample_creator(text, uuid, text, text, text, text, text);
drop function social.sample_creator_details(uuid, text);
drop function sim.sample_award_guard();
drop function ops.sample_actor_guard();
drop function ops.sample_purpose_valid(text);
drop function ops.sample_topic_valid(text);
drop function ops.sample_check_actor(text, text);
drop table ops.sample_publish_log;
drop table ops.sample_post_queue;
drop table ops.sample_publishing;
drop table ops.sample_actions;
drop function ops.is_sample(uuid);
drop table ops.managed_accounts;

delete from supabase_migrations.schema_migrations where version = '20270121000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply_it \gset
\if :apply_it
  commit;
  \echo 'Applied: 20270121000000 (sample creators) removed; the member views are as 20261225000000 wrote them.'
\else
  rollback;
  \echo 'Check only: the rollback succeeded inside the transaction and was rolled back. Nothing changed.'
\endif
