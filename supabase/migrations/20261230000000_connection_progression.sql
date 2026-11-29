-- SP-GAM-002 Unified Connection and Rewards Progression (database and API
-- core). Review guide: docs/REWARDS.md, privacy: docs/CONNECTION-SCORE-PRIVACY.md.
--
-- Held for member Production (supabase/members-held-migrations.txt) until the
-- founder approves it there. Everything stays SIMULATED: nothing here is
-- money, a balance anyone can withdraw, or a financial state.
--
-- 1. A new point rule version, gam2-v1, made active. The d6-v1 rows and every
--    historical ledger row are untouched: no repricing, no reset, no backfill.
--    Recognition (never redeemable), general / Clique:
--      like 1/5, save 2/10, meaningful comment 3/15, repost 5/25,
--      eligible external share 5/25, original post 10 (no Clique),
--      qualified referral recognition 20 (no Clique).
--    Clique: exactly 5x, when the post's author is in the engaging member's
--    Clique at the time of the contribution, and that Clique membership is at
--    least clique_min_age old (default 24 hours, pending founder approval), so
--    add, engage, remove earns nothing extra.
-- 2. New award sources: a like (once per member and post, by source key; an
--    unlike and a new like never award again) and publishing an original post
--    (once per post, an active member's live post; the author deleting it
--    reverses the points, a moderator hiding it is reversed and restored by
--    the existing moderation path).
-- 3. Qualified referrals. The reward-eligible (redeemable) referral award, its
--    founder review, budget, settlement, allocation and every financial state
--    are unchanged, and the redeemable amount stays a rule value
--    (sim.point_rules, 100 in gam2-v1 as in d6-v1). A separate 20-point
--    recognition award is written when the founder approves the referral, and
--    reversed if the referral is later rejected or reversed. Manual founder
--    approval stays; there is no automated qualification.
--    TARGET (founder, Nov 29): ONE Connection Points system with a single 20
--    CP referral award, whose financial eligibility the founder decides before
--    Production. Keeping the 100 reward-eligible award beside the 20
--    recognition is a temporary, staging-only compatibility arrangement, not
--    the permanent member-facing model.
-- 4. Integrity: never for your own content; one award per source key; daily
--    limits per action (America/Toronto day) including likes (50) and posts
--    (5); a per-pair limit (default 10 awarded interactions a day from one
--    member on one author's posts); the meaningful comment rule (20 visible
--    characters) unchanged; corrections are reversal rows; every row names its
--    rule version and whether the Clique multiplier applied.
-- 5. Connection Score: cumulative recognition (non-redeemable) points net of
--    reversals, from the ledger. Reward-eligible points and settlements never
--    enter it. Levels are data (sim.connection_levels, versioned). The
--    qualification target (2500) is display only: it unlocks nothing and
--    nothing financial reads it.
-- 6. API: app_connection_progress, app_points_schedule, app_latest_award,
--    app_member_connection (behind the new profile_scores switch, OFF; members
--    only, never visitors), app_my_referral_journey (counts only) and the
--    founder's app_founder_connection_overview (aggregates, testers excluded).
--    Nothing here is read by feeds, discovery, ranking or advertising, and
--    there are no leaderboards.
--
-- Uses nothing that only the held migrations (20261223000000 to
-- 20261227000000) create, so it can later be released on its own.

-- ---------------------------------------------------------------------------
-- 1. Rules

alter table sim.point_rules drop constraint point_rules_action_check;
alter table sim.point_rules add constraint point_rules_action_check
  check (action in ('meaningful_comment', 'save', 'repost', 'external_share', 'qualified_referral', 'own_audience_referral',
                    'follow', 'clique', 'like', 'ad_view', 'original_post', 'qualified_referral_recognition'));
alter table sim.point_rules
  add column clique_points integer check (clique_points is null or clique_points > 0),
  add column label text check (label is null or char_length(label) between 1 and 60),
  add column display_order smallint;
comment on column sim.point_rules.clique_points is 'Points when the Clique multiplier applies (20261230000000). Null: no Clique rate.';
comment on column sim.point_rules.label is 'The member-facing name in the points schedule (20261230000000). Null: not listed.';

insert into sim.point_rules (version, action, points, redeemable, daily_cap, clique_points, label, display_order) values
  ('gam2-v1', 'like',                           1,   false, 50,   5,    'Like',                    1),
  ('gam2-v1', 'save',                           2,   false, 20,   10,   'Save',                    2),
  ('gam2-v1', 'meaningful_comment',             3,   false, 20,   15,   'Meaningful comment',      3),
  ('gam2-v1', 'repost',                         5,   false, 10,   25,   'Repost',                  4),
  ('gam2-v1', 'external_share',                 5,   false, 10,   25,   'External share',          5),
  ('gam2-v1', 'original_post',                  10,  false, 5,    null, 'Original post',           6),
  -- Written only on the founder's approval of a qualified referral (capped by that referral's own limit).
  ('gam2-v1', 'qualified_referral_recognition', 20,  false, null, null, 'Qualified referral',      7),
  -- Unchanged from d6-v1: the reward-eligible referral (temporary, staging compatibility; see the header),
  -- the own-audience recognition, and the actions that earn nothing.
  ('gam2-v1', 'qualified_referral',             100, true,  5,    null, null,                      null),
  ('gam2-v1', 'own_audience_referral',          20,  false, 5,    null, null,                      null),
  ('gam2-v1', 'follow',                         0,   false, null, null, null,                      null),
  ('gam2-v1', 'clique',                         0,   false, null, null, null,                      null),
  ('gam2-v1', 'ad_view',                        0,   false, null, null, null,                      null);

create table sim.connection_rules (
  version              text primary key check (version ~ '^[a-z0-9][a-z0-9._-]{0,31}$'),
  clique_multiplier    integer not null check (clique_multiplier >= 1),
  clique_min_age       interval not null check (clique_min_age >= interval '0'),
  pair_daily_cap       integer not null check (pair_daily_cap > 0),
  qualification_target integer not null check (qualification_target > 0),
  time_zone            text not null,
  source               text not null check (char_length(source) between 3 and 300),
  created_at           timestamptz not null default pg_catalog.now()
);
comment on table sim.connection_rules is 'SP-GAM-002 settings per point rule version: the Clique multiplier, how old a Clique membership must be to count, the per-pair daily limit, the display-only qualification target and the day used for daily limits. Append-only: a change is a new version.';
insert into sim.connection_rules (version, clique_multiplier, clique_min_age, pair_daily_cap, qualification_target, time_zone, source)
values ('gam2-v1', 5, interval '24 hours', 10, 2500, 'America/Toronto',
        'SP-GAM-002 defaults; Clique minimum age, per-pair limit and like/post daily limits pending founder approval');

create table sim.connection_levels (
  version    text not null references sim.connection_rules (version),
  level      integer not null check (level >= 1),
  name       text not null check (char_length(name) between 1 and 40),
  threshold  integer not null check (threshold >= 0),
  primary key (version, level),
  unique (version, threshold),
  constraint first_level_from_zero check (level <> 1 or threshold = 0)
);
comment on table sim.connection_levels is 'Connection Score levels per rule version (display only: a level unlocks nothing financial). Append-only.';
insert into sim.connection_levels (version, level, name, threshold) values
  ('gam2-v1', 1, 'Member', 0),
  ('gam2-v1', 2, 'Connector', 100),
  ('gam2-v1', 3, 'Contributor', 500),
  ('gam2-v1', 4, 'Influencer', 2500),
  ('gam2-v1', 5, 'Ambassador', 10000),
  ('gam2-v1', 6, 'Champion', 25000);

create trigger connection_rules_append_only before update or delete on sim.connection_rules
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
create trigger connection_levels_append_only before update or delete on sim.connection_levels
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- Whether the Clique multiplier applied to an award (false for every earlier row).
alter table sim.points_ledger add column clique boolean not null default false;
comment on column sim.points_ledger.clique is 'The Clique multiplier applied (20261230000000). False for every earlier entry.';

update sim.reward_settings set rule_version = 'gam2-v1', updated_at = pg_catalog.now(), updated_by = 'migration:20261230000000' where id;

-- The start of today in a time zone.
create function sim.day_start(p_time_zone text)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select pg_catalog.date_trunc('day', pg_catalog.now() at time zone p_time_zone) at time zone p_time_zone;
$$;
revoke all on function sim.day_start(text) from public, anon, authenticated;

-- The connection settings in force: those of the active rule version, or the latest ones.
create function sim.connection_settings()
returns sim.connection_rules
language sql
stable
security definer
set search_path = ''
as $$
  select c.* from sim.connection_rules c
  order by (c.version = (select s.rule_version from sim.reward_settings s where s.id)) desc, c.created_at desc, c.version desc
  limit 1;
$$;
revoke all on function sim.connection_settings() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Awarding (sim.award keeps its signature, the L4 lock and the restoration rule)

create or replace function sim.award(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.reward_settings%rowtype;
  v_rule sim.point_rules%rowtype;
  v_conn sim.connection_rules%rowtype;
  v_since timestamptz;
  v_today integer;
  v_month integer;
  v_clique boolean := false;
  v_points integer;
begin
  select * into v_set from sim.reward_settings where id;
  if v_set.paused or p_member is null then
    return;
  end if;
  select * into v_rule from sim.point_rules r where r.version = v_set.rule_version and r.action = p_action;
  if not found or v_rule.points = 0 then
    return;
  end if;
  -- Never for your own content or yourself.
  if p_creator is not null and p_creator = p_member then
    return;
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = p_key) then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:' || p_member::text, 0));
  -- SP-GAM-002 versions name their day (America/Toronto); earlier versions keep the server day.
  select * into v_conn from sim.connection_rules c where c.version = v_set.rule_version;
  v_since := case when v_conn.version is not null then sim.day_start(v_conn.time_zone) else pg_catalog.date_trunc('day', pg_catalog.now()) end;
  if v_rule.daily_cap is not null then
    select count(*) into v_today from sim.points_ledger l
    where l.member_id = p_member and l.action = p_action and l.reverses is null
      and l.created_at >= v_since
      -- A restoration corrects an earlier entry; it is not a new contribution (20261209000000).
      and l.source_key not like 'restored:%';
    if v_today >= v_rule.daily_cap then
      return;
    end if;
  end if;
  if v_conn.version is not null and v_rule.clique_points is not null and p_creator is not null then
    -- Reciprocal farming: at most pair_daily_cap awarded interactions a day from one member on one author's posts.
    select count(*) into v_today from sim.points_ledger l
    where l.member_id = p_member and l.creator_id = p_creator and l.reverses is null
      and l.created_at >= v_since and l.source_key not like 'restored:%'
      and l.action in (select r.action from sim.point_rules r where r.version = v_set.rule_version and r.clique_points is not null);
    if v_today >= v_conn.pair_daily_cap then
      return;
    end if;
    -- The Clique multiplier: the author is in the member's Clique, and has been for at least clique_min_age.
    v_clique := exists (select 1 from social.clique_members m
                        where m.fan_id = p_member and m.creator_id = p_creator and m.removed_at is null
                          and m.added_at <= pg_catalog.now() - v_conn.clique_min_age);
  end if;
  v_points := case when v_clique then v_rule.clique_points else v_rule.points end;
  if v_rule.redeemable then
    -- One redeemable award at a time across members, so the monthly budget can't be overshot.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:redeemable', 0));
    select coalesce(sum(l.points), 0) into v_month from sim.points_ledger l
    where l.redeemable and l.reverses is null and l.created_at > pg_catalog.date_trunc('month', pg_catalog.now());
    if v_month + v_points > v_set.monthly_redeemable_cap then
      return;
    end if;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique)
  values (p_member, p_action, v_points, v_rule.redeemable,
          case when v_rule.redeemable then 'pending_review' else 'recognized' end,
          v_set.rule_version, p_key, p_creator, p_post, v_clique)
  on conflict (source_key) do nothing;
end;
$$;
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- Likes and original posts.
create function sim.capture_connection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author uuid;
begin
  if tg_table_name = 'likes' then
    -- Once per member and post: an unlike keeps the award, a new like never adds one.
    select p.author_id into v_author from social.posts p where p.id = new.post_id and p.deleted_at is null;
    if found then
      perform sim.award(new.user_id, 'like', 'like:' || new.user_id || ':' || new.post_id, v_author, new.post_id);
    end if;
  elsif tg_table_name = 'posts' then
    if tg_op = 'INSERT' then
      -- An eligible post: live, by a member with active access.
      if new.deleted_at is null and new.hidden_at is null
         and exists (select 1 from ops.member_access a where a.user_id = new.author_id and a.status = 'active'
                     and (a.expires_at is null or a.expires_at > pg_catalog.now())) then
        perform sim.award(new.author_id, 'original_post', 'post:' || new.id, null, new.id);
      end if;
    elsif old.deleted_at is null and new.deleted_at is not null and new.hidden_at is null then
      -- Deleted by its author. A moderator's hide (hidden_at) is reversed, and restored, by app_mod_hide and app_mod_restore.
      perform sim.reverse('post:' || new.id, 'post-deleted:' || new.id);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function sim.capture_connection() from public, anon, authenticated;
create trigger rewards_likes after insert on social.likes
for each row execute function sim.capture_connection();
create trigger rewards_posts after insert or update of deleted_at on social.posts
for each row execute function sim.capture_connection();

-- The recognition for a qualified referral follows the founder's review of the
-- reward-eligible award: written on approval, reversed on a rejection or reversal.
create function sim.referral_recognition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' then
    perform sim.award(new.member_id, 'qualified_referral_recognition', 'referral-recognition:' || new.reverses, null, null);
  elsif new.status in ('rejected', 'reversal') then
    perform sim.reverse('referral-recognition:' || new.reverses, 'referral-recognition-reversed:' || new.id);
  end if;
  return null;
end;
$$;
revoke all on function sim.referral_recognition() from public, anon, authenticated;
create trigger rewards_referral_recognition after insert on sim.points_ledger
for each row when (new.action = 'qualified_referral' and new.reverses is not null)
execute function sim.referral_recognition();

-- ---------------------------------------------------------------------------
-- 3. Connection Score and levels

-- Cumulative recognition points net of reversals. Reward-eligible points,
-- reviews and settlements are never part of it.
create function sim.connection_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(coalesce(sum(l.points), 0), 0)::bigint from sim.points_ledger l
  where l.member_id = p_member and not l.redeemable;
$$;
revoke all on function sim.connection_score(uuid) from public, anon, authenticated;

-- The level for a score, the next one and the progress between them (display only).
create function sim.connection_level(p_score bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with v as (select (sim.connection_settings()).version as version),
  cur as (select l.* from sim.connection_levels l, v where l.version = v.version and l.threshold <= greatest(p_score, 0)
          order by l.threshold desc limit 1),
  nxt as (select l.* from sim.connection_levels l, v where l.version = v.version and l.threshold > greatest(p_score, 0)
          order by l.threshold limit 1)
  select pg_catalog.jsonb_build_object(
    'level', (select cur.level from cur),
    'level_name', (select cur.name from cur),
    'threshold', (select cur.threshold from cur),
    'next_level', (select nxt.level from nxt),
    'next_name', (select nxt.name from nxt),
    'next_threshold', (select nxt.threshold from nxt),
    'remaining', (select nxt.threshold - greatest(p_score, 0) from nxt),
    'progress_pct', coalesce((select least(100, greatest(0, ((greatest(p_score, 0) - cur.threshold) * 100 / (nxt.threshold - cur.threshold))::integer))
                              from cur, nxt), 100));
$$;
revoke all on function sim.connection_level(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The switch for scores on other members' profiles (off)

alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores'));
insert into ops.feature_switches (feature, enabled) values ('profile_scores', false);

-- ---------------------------------------------------------------------------
-- 5. Member functions

create function public.app_connection_progress()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_conn sim.connection_rules := sim.connection_settings();
  v_score bigint := sim.connection_score(v_uid);
  v_level jsonb := sim.connection_level(v_score);
begin
  return pg_catalog.jsonb_build_object(
    'score', v_score,
    'today', coalesce((select sum(l.points) from sim.points_ledger l
                       where l.member_id = v_uid and not l.redeemable and l.reverses is null and l.points > 0
                         and l.source_key not like 'restored:%' and l.created_at >= sim.day_start(v_conn.time_zone)), 0),
    'level', v_level -> 'level',
    'level_name', v_level -> 'level_name',
    'next_level', v_level -> 'next_level',
    'next_name', v_level -> 'next_name',
    'next_threshold', v_level -> 'next_threshold',
    'remaining', v_level -> 'remaining',
    'progress_pct', v_level -> 'progress_pct',
    -- Display only: reaching it unlocks nothing (no qualification, eligibility or financial state).
    'qualification_target', v_conn.qualification_target,
    'clique_multiplier', v_conn.clique_multiplier,
    'levels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', l.level, 'name', l.name, 'threshold', l.threshold) order by l.level)
               from sim.connection_levels l where l.version = v_conn.version));
end;
$$;
comment on function public.app_connection_progress() is 'The member''s own Connection Score (cumulative recognition points net of reversals; reward-eligible points never count), today''s recognition points (America/Toronto), level and progress. The qualification target is display only.';

create function public.app_points_schedule()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version text := (select s.rule_version from sim.reward_settings s where s.id);
begin
  perform v_uid;
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'action', case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end,
             'label', r.label,
             'general', r.points,
             'clique', r.clique_points,
             -- The referral recognition follows the reviewed referral, so it has that referral's daily limit.
             'daily_limit', coalesce(r.daily_cap, case when r.action = 'qualified_referral_recognition'
                                                       then (select q.daily_cap from sim.point_rules q where q.version = r.version and q.action = 'qualified_referral') end))
           order by r.display_order, r.action)
         from sim.point_rules r where r.version = v_version and r.label is not null and not r.redeemable and r.points > 0), '[]'::jsonb);
end;
$$;
comment on function public.app_points_schedule() is 'The recognition points schedule in force: general and Clique points and the daily limit of each action.';

create function public.app_latest_award(p_post uuid, p_action text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_award sim.points_ledger%rowtype;
  v_state text;
begin
  if p_post is null or p_action is null
     or p_action not in ('like', 'save', 'meaningful_comment', 'repost', 'external_share', 'original_post') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_award from sim.points_ledger l
  where l.member_id = v_uid and l.action = p_action and l.post_id = p_post and l.reverses is null
    and l.source_key not like 'restored:%'
  order by l.id desc limit 1;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'none', 'points', 0, 'clique', false);
  end if;
  -- The award as it stands now (a reversal or a hide leaves nothing; a restoration brings it back).
  v_state := sim.award_state(v_award.id);
  if v_state = 'reversal' and exists (select 1 from sim.points_ledger r where r.member_id = v_uid and r.post_id = p_post
                                       and r.action = p_action and r.reverses is null and r.points > 0
                                       and r.source_key like 'restored:%' || v_award.source_key
                                       and sim.award_state(r.id) = 'recognized') then
    v_state := 'recognized';
  end if;
  return pg_catalog.jsonb_build_object(
    'status', case v_state when 'recognized' then 'recognized' when 'pending_review' then 'pending_review' else 'none' end,
    'points', case when v_state in ('recognized', 'pending_review') then v_award.points else 0 end,
    'clique', v_state in ('recognized', 'pending_review') and v_award.clique);
end;
$$;
comment on function public.app_latest_award(uuid, text) is 'The caller''s own latest award for a post and action, as the server recorded it (recognized, pending review or none), with its points and whether the Clique multiplier applied.';

create function public.app_member_connection(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_score bigint;
  v_level jsonb;
begin
  perform v_uid;
  -- Off until the founder approves scores on profiles (docs/CONNECTION-SCORE-PRIVACY.md).
  if not ops.feature_on('profile_scores') or p_member is null then
    return null;
  end if;
  -- Only another active member the caller may see (no block either way, not suspended).
  if not exists (select 1 from social.visible_members m where m.id = p_member)
     or not exists (select 1 from ops.member_access a where a.user_id = p_member and a.status = 'active'
                    and (a.expires_at is null or a.expires_at > pg_catalog.now())) then
    return null;
  end if;
  v_score := sim.connection_score(p_member);
  v_level := sim.connection_level(v_score);
  -- The score and level only: never earnings, reward-eligible points, allocations, ledger detail or review data.
  return pg_catalog.jsonb_build_object(
    'score', v_score,
    'level', v_level -> 'level',
    'level_name', v_level -> 'level_name',
    'next_threshold', v_level -> 'next_threshold',
    'progress_pct', v_level -> 'progress_pct');
end;
$$;
comment on function public.app_member_connection(uuid) is 'Another active member''s Connection Score and level, for signed-in members only, while the profile_scores switch is on (off by default). Nothing financial.';

create function public.app_my_referral_journey()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return (
    with r as (
      select r.user_id,
             exists (select 1 from auth.users u where u.id = r.user_id and u.email_confirmed_at is not null) as verified,
             (select sim.award_state(l.id) from sim.points_ledger l
              where l.source_key = 'referral:' || r.user_id::text and l.member_id = v_uid and l.reverses is null) as state
      from ops.registrations r
      where r.referrer_id = v_uid and r.kind = 'referral'
    )
    select pg_catalog.jsonb_build_object(
      'registered', count(*),
      'email_verified', count(*) filter (where r.verified),
      'pending_qualification', count(*) filter (where r.verified and r.state is null),
      'qualified_pending_review', count(*) filter (where r.state = 'pending_review'),
      'points_awarded', count(*) filter (where r.state in ('approved', 'settled', 'recognized')),
      'rejected', count(*) filter (where r.state in ('rejected', 'reversal')))
    from r);
end;
$$;
comment on function public.app_my_referral_journey() is 'Counts only, never identities: people who registered through the caller''s referral link, verified their email, await qualification, await the founder''s review, earned points, or were rejected.';

-- ---------------------------------------------------------------------------
-- 6. Founder

create function public.app_founder_connection_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_conn sim.connection_rules := sim.connection_settings();
begin
  perform v_uid;
  return pg_catalog.jsonb_build_object(
    'generated_at', pg_catalog.now(),
    'rule_version', (select s.rule_version from sim.reward_settings s where s.id),
    'settings', pg_catalog.jsonb_build_object(
      'clique_multiplier', v_conn.clique_multiplier,
      'clique_min_age_hours', (extract(epoch from v_conn.clique_min_age) / 3600)::integer,
      'pair_daily_cap', v_conn.pair_daily_cap,
      'qualification_target', v_conn.qualification_target,
      'time_zone', v_conn.time_zone,
      'source', v_conn.source,
      'profile_scores', ops.feature_on('profile_scores')),
    -- Recognition awards by action, net of reversals. Test accounts excluded.
    'actions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                  'action', x.action, 'awards', x.awards, 'clique_awards', x.clique_awards, 'reversals', x.reversals, 'net_points', x.net_points)
                  order by x.action)
               from (select l.action,
                            count(*) filter (where l.reverses is null and l.points > 0) as awards,
                            count(*) filter (where l.reverses is null and l.points > 0 and l.clique) as clique_awards,
                            count(*) filter (where l.reverses is not null and l.points < 0) as reversals,
                            sum(l.points) as net_points
                     from sim.points_ledger l
                     where not l.redeemable
                       and not exists (select 1 from ops.member_access a where a.user_id = l.member_id and a.cohort = 'tester')
                     group by l.action) x), '[]'::jsonb),
    -- Active members by level (testers and the founder excluded). Counts only.
    'levels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', lv.level, 'name', lv.name, 'threshold', lv.threshold,
                 'members', (select count(*) from ops.member_access a
                             where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now())
                               and a.cohort not in ('tester', 'founder')
                               and (sim.connection_level(sim.connection_score(a.user_id)) ->> 'level')::integer = lv.level))
                 order by lv.level)
               from sim.connection_levels lv where lv.version = v_conn.version));
end;
$$;
comment on function public.app_founder_connection_overview() is 'Founder: recognition awards by action (with Clique awards and reversals) and active members by Connection level, test accounts excluded. Aggregates only.';

-- ---------------------------------------------------------------------------
-- Privileges: members only, never visitors; sim stays service-role only.

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.app_connection_progress()',
    'public.app_points_schedule()',
    'public.app_latest_award(uuid, text)',
    'public.app_member_connection(uuid)',
    'public.app_my_referral_journey()',
    'public.app_founder_connection_overview()'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
revoke all on table sim.connection_rules, sim.connection_levels from public, anon, authenticated;
alter table sim.connection_rules enable row level security;
alter table sim.connection_levels enable row level security;
