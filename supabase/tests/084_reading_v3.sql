-- Staging-safe, read-only: SP-UX-003 UX-01 (20270118000000), reading-v3, the
-- founder's D1 consumption qualification rules. Catalog and rule reads only.
-- Skipped until applied.
--
-- Proves: reading-v3 exists, approved, with exactly the D1 values (text 5
-- words a second, 4 to 60 s; photo 5 s or its caption's time; 60 % of the
-- post or of the viewport; 1.5 s minimum stretch; one post at a time; a
-- quarter of the viewport a second; video threshold and every limit as
-- reading-v2); it is in force (or a later change was the founder's, not a
-- migration's) and reading_rules_current reads it before and after the
-- handover; earlier versions keep their behaviour (the new columns'
-- defaults); the new server helpers are not callable by members; the session
-- start still is, members only.

\set ON_ERROR_STOP on
select exists (select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('sim.reading_rules') and attname = 'one_at_a_time' and not attisdropped)
       as reading_v3_applied \gset
\if :reading_v3_applied

do $$
declare
  bad text[] := '{}';
  v3 sim.reading_rules;
  v2 sim.reading_rules;
  f text;
begin
  select * into v3 from sim.reading_rules where version = 'reading-v3';
  select * into v2 from sim.reading_rules where version = 'reading-v2';
  if v3.version is null or v2.version is null then
    bad := bad || 'reading-v3 or reading-v2 is missing'::text;
  else
    if not v3.approved or v3.text_words_per_second <> 5 or v3.text_floor_ms <> 4000 or v3.text_cap_ms <> 60000
       or v3.photo_ms <> 5000 or not v3.photo_caption_time or v3.visible_share <> 0.60 or v3.viewport_share <> 0.60
       or v3.min_stretch_ms <> 1500 or not v3.one_at_a_time or v3.scroll_settle_share is distinct from 0.25
       or v3.interaction_window_ms <> 30000 then
      bad := bad || 'reading-v3 does not carry the founder''s D1 values'::text;
    end if;
    if (v3.video_required_share, v3.video_cap_ms, v3.video_min_ms, v3.report_every_ms, v3.tolerance_ms, v3.max_session_ms,
        v3.max_active_sessions, v3.sessions_per_hour, v3.max_reports, v3.max_intervals, v3.qualifications_per_minute, v3.velocity_flag_10_minutes)
       is distinct from
       (v2.video_required_share, v2.video_cap_ms, v2.video_min_ms, v2.report_every_ms, v2.tolerance_ms, v2.max_session_ms,
        v2.max_active_sessions, v2.sessions_per_hour, v2.max_reports, v2.max_intervals, v2.qualifications_per_minute, v2.velocity_flag_10_minutes) then
      bad := bad || 'reading-v3 changed the video threshold or a limit of reading-v2'::text;
    end if;
  end if;
  -- Earlier versions keep their behaviour.
  if exists (select 1 from sim.reading_rules where version in ('reading-v0', 'reading-v1', 'reading-v2')
             and (min_stretch_ms <> 0 or photo_caption_time or one_at_a_time or viewport_share <> 0.50 or scroll_settle_share is not null)) then
    bad := bad || 'an earlier reading version changed behaviour'::text;
  end if;
  -- In force (a founder change since is reported, not required).
  if (select s.rule_version || '|' || s.updated_by from sim.reading_settings s where s.id) is distinct from 'reading-v3|migration:20270118000000'
     and not exists (select 1 from sim.reading_settings s where s.id and s.updated_by not like 'migration%') then
    bad := bad || 'reading-v3 is not in force'::text;
  end if;
  if (select s.rule_version from sim.reading_settings s where s.id) = 'reading-v3' and (sim.reading_rules_current()).version <> 'reading-v3' then
    bad := bad || 'reading_rules_current does not read reading-v3'::text;
  end if;
  if position('one_at_a_time' in (select prosrc from pg_proc where oid = 'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)'::regprocedure)) = 0
     or position('reading_sessions:' in (select prosrc from pg_proc where oid = 'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)'::regprocedure)) = 0
     or position('photo_caption_time' in (select prosrc from pg_proc where oid = 'sim.reading_required_ms(sim.reading_rules, text, text)'::regprocedure)) = 0
     or position('min_stretch_ms' in (select prosrc from pg_proc where oid = 'public.app_reading_session_start(uuid, uuid)'::regprocedure)) = 0 then
    bad := bad || 'the reading-v3 server rules are not in the session functions'::text;
  end if;
  -- Server helpers: not callable by members or visitors.
  foreach f in array array['sim.subtract_intervals(jsonb, jsonb)', 'sim.reading_credited_intervals(sim.reading_sessions, sim.reading_rules, jsonb)',
                           'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)', 'sim.reading_required_ms(sim.reading_rules, text, text)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
    elsif has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || (f || ' is callable by members or visitors');
    end if;
  end loop;
  if has_function_privilege('anon', 'public.app_reading_session_start(uuid, uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_reading_session_start(uuid, uuid)', 'EXECUTE')
     or not (select prosecdef from pg_proc where oid = 'public.app_reading_session_start(uuid, uuid)'::regprocedure) then
    bad := bad || 'app_reading_session_start is not members only and owner-run'::text;
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'sim.reading_sessions'::regclass and attname = 'credited' and not attisdropped) then
    bad := bad || 'reading sessions have no credited time'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: reading-v3: %', bad;
  end if;
  raise notice 'PASS: reading-v3 (20270118000000, founder D1): text 5 words/s 4 to 60 s, photo 5 s or its caption, 60 %% of the post or viewport, 1.5 s stretches, one post at a time, video and limits as reading-v2; rule % in force; earlier versions unchanged; helpers server only',
    (select s.rule_version from sim.reading_settings s where s.id);
end $$;

\else
\echo 'Skipped 084_reading_v3.sql: 20270118000000 is not applied here.'
\endif
