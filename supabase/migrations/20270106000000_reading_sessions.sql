-- SP-MVP-EXT-001 stream C, LR-03 (docs/sp-mvp-ext-001/06-LOYALTY-REWARDS.md
-- sections 4.1 to 4.3 and 4.7; 02-REQUIREMENT-ASSESSMENT.md 1.14 and 1.15).
-- FOUNDATIONS ONLY, BUILT INACTIVE: qualified viewing of text and photo posts
-- through server-issued reading sessions, and a loyalty threshold hook on the
-- existing video sessions. Structure-neutral: the same records are needed
-- whatever loyalty structure the founder approves (per post or per week).
-- The thresholds below are ILLUSTRATIVE and NOT APPROVED (EXT-D04 pending).
--
-- What this migration does NOT do: no award, no ledger row, no change to
-- sim.award or sim.award_core, no rule version, no Clique rule. It records
-- qualification rows (sim.reading_qualifications) that a future loyalty
-- engine may consume. It never reads or writes social.post_views or
-- social.post_opens (their "never a reward signal" commitment holds), and
-- app_video_session_start / app_video_session_report are unchanged.
--
--   1. ops.feature_switches gains `reading_sessions`, OFF. Every member
--      function below refuses (not_available) while it is off, and the video
--      hook does nothing.
--   2. sim.reading_rules: versioned thresholds (append-only; a change is a new
--      version) and sim.reading_settings (the version in force). The seeded
--      version is marked approved = false.
--   3. sim.reading_sessions: one server-issued session per member and post
--      view, with the visible-and-active intervals the app reported, merged
--      (sim.merge_intervals), on the session's own timeline (milliseconds
--      since the server issued it). Server checks: no interval ends after the
--      server's elapsed time (plus a small tolerance), so no future
--      timestamps and never more visible time than real time; a maximum
--      session length; at most N open sessions per member (the oldest is
--      superseded); an hourly start limit; a report limit; a per-minute
--      qualification limit (refused, not qualified).
--   4. sim.reading_reports: the request ids already applied, so a retried or
--      replayed report changes nothing.
--   5. sim.reading_qualifications: at most one row per member and post, ever
--      (primary key), never for the member's own post (check), only while the
--      author is visible to the member (blocks both ways, suspensions) and the
--      post is live. Append-only (account and post deletion cascade).
--   6. sim.reading_rejections: why a start or report was refused (telemetry
--      for the founder; reason codes only, no content).
--   7. Video hook: an AFTER UPDATE OF covered trigger on sim.video_sessions
--      records a video qualification when the merged coverage reaches the
--      loyalty threshold of the rules in force. It never raises (any error is
--      swallowed), changes no video session column and returns nothing to the
--      video functions, so their behaviour and answers are unchanged.
--   8. sim.integrity_flags gains the kind consumption_velocity (observation
--      only, never a hold or a restriction): many qualifications in a short
--      time.
--   9. Member functions: app_reading_session_start(post, request id),
--      app_reading_session_report(session, request id, intervals) and
--      app_reading_session_end(session, request id, intervals).
--      Founder read: app_founder_reading_telemetry(from, to), aggregates only.
--      public.app_features() also names reading_sessions and, as the last
--      definition, every other SP-MVP-EXT-001 switch (focus_areas,
--      creator_profiles, content_classification).
--
-- Privacy: function-only access (no table grants), the member's own sessions
-- only, cascade deletion with the account and the post. Nothing here is read
-- by ads, creator insights, Discover or classification. Telemetry shows that
-- a post was on screen while someone used the app; it never proves attention
-- or reading.

-- ---------------------------------------------------------------------------
-- 1. The switch, off. Widened from the list's current definition (the M6
-- pattern, 20261231900000), so the order of the parallel streams never matters.

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('reading_sessions' = any (v_list)) then
    v_list := v_list || 'reading_sessions'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('reading_sessions', false);

-- The integrity flag kind, widened the same way (another stream may add its own kinds).
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'sim.integrity_flags'::regclass and c.conname = 'integrity_flags_kind_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('artificial_playback' = any (v_list)) then
    raise exception 'the integrity flag kinds could not be read';
  end if;
  if not ('consumption_velocity' = any (v_list)) then
    v_list := v_list || 'consumption_velocity'::text;
  end if;
  alter table sim.integrity_flags drop constraint integrity_flags_kind_check;
  execute pg_catalog.format('alter table sim.integrity_flags add constraint integrity_flags_kind_check check (kind in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- ---------------------------------------------------------------------------
-- 2. Versioned thresholds (illustrative, not approved) and the version in force.

create table sim.reading_rules (
  version                  text primary key check (version ~ '^[a-z0-9][a-z0-9._-]{0,31}$'),
  approved                 boolean not null default false,
  -- Text: required visible time = words / words_per_second, between floor and cap.
  text_words_per_second    numeric(5, 2) not null check (text_words_per_second > 0),
  text_floor_ms            integer not null check (text_floor_ms between 500 and 120000),
  text_cap_ms              integer not null check (text_cap_ms between 500 and 600000),
  -- Photo: a fixed visible time (several photos in one post are one post).
  photo_ms                 integer not null check (photo_ms between 500 and 120000),
  -- Video (hook on sim.video_sessions): share of the duration, capped, with a minimum.
  video_required_share     numeric(3, 2) not null check (video_required_share > 0 and video_required_share <= 1),
  video_cap_ms             integer not null check (video_cap_ms >= 1000),
  video_min_ms             integer not null check (video_min_ms >= 1000),
  -- For the app (it reports; the server decides): the visible share of the post and the interaction window.
  visible_share            numeric(3, 2) not null check (visible_share > 0 and visible_share <= 1),
  interaction_window_ms    integer not null check (interaction_window_ms >= 1000),
  report_every_ms          integer not null check (report_every_ms between 1000 and 60000),
  -- Server checks.
  tolerance_ms             integer not null check (tolerance_ms between 0 and 10000),
  max_session_ms           integer not null check (max_session_ms between 60000 and 21600000),
  max_active_sessions      integer not null check (max_active_sessions between 1 and 20),
  sessions_per_hour        integer not null check (sessions_per_hour between 1 and 10000),
  max_reports              integer not null check (max_reports between 1 and 10000),
  max_intervals            integer not null check (max_intervals between 1 and 500),
  qualifications_per_minute integer not null check (qualifications_per_minute between 1 and 1000),
  velocity_flag_10_minutes integer not null check (velocity_flag_10_minutes between 1 and 10000),
  source                   text not null check (char_length(source) between 3 and 300),
  created_at               timestamptz not null default pg_catalog.now(),
  constraint reading_rules_text_range check (text_cap_ms >= text_floor_ms)
);
comment on table sim.reading_rules is 'SP-MVP-EXT-001 LR-03 (20270106000000): qualified viewing thresholds per version, for text, photo and the video loyalty hook, plus the server checks. Append-only: a change is a new version. approved = false means the values are illustrative and not approved by the founder (EXT-D04).';
create trigger reading_rules_append_only before update or delete on sim.reading_rules
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
insert into sim.reading_rules (version, approved, text_words_per_second, text_floor_ms, text_cap_ms, photo_ms,
                               video_required_share, video_cap_ms, video_min_ms, visible_share, interaction_window_ms, report_every_ms,
                               tolerance_ms, max_session_ms, max_active_sessions, sessions_per_hour, max_reports, max_intervals,
                               qualifications_per_minute, velocity_flag_10_minutes, source)
values ('reading-v0', false, 5, 3000, 10000, 2000,
        0.50, 30000, 5000, 0.50, 30000, 5000,
        2000, 1800000, 3, 600, 400, 50,
        12, 60, 'Illustrative defaults, NOT approved (EXT-D04 pending): 06-LOYALTY-REWARDS.md section 4.1 examples');

create table sim.reading_settings (
  id           boolean primary key default true check (id),
  rule_version text not null references sim.reading_rules (version),
  updated_at   timestamptz not null default pg_catalog.now(),
  updated_by   text not null default 'migration'
);
comment on table sim.reading_settings is 'The reading rule version in force (one row). Changed only by a reviewed migration until the founder approves values (EXT-D04).';
insert into sim.reading_settings (rule_version) values ('reading-v0');

create function sim.reading_rules_current()
returns sim.reading_rules
language sql
stable
security definer
set search_path = ''
as $$
  select r.* from sim.reading_rules r
  order by (r.version = (select s.rule_version from sim.reading_settings s where s.id)) desc, r.created_at desc, r.version desc
  limit 1;
$$;
revoke all on function sim.reading_rules_current() from public, anon, authenticated;

-- The visible time a text or photo post needs under a rule version.
create function sim.reading_required_ms(p_rules sim.reading_rules, p_format text, p_body text)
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

-- The coverage a video needs for loyalty under a rule version (never above its duration).
create function sim.video_loyalty_required_ms(p_rules sim.reading_rules, p_duration_ms integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select least(p_duration_ms, greatest(p_rules.video_min_ms,
               least(p_rules.video_cap_ms, pg_catalog.ceil(p_duration_ms * p_rules.video_required_share)::integer)));
$$;
revoke all on function sim.video_loyalty_required_ms(sim.reading_rules, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3 to 6. Sessions, applied reports, qualifications, refusals.

create table sim.reading_sessions (
  id                uuid primary key default gen_random_uuid(),
  member_id         uuid not null references auth.users (id) on delete cascade,
  post_id           uuid not null references social.posts (id) on delete cascade,
  client_request_id uuid not null,
  format            text not null check (format in ('text', 'photo')),
  rule_version      text not null references sim.reading_rules (version),
  required_ms       integer not null check (required_ms > 0),
  started_at        timestamptz not null default pg_catalog.now(),
  last_report_at    timestamptz,
  reports           integer not null default 0,
  visible_ms        bigint not null default 0,
  covered           jsonb not null default '[]'::jsonb,
  outcome           text check (outcome in ('qualified', 'already_qualified', 'not_qualified', 'expired', 'artificial',
                                            'superseded', 'rate_limited', 'not_eligible')),
  finished_at       timestamptz,
  unique (member_id, client_request_id)
);
comment on table sim.reading_sessions is 'Server-issued reading sessions (SP-MVP-EXT-001 LR-03): the intervals the member''s app reported the post visible while the page was visible and the member active, merged, on the session''s own timeline (ms since the server issued it). Client-reported visibility, never proof of attention or reading. No device or personal data beyond the member and the post. Separate from social.post_views and social.post_opens, which are never a reward signal.';
create index reading_sessions_by_member on sim.reading_sessions (member_id, started_at desc);
create index reading_sessions_open on sim.reading_sessions (member_id, post_id) where outcome is null;
create index reading_sessions_by_post on sim.reading_sessions (post_id);

create table sim.reading_reports (
  session_id  uuid not null references sim.reading_sessions (id) on delete cascade,
  request_id  uuid not null,
  added_ms    bigint not null default 0,
  received_at timestamptz not null default pg_catalog.now(),
  primary key (session_id, request_id)
);
comment on table sim.reading_reports is 'The request ids already applied to a reading session: a retried or replayed report changes nothing (SP-MVP-EXT-001 RI-01).';

create table sim.reading_qualifications (
  member_id    uuid not null references auth.users (id) on delete cascade,
  post_id      uuid not null references social.posts (id) on delete cascade,
  author_id    uuid not null references auth.users (id) on delete cascade,
  format       text not null check (format in ('text', 'photo', 'video')),
  source       text not null check (source in ('reading', 'video')),
  session_id   uuid not null,
  rule_version text not null references sim.reading_rules (version),
  required_ms  integer not null check (required_ms > 0),
  visible_ms   bigint not null check (visible_ms >= required_ms),
  qualified_at timestamptz not null default pg_catalog.now(),
  primary key (member_id, post_id),
  constraint reading_qualifications_not_own check (member_id <> author_id)
);
comment on table sim.reading_qualifications is 'Qualified viewing (SP-MVP-EXT-001 LR-03): at most once per member and post, never the member''s own post, recorded with the server''s time and the rule version in force. Not an award: no points follow from a row until a loyalty engine is approved and built. Append-only; account and post deletion cascade.';
create index reading_qualifications_recent on sim.reading_qualifications (member_id, qualified_at desc);
create index reading_qualifications_by_author on sim.reading_qualifications (author_id);
create index reading_qualifications_by_post on sim.reading_qualifications (post_id);
create trigger reading_qualifications_append_only before update or delete on sim.reading_qualifications
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

create table sim.reading_rejections (
  id         bigint generated always as identity primary key,
  member_id  uuid not null references auth.users (id) on delete cascade,
  post_id    uuid references social.posts (id) on delete set null,
  reason     text not null check (reason in ('own_post', 'video_post', 'already_qualified', 'rate_limited', 'future_timestamp',
                                             'expired', 'too_many_reports', 'velocity', 'not_eligible', 'superseded')),
  created_at timestamptz not null default pg_catalog.now()
);
comment on table sim.reading_rejections is 'Why a reading session start or report was refused (reason codes only), for the founder''s aggregate telemetry. Deleted with the account.';
create index reading_rejections_recent on sim.reading_rejections (created_at);
create index reading_rejections_by_member on sim.reading_rejections (member_id);

do $$
declare
  t text;
begin
  foreach t in array array['sim.reading_rules', 'sim.reading_settings', 'sim.reading_sessions', 'sim.reading_reports',
                           'sim.reading_qualifications', 'sim.reading_rejections'] loop
    execute pg_catalog.format('alter table %s enable row level security', t);
    execute pg_catalog.format('revoke all on table %s from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Shared server steps.

-- Records a qualification once, and the consumption_velocity observation. Server use only.
create function sim.reading_record_qualification(
  p_member uuid, p_post uuid, p_author uuid, p_format text, p_source text, p_session uuid,
  p_rules sim.reading_rules, p_required_ms integer, p_visible_ms bigint
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new boolean;
begin
  if p_member = p_author then
    return false;
  end if;
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms)
  values (p_member, p_post, p_author, p_format, p_source, p_session, p_rules.version, p_required_ms, p_visible_ms)
  on conflict do nothing;
  v_new := found;
  -- Observation only (never a hold or a restriction): many qualifications in ten minutes.
  if v_new and (select count(*) from sim.reading_qualifications q
                where q.member_id = p_member and q.qualified_at > pg_catalog.now() - interval '10 minutes') >= p_rules.velocity_flag_10_minutes then
    insert into sim.integrity_flags (kind, member_id, day, detail)
    values ('consumption_velocity', p_member, (pg_catalog.now() at time zone (sim.connection_settings()).time_zone)::date,
            pg_catalog.jsonb_build_object('threshold_10_minutes', p_rules.velocity_flag_10_minutes, 'rule_version', p_rules.version))
    on conflict do nothing;
  end if;
  return v_new;
end;
$$;
revoke all on function sim.reading_record_qualification(uuid, uuid, uuid, text, text, uuid, sim.reading_rules, integer, bigint) from public, anon, authenticated;

-- A session's state for the app.
create function sim.reading_session_json(p_s sim.reading_sessions, p_replayed boolean default false)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'session', p_s.id, 'post', p_s.post_id, 'format', p_s.format,
    'status', coalesce(p_s.outcome, 'recording'),
    'qualified', p_s.outcome in ('qualified', 'already_qualified')
                 or exists (select 1 from sim.reading_qualifications q where q.member_id = p_s.member_id and q.post_id = p_s.post_id),
    'visible_ms', p_s.visible_ms, 'required_ms', p_s.required_ms, 'replayed', p_replayed);
$$;
revoke all on function sim.reading_session_json(sim.reading_sessions, boolean) from public, anon, authenticated;

-- Applies one report (or the final one) to the member's own session. Server use only.
create function sim.reading_session_apply(p_uid uuid, p_session uuid, p_request uuid, p_intervals jsonb, p_final boolean)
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

-- ---------------------------------------------------------------------------
-- 7. The video loyalty hook: reads the existing sessions, changes nothing of them.

create function sim.video_loyalty_hook()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules sim.reading_rules;
  v_cov bigint;
  v_required integer;
  v_author uuid;
begin
  if not ops.feature_on('reading_sessions') or new.outcome in ('artificial', 'expired')
     or new.covered is not distinct from old.covered then
    return null;
  end if;
  begin
    v_rules := sim.reading_rules_current();
    v_required := sim.video_loyalty_required_ms(v_rules, new.duration_ms);
    v_cov := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(new.covered) e), 0);
    if v_cov >= v_required
       and not exists (select 1 from sim.reading_qualifications q where q.member_id = new.member_id and q.post_id = new.post_id) then
      -- The same eligibility as text and photo: live post, author visible to the member, not their own.
      select s.author_id into v_author
      from social.posts s join social.visible_members a on a.id = s.author_id
      where s.id = new.post_id and s.deleted_at is null;
      if v_author is not null and v_author <> new.member_id then
        perform sim.reading_record_qualification(new.member_id, new.post_id, v_author, 'video', 'video', new.id, v_rules, v_required, v_cov);
      end if;
    end if;
  exception when others then
    -- Never let the loyalty hook change what a video report does or answers.
    null;
  end;
  return null;
end;
$$;
revoke all on function sim.video_loyalty_hook() from public, anon, authenticated;
create trigger video_sessions_loyalty_hook after update of covered on sim.video_sessions
for each row execute function sim.video_loyalty_hook();

-- ---------------------------------------------------------------------------
-- 9. Member functions (refused while the switch is off).

create function public.app_reading_session_start(p_post uuid, p_request_id uuid)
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

create function public.app_reading_session_report(p_session uuid, p_request_id uuid, p_intervals jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('reading_sessions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return sim.reading_session_apply(v_uid, p_session, p_request_id, p_intervals, false);
end;
$$;
comment on function public.app_reading_session_report(uuid, uuid, jsonb) is 'SP-MVP-EXT-001 LR-03 (foundations, switch reading_sessions, off): reports intervals [[start_ms, end_ms], ...] since the session was issued in which the post was visible while the page was visible and the member active. The server merges them, refuses timestamps after its own elapsed time, and qualifies once the visible time reaches the rule. A repeated request id changes nothing. Refused while the switch is off. Records no award.';

create function public.app_reading_session_end(p_session uuid, p_request_id uuid, p_intervals jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('reading_sessions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return sim.reading_session_apply(v_uid, p_session, p_request_id, coalesce(p_intervals, '[]'::jsonb), true);
end;
$$;
comment on function public.app_reading_session_end(uuid, uuid, jsonb) is 'SP-MVP-EXT-001 LR-03 (foundations, switch reading_sessions, off): the final report of a reading session (the post left the screen or the page closed). Not qualified unless the visible time already reached the rule. A repeated request id changes nothing. Refused while the switch is off.';

-- Founder telemetry: aggregates only (counts by outcome, format and reason).
create function public.app_founder_reading_telemetry(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_from timestamptz := coalesce(p_from, pg_catalog.now() - interval '7 days');
  v_to timestamptz := coalesce(p_to, pg_catalog.clock_timestamp());
  v_rules sim.reading_rules := sim.reading_rules_current();
begin
  perform v_uid;
  if v_to <= v_from then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object(
    'switch_on', ops.feature_on('reading_sessions'),
    'rule_version', v_rules.version,
    'rule_approved', v_rules.approved,
    'from', v_from, 'to', v_to,
    'sessions', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
                  select coalesce(s.outcome, 'open') as k, count(*) as n from sim.reading_sessions s
                  where s.started_at >= v_from and s.started_at < v_to group by 1) x), '{}'::jsonb),
    'qualifications', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
                  select q.format as k, count(*) as n from sim.reading_qualifications q
                  where q.qualified_at >= v_from and q.qualified_at < v_to group by 1) x), '{}'::jsonb),
    'qualified_members', (select count(distinct q.member_id) from sim.reading_qualifications q
                          where q.qualified_at >= v_from and q.qualified_at < v_to),
    'rejections', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
                  select r.reason as k, count(*) as n from sim.reading_rejections r
                  where r.created_at >= v_from and r.created_at < v_to group by 1) x), '{}'::jsonb),
    'consumption_velocity_flags', (select count(*) from sim.integrity_flags f
                                   where f.kind = 'consumption_velocity' and f.created_at >= v_from and f.created_at < v_to),
    'note', 'Visibility reported by the app while the page was visible, never proof of attention or reading. Observation only; no award follows.');
end;
$$;
comment on function public.app_founder_reading_telemetry(timestamptz, timestamptz) is 'Founder (SP-MVP-EXT-001 LR-03 foundations): reading session outcomes, qualifications by format, refusals by reason and consumption_velocity flags in a window (default the last 7 days), with the switch state and the rule version (approved or not). Aggregates only.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_reading_session_start(uuid, uuid)', 'public.app_reading_session_report(uuid, uuid, jsonb)',
                           'public.app_reading_session_end(uuid, uuid, jsonb)',
                           'public.app_founder_reading_telemetry(timestamptz, timestamptz)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- public.app_features(): 20261231700000's answer, plus every SP-MVP-EXT-001
-- switch (integration): focus_areas and creator_profiles (20270104100000,
-- 20270104200000), content_classification (20270105000000) and
-- reading_sessions. This is the last definition, so it names them all.

create or replace function public.app_features()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;
