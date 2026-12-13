-- PTS-2 (Dec 11, 2026): video attention time, independent of playback speed, and session-scoped playback anomalies.
--
-- Founder principles (Dec 11, 2026): legitimate engagement earns at once; routine rewards are automated; suspicious
-- activity is reviewed by exception; a single playback anomaly never penalizes unrelated legitimate engagement.
--
-- Two confirmed false positives in public.app_video_session_report (20270116000000) flagged honest members:
--   * Playback speed. The rule refused more of the video's timeline than real time had passed (2 s tolerance). The
--     player's standard controls offer 1.25x to 2x, so watching at 1.5x reported 1.5 s of video per real second and
--     closed the session as artificial.
--   * Session start. The app counted playback from Play, before app_video_session_start had answered, while the
--     server measures real time from the session's own start. A start slower than about 2 s did the same. The app
--     now counts only once the session is open (src/app/videoSession.ts); this migration needs no change for it.
-- And each such session wrote a member-level artificial_playback flag: a strong kind that held every Clique award of
-- the member for the 14-day lookback, and (as any integrity flag) removed their reposts from the Discover lift for
-- 30 days.
--
-- This migration:
--   1. sim.video_sessions gains attention_ms (the real time the reported playback took: each part of the video's
--      timeline divided by the speed it played at) and anomaly (why the session was closed as artificial, for the
--      founder). Existing rows: 0 and null.
--   2. sim.video_attention_policy(): the rule's constants, changed only by a migration: the highest eligible speed
--      (2x, the top of the standard browser controls), the tolerance (2 s, unchanged), and the escalation: 3
--      anomalous sessions within 7 days.
--   3. public.app_video_session_report: an interval may carry its speed, [start_ms, end_ms, rate]. Its attention
--      time is (end - start) / rate. An interval faster than the eligible speed is not counted (neither coverage
--      nor attention) and is never a finding: it is legitimate viewing that simply does not earn. An interval
--      without a rate (an app from before this release) is taken at the eligible speed, so an older app open in a
--      tab is not flagged either. The check is now attention, not timeline: the session's attention time can't
--      exceed the real time since the session started, plus the tolerance. Coverage (the parts of the video seen)
--      still decides qualification, so a video watched at 1.5x qualifies exactly as at 1x.
--      A session over that bound is closed as artificial and earns nothing (unchanged), with its anomaly recorded on
--      the session only. No member flag is written for a single session. When the member has at least 3 sessions
--      closed this way within 7 days, the member-level artificial_playback flag is written as before (a strong
--      kind: their new Clique awards are held for the review period) for the founder to review.
--   4. sim.loyalty_integrity: its 20270110000000 body, with the member's own anomalous video sessions in the
--      lookback added to the evidence as playback_anomaly. A kind the configuration in force does not name is
--      recorded as not evidence, so under loyalty-eb2-a a single anomaly holds nothing.
--   5. loyalty-eb2-b: loyalty-eb2-a's exact values with playback_anomaly as a corroborating kind of its own family
--      (playback), so an anomaly plus independent evidence of another family (relationship, content or referral)
--      holds for review. NOT approved and NOT put in force here. The founder's step, after approval:
--        select ops.set_loyalty_config('loyalty-eb2-b', 'founder', '<reason>');
--
-- Unchanged: the 90% coverage legacy rule, the 50% (5 s to 30 s) loyalty threshold, the 6-hour session limit, the
-- report and interval limits, the timeline bounds, the hourly session limit, the once-per-member-and-post rule,
-- every duplicate, eligibility and ledger safeguard. Existing sessions, flags, holds and awards are untouched:
-- nothing is backfilled, released or reversed. An existing hold ends on its own when its review period ends without
-- a confirmed finding (sim.loyalty_expire_holds).
-- Independent of every held migration (supabase/members-independent-migrations.txt): no held migration defines or
-- replaces these functions or this table.

-- ---------------------------------------------------------------------------
-- 1. Attention time and the anomaly, per session.

alter table sim.video_sessions
  add column attention_ms bigint not null default 0 check (attention_ms >= 0),
  add column anomaly      jsonb;
comment on column sim.video_sessions.attention_ms is 'PTS-2 (20270126800000): the real time the counted playback took (each reported part of the timeline divided by its speed). Never more than the real time since the session started, plus the tolerance.';
comment on column sim.video_sessions.anomaly is 'PTS-2 (20270126800000): set when the session was closed as artificial: the attention reported, the real time and the tolerance. Session-scoped: a single anomalous session never flags the member.';

-- ---------------------------------------------------------------------------
-- 2. The rule's constants.

create function sim.video_attention_policy()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'max_rate', 2.0,
    'tolerance_ms', 2000,
    'review_sessions', 3,
    'review_window_days', 7);
$$;
revoke all on function sim.video_attention_policy() from public, anon, authenticated;
comment on function sim.video_attention_policy() is 'PTS-2 (20270126800000): the video attention rule. max_rate: the highest playback speed whose playback counts (2x, the top of the standard browser controls); faster playback is not counted and is never a finding. tolerance_ms: real-time tolerance. review_sessions within review_window_days: anomalous sessions before the member-level artificial_playback flag.';

-- ---------------------------------------------------------------------------
-- 3. Video reports: attention time, session-scoped anomalies.

create or replace function public.app_video_session_report(p_session uuid, p_intervals jsonb, p_final boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_conn sim.connection_rules := sim.connection_settings();
  v_pol jsonb := sim.video_attention_policy();
  v_max_rate numeric := (v_pol ->> 'max_rate')::numeric;
  v_s sim.video_sessions%rowtype;
  v_author uuid;
  v_eligible jsonb;
  v_new_ms bigint;
  v_attention bigint;
  v_covered jsonb;
  v_cov bigint;
  v_elapsed bigint;
  v_outcome text;
  v_key text;
  v_award sim.points_ledger%rowtype;
  v_recent integer;
begin
  select * into v_s from sim.video_sessions v where v.id = p_session and v.member_id = v_uid for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_s.outcome is not null then
    -- After the handover (20270116000000) an earlier legacy result is not reported again.
    if v_s.outcome in ('recognized', 'pending_review', 'limit_reached') and sim.legacy_content_stopped('video_completion') then
      return pg_catalog.jsonb_build_object('status', 'not_qualified', 'coverage_pct', null);
    end if;
    return pg_catalog.jsonb_build_object('status', v_s.outcome, 'coverage_pct', null);
  end if;
  if v_s.started_at < pg_catalog.now() - interval '6 hours' then
    update sim.video_sessions set outcome = 'expired', finished_at = pg_catalog.now() where id = v_s.id;
    return pg_catalog.jsonb_build_object('status', 'expired', 'coverage_pct', null);
  end if;
  -- [start_ms, end_ms] or [start_ms, end_ms, rate]: a forward part of the video's timeline, and the speed it played at.
  if p_intervals is null or pg_catalog.jsonb_typeof(p_intervals) <> 'array' or pg_catalog.jsonb_array_length(p_intervals) > 200
     or v_s.reports >= 500
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_intervals) e
                where pg_catalog.jsonb_typeof(e) <> 'array' or pg_catalog.jsonb_array_length(e) not in (2, 3)
                   or pg_catalog.jsonb_typeof(e -> 0) <> 'number' or pg_catalog.jsonb_typeof(e -> 1) <> 'number'
                   or (pg_catalog.jsonb_array_length(e) = 3
                       and (pg_catalog.jsonb_typeof(e -> 2) <> 'number' or (e ->> 2)::numeric <= 0 or (e ->> 2)::numeric > 16))
                   or (e ->> 0)::numeric < 0 or (e ->> 1)::numeric <= (e ->> 0)::numeric
                   or (e ->> 1)::numeric > v_s.duration_ms + 500) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Only playback at an eligible speed counts; faster playback is legitimate and simply not counted. Without a rate
  -- (an app from before 20270126800000) the part is taken at the eligible speed.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(x.s, x.e, x.r)), '[]'::jsonb)
  into v_eligible
  from (select (e ->> 0)::bigint as s, least((e ->> 1)::bigint, v_s.duration_ms::bigint) as e,
               coalesce((e ->> 2)::numeric, v_max_rate) as r
        from pg_catalog.jsonb_array_elements(p_intervals) e) x
  where x.r <= v_max_rate and x.e > x.s;
  v_new_ms := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(v_eligible) e), 0);
  v_attention := coalesce((select sum(pg_catalog.ceil(((e ->> 1)::bigint - (e ->> 0)::bigint) / (e ->> 2)::numeric))::bigint
                           from pg_catalog.jsonb_array_elements(v_eligible) e), 0);
  v_elapsed := (extract(epoch from (pg_catalog.now() - v_s.started_at)) * 1000)::bigint;
  -- Attention can't exceed real time since the session started (with the tolerance): scripted or replayed reports.
  if v_s.attention_ms + v_attention > v_elapsed + (v_pol ->> 'tolerance_ms')::bigint then
    update sim.video_sessions set outcome = 'artificial', finished_at = pg_catalog.now(), reports = reports + 1,
           reported_ms = reported_ms + v_new_ms, attention_ms = attention_ms + v_attention, last_report_at = pg_catalog.now(),
           anomaly = pg_catalog.jsonb_build_object('attention_ms', v_s.attention_ms + v_attention, 'elapsed_ms', v_elapsed,
                                                   'tolerance_ms', (v_pol ->> 'tolerance_ms')::bigint, 'rule', 'pts2-v1')
    where id = v_s.id;
    -- Session-scoped: this session earns nothing. Only repeated anomalies flag the member for review.
    select count(*) into v_recent from sim.video_sessions v
    where v.member_id = v_uid and v.outcome = 'artificial' and v.anomaly is not null
      and v.finished_at > pg_catalog.now() - pg_catalog.make_interval(days => (v_pol ->> 'review_window_days')::int);
    if v_recent >= (v_pol ->> 'review_sessions')::int then
      insert into sim.integrity_flags (kind, member_id, day, detail)
      values ('artificial_playback', v_uid, (pg_catalog.now() at time zone v_conn.time_zone)::date,
              pg_catalog.jsonb_build_object('sessions', v_recent, 'window_days', (v_pol ->> 'review_window_days')::int, 'rule', 'pts2-v1'))
      on conflict do nothing;
    end if;
    return pg_catalog.jsonb_build_object('status', 'artificial', 'coverage_pct', null);
  end if;
  v_covered := sim.merge_intervals(v_s.covered || (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array((e ->> 0)::bigint, (e ->> 1)::bigint)), '[]'::jsonb)
                                                   from pg_catalog.jsonb_array_elements(v_eligible) e));
  v_cov := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(v_covered) e), 0);
  update sim.video_sessions set covered = v_covered, reports = reports + 1, reported_ms = reported_ms + v_new_ms,
         attention_ms = attention_ms + v_attention, last_report_at = pg_catalog.now() where id = v_s.id;
  if v_cov >= pg_catalog.ceil(v_s.duration_ms * v_conn.video_required_share) then
    select s.author_id into v_author from social.posts s where s.id = v_s.post_id and s.deleted_at is null;
    v_key := 'video:' || v_uid || ':' || v_s.post_id;
    if v_author is not null then
      perform sim.award(v_uid, 'video_completion', v_key, v_author, v_s.post_id);
    end if;
    select * into v_award from sim.points_ledger l where l.source_key = v_key;
    v_outcome := case when v_award.id is not null then sim.award_state(v_award.id)
                      when exists (select 1 from sim.unrewarded u where u.source_key = v_key) then 'limit_reached'
                      else 'not_qualified' end;
    if v_outcome not in ('recognized', 'pending_review', 'limit_reached') then
      v_outcome := 'not_qualified';
    end if;
    -- After the handover (20270116000000): no legacy award (none is issued) and no earlier one or limit reported.
    if sim.legacy_content_stopped('video_completion') then
      v_outcome := 'not_qualified';
      v_award := null;
    end if;
    update sim.video_sessions set outcome = v_outcome, finished_at = pg_catalog.now() where id = v_s.id;
    return pg_catalog.jsonb_build_object('status', v_outcome, 'coverage_pct', least(100, v_cov * 100 / v_s.duration_ms),
                                         'points', coalesce(v_award.points, 0), 'clique', coalesce(v_award.clique, false));
  end if;
  if coalesce(p_final, false) then
    update sim.video_sessions set outcome = 'not_qualified', finished_at = pg_catalog.now() where id = v_s.id;
    return pg_catalog.jsonb_build_object('status', 'not_qualified', 'coverage_pct', least(100, v_cov * 100 / v_s.duration_ms));
  end if;
  return pg_catalog.jsonb_build_object('status', 'recorded', 'coverage_pct', least(100, v_cov * 100 / v_s.duration_ms));
end;
$$;
comment on function public.app_video_session_report(uuid, jsonb, boolean) is 'Reports intervals of a video session played while visible, [start_ms, end_ms] or [start_ms, end_ms, rate]. The server merges them and awards a video completion once coverage reaches 90% of the duration. PTS-2 (20270126800000): playback faster than 2x is not counted and never a finding; the attention time (each part divided by its speed) can''t exceed the real time since the session started (2 s tolerance); a session over it is closed as artificial and earns nothing, and only 3 such sessions in 7 days flag the member (artificial_playback). Client-reported playback, never proof of attention. After the handover (20270116000000) a completion is not_qualified with no points (the Clique loyalty engine counts the playback through its own hook).';

-- ---------------------------------------------------------------------------
-- 4. Integrity evaluation (20270110000000), with the member's anomalous video sessions as evidence.

create or replace function sim.loyalty_integrity(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_post uuid, p_canon uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ev jsonb;
  v_strong text[];
  v_families text[];
  v_confirmed jsonb;
  v_mutual boolean;
  v_class text;
  v_rule text;
begin
  with e as (
    select 'integrity_flag'::text as src, pg_catalog.to_jsonb(f.id) as id, f.kind from sim.integrity_flags f
    where (f.member_id = p_member or (f.member_id = p_creator and f.other_id = p_member))
      and f.created_at > p_at - pg_catalog.make_interval(days => p_cfg.hold_flag_lookback_days)
    union all
    select 'review_signal', pg_catalog.to_jsonb(s.id), s.kind from sim.loyalty_review_signals s
    where (s.member_id = p_member or s.creator_id = p_creator or s.post_id in (p_post, p_canon))
      and not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id)
    union all
    -- PTS-2 (20270126800000): one anomalous video session of the member, session-scoped (never a strong kind here).
    select 'video_session', pg_catalog.to_jsonb(v.id), 'playback_anomaly' from sim.video_sessions v
    where v.member_id = p_member and v.outcome = 'artificial' and v.anomaly is not null
      and v.finished_at > p_at - pg_catalog.make_interval(days => p_cfg.hold_flag_lookback_days) and v.finished_at <= p_at
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'source', e.src, 'id', e.id, 'kind', e.kind,
           'weight', case when e.kind = any (p_cfg.integrity_strong_kinds) and e.kind <> 'playback_anomaly' then 'strong'
                          when p_cfg.integrity_signal_families ? e.kind then 'corroborating' else 'not_evidence' end,
           'family', p_cfg.integrity_signal_families ->> e.kind) order by e.src, e.id), '[]'::jsonb),
         coalesce(pg_catalog.array_agg(distinct e.kind) filter (where e.kind = any (p_cfg.integrity_strong_kinds) and e.kind <> 'playback_anomaly'), '{}'),
         coalesce(pg_catalog.array_agg(distinct p_cfg.integrity_signal_families ->> e.kind) filter (where p_cfg.integrity_signal_families ? e.kind), '{}')
  into v_ev, v_strong, v_families
  from e;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('source', 'review_signal', 'id', s.id, 'kind', s.kind, 'resolution', r.reason) order by s.id)
  into v_confirmed
  from sim.loyalty_review_signals s join sim.loyalty_signal_resolutions r on r.signal_id = s.id
  where r.outcome = 'confirmed' and (s.member_id = p_member or s.creator_id = p_creator or s.post_id in (p_post, p_canon));
  v_mutual := exists (select 1 from social.clique_members m
                      where m.fan_id = p_creator and m.creator_id = p_member and m.added_at <= p_at
                        and (m.removed_at is null or m.removed_at > p_at));
  if v_confirmed is not null then
    v_class := 'confirmed_duplicate_or_fraud';
    v_rule := 'confirmed_finding';
  elsif pg_catalog.cardinality(v_strong) > 0 then
    v_class := 'suspicious';
    v_rule := 'strong_signal';
  elsif pg_catalog.cardinality(v_families) >= p_cfg.integrity_min_families then
    v_class := 'suspicious';
    v_rule := 'corroborated_signals';
  elsif 'relationship' = any (v_families) or v_mutual then
    v_class := 'legitimate_reciprocal';
    v_rule := case when 'relationship' = any (v_families) then 'relationship_signal_uncorroborated' else 'mutual_clique' end;
  else
    v_class := 'legitimate_high_volume';
    v_rule := case when pg_catalog.jsonb_array_length(v_ev) > 0 then 'evidence_uncorroborated' else 'no_evidence' end;
  end if;
  return pg_catalog.jsonb_build_object(
    'class', v_class, 'rule', v_rule, 'evidence', v_ev, 'confirmed', coalesce(v_confirmed, '[]'::jsonb),
    'strong_kinds', pg_catalog.to_jsonb(v_strong), 'families', pg_catalog.to_jsonb(v_families),
    'min_families', p_cfg.integrity_min_families, 'mutual_clique', v_mutual,
    'hold_kinds', case when v_class = 'suspicious' then
                    pg_catalog.to_jsonb(v_strong || array(select x ->> 'kind' from pg_catalog.jsonb_array_elements(v_ev) x where x ->> 'weight' = 'corroborating'))
                  else '[]'::jsonb end);
end;
$$;
revoke all on function sim.loyalty_integrity(sim.loyalty_configs, uuid, uuid, uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. loyalty-eb2-b: loyalty-eb2-a with playback anomalies as corroborating evidence. Not approved, not in force.

do $$
declare
  c sim.loyalty_configs;
begin
  select * into c from sim.loyalty_configs x where x.version = 'loyalty-eb2-a';
  if not found then
    raise exception 'loyalty-eb2-a is missing';
  end if;
  c.version := 'loyalty-eb2-b';
  c.approved := false;
  c.integrity_signal_families := c.integrity_signal_families || '{"playback_anomaly": "playback"}'::jsonb;
  c.source := 'PTS-2 proposal (Dec 11, 2026): loyalty-eb2-a''s exact values with playback_anomaly corroborating (family playback); not approved, not in force';
  c.created_by := 'migration:20270126800000';
  c.created_at := pg_catalog.now();
  insert into sim.loyalty_configs select (c).*;
end;
$$;
