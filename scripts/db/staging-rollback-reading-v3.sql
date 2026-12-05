-- Staging only: undoes 20270118000000 (SP-UX-003 UX-01, reading-v3, founder
-- decision D1). Never run it against a Production project. Tested locally by
-- scripts/db/rollback-reading-v3-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-reading-v3.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING READING V3' -f ...
--
-- Restores sim.reading_required_ms, sim.reading_session_apply and
-- public.app_reading_session_start exactly as 20270106000000 wrote them;
-- removes sim.subtract_intervals, sim.reading_credited_intervals, the
-- sessions' credited column and the five rule columns; puts reading-v1 back
-- in force as 20270117000000 left it (updated_by
-- 'migration:20270117000000') and removes reading-v3; removes the migration
-- record. Nothing else changes: every session, report, qualification, award,
-- member, post and switch is kept.
--
-- Refuses, changing nothing, if the record or its objects are missing, a
-- later migration is recorded, the reading version in force was changed after
-- the migration, reading-v3 was used (a session or a qualification under it),
-- or another function uses its objects.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING READING V3' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING READING V3';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270118000000')
     or to_regprocedure('sim.subtract_intervals(jsonb, jsonb)') is null
     or to_regprocedure('sim.reading_credited_intervals(sim.reading_sessions, sim.reading_rules, jsonb)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'sim.reading_sessions'::regclass and attname = 'credited' and not attisdropped)
     or (select count(*) from pg_attribute where attrelid = 'sim.reading_rules'::regclass and not attisdropped
         and attname in ('min_stretch_ms', 'photo_caption_time', 'one_at_a_time', 'viewport_share', 'scroll_settle_share')) <> 5
     or not exists (select 1 from sim.reading_rules where version = 'reading-v3')
     or not exists (select 1 from sim.reading_rules where version = 'reading-v1') then
    raise exception 'refused: expected objects are missing (20270118000000 reading-v3), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270118000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if (select rule_version || '|' || updated_by from sim.reading_settings where id) <> 'reading-v3|migration:20270118000000' then
    raise exception 'refused, nothing changed: the reading version in force was changed after the migration';
  end if;
  if exists (select 1 from sim.reading_sessions where rule_version = 'reading-v3' or credited is not null)
     or exists (select 1 from sim.reading_qualifications where rule_version = 'reading-v3') then
    raise exception 'refused, nothing changed: reading-v3 was used (a session or a qualification under it)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('sim.subtract_intervals(jsonb, jsonb)'::regprocedure,
                        'sim.reading_credited_intervals(sim.reading_sessions, sim.reading_rules, jsonb)'::regprocedure,
                        'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)'::regprocedure,
                        'sim.reading_required_ms(sim.reading_rules, text, text)'::regprocedure,
                        'public.app_reading_session_start(uuid, uuid)'::regprocedure)
      and (p.prosrc ~ '\m(subtract_intervals|reading_credited_intervals|min_stretch_ms|photo_caption_time|one_at_a_time|viewport_share|scroll_settle_share)\M'
           or p.prosrc ~ 'reading-v3' or p.prosrc ~ '\.credited\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270118000000';
  end if;
end $$;

lock table sim.reading_settings, sim.reading_rules, sim.reading_sessions in access exclusive mode;

-- The three functions exactly as 20270106000000 wrote them.
create or replace function sim.reading_required_ms(p_rules sim.reading_rules, p_format text, p_body text)
returns integer
language sql
immutable
set search_path = ''
as $$
  with w as (
    select case when pg_catalog.btrim(coalesce(p_body, '')) = '' then 0
                else pg_catalog.array_length(pg_catalog.regexp_split_to_array(pg_catalog.btrim(p_body), '\s+'), 1) end as words
  )
  select case p_format
    when 'photo' then p_rules.photo_ms
    else least(p_rules.text_cap_ms, greatest(p_rules.text_floor_ms,
               pg_catalog.ceil(w.words * 1000 / p_rules.text_words_per_second)::integer))
  end
  from w;
$$;
revoke all on function sim.reading_required_ms(sim.reading_rules, text, text) from public, anon, authenticated;

create or replace function sim.reading_session_apply(p_uid uuid, p_session uuid, p_request uuid, p_intervals jsonb, p_final boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules sim.reading_rules;
  v_s sim.reading_sessions%rowtype;
  v_elapsed bigint;
  v_new jsonb;
  v_covered jsonb;
  v_visible bigint;
  v_author uuid;
  v_outcome text;
  v_reason text;
begin
  if p_session is null or p_request is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_s from sim.reading_sessions s where s.id = p_session and s.member_id = p_uid for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- A retried or replayed report: the state as it is, nothing changes.
  if exists (select 1 from sim.reading_reports r where r.session_id = v_s.id and r.request_id = p_request) then
    return sim.reading_session_json(v_s, true);
  end if;
  if v_s.outcome is not null then
    return sim.reading_session_json(v_s);
  end if;
  select * into v_rules from sim.reading_rules r where r.version = v_s.rule_version;
  v_elapsed := (extract(epoch from (pg_catalog.now() - v_s.started_at)) * 1000)::bigint;

  if p_intervals is null or pg_catalog.jsonb_typeof(p_intervals) <> 'array' or pg_catalog.jsonb_array_length(p_intervals) > v_rules.max_intervals
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_intervals) e
                where pg_catalog.jsonb_typeof(e) <> 'array' or pg_catalog.jsonb_array_length(e) <> 2
                   or pg_catalog.jsonb_typeof(e -> 0) <> 'number' or pg_catalog.jsonb_typeof(e -> 1) <> 'number'
                   or (e ->> 0)::numeric < 0 or (e ->> 1)::numeric <= (e ->> 0)::numeric
                   or (e ->> 1)::numeric > 1e12) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;

  insert into sim.reading_reports (session_id, request_id) values (v_s.id, p_request);

  -- Too old, too many reports, or an interval after the server's own clock (a future
  -- timestamp: more visible time than real time, scripted or replayed).
  v_reason := case
    when v_elapsed > v_rules.max_session_ms then 'expired'
    when v_s.reports >= v_rules.max_reports then 'too_many_reports'
    when exists (select 1 from pg_catalog.jsonb_array_elements(p_intervals) e
                 where (e ->> 1)::numeric > v_elapsed + v_rules.tolerance_ms) then 'future_timestamp'
  end;
  if v_reason is not null then
    v_outcome := case v_reason when 'expired' then 'expired' else 'artificial' end;
    update sim.reading_sessions set outcome = v_outcome, finished_at = pg_catalog.now(), reports = reports + 1, last_report_at = pg_catalog.now()
    where id = v_s.id returning * into v_s;
    insert into sim.reading_rejections (member_id, post_id, reason) values (p_uid, v_s.post_id, v_reason);
    return sim.reading_session_json(v_s);
  end if;

  -- Merge (each part of the session's timeline counts once), never beyond the elapsed time.
  v_new := (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
                     (e ->> 0)::numeric::bigint, least((e ->> 1)::numeric::bigint, v_elapsed))), '[]'::jsonb)
            from pg_catalog.jsonb_array_elements(p_intervals) e
            where (e ->> 0)::numeric < v_elapsed);
  v_covered := sim.merge_intervals(v_s.covered || v_new);
  v_visible := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(v_covered) e), 0);
  update sim.reading_reports set added_ms = v_visible - v_s.visible_ms where session_id = v_s.id and request_id = p_request;
  update sim.reading_sessions set covered = v_covered, visible_ms = v_visible, reports = reports + 1, last_report_at = pg_catalog.now()
  where id = v_s.id returning * into v_s;

  if v_visible >= v_s.required_ms then
    -- Still eligible now: the post is live, the author visible to the member (no block either
    -- way, not suspended), and not the member's own.
    select s.author_id into v_author
    from social.posts s join social.visible_members a on a.id = s.author_id
    where s.id = v_s.post_id and s.deleted_at is null;
    if v_author is null or v_author = p_uid then
      v_outcome := 'not_eligible';
      insert into sim.reading_rejections (member_id, post_id, reason) values (p_uid, v_s.post_id, 'not_eligible');
    elsif (select count(*) from sim.reading_qualifications q
           where q.member_id = p_uid and q.qualified_at > pg_catalog.now() - interval '1 minute') >= v_rules.qualifications_per_minute then
      -- More qualified views a minute than a person can do: refused, not qualified.
      v_outcome := 'rate_limited';
      insert into sim.reading_rejections (member_id, post_id, reason) values (p_uid, v_s.post_id, 'velocity');
    elsif sim.reading_record_qualification(p_uid, v_s.post_id, v_author, v_s.format, 'reading', v_s.id, v_rules, v_s.required_ms, v_visible) then
      v_outcome := 'qualified';
    else
      v_outcome := 'already_qualified';
    end if;
    update sim.reading_sessions set outcome = v_outcome, finished_at = pg_catalog.now() where id = v_s.id returning * into v_s;
  elsif coalesce(p_final, false) then
    update sim.reading_sessions set outcome = 'not_qualified', finished_at = pg_catalog.now() where id = v_s.id returning * into v_s;
  end if;
  return sim.reading_session_json(v_s);
end;
$$;
revoke all on function sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean) from public, anon, authenticated;

create or replace function public.app_reading_session_start(p_post uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_rules sim.reading_rules;
  v_s sim.reading_sessions%rowtype;
  v_author uuid;
  v_kind text;
  v_body text;
  v_format text;
  v_old uuid;
begin
  if not ops.feature_on('reading_sessions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_post is null or p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- One start at a time per member: the limits and the open-session bound are a single step.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reading_sessions:' || v_uid::text, 0));
  v_rules := sim.reading_rules_current();

  -- The same request again (a retry): the same session, nothing new.
  select * into v_s from sim.reading_sessions s where s.member_id = v_uid and s.client_request_id = p_request_id;
  if found then
    if v_s.post_id <> p_post then
      raise exception 'invalid_request' using errcode = 'P0001';
    end if;
    return sim.reading_session_json(v_s, true) || pg_catalog.jsonb_build_object('eligible', true);
  end if;

  -- A live post whose author the member may see (blocks either way and suspensions hide it).
  select s.author_id, s.media_kind, s.body into v_author, v_kind, v_body
  from social.posts s join social.visible_members a on a.id = s.author_id
  where s.id = p_post and s.deleted_at is null;
  if v_author is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_author = v_uid then
    insert into sim.reading_rejections (member_id, post_id, reason) values (v_uid, p_post, 'own_post');
    return pg_catalog.jsonb_build_object('session', null, 'eligible', false, 'reason', 'own_post', 'qualified', false);
  end if;
  if v_kind = 'video' then
    -- Videos qualify through their playback sessions (app_video_session_start).
    insert into sim.reading_rejections (member_id, post_id, reason) values (v_uid, p_post, 'video_post');
    return pg_catalog.jsonb_build_object('session', null, 'eligible', false, 'reason', 'video_post', 'qualified', false);
  end if;
  if exists (select 1 from sim.reading_qualifications q where q.member_id = v_uid and q.post_id = p_post) then
    return pg_catalog.jsonb_build_object('session', null, 'eligible', false, 'reason', 'already_qualified', 'qualified', true);
  end if;

  -- Expire this member's open sessions that are past the maximum length.
  update sim.reading_sessions set outcome = 'expired', finished_at = pg_catalog.now()
  where member_id = v_uid and outcome is null and started_at < pg_catalog.now() - pg_catalog.make_interval(secs => v_rules.max_session_ms / 1000.0);

  -- Already open for this post: resume it.
  select * into v_s from sim.reading_sessions s where s.member_id = v_uid and s.post_id = p_post and s.outcome is null
  order by s.started_at desc limit 1;
  if found then
    return sim.reading_session_json(v_s) || pg_catalog.jsonb_build_object('eligible', true, 'resumed', true);
  end if;

  if (select count(*) from sim.reading_sessions s where s.member_id = v_uid and s.started_at > pg_catalog.now() - interval '1 hour')
     >= v_rules.sessions_per_hour then
    insert into sim.reading_rejections (member_id, post_id, reason) values (v_uid, p_post, 'rate_limited');
    return pg_catalog.jsonb_build_object('session', null, 'eligible', false, 'reason', 'rate_limited', 'qualified', false);
  end if;

  -- Bounded concurrency: the oldest open sessions beyond the bound are superseded.
  for v_old in
    select s.id from sim.reading_sessions s where s.member_id = v_uid and s.outcome is null
    order by s.started_at desc, s.id offset v_rules.max_active_sessions - 1
  loop
    update sim.reading_sessions set outcome = 'superseded', finished_at = pg_catalog.now() where id = v_old;
  end loop;

  v_format := case when v_kind = 'photo' then 'photo' else 'text' end;
  insert into sim.reading_sessions (member_id, post_id, client_request_id, format, rule_version, required_ms)
  values (v_uid, p_post, p_request_id, v_format, v_rules.version, sim.reading_required_ms(v_rules, v_format, v_body))
  returning * into v_s;
  return sim.reading_session_json(v_s) || pg_catalog.jsonb_build_object(
    'eligible', true, 'max_session_ms', v_rules.max_session_ms, 'report_every_ms', v_rules.report_every_ms,
    'visible_share', v_rules.visible_share, 'interaction_window_ms', v_rules.interaction_window_ms,
    'tolerance_ms', v_rules.tolerance_ms, 'max_intervals', v_rules.max_intervals);
end;
$$;
comment on function public.app_reading_session_start(uuid, uuid) is 'SP-MVP-EXT-001 LR-03 (foundations, switch reading_sessions, off): starts a server-issued reading session for another member''s live text or photo post the member may see. The request id makes a retry return the same session. Not for your own posts, videos (they use video sessions) or posts already qualified. Refused while the switch is off. Records no award.';

comment on function sim.reading_required_ms(sim.reading_rules, text, text) is null;
revoke all on function public.app_reading_session_start(uuid, uuid) from public, anon;
grant execute on function public.app_reading_session_start(uuid, uuid) to authenticated;

-- The new helpers and columns.
drop function sim.reading_credited_intervals(sim.reading_sessions, sim.reading_rules, jsonb);
drop function sim.subtract_intervals(jsonb, jsonb);
alter table sim.reading_sessions drop column credited;

-- reading-v1 back in force as 20270117000000 left it; reading-v3 removed (unused: checked above).
update sim.reading_settings set rule_version = 'reading-v1', updated_at = pg_catalog.now(), updated_by = 'migration:20270117000000' where id;
alter table sim.reading_rules disable trigger reading_rules_append_only;
delete from sim.reading_rules where version = 'reading-v3';
alter table sim.reading_rules enable trigger reading_rules_append_only;
alter table sim.reading_rules
  drop column min_stretch_ms,
  drop column photo_caption_time,
  drop column one_at_a_time,
  drop column viewport_share,
  drop column scroll_settle_share;

delete from supabase_migrations.schema_migrations where version = '20270118000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the reading session functions are restored as 20270106000000 wrote them; reading-v3, its columns and helpers are removed and reading-v1 is in force again, with the migration record. Every session, qualification, award, member, post and switch was kept.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
