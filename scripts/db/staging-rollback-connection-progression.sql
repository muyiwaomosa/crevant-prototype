-- Staging only: undoes 20261230000000 (SP-GAM-002 connection and rewards
-- progression). Never run it against a Production project (member Production
-- holds this migration back: supabase/members-held-migrations.txt).
-- Tested locally by scripts/db/rollback-connection-progression-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-connection-progression.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CONNECTION PROGRESSION' -f ...
--
-- Puts back sim.award exactly as 20261214000000 wrote it and d6-v1 as the
-- rule version in force, and removes the like, post and referral recognition
-- capture, the gam2-v1 rules, the connection settings and levels, the Clique
-- column of the ledger, the profile_scores switch, the six functions and the
-- migration record. Refuses, changing nothing, while any ledger row was
-- written under gam2-v1 (append-only history; fix forward instead), while the
-- profile_scores switch is on or was ever changed, if the record or an
-- expected object is missing, or a later migration exists.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CONNECTION PROGRESSION' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CONNECTION PROGRESSION';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261230000000')
     or to_regclass('sim.connection_rules') is null or to_regclass('sim.connection_levels') is null
     or to_regprocedure('public.app_connection_progress()') is null or to_regprocedure('sim.capture_connection()') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'points_ledger' and column_name = 'clique')
     or not exists (select 1 from ops.feature_switches where feature = 'profile_scores') then
    raise exception 'refused: expected objects are missing (20261230000000 connection progression), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261230000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

lock table sim.points_ledger in share row exclusive mode;

do $$
declare
  n bigint;
begin
  n := (select count(*) from sim.points_ledger
        where rule_version = 'gam2-v1' or clique or action in ('like', 'original_post', 'qualified_referral_recognition'));
  if n > 0 then
    raise exception 'refused, nothing changed: % ledger rows were written under gam2-v1 (append-only history). Fix forward instead.', n;
  end if;
  if ops.feature_on('profile_scores') or exists (select 1 from ops.feature_switch_events where feature = 'profile_scores') then
    raise exception 'refused, nothing changed: the profile_scores switch was changed here, and its recorded history would be lost';
  end if;
end $$;

\echo 'Checks passed. Removing the connection progression and the migration record.'

drop function public.app_founder_connection_overview();
drop function public.app_my_referral_journey();
drop function public.app_member_connection(uuid);
drop function public.app_latest_award(uuid, text);
drop function public.app_points_schedule();
drop function public.app_connection_progress();

drop trigger rewards_referral_recognition on sim.points_ledger;
drop trigger rewards_posts on social.posts;
drop trigger rewards_likes on social.likes;
drop function sim.referral_recognition();
drop function sim.capture_connection();

-- sim.award as 20261214000000 wrote it (L4).
create or replace function sim.award(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.reward_settings%rowtype;
  v_rule sim.point_rules%rowtype;
  v_today integer;
  v_month integer;
begin
  select * into v_set from sim.reward_settings where id;
  if v_set.paused or p_member is null then
    return;
  end if;
  select * into v_rule from sim.point_rules r where r.version = v_set.rule_version and r.action = p_action;
  if not found or v_rule.points = 0 then
    return;
  end if;
  -- Never for your own content or yourself.
  if p_creator is not null and p_creator = p_member then
    return;
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = p_key) then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:' || p_member::text, 0));
  if v_rule.daily_cap is not null then
    select count(*) into v_today from sim.points_ledger l
    where l.member_id = p_member and l.action = p_action and l.reverses is null
      and l.created_at > pg_catalog.date_trunc('day', pg_catalog.now())
      -- A restoration corrects an earlier entry; it is not a new contribution (20261209000000).
      and l.source_key not like 'restored:%';
    if v_today >= v_rule.daily_cap then
      return;
    end if;
  end if;
  if v_rule.redeemable then
    -- One redeemable award at a time across members, so the monthly budget can't be overshot.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:redeemable', 0));
    select coalesce(sum(l.points), 0) into v_month from sim.points_ledger l
    where l.redeemable and l.reverses is null and l.created_at > pg_catalog.date_trunc('month', pg_catalog.now());
    if v_month + v_rule.points > v_set.monthly_redeemable_cap then
      return;
    end if;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id)
  values (p_member, p_action, v_rule.points, v_rule.redeemable,
          case when v_rule.redeemable then 'pending_review' else 'recognized' end,
          v_set.rule_version, p_key, p_creator, p_post)
  on conflict (source_key) do nothing;
end;
$$;
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;

drop function sim.connection_level(bigint);
drop function sim.connection_score(uuid);
drop function sim.connection_settings();
drop function sim.day_start(text);

delete from ops.feature_switches where feature = 'profile_scores';
alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression'));

update sim.reward_settings set rule_version = 'd6-v1', updated_at = pg_catalog.now(), updated_by = 'rollback:20261230000000' where id;
alter table sim.points_ledger drop column clique;
delete from sim.point_rules where version = 'gam2-v1';
alter table sim.point_rules drop column clique_points, drop column label, drop column display_order;
alter table sim.point_rules drop constraint point_rules_action_check;
alter table sim.point_rules add constraint point_rules_action_check
  check (action in ('meaningful_comment', 'save', 'repost', 'external_share', 'qualified_referral', 'own_audience_referral',
                    'follow', 'clique', 'like', 'ad_view'));
drop table sim.connection_levels;
drop table sim.connection_rules;

delete from supabase_migrations.schema_migrations where version = '20261230000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the connection progression was removed, sim.award and d6-v1 are as before, every earlier ledger row was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
