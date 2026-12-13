-- Staging-safe, read-only: PTS-2 video attention time and session-scoped playback anomalies (20270126800000).
--   * sim.video_sessions has attention_ms and anomaly;
--   * sim.video_attention_policy: 2x, 2 s, 3 sessions in 7 days; server only;
--   * app_video_session_report checks attention (not timeline) against real time, accepts a rate with each part,
--     writes artificial_playback only on repeated anomalies, identifies the member and is callable by members;
--   * sim.loyalty_integrity reads the member's anomalous sessions as playback_anomaly, never as a strong kind;
--   * loyalty-eb2-b exists and is loyalty-eb2-a plus the playback family (whether it is approved or in force is the
--     founder's decision: not checked).
-- Catalog and configuration reads only. Skipped until 20270126800000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('sim.video_attention_policy()') is not null as pts2_applied \gset
\if :pts2_applied

do $$
declare
  bad text[] := '{}';
  r text;
  src text;
  p jsonb := sim.video_attention_policy();
  a sim.loyalty_configs;
  b sim.loyalty_configs;
begin
  if (select count(*) from information_schema.columns
      where table_schema = 'sim' and table_name = 'video_sessions' and column_name in ('attention_ms', 'anomaly')) <> 2 then
    bad := bad || 'sim.video_sessions lacks attention_ms or anomaly'::text;
  end if;
  if (p ->> 'max_rate')::numeric <> 2 or (p ->> 'tolerance_ms')::int <> 2000
     or (p ->> 'review_sessions')::int <> 3 or (p ->> 'review_window_days')::int <> 7 then
    bad := bad || format('sim.video_attention_policy is not 2x, 2 s, 3 in 7 days: %s', p);
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'sim.video_attention_policy()', 'execute') then
      bad := bad || format('sim.video_attention_policy is callable by %s', r);
    end if;
  end loop;
  if not has_function_privilege('authenticated', 'public.app_video_session_report(uuid, jsonb, boolean)', 'execute') then
    bad := bad || 'members cannot report video playback'::text;
  end if;
  src := pg_get_functiondef('public.app_video_session_report(uuid, jsonb, boolean)'::regprocedure);
  if position('v_s.attention_ms + v_attention > v_elapsed' in src) = 0
     or position('jsonb_array_length(e) not in (2, 3)' in src) = 0
     or position('x.r <= v_max_rate' in src) = 0
     or position('v_recent >= (v_pol ->> ''review_sessions'')::int' in src) = 0
     or position('legacy_content_stopped' in src) = 0 or position('social.current_member()' in src) = 0
     or position('security definer' in lower(src)) = 0 or position('search_path TO ''''' in src) = 0 then
    bad := bad || 'app_video_session_report is not the PTS-2 rule'::text;
  end if;
  src := pg_get_functiondef('sim.loyalty_integrity(sim.loyalty_configs, uuid, uuid, uuid, uuid, timestamp with time zone)'::regprocedure);
  if position('''playback_anomaly'' from sim.video_sessions' in src) = 0
     or position('e.kind <> ''playback_anomaly''' in src) = 0 then
    bad := bad || 'sim.loyalty_integrity does not read session anomalies as non-strong evidence'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'sim.loyalty_integrity(sim.loyalty_configs, uuid, uuid, uuid, uuid, timestamp with time zone)', 'execute') then
      bad := bad || format('sim.loyalty_integrity is callable by %s', r);
    end if;
  end loop;
  select * into a from sim.loyalty_configs where version = 'loyalty-eb2-a';
  select * into b from sim.loyalty_configs where version = 'loyalty-eb2-b';
  if b.version is null or b.integrity_signal_families ->> 'playback_anomaly' <> 'playback'
     or (b.integrity_signal_families - 'playback_anomaly') <> a.integrity_signal_families
     or b.integrity_strong_kinds <> a.integrity_strong_kinds or b.integrity_min_families <> a.integrity_min_families
     or b.hold_flag_lookback_days <> a.hold_flag_lookback_days or b.review_hold_days <> a.review_hold_days then
    bad := bad || 'loyalty-eb2-b is not loyalty-eb2-a plus the playback family'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: PTS-2 video attention: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: PTS-2 video attention: attention against real time, speeds up to 2x, session-scoped anomalies with the member flag only after 3 in 7 days, anomalies never strong evidence, loyalty-eb2-b is eb2-a plus the playback family';
end $$;

\else
\echo 'SKIP: 102_pts2_video_attention.sql (20270126800000 not applied)'
\endif
