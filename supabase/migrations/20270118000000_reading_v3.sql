-- SP-UX-003 UX-01, consumption qualification (founder decision D1, approved;
-- docs/sp-ux-003/IMPLEMENTATION-REGISTER.md section 3). Held from member
-- Production (supabase/members-held-migrations.txt) until its own reviewed
-- release.
--
-- reading-v3: "a qualifying view" means intentional consumption, never a
-- passing impression.
--
--   1. sim.reading_rules gains five versioned columns. Their defaults are the
--      behaviour of every earlier version, so reading-v0, reading-v1 and
--      reading-v2 (and any session opened under them, which keeps its own
--      rule_version) answer exactly as before:
--        min_stretch_ms       an on-screen stretch shorter than this is
--                             dropped (0: none dropped);
--        photo_caption_time   a photo needs the longer of photo_ms and its
--                             caption's reading time (the text formula);
--        one_at_a_time        the server credits each millisecond of real
--                             time to at most one reading session per member;
--        viewport_share       for the app: a post also counts as on screen
--                             when its visible part covers this share of the
--                             viewport height (0.50: the earlier "fills half
--                             the screen" rule);
--        scroll_settle_share  for the app: counting pauses while the feed
--                             moves faster than this many viewport heights a
--                             second (null: no such pause).
--   2. reading-v3 (approved, founder D1): reading-v2's limits and video
--      threshold unchanged (share 0.5, at least 5 s, at most 30 s), with
--        text   5 words a second, at least 4 s, at most 60 s;
--        photo  at least 5 s, or the caption's reading time if longer (the
--               same formula, at most 60 s);
--        visible_share 0.60 of the post, or viewport_share 0.60 of the
--               viewport height for a post that cannot be 60 % visible;
--        min_stretch_ms 1500; one_at_a_time; scroll_settle_share 0.25.
--      Put in force by sim.reading_settings. sim.reading_rules_current() reads
--      reading-v2 in place of reading-v1 only (20270117000000), so reading-v3
--      is the rule in force both before and after the handover.
--   3. sim.reading_required_ms: the caption-aware photo time (only for a rule
--      with photo_caption_time).
--   4. sim.reading_sessions.credited: the session's credited time on the real
--      clock (epoch milliseconds), and sim.reading_session_apply credits it:
--      the reported intervals, merged on the session's own timeline, keep only
--      stretches of at least min_stretch_ms; under one_at_a_time they are
--      converted to real time (started_at + offset) and the time already
--      credited to the member's other reading sessions in that window is
--      subtracted. Reports for one member are applied one at a time (the same
--      advisory lock as a session start), so credited time never overlaps
--      across sessions, whatever the app sends, and a session's credit only
--      grows. A session of an earlier rule (no credited time) counts as having
--      used all of its reported time. Video sessions (sim.video_sessions) are
--      separate and unchanged: a member may watch a video while a text post is
--      also on screen; the video loyalty threshold is reading-v2's.
--   5. public.app_reading_session_start also returns min_stretch_ms,
--      viewport_share and scroll_settle_share for the app.
--
-- Unchanged: the page must be visible and the member active (the app decides
-- and the server cannot see it), the 30 s interaction window, own posts never
-- count, once per member and post, Clique eligibility, every rate limit, the
-- video hook. Existing balances, qualifications and awards are untouched:
-- nothing is backfilled, nothing is reversed.

-- ---------------------------------------------------------------------------
-- 1. The versioned columns (defaults: the earlier versions' behaviour).

alter table sim.reading_rules
  add column min_stretch_ms      integer not null default 0 check (min_stretch_ms between 0 and 60000),
  add column photo_caption_time  boolean not null default false,
  add column one_at_a_time       boolean not null default false,
  add column viewport_share      numeric(3, 2) not null default 0.50 check (viewport_share > 0 and viewport_share <= 1),
  add column scroll_settle_share numeric(4, 2) check (scroll_settle_share is null or (scroll_settle_share > 0 and scroll_settle_share <= 10));
comment on column sim.reading_rules.min_stretch_ms is 'An on-screen stretch (merged, on the session''s timeline) shorter than this is dropped; 0 drops none (20270118000000).';
comment on column sim.reading_rules.photo_caption_time is 'A photo needs the longer of photo_ms and its caption''s reading time by the text formula (20270118000000).';
comment on column sim.reading_rules.one_at_a_time is 'Each millisecond of real time is credited to at most one reading session per member (20270118000000).';
comment on column sim.reading_rules.viewport_share is 'For the app: a post also counts as on screen when its visible part covers this share of the viewport height (20270118000000).';
comment on column sim.reading_rules.scroll_settle_share is 'For the app: counting pauses while the feed moves faster than this many viewport heights a second; null: no pause (20270118000000).';

-- ---------------------------------------------------------------------------
-- 2. reading-v3, approved (founder D1), in force.

do $$
declare
  r sim.reading_rules;
begin
  select * into r from sim.reading_rules x where x.version = 'reading-v2';
  if not found then
    raise exception 'the rule reading-v3 is built from is missing';
  end if;
  r.version := 'reading-v3';
  r.approved := true;
  r.text_words_per_second := 5;
  r.text_floor_ms := 4000;
  r.text_cap_ms := 60000;
  r.photo_ms := 5000;
  r.photo_caption_time := true;
  r.visible_share := 0.60;
  r.viewport_share := 0.60;
  r.min_stretch_ms := 1500;
  r.one_at_a_time := true;
  r.scroll_settle_share := 0.25;
  r.source := 'Founder decision D1 (SP-UX-003 UX-01): text 5 words/s, 4 to 60 s; photo 5 s or its caption''s time; 60 % visible; 1.5 s stretches; one post at a time; video and limits unchanged';
  r.created_at := pg_catalog.now();
  insert into sim.reading_rules select (r).*;
end;
$$;

update sim.reading_settings set rule_version = 'reading-v3', updated_at = pg_catalog.now(), updated_by = 'migration:20270118000000'
where id;

-- ---------------------------------------------------------------------------
-- 3. The visible time a text or photo post needs (the caption-aware photo time).

create or replace function sim.reading_required_ms(p_rules sim.reading_rules, p_format text, p_body text)
returns integer
language sql
immutable
set search_path = ''
as $$
  with w as (
    select case when pg_catalog.btrim(coalesce(p_body, '')) = '' then 0
                else pg_catalog.array_length(pg_catalog.regexp_split_to_array(pg_catalog.btrim(p_body), '\s+'), 1) end as words
  ), t as (
    select least(p_rules.text_cap_ms, greatest(p_rules.text_floor_ms,
                 pg_catalog.ceil(w.words * 1000 / p_rules.text_words_per_second)::integer)) as text_ms
    from w
  )
  select case p_format
    when 'photo' then case when p_rules.photo_caption_time then greatest(p_rules.photo_ms, t.text_ms) else p_rules.photo_ms end
    else t.text_ms
  end
  from t;
$$;
comment on function sim.reading_required_ms(sim.reading_rules, text, text) is 'The visible time a text or photo post needs under a rule version: text by words (between the floor and the cap); a photo photo_ms, or its caption''s time if longer when the rule says so (20270118000000).';
revoke all on function sim.reading_required_ms(sim.reading_rules, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Credited time on the real clock.

alter table sim.reading_sessions add column credited jsonb;
comment on column sim.reading_sessions.credited is 'The time credited to this session on the real clock ([[start, end], ...] in epoch milliseconds), never overlapping another session of the member (20270118000000). Null for a session whose rule credits all of its reported time.';

-- Intervals minus intervals ([[start, end], ...]), merged, in order. Server use only.
create function sim.subtract_intervals(p_from jsonb, p_minus jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  a jsonb := sim.merge_intervals(p_from);
  b jsonb := sim.merge_intervals(p_minus);
  v_out jsonb := '[]'::jsonb;
  na integer := pg_catalog.jsonb_array_length(a);
  nb integer := pg_catalog.jsonb_array_length(b);
  i integer;
  j integer := 0;
  k integer;
  s bigint;
  e bigint;
begin
  for i in 0 .. na - 1 loop
    s := (a -> i ->> 0)::bigint;
    e := (a -> i ->> 1)::bigint;
    -- Subtracted intervals that end before this one starts never matter again (both lists are in order).
    while j < nb and (b -> j ->> 1)::bigint <= s loop
      j := j + 1;
    end loop;
    k := j;
    while s < e and k < nb and (b -> k ->> 0)::bigint < e loop
      if (b -> k ->> 0)::bigint > s then
        v_out := v_out || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(s, (b -> k ->> 0)::bigint));
      end if;
      s := greatest(s, (b -> k ->> 1)::bigint);
      k := k + 1;
    end loop;
    if s < e then
      v_out := v_out || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(s, e));
    end if;
  end loop;
  return v_out;
end;
$$;
comment on function sim.subtract_intervals(jsonb, jsonb) is 'Intervals [[start, end], ...] minus intervals, merged and in order (20270118000000). Server use only.';
revoke all on function sim.subtract_intervals(jsonb, jsonb) from public, anon, authenticated;

-- The time a session may be credited with, on the real clock: its merged coverage (session timeline), stretches of at
-- least min_stretch_ms, minus (under one_at_a_time) what the member's other reading sessions were credited with.
-- Server use only; the caller holds the member's reading lock.
create function sim.reading_credited_intervals(p_s sim.reading_sessions, p_rules sim.reading_rules, p_covered jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_base bigint := pg_catalog.floor(extract(epoch from p_s.started_at) * 1000)::bigint;
  v_kept jsonb;
  v_others jsonb;
begin
  v_kept := (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(v_base + x.s, v_base + x.e) order by x.s), '[]'::jsonb)
             from (select (e ->> 0)::bigint as s, (e ->> 1)::bigint as e from pg_catalog.jsonb_array_elements(coalesce(p_covered, '[]'::jsonb)) e) x
             where x.e - x.s >= p_rules.min_stretch_ms);
  if not p_rules.one_at_a_time or v_kept = '[]'::jsonb then
    return v_kept;
  end if;
  -- Every other reading session of the member that may overlap (a session lasts at most 6 hours under any rule):
  -- its credited time, or all of its reported time when its rule credits all of it.
  v_others := (select coalesce(pg_catalog.jsonb_agg(c.iv), '[]'::jsonb)
               from sim.reading_sessions o
               cross join lateral (
                 select e as iv from pg_catalog.jsonb_array_elements(o.credited) e where o.credited is not null
                 union all
                 select pg_catalog.jsonb_build_array(pg_catalog.floor(extract(epoch from o.started_at) * 1000)::bigint + (e ->> 0)::bigint,
                                                     pg_catalog.floor(extract(epoch from o.started_at) * 1000)::bigint + (e ->> 1)::bigint)
                 from pg_catalog.jsonb_array_elements(o.covered) e where o.credited is null
               ) c
               where o.member_id = p_s.member_id and o.id <> p_s.id
                 and o.started_at > p_s.started_at - interval '6 hours 10 seconds'
                 and o.started_at <= pg_catalog.now());
  return sim.subtract_intervals(v_kept, v_others);
end;
$$;
comment on function sim.reading_credited_intervals(sim.reading_sessions, sim.reading_rules, jsonb) is 'A reading session''s creditable time on the real clock (epoch ms): stretches of at least min_stretch_ms, minus the time credited to the member''s other reading sessions under one_at_a_time (20270118000000). Server use only.';
revoke all on function sim.reading_credited_intervals(sim.reading_sessions, sim.reading_rules, jsonb) from public, anon, authenticated;

-- Applies one report (or the final one) to the member's own session. Server use only. As 20270106000000 wrote it, with
-- the member's reading lock and the credited time (marked "20270118000000").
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
  v_credited jsonb;
  v_visible bigint;
  v_author uuid;
  v_outcome text;
  v_reason text;
begin
  if p_session is null or p_request is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- 20270118000000: one report at a time per member (the lock a start takes), so credited time never overlaps.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reading_sessions:' || p_uid::text, 0));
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
  if v_rules.min_stretch_ms > 0 or v_rules.one_at_a_time then
    -- 20270118000000: only stretches long enough, and only real time no other session of the member was credited with.
    v_credited := sim.reading_credited_intervals(v_s, v_rules, v_covered);
    v_visible := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(v_credited) e), 0);
  else
    v_credited := null;
    v_visible := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(v_covered) e), 0);
  end if;
  update sim.reading_reports set added_ms = v_visible - v_s.visible_ms where session_id = v_s.id and request_id = p_request;
  update sim.reading_sessions set covered = v_covered, credited = v_credited, visible_ms = v_visible, reports = reports + 1, last_report_at = pg_catalog.now()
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
-- 5. The session start, as 20270106000000 wrote it, also returning the app's rules of 20270118000000.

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
    'tolerance_ms', v_rules.tolerance_ms, 'max_intervals', v_rules.max_intervals,
    -- 20270118000000: the app's settled-viewing rules.
    'min_stretch_ms', v_rules.min_stretch_ms, 'viewport_share', v_rules.viewport_share,
    'scroll_settle_share', v_rules.scroll_settle_share);
end;
$$;
comment on function public.app_reading_session_start(uuid, uuid) is 'SP-MVP-EXT-001 LR-03 (switch reading_sessions): starts a server-issued reading session for another member''s live text or photo post the member may see, with the app''s rules (visible share, viewport share, minimum stretch, scroll settle share, 20270118000000). The request id makes a retry return the same session. Not for your own posts, videos (they use video sessions) or posts already qualified. Refused while the switch is off. Records no award.';
revoke all on function public.app_reading_session_start(uuid, uuid) from public, anon;
grant execute on function public.app_reading_session_start(uuid, uuid) to authenticated;
