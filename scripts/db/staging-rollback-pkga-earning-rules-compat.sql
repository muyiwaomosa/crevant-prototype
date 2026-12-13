-- Staging only: undoes 20270127600000 (SP-PRODUCT-003 release dependency: Package A's earning rules read without
-- PTS-2). Never run it against a Production project. Tested locally by scripts/db/rollback-pkga-earning-rules-compat-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pkga-earning-rules-compat.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING EARNING RULES COMPAT' -f ...
--
-- Puts back public.app_earning_rules exactly as 20270126900000 wrote it (with its comment and grants) and removes the
-- migration record. Nothing was recorded under it, so every member, rule, award, ledger and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or the compatible function is missing, a later migration is recorded, or
-- PTS-2's sim.video_attention_policy() is missing (the restored function would then fail when called).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING EARNING RULES COMPAT' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING EARNING RULES COMPAT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270127600000')
     or to_regprocedure('public.app_earning_rules()') is null
     or position('v_max_rate' in pg_get_functiondef('public.app_earning_rules()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270127600000 earning rules compatibility), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270127600000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if to_regprocedure('sim.video_attention_policy()') is null then
    raise exception 'refused, nothing changed: PTS-2 (sim.video_attention_policy) is not applied here, so the 20270126900000 earning rules would fail';
  end if;
end $$;

-- The earning rules, exactly as 20270126900000 wrote them.
create or replace function public.app_earning_rules()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  c record;
  r record;
  s record;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- Through the engine's own readers, never the configuration tables directly (check 072).
  select * into c from sim.loyalty_config_current();
  select * into r from sim.reading_rules_current();
  select * into s from sim.split('content_ad', 10000);
  return pg_catalog.jsonb_build_object(
    'rewards_paused', coalesce((select x.paused from sim.reward_settings x limit 1), false),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'loyalty', case when c.version is null then null else pg_catalog.jsonb_build_object(
      'version', c.version,
      'time_zone', c.time_zone,
      'base_points', c.base_points,
      'bonus_mechanism', c.bonus_mechanism,
      'bonus_period_days', c.bonus_period_days,
      'periodic_bonus_intro', c.periodic_bonus_intro,
      'periodic_bonus_boosted', c.periodic_bonus_boosted,
      'member_bonus_budget', c.member_bonus_budget,
      'consistency_period_days', c.consistency_period_days,
      'consistency_share', c.consistency_share,
      'consistency_min_latest_posts', c.consistency_min_latest_posts,
      'new_content_window_hours', c.new_content_window_hours,
      'require_post_after_clique_join', c.require_post_after_clique_join,
      'max_earning_creators', c.max_earning_creators,
      'replacement_cooldown_hours', c.replacement_cooldown_hours,
      'review_hold_days', c.review_hold_days) end,
    'reading', case when r.version is null then null else pg_catalog.jsonb_build_object(
      'version', r.version,
      'text_words_per_second', r.text_words_per_second,
      'text_floor_ms', r.text_floor_ms,
      'text_cap_ms', r.text_cap_ms,
      'photo_ms', r.photo_ms,
      'photo_caption_time', r.photo_caption_time,
      'video_required_share', r.video_required_share,
      'video_min_ms', r.video_min_ms,
      'video_cap_ms', r.video_cap_ms,
      'visible_share', r.visible_share,
      'viewport_share', r.viewport_share,
      'video_max_rate', (sim.video_attention_policy() ->> 'max_rate')::numeric) end,
    'referral', pg_catalog.jsonb_build_object('points', sim.referral_points()),
    'content_ad_split', pg_catalog.jsonb_build_object(
      'creator_pct', s.creator_cents / 100, 'pool_pct', s.pool_cents / 100, 'splitpost_pct', s.splitpost_cents / 100));
end;
$$;
comment on function public.app_earning_rules() is 'Package A (20270126900000): the earning rules in force, read from the rows and functions the engine uses (loyalty configuration, reading rules, video playback limit, referral points, review hold, content-ad split), so My Split explains exactly what applies. Read-only, members only. No value per point, conversion rate or pilot figure.';
revoke all on function public.app_earning_rules() from public, anon;
grant execute on function public.app_earning_rules() to authenticated;

delete from supabase_migrations.schema_migrations where version = '20270127600000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the earning rules compatibility is removed (app_earning_rules is as 20270126900000 wrote it); nothing recorded was touched, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
