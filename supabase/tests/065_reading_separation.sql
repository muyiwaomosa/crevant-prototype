-- Staging-safe, read-only: SP-MVP-EXT-001 LR-03 foundations (20270106000000),
-- what reading sessions must never touch. Catalog reads only. Skipped until
-- applied.
--
-- Proves: no reading function awards points or reads the ledger, views or
-- opens (social.post_views and social.post_opens stay "never a reward
-- signal"); sim.award and sim.award_core never read the reading records (no
-- award follows from a qualification yet); ads, Discover, Home, creator
-- insights and the founder's other reads never read them (the loyalty engine,
-- 20270110000000, reads qualifications only; check 072); the existing video
-- functions are untouched (they never mention reading) and the only addition
-- to sim.video_sessions is the loyalty hook, which swallows its own errors and
-- returns nothing to the video report.

\set ON_ERROR_STOP on
select to_regclass('sim.reading_sessions') is not null as reading_sessions_applied \gset
\if :reading_sessions_applied

do $$
declare
  bad text[] := '{}';
  r record;
  code text;
  hook text;
begin
  -- The reading functions: no award, ledger, views or opens.
  for r in
    select n.nspname || '.' || p.proname as name, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('app_reading_session_start', 'app_reading_session_report', 'app_reading_session_end',
                                                   'app_founder_reading_telemetry'))
       or (n.nspname = 'sim' and (p.proname like 'reading\_%' or p.proname in ('video_loyalty_hook', 'video_loyalty_required_ms')))
  loop
    code := regexp_replace(r.prosrc, '--[^\n]*', '', 'g');
    if code ~ '\msim\.(award|award_core|points_ledger|unrewarded|award_holds)\M' or code ~ '\msocial\.(post_views|post_opens)\M'
       or code ~ '\mads\.' or code ~* 'app_mark_viewed|app_note_open' then
      bad := bad || (r.name || ' awards points or reads the ledger, views, opens or ads');
    end if;
  end loop;

  -- Nobody else reads the reading records: only the reading functions, the video hook and the founder's telemetry.
  for r in
    select n.nspname || '.' || p.proname as name
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'social', 'sim', 'ads', 'ops', 'analytics')
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '\msim\.reading_(sessions|qualifications|reports|rejections)\M'
      and not ((n.nspname = 'public' and p.proname in ('app_reading_session_start', 'app_reading_session_report', 'app_reading_session_end',
                                                        'app_founder_reading_telemetry'))
               or (n.nspname = 'sim' and (p.proname like 'reading\_%' or p.proname = 'video_loyalty_hook'))
               -- The loyalty engine (20270110000000, check 072; 20270113000000's strict and inclusive progress) consumes qualifications only, never sessions, reports or refusals.
               or (n.nspname = 'sim' and p.proname in ('loyalty_award', 'loyalty_progress', 'loyalty_progress_at')
                   and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') !~ '\msim\.reading_(sessions|reports|rejections)\M')
               -- SP-ACT-001 (20270122000000, check 090): the owner-only engagement facts and the founder's class 2 counts
               -- count qualified views, and the rolled-back settlement rehearsal writes synthetic fans' qualifications
               -- for the award engine; qualifications only, never sessions, reports or refusals, and nothing members read.
               or (((n.nspname = 'analytics' and p.proname = 'engagement_fact_rows')
                    or (n.nspname = 'ops' and p.proname in ('sample_overview_figures', 'synthetic_settlement_rehearsal')))
                   and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') !~ '\msim\.reading_(sessions|reports|rejections)\M')
               -- SP-PRODUCT-003 v3.1 Package B (20270127000000, check 104): the founder-only shadow engine counts the days a
               -- member qualified a view as active days; qualifications only, never sessions, reports or refusals.
               or (n.nspname = 'sim' and p.proname = 'shadow_active_days'
                   and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') !~ '\msim\.reading_(sessions|reports|rejections)\M'))
  loop
    bad := bad || (r.name || ' reads the reading records');
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'sim' and p.proname in ('award', 'award_core') and p.prosrc ~* 'reading') then
    bad := bad || 'sim.award or sim.award_core reads reading records'::text;
  end if;

  -- The video functions are untouched; the only new trigger on video sessions is the hook
  -- (besides SP-ACT-001's before-insert refusal of a sample account, 20270121000000, check 089, which changes nothing).
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname in ('app_video_session_start', 'app_video_session_report') and p.prosrc ~* 'reading|loyalty') then
    bad := bad || 'the video session functions mention reading or loyalty'::text;
  end if;
  if (select count(*) from pg_trigger g where g.tgrelid = 'sim.video_sessions'::regclass and not g.tgisinternal
      and g.tgfoid is distinct from to_regprocedure('ops.sample_actor_guard()')) <> 1
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'sim.video_sessions'::regclass and g.tgname = 'video_sessions_loyalty_hook'
                    and g.tgfoid = 'sim.video_loyalty_hook()'::regprocedure and (g.tgtype & 1) = 1 and (g.tgtype & 2) = 0) then
    bad := bad || 'sim.video_sessions: triggers other than the after-row loyalty hook'::text;
  end if;
  hook := (select prosrc from pg_proc where oid = 'sim.video_loyalty_hook()'::regprocedure);
  if position('exception when others then' in hook) = 0 or position('return null;' in hook) = 0
     or position('if not ops.feature_on(''reading_sessions'')' in hook) = 0
     or hook ~ 'update sim\.video_sessions|new\.[a-z_]+\s*:=' then
    bad := bad || 'sim.video_loyalty_hook may change a video session or its report, or runs while the switch is off'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: reading separation: %', bad;
  end if;
  raise notice 'PASS: reading separation (LR-03 foundations): no award, ledger, views, opens or ads in the reading functions; nothing else reads the reading records; sim.award untouched; the video functions unchanged, with only the error-proof loyalty hook added';
end $$;

\else
\echo 'Skipped 065_reading_separation.sql: 20270106000000 is not applied here.'
\endif
