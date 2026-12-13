-- Staging only: undoes 20270126800000 (PTS-2 video attention time and session-scoped playback anomalies). Never run
-- it against a Production project. Tested locally by scripts/db/rollback-pts2-video-attention-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pts2-video-attention.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PTS-2 VIDEO ATTENTION' -f ...
--
-- Puts back public.app_video_session_report as 20270116000000 left it and sim.loyalty_integrity as 20270110000000
-- left it, drops sim.video_attention_policy and the two session columns (attention_ms, anomaly), removes the unapproved
-- loyalty-eb2-b and the migration record. Every video session (its coverage and outcome), flag, award and ledger row
-- is kept; only the attention time recorded per session is dropped with its column.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, loyalty-eb2-b was
-- put in force, recorded or designated, a session was closed under the PTS-2 rule (its anomaly is evidence the
-- founder may need), or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING PTS-2 VIDEO ATTENTION' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING PTS-2 VIDEO ATTENTION';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126800000')
     or to_regprocedure('sim.video_attention_policy()') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'video_sessions' and column_name = 'anomaly')
     or not exists (select 1 from sim.loyalty_configs where version = 'loyalty-eb2-b') then
    raise exception 'refused: expected objects are missing (20270126800000 PTS-2 video attention), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126800000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if (select config_version from sim.loyalty_settings where id) = 'loyalty-eb2-b'
     or exists (select 1 from sim.loyalty_control_events where value #>> '{}' = 'loyalty-eb2-b')
     or exists (select 1 from sim.loyalty_config_roles where version = 'loyalty-eb2-b')
     or exists (select 1 from sim.loyalty_awards where config_version = 'loyalty-eb2-b') then
    raise exception 'refused, nothing changed: loyalty-eb2-b was put in force, recorded, designated or used';
  end if;
  if exists (select 1 from sim.video_sessions where anomaly is not null)
     or exists (select 1 from sim.integrity_flags where detail ->> 'rule' = 'pts2-v1') then
    raise exception 'refused, nothing changed: a session was closed under the PTS-2 rule (its anomaly is kept as evidence)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('sim.video_attention_policy()'::regprocedure, 'public.app_video_session_report(uuid, jsonb, boolean)'::regprocedure,
                        'sim.loyalty_integrity(sim.loyalty_configs, uuid, uuid, uuid, uuid, timestamp with time zone)'::regprocedure)
      and (p.prosrc ~ '\mvideo_attention_policy\M' or p.prosrc ~ '\mattention_ms\M' or p.prosrc ~ '\mplayback_anomaly\M'
           or p.prosrc ~ 'loyalty-eb2-b')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270126800000';
  end if;
end $$;

-- Video reports, exactly as 20270116000000 left them.
create or replace function public.app_video_session_report(p_session uuid, p_intervals jsonb, p_final boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_conn sim.connection_rules := sim.connection_settings();
  v_s sim.video_sessions%rowtype;
  v_author uuid;
  v_new_ms bigint;
  v_covered jsonb;
  v_cov bigint;
  v_elapsed bigint;
  v_outcome text;
  v_key text;
  v_award sim.points_ledger%rowtype;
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
  if p_intervals is null or pg_catalog.jsonb_typeof(p_intervals) <> 'array' or pg_catalog.jsonb_array_length(p_intervals) > 200
     or v_s.reports >= 500
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_intervals) e
                where pg_catalog.jsonb_typeof(e) <> 'array' or pg_catalog.jsonb_array_length(e) <> 2
                   or pg_catalog.jsonb_typeof(e -> 0) <> 'number' or pg_catalog.jsonb_typeof(e -> 1) <> 'number'
                   or (e ->> 0)::numeric < 0 or (e ->> 1)::numeric <= (e ->> 0)::numeric
                   or (e ->> 1)::numeric > v_s.duration_ms + 500) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  v_new_ms := coalesce((select sum(least((e ->> 1)::bigint, v_s.duration_ms) - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(p_intervals) e), 0);
  v_elapsed := (extract(epoch from (pg_catalog.now() - v_s.started_at)) * 1000)::bigint;
  -- Played time can't exceed real time (2 seconds of tolerance): faster-than-real, scripted or replayed reports.
  if v_s.reported_ms + v_new_ms > v_elapsed + 2000 then
    update sim.video_sessions set outcome = 'artificial', finished_at = pg_catalog.now(), reports = reports + 1,
           reported_ms = reported_ms + v_new_ms, last_report_at = pg_catalog.now() where id = v_s.id;
    insert into sim.integrity_flags (kind, member_id, day, detail)
    values ('artificial_playback', v_uid, (pg_catalog.now() at time zone v_conn.time_zone)::date,
            pg_catalog.jsonb_build_object('sessions', 1))
    on conflict do nothing;
    return pg_catalog.jsonb_build_object('status', 'artificial', 'coverage_pct', null);
  end if;
  v_covered := sim.merge_intervals(v_s.covered || (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array((e ->> 0)::bigint, least((e ->> 1)::bigint, v_s.duration_ms))), '[]'::jsonb)
                                                   from pg_catalog.jsonb_array_elements(p_intervals) e));
  v_cov := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(v_covered) e), 0);
  update sim.video_sessions set covered = v_covered, reports = reports + 1, reported_ms = reported_ms + v_new_ms,
         last_report_at = pg_catalog.now() where id = v_s.id;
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
comment on function public.app_video_session_report(uuid, jsonb, boolean) is 'Reports intervals of a video session played while visible. The server merges them, refuses more playback than real elapsed time, and awards a video completion once coverage reaches 90% of the duration. Client-reported playback, never proof of attention. After the handover (20270116000000) a completion is not_qualified with no points (the Clique loyalty engine counts the playback through its own hook).';

-- Integrity evaluation, exactly as 20270110000000 left it.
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
    select 'integrity_flag'::text as src, f.id, f.kind from sim.integrity_flags f
    where (f.member_id = p_member or (f.member_id = p_creator and f.other_id = p_member))
      and f.created_at > p_at - pg_catalog.make_interval(days => p_cfg.hold_flag_lookback_days)
    union all
    select 'review_signal', s.id, s.kind from sim.loyalty_review_signals s
    where (s.member_id = p_member or s.creator_id = p_creator or s.post_id in (p_post, p_canon))
      and not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id)
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'source', e.src, 'id', e.id, 'kind', e.kind,
           'weight', case when e.kind = any (p_cfg.integrity_strong_kinds) then 'strong'
                          when p_cfg.integrity_signal_families ? e.kind then 'corroborating' else 'not_evidence' end,
           'family', p_cfg.integrity_signal_families ->> e.kind) order by e.src, e.id), '[]'::jsonb),
         coalesce(pg_catalog.array_agg(distinct e.kind) filter (where e.kind = any (p_cfg.integrity_strong_kinds)), '{}'),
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

drop function sim.video_attention_policy();
alter table sim.video_sessions drop column attention_ms, drop column anomaly;

alter table sim.loyalty_configs disable trigger loyalty_configs_append_only;
delete from sim.loyalty_configs where version = 'loyalty-eb2-b';
alter table sim.loyalty_configs enable trigger loyalty_configs_append_only;

delete from supabase_migrations.schema_migrations where version = '20270126800000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: PTS-2 is removed (video reports and the integrity evaluation are as before it, loyalty-eb2-b is gone); every video session, flag, award and ledger row was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
