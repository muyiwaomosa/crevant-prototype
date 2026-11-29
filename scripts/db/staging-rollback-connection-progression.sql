-- Staging only: undoes 20261230000000 (SP-GAM-002/003, the connection
-- economy). Never run it against a Production project (member Production
-- holds this migration back: supabase/members-held-migrations.txt).
-- Tested locally by scripts/db/rollback-connection-progression-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-connection-progression.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CONNECTION PROGRESSION' -f ...
--
-- Puts back sim.award (as 20261214000000 wrote it), sim.outstanding and
-- app_founder_close_month (as 20261205000000 wrote them) and d6-v1 as the
-- rule version in force, and removes everything else the migration added:
-- capture triggers, rules, settings, levels, the economy settings and their
-- record, the unrewarded, hold, flag, video session and share link records,
-- the ledger and qualification columns, the settle-once index, the
-- profile_scores switch, the functions and the migration record. Refuses,
-- changing nothing, while anything was recorded under it (append-only
-- history: fix forward instead), while the profile_scores switch was ever
-- changed, if the record or an expected object is missing, or a later
-- migration exists.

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
     or to_regclass('sim.connection_rules') is null or to_regclass('sim.unrewarded') is null or to_regclass('sim.video_sessions') is null
     or to_regprocedure('public.app_connection_progress()') is null or to_regprocedure('sim.capture_connection()') is null
     or to_regprocedure('ops.set_economy_setting(text, text, boolean, text)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'points_ledger' and column_name = 'economy')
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
        where rule_version = 'gam2-v1' or clique or economy or action in ('like', 'original_post', 'qualified_referral_recognition', 'video_completion'))
     + (select count(*) from sim.unrewarded) + (select count(*) from sim.award_holds) + (select count(*) from sim.integrity_flags)
     + (select count(*) from sim.video_sessions) + (select count(*) from sim.share_links) + (select count(*) from sim.economy_events)
     + (select count(*) from sim.qualifications where basis <> 'goals');
  if n > 0 then
    raise exception 'refused, nothing changed: % rows were recorded under 20261230000000 (append-only history). Fix forward instead.', n;
  end if;
  if ops.feature_on('profile_scores') or exists (select 1 from ops.feature_switch_events where feature = 'profile_scores') then
    raise exception 'refused, nothing changed: the profile_scores switch was changed here, and its recorded history would be lost';
  end if;
end $$;

\echo 'Checks passed. Removing the connection economy and the migration record.'

drop function public.app_founder_connection_overview();
drop function public.app_founder_points_reconciliation();
drop function public.app_founder_release_award(bigint, text);
drop function public.app_founder_hold_award(bigint, text);
drop function public.app_founder_decide_connection_qualification(uuid, boolean, text, text, text);
drop function public.app_founder_integrity_flags(integer);
drop function public.app_founder_integrity_scan();
drop function public.app_my_referral_journey();
drop function public.app_member_connection(uuid);
drop function public.app_latest_award(uuid, text);
drop function public.app_points_schedule();
drop function public.app_connection_progress();
drop function public.app_open_shared(uuid);
drop function public.app_share_link(uuid, text);
drop function public.app_video_session_report(uuid, jsonb, boolean);
drop function public.app_video_session_start(uuid);

drop trigger rewards_share_verification on sim.unrewarded;
drop trigger rewards_share_verification on sim.points_ledger;
drop trigger rewards_connection_qualification on sim.points_ledger;
drop trigger rewards_referral_recognition on sim.points_ledger;
drop trigger rewards_comment_duplicates on social.comments;
drop trigger rewards_posts on social.posts;
drop trigger rewards_likes on social.likes;
drop function sim.share_verification();
drop function sim.connection_qualification_trigger();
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

-- sim.outstanding and the month close as 20261205000000 wrote them.
create or replace function sim.outstanding()
returns table (member_id uuid, points bigint)
language sql
stable
set search_path = ''
as $$
  select l.member_id, sum(l.points)::bigint
  from sim.points_ledger l
  where l.redeemable and l.reverses is null and sim.award_state(l.id) = 'approved'
  group by l.member_id;
$$;
revoke all on function sim.outstanding() from public, anon, authenticated;

create or replace function public.app_founder_close_month(p_month date)
returns table (settlement_id bigint, pool_cents bigint, points bigint, members integer, allocated_cents bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_month date := pg_catalog.date_trunc('month', p_month)::date;
  v_pool bigint;
  v_points bigint;
  v_id bigint;
  v_allocated bigint;
  v_n integer := 0;
begin
  if p_month is null or v_month >= pg_catalog.date_trunc('month', pg_catalog.now())::date then
    raise exception 'month_not_over' using errcode = 'P0001';
  end if;
  if exists (select 1 from sim.settlements s where s.month = v_month) then
    raise exception 'already_closed' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:sim_close', 0));
  v_pool := sim.open_pool_cents();
  select coalesce(sum(o.points), 0) into v_points from sim.outstanding() o;
  insert into sim.settlements (month, pool_cents, points, closed_by) values (v_month, v_pool, v_points, 'founder:' || v_uid) returning id into v_id;
  if v_points > 0 and v_pool > 0 then
    -- Whole cents, rounding down; the remainder goes to the largest holder so the lines reconcile exactly.
    insert into sim.settlement_lines (settlement_id, member_id, points, value_cents)
    select v_id, x.member_id, x.points,
           x.cents + case when x.rn = 1 then v_pool - sum(x.cents) over () else 0 end
    from (
      select o.member_id, o.points, (v_pool * o.points / v_points) as cents,
             pg_catalog.row_number() over (order by o.points desc, o.member_id) as rn
      from sim.outstanding() o
    ) x;
    get diagnostics v_n = row_count;
    -- Settle the approved points: one settlement row per award.
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, reverses, settlement_id)
    select l.member_id, l.action, -l.points, true, 'settled', l.rule_version, 'settle:' || l.id, l.creator_id, l.id, v_id
    from sim.points_ledger l
    where l.redeemable and l.reverses is null and sim.award_state(l.id) = 'approved';
  end if;
  select coalesce(sum(sl.value_cents), 0) into v_allocated from sim.settlement_lines sl where sl.settlement_id = v_id;
  if v_points > 0 and v_pool > 0 and v_allocated <> v_pool then
    raise exception 'does_not_reconcile' using errcode = 'P0001';
  end if;
  return query select v_id, v_pool, v_points, v_n, v_allocated;
end;
$$;
revoke all on function public.app_founder_close_month(date) from public, anon;
grant execute on function public.app_founder_close_month(date) to authenticated;

drop function sim.integrity_scan();
drop function sim.connection_level(bigint);
drop function sim.connection_qualification(uuid);
drop function sim.check_connection_qualification(uuid);
drop function sim.member_accounting(uuid);
drop function sim.qualifying_score(uuid);
drop function sim.connection_score(uuid);
drop function sim.in_pool(bigint);
drop function sim.award_held(bigint);
drop function sim.merge_intervals(jsonb);
drop function sim.normalized_text(text);
drop function sim.connection_settings();
drop function sim.day_start(text);
drop function ops.set_economy_setting(text, text, boolean, text);

drop table sim.share_opens;
drop table sim.share_links;
drop table sim.video_sessions;
drop table sim.integrity_flags;
drop table sim.award_hold_releases;
drop table sim.award_holds;
drop table sim.unrewarded;
drop table sim.economy_events;

delete from ops.feature_switches where feature = 'profile_scores';
alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression'));

update sim.reward_settings set rule_version = 'd6-v1', updated_at = pg_catalog.now(), updated_by = 'rollback:20261230000000' where id;
alter table sim.reward_settings drop column unified_economy, drop column original_posts_in_pool;
alter table sim.qualifications drop column basis;
drop index sim.points_ledger_settled_once;
alter table sim.points_ledger drop column clique, drop column economy;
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
  \echo 'Applied: the connection economy was removed; sim.award, sim.outstanding, the month close and d6-v1 are as before; every earlier ledger row was kept; the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
