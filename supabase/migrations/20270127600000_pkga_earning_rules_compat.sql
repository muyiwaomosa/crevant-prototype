-- SP-PRODUCT-003 release dependency (Dec 13, 2026): Package A's earning rules read without PTS-2.
--
-- 20270126900000 (Package A) reads the video playback limit from sim.video_attention_policy(), which only PTS-2
-- (20270126800000) creates. PTS-2 stays held from member Production (founder diagnostic review; it changes how live
-- video views qualify, a live economy change outside the SP-PRODUCT-003 release). Without it, app_earning_rules would
-- apply cleanly on member Production and then fail when My Split asked for the rules.
--
-- This redefines public.app_earning_rules exactly as 20270126900000 wrote it (same signature, result, grants and
-- answer), except that the playback limit is read only when sim.video_attention_policy() exists, through a dynamic
-- statement behind that existence check. Where PTS-2 is applied (Staging), the answer is unchanged. Where it is not
-- (member Production), video_max_rate is null and My Split shows no playback speed line (src/app/earningRules.tsx
-- already handles null). Nothing is written; no earning rule, balance, award or ledger is changed.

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
  v_max_rate numeric;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- Through the engine's own readers, never the configuration tables directly (check 072).
  select * into c from sim.loyalty_config_current();
  select * into r from sim.reading_rules_current();
  select * into s from sim.split('content_ad', 10000);
  -- 20270127600000: the video playback limit only where PTS-2 (20270126800000) is applied. Read dynamically, so a
  -- database without it (member Production while PTS-2 is held) never resolves the missing function; the app then
  -- shows no playback speed line.
  if to_regprocedure('sim.video_attention_policy()') is not null then
    execute 'select (sim.video_attention_policy() ->> ''max_rate'')::numeric' into v_max_rate;
  end if;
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
      'video_max_rate', v_max_rate) end,
    'referral', pg_catalog.jsonb_build_object('points', sim.referral_points()),
    'content_ad_split', pg_catalog.jsonb_build_object(
      'creator_pct', s.creator_cents / 100, 'pool_pct', s.pool_cents / 100, 'splitpost_pct', s.splitpost_cents / 100));
end;
$$;
comment on function public.app_earning_rules() is 'Package A (20270126900000, made independent of PTS-2 by 20270127600000): the earning rules in force, read from the rows and functions the engine uses (loyalty configuration, reading rules, video playback limit where PTS-2 is applied, referral points, review hold, content-ad split), so My Split explains exactly what applies. Read-only, members only. No value per point, conversion rate or pilot figure.';
revoke all on function public.app_earning_rules() from public, anon;
grant execute on function public.app_earning_rules() to authenticated;
