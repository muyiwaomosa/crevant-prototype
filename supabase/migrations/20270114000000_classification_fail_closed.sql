-- SP-MVP-EXT-001 round 3, stream A (AI classification evaluation readiness,
-- founder direction Dec 3, section 6 "Fail-closed budget and error controls"):
-- FOUNDATIONS ONLY, held from member Production (supabase/members-held-migrations.txt)
-- with the classification migrations it builds on. No new switch, no new
-- table, no new value: it closes one accounting gap in the gate.
--
-- The gap: intel.settings prices default to 0 (20270105000000). With a paid
-- provider and prices left at 0, every estimate the gate checks and every cost
-- svc_classify_complete records would be 0, so the daily and monthly caps
-- could never stop it. intel.gate (as 20270109000000 left it, unchanged
-- otherwise) now refuses an external provider with the state 'prices_not_set'
-- unless both prices are above zero. The stand-in provider ('stub') costs
-- nothing and is unaffected. The classify-posts worker refuses the same case
-- itself (providers.ts realProviderRefusal, defence in depth), charges the
-- worst-case estimate for an attempt that may have been billed (a timeout, a
-- dropped connection, a server error, an adapter that threw, a reply with no
-- usage), asks the gate for every attempt a call may make, and applies the
-- published US-inference and long-prompt price multipliers
-- (docs/sp-mvp-ext-001/15-D03-PROVIDER-PACKAGE.md section 1 and 8).
--
-- Order of the refusals, all fail closed: off, caps_not_set,
-- real_provider_off, shadow_required, prices_not_set, monthly_cap_reached,
-- daily_cap_reached, no_taxonomy. A cap of zero is a cap reached.
--
-- Tests: tests-local 601 (every refusal through the gate, the claim and the
-- complete rules, spend on every outcome, the dead letter, and shadow mode
-- keeping labels from Discover); checks 079 and 080 (staging-safe).

create or replace function intel.gate(p_estimate_micro_usd bigint default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s intel.settings%rowtype;
  v_today date := (pg_catalog.now() at time zone 'utc')::date;
  v_day bigint;
  v_month bigint;
  v_version text := intel.current_taxonomy_version();
  v_state text := 'ok';
  v_left bigint;
  v_real boolean := ops.feature_on('classification_real_provider');
begin
  select * into s from intel.settings where id;
  v_day := coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l where l.day = v_today), 0);
  v_month := coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l
                       where l.day >= pg_catalog.date_trunc('month', v_today)::date), 0);
  v_left := least(coalesce((s.daily_cap_usd * 1000000)::bigint, 0) - v_day,
                  coalesce((s.monthly_cap_usd * 1000000)::bigint, 0) - v_month);
  if not ops.feature_on('content_classification') then
    v_state := 'off';
  elsif s.daily_cap_usd is null or s.monthly_cap_usd is null then
    v_state := 'caps_not_set';
  elsif s.provider <> 'stub' and not v_real then
    -- Any external (paid) provider: refused unless its own switch is on ...
    v_state := 'real_provider_off';
  elsif s.provider <> 'stub' and not s.shadow_mode then
    -- ... and labels stay in shadow mode ...
    v_state := 'shadow_required';
  elsif s.provider <> 'stub' and not (s.price_input_per_mtok_usd > 0 and s.price_output_per_mtok_usd > 0) then
    -- ... and its prices are set, so estimates and recorded spend are never zero (20270114000000).
    v_state := 'prices_not_set';
  elsif v_month + greatest(coalesce(p_estimate_micro_usd, 0), 0) > (s.monthly_cap_usd * 1000000)::bigint
        or v_month >= (s.monthly_cap_usd * 1000000)::bigint then
    v_state := 'monthly_cap_reached';
  elsif v_day + greatest(coalesce(p_estimate_micro_usd, 0), 0) > (s.daily_cap_usd * 1000000)::bigint
        or v_day >= (s.daily_cap_usd * 1000000)::bigint then
    v_state := 'daily_cap_reached';
  elsif v_version is null then
    v_state := 'no_taxonomy';
  end if;
  return pg_catalog.jsonb_build_object(
    'go', v_state = 'ok',
    'state', v_state,
    'remaining_micro_usd', greatest(v_left, 0),
    'settings', pg_catalog.jsonb_build_object(
      'provider', s.provider, 'model', s.model, 'prompt_version', s.prompt_version,
      'taxonomy_version', v_version,
      'accept_threshold', s.accept_threshold, 'review_threshold', s.review_threshold,
      'calibration', s.calibration, 'shadow_mode', s.shadow_mode,
      'price_input_per_mtok_usd', s.price_input_per_mtok_usd, 'price_output_per_mtok_usd', s.price_output_per_mtok_usd,
      'max_attempts', s.max_attempts, 'batch_size', s.batch_size,
      'real_provider_switch', v_real,
      'caps_set', s.daily_cap_usd is not null and s.monthly_cap_usd is not null,
      'eligibility', s.eligibility,
      'input_slots', s.input_slots,
      'outcomes_switch', ops.feature_on('classification_outcomes')));
end;
$$;
comment on function intel.gate(bigint) is 'Whether a provider call of this estimated cost may be made now. Fail closed: off, caps_not_set, real_provider_off, shadow_required, prices_not_set (an external provider with a zero price, 20270114000000), monthly_cap_reached, daily_cap_reached (a zero cap is reached), no_taxonomy. Server only.';
revoke all on function intel.gate(bigint) from public, anon, authenticated;
