-- SP-GAM-002 / SP-GAM-003 "The Splitpost Connection Economy" (database and
-- API core). Review guide: docs/REWARDS.md; privacy: docs/CONNECTION-SCORE-PRIVACY.md;
-- video completion: docs/VIDEO-COMPLETION.md.
--
-- Principle (founder): make genuine participation easy to reward and
-- artificial participation difficult to profit from.
--
-- Held for member Production (supabase/members-held-migrations.txt) until the
-- founder approves it there. Everything stays SIMULATED: no money is
-- collected, held or paid, and Connection Points (CP) have no fixed value.
-- No historical row is converted, repriced or backfilled.
--
-- 1. One currency, behind one setting. sim.reward_settings.unified_economy
--    (default FALSE, changed only with ops.set_economy_setting: SQL Editor,
--    actor and reason, recorded in sim.economy_events).
--      false: new-schedule awards are recognition (not redeemable), the
--             reward-eligible 100-point referral and every financial path
--             behave exactly as before, and the founder's approval of a
--             referral adds a 20 CP recognition.
--      true:  (staging acceptance) every new award takes part in the
--             revenue-funded economy (economy = true), subject to
--             qualification, integrity holds and settlement; the separate 100
--             reward-eligible referral is no longer issued: a qualified
--             referral is ONE 20 CP award, pending the founder's approval.
--             Original-post CP joins the fan pool only if
--             original_posts_in_pool is also true (default false, a founder
--             decision).
-- 2. Schedule gam2-v1 (general / Clique / rewarded actions a day): like 0
--    (founder, Nov 29: interest, not a connection; the row stays), save
--    2/10/5, meaningful comment 3/15/5, qualified video
--    completion 3/15/5, repost 5/25/3, verified external share 5/25/3,
--    qualified referral 20/-/2; original posts 0 (founder proposal: no
--    automatic publishing points; the rule row stays). Follows, Clique, post
--    opens and ads earn nothing. At most 200 CP a member a day, and at most
--    100 CP a day from one creator's content (proposed default). Past a limit
--    the action still happens; it just isn't rewarded (recorded in
--    sim.unrewarded, so it is never rewarded later either).
-- 3. Clique 5x only while the creator has been in the engaging member's Clique
--    continuously for at least 24 hours (removing and re-adding restarts it;
--    decided at the time of the contribution, never retroactively). Reposts
--    target the original post, so engagement is attributed to it and its creator.
-- 4. Qualified video completion: a server-issued playback session; the client
--    reports the intervals it played while the page was visible; the server
--    requires 90% coverage of the server-known duration, at least 10 seconds of
--    video, and no more reported playback than real elapsed time. Once per
--    member and video. Client-reported playback is never proof of attention.
-- 5. Verified external share: the click alone earns nothing. A share link
--    (app_share_link) earns only when a different signed-in member opens it
--    (app_open_shared) AND then engages with the post (a save, meaningful
--    comment, video completion or repost; a like is not engagement enough),
--    once per sharer and post.
-- 6. Integrity: one rewarded action per member, post and action (undo and
--    redo never re-award); never your own content; meaningful and
--    non-duplicate comments (the same text by the same member within 7 days
--    earns once); original posts only, not repeated text; atomic, idempotent
--    awards by source key; reversals and corrections as new rows; targeted
--    award holds; deterministic integrity flags for founder review (no
--    automatic punishment, no device fingerprinting, no new personal data).
-- 7a. Qualification (founder decision, Nov 29; unified economy only). All
--    legitimate CP takes part from day one and settles monthly whatever the
--    member's qualification. A member's settled allocations stay LOCKED until
--    their qualifying score (the lifetime score less points on integrity
--    hold, sim.qualifying_score) reaches 2,500 CP (recorded once as a consumer
--    qualification with basis connection_score) AND the founder approves it
--    after integrity review (app_founder_decide_connection_qualification, the
--    existing sim.qualification_decisions). Approval unlocks 100% of the
--    accumulated settled allocations not on hold (sim.release_qualified);
--    later months unlock as they settle. A rejection keeps them locked
--    (restorable after appeal by the existing decision function). Holds and
--    corrections still lock specific amounts or the account. Levels are
--    recognition only; no percentages by level.
-- 7. Connection Score: lifetime legitimate CP, each contribution once
--    (legacy reward-eligible referral points are not counted beside their
--    recognition). Settlement never reduces it. Levels 0/100/500/2500/10000/
--    25000; the 2500 qualification target is display only: nothing financial
--    reads it, and sim.qualifications is untouched.
-- 8. Economy unchanged: 40/20/40, feed ads to Splitpost, a revenue-funded pool,
--    value = open pool / points in the pool. Monthly settlement (the existing
--    close): every award settles at most once (a unique index); a month
--    closes once; without funds nothing is settled and every point carries
--    forward (already true); with the unified economy no award is settled at
--    zero value and rounding remainders stay in the pool for the next month
--    (never more than the pool is allocated). The lifetime score never
--    resets and points never expire.
-- 9. API: app_connection_progress, app_points_schedule, app_latest_award,
--    app_member_connection (profile_scores switch, OFF; members only),
--    app_my_referral_journey, app_video_session_start/report,
--    app_share_link, app_open_shared; founder: app_founder_connection_overview,
--    app_founder_points_reconciliation, app_founder_integrity_scan,
--    app_founder_integrity_flags, app_founder_hold_award, app_founder_release_award.
--    Nothing here is read by feeds, discovery, ranking or advertising. No leaderboards.
--
-- Uses nothing that only the held migrations (20261223000000 to
-- 20261227000000) create, so it can later be released on its own.

-- ---------------------------------------------------------------------------
-- 1. Settings and rules

alter table sim.reward_settings
  add column unified_economy boolean not null default false,
  add column original_posts_in_pool boolean not null default false;
comment on column sim.reward_settings.unified_economy is 'SP-GAM-003: one currency. False (default): new awards are recognition and every financial path is as before. True: new awards take part in the revenue-funded economy. Changed only by ops.set_economy_setting.';
comment on column sim.reward_settings.original_posts_in_pool is 'SP-GAM-003: whether original-post CP joins the fan pool in the unified economy (default false, a founder decision).';

create table sim.economy_events (
  id          bigint generated always as identity primary key,
  setting     text not null check (setting in ('unified_economy', 'original_posts_in_pool')),
  value       boolean not null,
  actor       text not null check (actor ~ '^[a-z][a-z0-9._-]{1,39}$'),
  reason      text not null check (char_length(reason) between 3 and 300),
  changed_at  timestamptz not null default pg_catalog.now()
);
comment on table sim.economy_events is 'Every change of the economy settings: who, why, when. Append-only.';
create trigger economy_events_append_only before update or delete on sim.economy_events
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

alter table sim.point_rules drop constraint point_rules_action_check;
alter table sim.point_rules add constraint point_rules_action_check
  check (action in ('meaningful_comment', 'save', 'repost', 'external_share', 'qualified_referral', 'own_audience_referral',
                    'follow', 'clique', 'like', 'ad_view', 'original_post', 'qualified_referral_recognition', 'video_completion',
                    'post_open'));
alter table sim.point_rules
  add column clique_points integer check (clique_points is null or clique_points > 0),
  add column label text check (label is null or char_length(label) between 1 and 60),
  add column display_order smallint;
comment on column sim.point_rules.clique_points is 'Points when the Clique multiplier applies (20261230000000). Null: no Clique rate.';
comment on column sim.point_rules.label is 'The member-facing name in the points schedule (20261230000000). Null: not listed.';

insert into sim.point_rules (version, action, points, redeemable, daily_cap, clique_points, label, display_order) values
  -- Founder (Nov 29): a like shows interest, not a meaningful connection: 0 CP, general and Clique.
  ('gam2-v1', 'like',                           0,   false, 10,   null, 'Like',                    1),
  ('gam2-v1', 'save',                           2,   false, 5,    10,   'Save',                    2),
  ('gam2-v1', 'meaningful_comment',             3,   false, 5,    15,   'Meaningful comment',      3),
  ('gam2-v1', 'video_completion',               3,   false, 5,    15,   'Video completion',        4),
  ('gam2-v1', 'repost',                         5,   false, 3,    25,   'Repost',                  5),
  ('gam2-v1', 'external_share',                 5,   false, 3,    25,   'Verified external share', 6),
  -- Founder proposal: no automatic publishing points (0 CP); the row stays so it can be turned on in a later version.
  ('gam2-v1', 'original_post',                  0,   false, 2,    null, 'Original post',           7),
  -- The qualified referral: 20 CP, 2 a day. Without the unified economy it is the recognition
  -- written on the founder's approval of the reward-eligible referral below; with it, the one award.
  ('gam2-v1', 'qualified_referral_recognition', 20,  false, 2,    null, 'Qualified referral',      8),
  -- Unchanged from d6-v1 (used only while unified_economy is false): the reward-eligible referral,
  -- a rule value (temporary staging compatibility; see the header), and own-audience recognition.
  ('gam2-v1', 'qualified_referral',             100, true,  5,    null, null,                      null),
  ('gam2-v1', 'own_audience_referral',          20,  false, 5,    null, null,                      null),
  ('gam2-v1', 'follow',                         0,   false, null, null, null,                      null),
  ('gam2-v1', 'clique',                         0,   false, null, null, null,                      null),
  ('gam2-v1', 'post_open',                      0,   false, null, null, null,                      null),
  ('gam2-v1', 'ad_view',                        0,   false, null, null, null,                      null);

create table sim.connection_rules (
  version              text primary key check (version ~ '^[a-z0-9][a-z0-9._-]{0,31}$'),
  clique_multiplier    integer not null check (clique_multiplier >= 1),
  clique_min_age       interval not null check (clique_min_age >= interval '0'),
  daily_issuance_cap   integer not null check (daily_issuance_cap > 0),
  creator_daily_cap    integer not null check (creator_daily_cap > 0),
  qualification_target integer not null check (qualification_target > 0),
  video_required_share numeric(3, 2) not null check (video_required_share > 0 and video_required_share <= 1),
  video_min_seconds    integer not null check (video_min_seconds >= 1),
  share_requires_verification boolean not null,
  duplicate_window     interval not null check (duplicate_window >= interval '0'),
  time_zone            text not null,
  source               text not null check (char_length(source) between 3 and 300),
  created_at           timestamptz not null default pg_catalog.now()
);
comment on table sim.connection_rules is 'SP-GAM-002/003 settings per point rule version: Clique multiplier and minimum age, the daily issuance and per-creator limits, the display-only qualification target, video completion and share verification rules, the duplicate window and the day used for limits. Append-only: a change is a new version.';
insert into sim.connection_rules (version, clique_multiplier, clique_min_age, daily_issuance_cap, creator_daily_cap, qualification_target,
                                  video_required_share, video_min_seconds, share_requires_verification, duplicate_window, time_zone, source)
values ('gam2-v1', 5, interval '24 hours', 200, 100, 2500, 0.90, 10, true, interval '7 days', 'America/Toronto',
        'SP-GAM-003 schedule; per-creator limit 100 CP a day, video minimum 10 seconds and duplicate window 7 days pending founder approval');

-- How a qualification was reached: the journey goals (SP-PRG-001), or the
-- lifetime Connection Score under the unified economy (SP-GAM-003).
alter table sim.qualifications add column basis text not null default 'goals' check (basis in ('goals', 'connection_score'));
comment on column sim.qualifications.basis is 'goals: the SP-PRG-001 journey goals. connection_score: a lifetime Connection Score at the target, in good standing, under the unified economy (20261230000000); still needs the founder''s approval.';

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

alter table sim.points_ledger
  add column clique boolean not null default false,
  add column economy boolean not null default false;
comment on column sim.points_ledger.clique is 'The Clique multiplier applied (20261230000000). False for every earlier entry.';
-- Each award settles at most once, whatever path settles it.
create unique index points_ledger_settled_once on sim.points_ledger (reverses) where status = 'settled';
comment on column sim.points_ledger.economy is 'Written under the unified economy (SP-GAM-003): this CP takes part in the revenue-funded economy. False for every earlier entry.';

-- Actions that happened but were not rewarded (a limit, a duplicate). The
-- source key is taken, so the same action is never rewarded later.
create table sim.unrewarded (
  source_key   text primary key,
  member_id    uuid references auth.users (id) on delete cascade,
  action       text not null,
  post_id      uuid,
  creator_id   uuid references auth.users (id) on delete set null,
  reason       text not null check (reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit', 'duplicate_comment',
                                                'repetitive_post', 'already_rewarded')),
  rule_version text not null,
  created_at   timestamptz not null default pg_catalog.now()
);
comment on table sim.unrewarded is 'Contributions that were not rewarded, and why (a daily, issuance or per-creator limit, a duplicate comment, repeated post text). Append-only; nothing personal beyond the ledger''s own fields.';
create index unrewarded_by_member on sim.unrewarded (member_id, created_at desc);
create trigger unrewarded_append_only before update or delete on sim.unrewarded
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- Targeted holds on single unified-economy awards (suspicious activity). A hold pauses; it never takes anything.
create table sim.award_holds (
  award_id   bigint primary key references sim.points_ledger (id),
  reason     text not null check (char_length(reason) between 3 and 500),
  placed_by  text not null,
  placed_at  timestamptz not null default pg_catalog.now()
);
create table sim.award_hold_releases (
  award_id     bigint primary key references sim.award_holds (award_id),
  reason       text not null check (char_length(reason) between 3 and 500),
  released_by  text not null,
  released_at  timestamptz not null default pg_catalog.now()
);
comment on table sim.award_holds is 'Founder holds on single unified-economy awards: held CP stays in the lifetime score but is kept out of the pool and settlement until released. Append-only.';
create trigger award_holds_append_only before update or delete on sim.award_holds
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
create trigger award_hold_releases_append_only before update or delete on sim.award_hold_releases
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- Deterministic integrity flags, for the founder's review (never an automatic penalty).
create table sim.integrity_flags (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind in ('reciprocal_engagement', 'pair_concentration', 'referral_lockstep', 'repetitive_content', 'artificial_playback')),
  member_id  uuid references auth.users (id) on delete cascade,
  other_id   uuid references auth.users (id) on delete set null,
  day        date not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);
create unique index integrity_flags_once on sim.integrity_flags (kind, member_id, coalesce(other_id, '00000000-0000-0000-0000-000000000000'::uuid), day);
comment on table sim.integrity_flags is 'Deterministic integrity flags from existing records (no fingerprinting, no new personal data), for the founder''s review. A flag is a question, not a decision. Append-only.';
create trigger integrity_flags_append_only before update or delete on sim.integrity_flags
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

update sim.reward_settings set rule_version = 'gam2-v1', updated_at = pg_catalog.now(), updated_by = 'migration:20261230000000' where id;

-- The owner's switch for the economy settings (SQL Editor only; never callable by members or the app).
create function ops.set_economy_setting(p_actor text, p_setting text, p_value boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if p_actor is null or p_actor !~ '^[a-z][a-z0-9._-]{1,39}$' then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Name who is making the change (a short label, not an email).';
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_setting is null or p_setting not in ('unified_economy', 'original_posts_in_pool') or p_value is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_setting = 'unified_economy' then
    update sim.reward_settings set unified_economy = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
  else
    update sim.reward_settings set original_posts_in_pool = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
  end if;
  insert into sim.economy_events (setting, value, actor, reason) values (p_setting, p_value, p_actor, pg_catalog.left(v_reason, 300));
end;
$$;
revoke all on function ops.set_economy_setting(text, text, boolean, text) from public, anon, authenticated;
comment on function ops.set_economy_setting(text, text, boolean, text) is 'Owner only (SQL Editor): turns the unified economy, or original posts in the fan pool, on or off, with an actor and a reason, recorded in sim.economy_events.';

-- ---------------------------------------------------------------------------
-- 2. Helpers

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

-- Text compared for repetition: lower case, letters and digits only.
create function sim.normalized_text(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.regexp_replace(pg_catalog.lower(coalesce(p_text, '')), '[^[:alnum:]]+', '', 'g');
$$;
revoke all on function sim.normalized_text(text) from public, anon, authenticated;

create function sim.award_held(p_award bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from sim.award_holds h where h.award_id = p_award
                 and not exists (select 1 from sim.award_hold_releases r where r.award_id = h.award_id));
$$;
revoke all on function sim.award_held(bigint) from public, anon, authenticated;

-- Whether an award is in the fan pool now: approved reward-eligible points as
-- before, plus (unified economy) recognized economy CP that is not on hold.
create function sim.in_pool(p_award bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from sim.points_ledger l
                 where l.id = p_award and l.redeemable and l.reverses is null
                   and (sim.award_state(l.id) = 'approved' or (l.economy and sim.award_state(l.id) = 'recognized'))
                   and not (l.economy and sim.award_held(l.id)));
$$;
revoke all on function sim.in_pool(bigint) from public, anon, authenticated;

-- Approved reward-eligible points not yet settled, per member; with the
-- unified economy also recognized economy CP not on hold. Without economy
-- awards this is exactly the 20261205000000 definition.
create or replace function sim.outstanding()
returns table (member_id uuid, points bigint)
language sql
stable
set search_path = ''
as $$
  select l.member_id, sum(l.points)::bigint
  from sim.points_ledger l
  where l.redeemable and l.reverses is null and sim.in_pool(l.id)
  group by l.member_id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Awarding (sim.award keeps its signature, the redeemable lock and the restoration rule)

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
  v_unified boolean;
  v_since timestamptz;
  v_today integer;
  v_month integer;
  v_clique boolean := false;
  v_points integer;
  v_redeemable boolean;
  v_reason text;
  v_tracked boolean;
begin
  select * into v_set from sim.reward_settings where id;
  if v_set.paused or p_member is null then
    return;
  end if;
  select * into v_conn from sim.connection_rules c where c.version = v_set.rule_version;
  v_unified := v_set.unified_economy and v_conn.version is not null;
  -- One currency: the qualified referral is the one 20 CP award, and there is no separate recognition.
  if v_unified and p_action = 'qualified_referral_recognition' then
    return;
  end if;
  select * into v_rule from sim.point_rules r
  where r.version = v_set.rule_version
    and r.action = case when v_unified and p_action = 'qualified_referral' then 'qualified_referral_recognition' else p_action end;
  if not found or v_rule.points = 0 then
    return;
  end if;
  -- Never for your own content or yourself.
  if p_creator is not null and p_creator = p_member then
    return;
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = p_key)
     or exists (select 1 from sim.unrewarded u where u.source_key = p_key) then
    return;
  end if;
  -- A share click earns nothing under a version that verifies shares, and only such a version knows verified shares.
  if p_action = 'external_share' and ((v_conn.version is not null and v_conn.share_requires_verification and p_key like 'share:%')
                                      or (v_conn.version is null and p_key like 'share-verified:%')) then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:' || p_member::text, 0));
  -- SP-GAM versions name their day (America/Toronto); earlier versions keep the server day.
  v_since := case when v_conn.version is not null then sim.day_start(v_conn.time_zone) else pg_catalog.date_trunc('day', pg_catalog.now()) end;
  -- Contributions to posts are tracked (limits recorded, one reward per member, post and action).
  v_tracked := v_conn.version is not null and p_action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post');
  if v_tracked and p_post is not null
     and exists (select 1 from sim.points_ledger l where l.member_id = p_member and l.action = p_action and l.post_id = p_post and l.reverses is null) then
    -- Undo and redo, or a second comment on the same post, never earn again.
    return;
  end if;
  -- The recognition follows a reviewed referral, which had its own limit.
  if v_rule.daily_cap is not null and p_action <> 'qualified_referral_recognition' then
    select count(*) into v_today from sim.points_ledger l
    where l.member_id = p_member and l.action = p_action and l.reverses is null
      and l.created_at >= v_since
      -- A restoration corrects an earlier entry; it is not a new contribution (20261209000000).
      and l.source_key not like 'restored:%';
    if v_today >= v_rule.daily_cap then
      v_reason := 'daily_limit';
    end if;
  end if;
  if v_reason is null and v_conn.version is not null and v_rule.clique_points is not null and p_creator is not null then
    -- The Clique multiplier: the creator has been in the member's Clique, continuously, for at least clique_min_age.
    v_clique := exists (select 1 from social.clique_members m
                        where m.fan_id = p_member and m.creator_id = p_creator and m.removed_at is null
                          and m.added_at <= pg_catalog.now() - v_conn.clique_min_age);
  end if;
  v_points := case when v_clique then v_rule.clique_points else v_rule.points end;
  if v_reason is null and v_tracked then
    -- At most daily_issuance_cap CP a day for contributions, and creator_daily_cap from one creator's content.
    if (select coalesce(sum(l.points), 0) from sim.points_ledger l
        where l.member_id = p_member and l.reverses is null and l.points > 0 and l.created_at >= v_since
          and l.source_key not like 'restored:%'
          and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post'))
       + v_points > v_conn.daily_issuance_cap then
      v_reason := 'daily_issuance_limit';
    elsif p_creator is not null
          and (select coalesce(sum(l.points), 0) from sim.points_ledger l
               where l.member_id = p_member and l.creator_id = p_creator and l.reverses is null and l.points > 0
                 and l.created_at >= v_since and l.source_key not like 'restored:%'
                 and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share'))
              + v_points > v_conn.creator_daily_cap then
      v_reason := 'creator_daily_limit';
    end if;
  end if;
  if v_reason is not null then
    -- The action stands; it just isn't rewarded, now or later.
    if v_tracked then
      insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version)
      values (p_key, p_member, p_action, p_post, p_creator, v_reason, v_set.rule_version)
      on conflict (source_key) do nothing;
    end if;
    return;
  end if;
  v_redeemable := case when not v_unified then v_rule.redeemable
                       when p_action = 'original_post' then v_set.original_posts_in_pool
                       else true end;
  if p_action = 'qualified_referral' then
    -- One referral award at a time across members, so the monthly budget can't be overshot (L4).
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:redeemable', 0));
    select coalesce(sum(l.points), 0) into v_month from sim.points_ledger l
    where l.redeemable and l.action = 'qualified_referral' and l.reverses is null and l.created_at > pg_catalog.date_trunc('month', pg_catalog.now());
    if v_month + v_points > v_set.monthly_redeemable_cap then
      return;
    end if;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  values (p_member, p_action, v_points, v_redeemable,
          case when p_action = 'qualified_referral' then 'pending_review' else 'recognized' end,
          v_set.rule_version, p_key, p_creator, p_post, v_clique, v_unified)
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
  v_conn sim.connection_rules%rowtype;
begin
  if tg_table_name = 'likes' then
    -- Once per member and post: an unlike keeps the award, a new like never adds one.
    select p.author_id into v_author from social.posts p where p.id = new.post_id and p.deleted_at is null;
    if found then
      perform sim.award(new.user_id, 'like', 'like:' || new.user_id || ':' || new.post_id, v_author, new.post_id);
    end if;
  elsif tg_table_name = 'posts' then
    if tg_op = 'INSERT' then
      -- Nothing to do while original posts earn nothing (the gam2-v1 default).
      if not exists (select 1 from sim.point_rules r join sim.reward_settings s on s.id and r.version = s.rule_version
                     where r.action = 'original_post' and r.points > 0) then
        return null;
      end if;
      -- An eligible original post: live, by a member with active access.
      if new.deleted_at is null and new.hidden_at is null
         and exists (select 1 from ops.member_access a where a.user_id = new.author_id and a.status = 'active'
                     and (a.expires_at is null or a.expires_at > pg_catalog.now())) then
        v_conn := sim.connection_settings();
        -- Repeating the same text within the window is not new original content.
        if v_conn.version is not null and sim.normalized_text(new.body) <> ''
           and exists (select 1 from social.posts s where s.author_id = new.author_id and s.id <> new.id
                       and s.created_at >= pg_catalog.now() - v_conn.duplicate_window
                       and sim.normalized_text(s.body) = sim.normalized_text(new.body))
           and (select s.rule_version from sim.reward_settings s where s.id) = v_conn.version then
          insert into sim.unrewarded (source_key, member_id, action, post_id, reason, rule_version)
          values ('post:' || new.id, new.author_id, 'original_post', new.id, 'repetitive_post', v_conn.version)
          on conflict (source_key) do nothing;
        else
          perform sim.award(new.author_id, 'original_post', 'post:' || new.id, null, new.id);
        end if;
      end if;
    elsif old.deleted_at is null and new.deleted_at is not null and new.hidden_at is null then
      -- Deleted by its author. A moderator's hide (hidden_at) is reversed, and restored, by app_mod_hide and app_mod_restore.
      perform sim.reverse('post:' || new.id, 'post-deleted:' || new.id);
    end if;
  elsif tg_table_name = 'comments' then
    -- Runs before rewards_comments (trigger names sort first): the same text by the same member within the window earns once.
    v_conn := sim.connection_settings();
    if v_conn.version is not null and (select s.rule_version from sim.reward_settings s where s.id) = v_conn.version
       and social.meaningful_comment(new.body)
       and exists (select 1 from social.comments c where c.author_id = new.author_id and c.id <> new.id
                   and c.created_at >= pg_catalog.now() - v_conn.duplicate_window
                   and sim.normalized_text(c.body) = sim.normalized_text(new.body)) then
      insert into sim.unrewarded (source_key, member_id, action, post_id, reason, rule_version)
      values ('comment:' || new.id, new.author_id, 'meaningful_comment', new.post_id, 'duplicate_comment', v_conn.version)
      on conflict (source_key) do nothing;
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
create trigger rewards_comment_duplicates after insert on social.comments
for each row execute function sim.capture_connection();

-- The recognition for a qualified referral (unified economy off) follows the
-- founder's review of the reward-eligible award: written on approval, reversed
-- on a rejection or reversal. A unified-economy referral is itself the one award.
create function sim.referral_recognition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from sim.points_ledger l where l.id = new.reverses and l.economy) then
    return null;
  end if;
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
-- 4. The month close, settling only what is in the pool

-- As 20261205000000 while the unified economy is off (the points settled are
-- those in the pool, which without economy awards is exactly the approved
-- reward-eligible points). With the unified economy: no line below a cent, a
-- member's points settle only with a line, the remainder stays in the pool.
-- Either way: no funds, nothing settled (every point carries forward); never
-- more than the pool; a month closes once; an award settles at most once.
create or replace function public.app_founder_close_month(p_month date)
returns table (settlement_id bigint, pool_cents bigint, points bigint, members integer, allocated_cents bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_month date := pg_catalog.date_trunc('month', p_month)::date;
  v_pool bigint;
  v_points bigint;
  v_id bigint;
  v_allocated bigint;
  v_n integer := 0;
  v_unified boolean := coalesce((select s.unified_economy from sim.reward_settings s where s.id), false);
begin
  if p_month is null or v_month >= pg_catalog.date_trunc('month', pg_catalog.now())::date then
    raise exception 'month_not_over' using errcode = 'P0001';
  end if;
  if exists (select 1 from sim.settlements s where s.month = v_month) then
    raise exception 'already_closed' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:sim_close', 0));
  v_pool := sim.open_pool_cents();
  select coalesce(sum(o.points), 0) into v_points from sim.outstanding() o;
  insert into sim.settlements (month, pool_cents, points, closed_by) values (v_month, v_pool, v_points, 'founder:' || v_uid) returning id into v_id;
  if v_points > 0 and v_pool > 0 and not v_unified then
    -- Whole cents, rounding down; the remainder goes to the largest holder so the lines reconcile exactly.
    insert into sim.settlement_lines (settlement_id, member_id, points, value_cents)
    select v_id, x.member_id, x.points,
           x.cents + case when x.rn = 1 then v_pool - sum(x.cents) over () else 0 end
    from (
      select o.member_id, o.points, (v_pool * o.points / v_points) as cents,
             pg_catalog.row_number() over (order by o.points desc, o.member_id) as rn
      from sim.outstanding() o
    ) x;
    get diagnostics v_n = row_count;
    -- Settle exactly the points allocated: one settlement row per award.
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, reverses, settlement_id, economy)
    select l.member_id, l.action, -l.points, true, 'settled', l.rule_version, 'settle:' || l.id, l.creator_id, l.id, v_id, l.economy
    from sim.points_ledger l
    where l.redeemable and l.reverses is null and sim.in_pool(l.id);
  elsif v_points > 0 and v_pool > 0 then
    -- Unified economy: whole cents, rounding down, and only lines worth at least a cent; a member whose
    -- share rounds to nothing keeps their points for the next month, and the remainder stays in the pool.
    insert into sim.settlement_lines (settlement_id, member_id, points, value_cents)
    select v_id, o.member_id, o.points, v_pool * o.points / v_points
    from sim.outstanding() o
    where v_pool * o.points / v_points > 0;
    get diagnostics v_n = row_count;
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, reverses, settlement_id, economy)
    select l.member_id, l.action, -l.points, true, 'settled', l.rule_version, 'settle:' || l.id, l.creator_id, l.id, v_id, l.economy
    from sim.points_ledger l
    where l.redeemable and l.reverses is null and sim.in_pool(l.id)
      and exists (select 1 from sim.settlement_lines sl where sl.settlement_id = v_id and sl.member_id = l.member_id);
    -- A qualified member's new allocation unlocks as it settles (subject to holds); everyone else's stays locked.
    perform sim.release_qualified(x.member_id)
    from (select distinct sl.member_id from sim.settlement_lines sl where sl.settlement_id = v_id and sl.member_id is not null) x;
  end if;
  select coalesce(sum(sl.value_cents), 0) into v_allocated from sim.settlement_lines sl where sl.settlement_id = v_id;
  if v_points > 0 and v_pool > 0 and (case when v_unified then v_allocated > v_pool else v_allocated <> v_pool end) then
    raise exception 'does_not_reconcile' using errcode = 'P0001';
  end if;
  return query select v_id, v_pool, v_points, v_n, v_allocated;
end;
$$;
revoke all on function public.app_founder_close_month(date) from public, anon;
grant execute on function public.app_founder_close_month(date) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Connection Score, accounting and levels

-- Lifetime legitimate CP: every contribution once, at the value it was
-- awarded. Recognition and unified-economy awards that stand (recognized,
-- approved or settled); never pending, rejected or reversed ones; never the
-- legacy reward-eligible referral beside its recognition. Settlement never
-- reduces it.
create function sim.connection_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.points), 0)::bigint from sim.points_ledger l
  where l.member_id = p_member and l.reverses is null and l.points > 0
    and (not l.redeemable or l.economy)
    and sim.award_state(l.id) in ('recognized', 'approved', 'settled');
$$;
revoke all on function sim.connection_score(uuid) from public, anon, authenticated;

-- The score that counts toward qualification: the lifetime score less any
-- points on integrity hold (founder, Nov 29: points under review never enable
-- qualification or settlement; settlement already leaves held CP out, sim.in_pool).
create function sim.qualifying_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select sim.connection_score(p_member) - coalesce((
    select sum(l.points) from sim.points_ledger l
    where l.member_id = p_member and l.reverses is null and l.points > 0
      and (not l.redeemable or l.economy)
      and sim.award_state(l.id) in ('recognized', 'approved', 'settled')
      and sim.award_held(l.id)), 0)::bigint;
$$;
revoke all on function sim.qualifying_score(uuid) from public, anon, authenticated;

-- The same currency, by accounting state (unified-economy CP; zero without it).
create function sim.member_accounting(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'unsettled', coalesce(sum(l.points) filter (where sim.in_pool(l.id)), 0),
    'settled', coalesce(sum(l.points) filter (where sim.award_state(l.id) = 'settled'), 0),
    'on_hold', coalesce(sum(l.points) filter (where sim.award_held(l.id) and sim.award_state(l.id) in ('recognized', 'approved')), 0),
    'corrected', coalesce(sum(l.points) filter (where sim.award_state(l.id) in ('reversal', 'rejected')), 0),
    'pending_review', coalesce(sum(l.points) filter (where sim.award_state(l.id) = 'pending_review'), 0))
  from sim.points_ledger l
  where l.member_id = p_member and l.economy and l.reverses is null and l.points > 0;
$$;
revoke all on function sim.member_accounting(uuid) from public, anon, authenticated;

-- Unified economy: a member whose lifetime score reaches the target, in good
-- standing with active membership, is recorded once as eligible for review
-- (a consumer qualification, basis connection_score). Nothing unlocks until
-- the founder approves it.
create function sim.check_connection_qualification(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version bigint;
begin
  if p_member is null or not coalesce((select s.unified_economy from sim.reward_settings s where s.id), false)
     or exists (select 1 from sim.qualifications q where q.member_id = p_member and q.audience = 'consumer') then
    return;
  end if;
  select g.id into v_version from sim.goal_versions g where g.audience = 'consumer' order by g.id desc limit 1;
  if v_version is null or sim.qualifying_score(p_member) < (sim.connection_settings()).qualification_target
     or not sim.in_good_standing(p_member) or not sim.eligible_member(p_member) then
    return;
  end if;
  insert into sim.qualifications (member_id, audience, version_id, basis) values (p_member, 'consumer', v_version, 'connection_score')
  on conflict (member_id, audience) do nothing;
end;
$$;
revoke all on function sim.check_connection_qualification(uuid) from public, anon, authenticated;

create function sim.connection_qualification_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform sim.check_connection_qualification(new.member_id);
  return null;
end;
$$;
revoke all on function sim.connection_qualification_trigger() from public, anon, authenticated;
create trigger rewards_connection_qualification after insert on sim.points_ledger
for each row when (new.member_id is not null and new.status in ('recognized', 'approved'))
execute function sim.connection_qualification_trigger();

-- not_eligible, eligible_awaiting_review, qualified or not_approved (and whether eligibility is paused).
create function sim.connection_qualification(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'state', case st when 'in_progress' then 'not_eligible' when 'under_review' then 'eligible_awaiting_review'
                     when 'revoked' then 'not_approved' else 'qualified' end,
    'qualified', st = 'qualified',
    'eligibility_paused', st = 'eligibility_paused')
  from (select sim.qualification_status(p_member, 'consumer') as st) x;
$$;
revoke all on function sim.connection_qualification(uuid) from public, anon, authenticated;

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
-- 6. Qualified video completion: server-issued playback sessions

create table sim.video_sessions (
  id             uuid primary key default gen_random_uuid(),
  member_id      uuid not null references auth.users (id) on delete cascade,
  post_id        uuid not null references social.posts (id) on delete cascade,
  duration_ms    integer not null check (duration_ms > 0),
  started_at     timestamptz not null default pg_catalog.now(),
  last_report_at timestamptz,
  reports        integer not null default 0,
  reported_ms    bigint not null default 0,
  covered        jsonb not null default '[]'::jsonb,
  outcome        text check (outcome in ('recognized', 'pending_review', 'limit_reached', 'not_qualified', 'artificial', 'expired', 'already_rewarded')),
  finished_at    timestamptz
);
comment on table sim.video_sessions is 'Server-issued video playback sessions: the intervals the member''s app reported playing while the page was visible, merged, against the server-known duration. Client-reported playback, never proof of attention. No device or personal data beyond the member and the post.';
create index video_sessions_by_member on sim.video_sessions (member_id, started_at desc);

-- Merged, sorted [start, end] millisecond intervals.
create function sim.merge_intervals(p_intervals jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with i as (
    select (e ->> 0)::bigint as s, (e ->> 1)::bigint as e from pg_catalog.jsonb_array_elements(coalesce(p_intervals, '[]'::jsonb)) e
  ), o as (
    select s, e, max(e) over (order by s, e rows between unbounded preceding and 1 preceding) as prev_end from i
  ), g as (
    select s, e, sum(case when prev_end is null or s > prev_end then 1 else 0 end) over (order by s, e) as grp from o
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(x.s, x.e) order by x.s), '[]'::jsonb)
  from (select min(s) as s, max(e) as e from g group by grp) x;
$$;
revoke all on function sim.merge_intervals(jsonb) from public, anon, authenticated;

create function public.app_video_session_start(p_post uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_conn sim.connection_rules := sim.connection_settings();
  v_author uuid;
  v_duration integer;
  v_id uuid;
begin
  select s.author_id, u.duration_ms into v_author, v_duration
  from social.posts s
  join social.visible_members a on a.id = s.author_id
  join social.post_media m on m.post_id = s.id and m.kind = 'video'
  join social.media_uploads u on u.id = m.upload_id
  where s.id = p_post and s.deleted_at is null
  limit 1;
  if v_author is null or v_duration is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_author = v_uid then
    return pg_catalog.jsonb_build_object('session', null, 'eligible', false, 'reason', 'own_post');
  end if;
  if v_duration < v_conn.video_min_seconds * 1000 then
    return pg_catalog.jsonb_build_object('session', null, 'eligible', false, 'reason', 'too_short');
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = 'video:' || v_uid || ':' || p_post)
     or exists (select 1 from sim.unrewarded u where u.source_key = 'video:' || v_uid || ':' || p_post) then
    return pg_catalog.jsonb_build_object('session', null, 'eligible', false, 'reason', 'already_rewarded');
  end if;
  if (select count(*) from sim.video_sessions v where v.member_id = v_uid and v.started_at > pg_catalog.now() - interval '1 hour') >= 120 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into sim.video_sessions (member_id, post_id, duration_ms) values (v_uid, p_post, v_duration) returning id into v_id;
  return pg_catalog.jsonb_build_object('session', v_id, 'eligible', true, 'duration_ms', v_duration,
    'required_ms', pg_catalog.ceil(v_duration * v_conn.video_required_share)::integer, 'min_seconds', v_conn.video_min_seconds);
end;
$$;
comment on function public.app_video_session_start(uuid) is 'Starts a video playback session for another member''s video post: its server-known duration and the coverage needed (90%). Not for your own posts or videos already rewarded.';

-- p_intervals: [[start_ms, end_ms], ...] of the video's own timeline, played
-- while the page was visible, since the last report. p_final: playback ended
-- or the member left.
create function public.app_video_session_report(p_session uuid, p_intervals jsonb, p_final boolean default false)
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
comment on function public.app_video_session_report(uuid, jsonb, boolean) is 'Reports intervals of a video session played while visible. The server merges them, refuses more playback than real elapsed time, and awards a video completion once coverage reaches 90% of the duration. Client-reported playback, never proof of attention.';

-- ---------------------------------------------------------------------------
-- 7. Verified external shares

create table sim.share_links (
  token      uuid primary key default gen_random_uuid(),
  member_id  uuid not null references auth.users (id) on delete cascade,
  post_id    uuid not null references social.posts (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  unique (member_id, post_id)
);
create table sim.share_opens (
  token      uuid not null references sim.share_links (token) on delete cascade,
  opener_id  uuid not null references auth.users (id) on delete cascade,
  opened_at  timestamptz not null default pg_catalog.now(),
  primary key (token, opener_id)
);
comment on table sim.share_links is 'A member''s share link for a post (one token per member and post), carrying their attribution.';
comment on table sim.share_opens is 'Signed-in members who opened a share link: the share is verified by the first one who is neither the sharer nor the author. No visitor data.';

create function public.app_share_link(p_post uuid, p_channel text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_token uuid;
begin
  -- The same checks and rate limits as a share (switch, channel, visible live post); the click earns nothing.
  perform public.app_record_share(p_post, p_channel);
  insert into sim.share_links (member_id, post_id) values (v_uid, p_post) on conflict (member_id, post_id) do nothing;
  select l.token into v_token from sim.share_links l where l.member_id = v_uid and l.post_id = p_post;
  return v_token;
end;
$$;
comment on function public.app_share_link(uuid, text) is 'Records a share and returns the member''s share token for the post, to put in the shared link. The share earns CP only once another member opens it.';

create function public.app_open_shared(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_link sim.share_links%rowtype;
  v_author uuid;
begin
  select * into v_link from sim.share_links l where l.token = p_token;
  if not found then
    return pg_catalog.jsonb_build_object('post', null);
  end if;
  select s.author_id into v_author from social.posts s join social.visible_members a on a.id = s.author_id
  where s.id = v_link.post_id and s.deleted_at is null;
  if v_author is null then
    return pg_catalog.jsonb_build_object('post', null);
  end if;
  -- A visit by a different member (never the sharer, never the author). It verifies the share only once
  -- that member engages with the post (sim.share_verification).
  if v_uid <> v_link.member_id and v_uid <> v_author
     and (select count(*) from sim.share_opens o where o.opener_id = v_uid and o.opened_at > pg_catalog.now() - interval '1 hour') < 120 then
    insert into sim.share_opens (token, opener_id) values (p_token, v_uid) on conflict do nothing;
  end if;
  return pg_catalog.jsonb_build_object('post', v_link.post_id);
end;
$$;

-- A visitor who came through a share link engages with the post (a save,
-- meaningful comment, video completion or repost, rewarded or not because a
-- limit was reached): the sharer's share is verified, once per sharer and
-- post. Likes earn nothing and don't verify; shares never verify other shares.
create function sim.share_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if new.member_id is null or new.post_id is null or new.source_key like 'restored:%'
     or new.action not in ('save', 'meaningful_comment', 'video_completion', 'repost') then
    return null;
  end if;
  if tg_table_name = 'points_ledger' then
    if new.reverses is not null or new.points <= 0 then
      return null;
    end if;
  end if;
  for r in
    select l.member_id as sharer, l.post_id, s.author_id
    from sim.share_opens o
    join sim.share_links l on l.token = o.token
    join social.posts s on s.id = l.post_id and s.deleted_at is null
    where o.opener_id = new.member_id and l.post_id = new.post_id and o.opened_at <= pg_catalog.now()
      and l.member_id <> new.member_id and s.author_id <> new.member_id
  loop
    perform sim.award(r.sharer, 'external_share', 'share-verified:' || r.sharer || ':' || r.post_id, r.author_id, r.post_id);
  end loop;
  return null;
end;
$$;
revoke all on function sim.share_verification() from public, anon, authenticated;
create trigger rewards_share_verification after insert on sim.points_ledger
for each row execute function sim.share_verification();
create trigger rewards_share_verification after insert on sim.unrewarded
for each row execute function sim.share_verification();
comment on function public.app_open_shared(uuid) is 'Called when a signed-in member opens a shared link: returns the post and records the visit. The sharer earns the share (once per sharer and post) only when that visitor, someone else and not the author, then engages with the post.';

-- ---------------------------------------------------------------------------
-- 8. The switch for scores on other members' profiles (off)

alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores'));
insert into ops.feature_switches (feature, enabled) values ('profile_scores', false);

-- ---------------------------------------------------------------------------
-- 9. Member functions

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
  v_acc jsonb := sim.member_accounting(v_uid);
  v_qual jsonb := sim.connection_qualification(v_uid);
  v_earn jsonb := sim.earnings_summary(v_uid);
begin
  return pg_catalog.jsonb_build_object(
    'score', v_score,
    -- CP awarded today (America/Toronto), against the daily issuance limit.
    'today', coalesce((select sum(l.points) from sim.points_ledger l
                       where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                         and l.source_key not like 'restored:%' and l.created_at >= sim.day_start(v_conn.time_zone)), 0),
    'daily_limit', v_conn.daily_issuance_cap,
    -- CP awarded this calendar month (Toronto): a monthly statistic; the lifetime score never resets.
    'this_month', coalesce((select sum(l.points) from sim.points_ledger l
                       where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                         and l.source_key not like 'restored:%'
                         and l.created_at >= pg_catalog.date_trunc('month', pg_catalog.now() at time zone v_conn.time_zone) at time zone v_conn.time_zone), 0),
    'level', v_level -> 'level',
    'level_name', v_level -> 'level_name',
    'next_level', v_level -> 'next_level',
    'next_name', v_level -> 'next_name',
    'next_threshold', v_level -> 'next_threshold',
    'remaining', v_level -> 'remaining',
    'progress_pct', v_level -> 'progress_pct',
    -- Display only: reaching it unlocks nothing (no qualification, eligibility or financial state).
    'qualification_target', v_conn.qualification_target,
    -- The lifetime score less points on integrity hold: what counts toward qualification.
    'qualifying_score', sim.qualifying_score(v_uid),
    'meets_qualification_target', sim.qualifying_score(v_uid) >= v_conn.qualification_target and sim.in_good_standing(v_uid),
    'clique_multiplier', v_conn.clique_multiplier,
    'unified_economy', (select s.unified_economy from sim.reward_settings s where s.id),
    'unsettled', v_acc -> 'unsettled',
    'settled', v_acc -> 'settled',
    'on_hold', v_acc -> 'on_hold',
    -- Qualification (unified economy) and the member's settled allocations, SIMULATED cents.
    'qualified', v_qual -> 'qualified',
    'qualification_state', v_qual -> 'state',
    'eligibility_paused', v_qual -> 'eligibility_paused',
    'settled_locked_cents', (v_earn #>> '{consumer,locked_cents}')::bigint,
    'settled_unlocked_cents', (v_earn #>> '{consumer,eligible_cents}')::bigint + (v_earn #>> '{consumer,settled_cents}')::bigint,
    'on_hold_cents', (v_earn #>> '{consumer,paused_cents}')::bigint,
    'levels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', l.level, 'name', l.name, 'threshold', l.threshold) order by l.level)
               from sim.connection_levels l where l.version = v_conn.version));
end;
$$;
comment on function public.app_connection_progress() is 'The member''s own Connection Score (lifetime legitimate CP, each contribution once; settlement never reduces it), today''s CP against the daily limit, level and progress, and (unified economy) their unsettled, settled and held CP. The qualification target is display only.';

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
             'daily_limit', r.daily_cap)
           order by r.display_order, r.action)
         from sim.point_rules r where r.version = v_version and r.label is not null and r.points > 0), '[]'::jsonb);
end;
$$;
comment on function public.app_points_schedule() is 'The CP schedule in force: general and Clique points and how many of each action are rewarded a day.';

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
     or p_action not in ('like', 'save', 'meaningful_comment', 'repost', 'external_share', 'original_post', 'video_completion') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_award from sim.points_ledger l
  where l.member_id = v_uid and l.action = p_action and l.post_id = p_post and l.reverses is null
    and l.source_key not like 'restored:%'
  order by l.id desc limit 1;
  if not found then
    -- Not rewarded because a limit was reached (the action itself stands).
    if exists (select 1 from sim.unrewarded u where u.member_id = v_uid and u.action = p_action and u.post_id = p_post
               and u.reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit')) then
      return pg_catalog.jsonb_build_object('status', 'limit_reached', 'points', 0, 'clique', false);
    end if;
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
  if v_state in ('recognized', 'approved', 'settled') and sim.award_held(v_award.id) then
    v_state := 'held';
  elsif v_state in ('approved', 'settled') then
    v_state := 'recognized';
  end if;
  return pg_catalog.jsonb_build_object(
    'status', case when v_state in ('recognized', 'pending_review', 'held') then v_state else 'none' end,
    'points', case when v_state in ('recognized', 'pending_review', 'held') then v_award.points else 0 end,
    'clique', v_state in ('recognized', 'pending_review', 'held') and v_award.clique);
end;
$$;
comment on function public.app_latest_award(uuid, text) is 'The caller''s own award for a post and action, as the server recorded it: recognized, pending review, held, limit reached or none, with its points and whether the Clique multiplier applied.';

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
  -- The score and level only: never earnings, unsettled or settled CP, allocations, ledger detail, holds or review data.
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
comment on function public.app_my_referral_journey() is 'Counts only, never identities: people who registered through the caller''s referral link, verified their email, await qualification, await the founder''s review, earned CP, or were rejected.';

-- ---------------------------------------------------------------------------
-- 10. Founder

-- Deterministic flags over the last 7 days, recorded for today (idempotent).
create function sim.integrity_scan()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn sim.connection_rules := sim.connection_settings();
  v_day date := (pg_catalog.now() at time zone v_conn.time_zone)::date;
  v_from timestamptz := pg_catalog.now() - interval '7 days';
  n integer := 0;
  k integer;
begin
  -- Reciprocal engagement: two members each awarded at least 5 interactions on the other's posts.
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  select 'reciprocal_engagement', a.member_id, a.creator_id, v_day, pg_catalog.jsonb_build_object('awards', a.n, 'back', b.n)
  from (select l.member_id, l.creator_id, count(*) as n from sim.points_ledger l
        where l.reverses is null and l.points > 0 and l.creator_id is not null and l.created_at >= v_from group by 1, 2) a
  join (select l.member_id, l.creator_id, count(*) as n from sim.points_ledger l
        where l.reverses is null and l.points > 0 and l.creator_id is not null and l.created_at >= v_from group by 1, 2) b
    on b.member_id = a.creator_id and b.creator_id = a.member_id
  where a.n >= 5 and b.n >= 5
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  -- Concentration: at least half of a member's CP (and at least 50) from one creator.
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  select 'pair_concentration', x.member_id, x.creator_id, v_day, pg_catalog.jsonb_build_object('points', x.p, 'of', x.total)
  from (select l.member_id, l.creator_id, sum(l.points) as p, sum(sum(l.points)) over (partition by l.member_id) as total
        from sim.points_ledger l where l.reverses is null and l.points > 0 and l.created_at >= v_from
          and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')
        group by l.member_id, l.creator_id) x
  where x.creator_id is not null and x.p >= 50 and x.p * 2 >= x.total
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  -- Referral lockstep: three or more people joining through one referrer within an hour.
  insert into sim.integrity_flags (kind, member_id, day, detail)
  select 'referral_lockstep', r.referrer_id, v_day, pg_catalog.jsonb_build_object('registrations', max(r.n))
  from (select r.referrer_id, count(*) over (partition by r.referrer_id order by r.claimed_at range between interval '1 hour' preceding and current row) as n
        from ops.registrations r where r.kind = 'referral' and r.referrer_id is not null and r.claimed_at >= v_from) r
  where r.n >= 3
  group by r.referrer_id
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  -- Repetitive content: three or more duplicate comments or repeated posts.
  insert into sim.integrity_flags (kind, member_id, day, detail)
  select 'repetitive_content', u.member_id, v_day, pg_catalog.jsonb_build_object('unrewarded', count(*))
  from sim.unrewarded u where u.reason in ('duplicate_comment', 'repetitive_post') and u.created_at >= v_from
  group by u.member_id having count(*) >= 3
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  return n;
end;
$$;
revoke all on function sim.integrity_scan() from public, anon, authenticated;

create function public.app_founder_integrity_scan()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_new integer;
begin
  perform v_uid;
  v_new := sim.integrity_scan();
  return pg_catalog.jsonb_build_object('new_flags', v_new,
    'open_by_kind', coalesce((select pg_catalog.jsonb_object_agg(x.kind, x.n) from (
                     select f.kind, count(*) as n from sim.integrity_flags f where f.day >= (pg_catalog.now() - interval '7 days')::date group by f.kind) x), '{}'::jsonb));
end;
$$;
comment on function public.app_founder_integrity_scan() is 'Founder: records today''s deterministic integrity flags (reciprocal engagement, pair concentration, referral lockstep, repetitive content; artificial playback is flagged as it happens). Flags are for review, never automatic penalties.';

create function public.app_founder_integrity_flags(p_limit integer default 100)
returns table (id bigint, kind text, member_username text, other_username text, day date, detail jsonb, test boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform v_uid;
  return query
  select f.id, f.kind, mp.username, op.username, f.day, f.detail,
         exists (select 1 from ops.member_access a where a.user_id in (f.member_id, f.other_id) and a.cohort = 'tester')
  from sim.integrity_flags f
  left join public.profiles mp on mp.id = f.member_id
  left join public.profiles op on op.id = f.other_id
  order by f.id desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;
comment on function public.app_founder_integrity_flags(integer) is 'Founder: the latest integrity flags, by username, for review.';

-- The founder's integrity review of a member who reached the target (unified economy).
-- Approval unlocks every settled allocation not on hold; a rejection (evidence
-- and a message to the member) keeps them locked; app_founder_decide_qualification
-- can restore it after an appeal.
create function public.app_founder_decide_connection_qualification(p_member uuid, p_approve boolean, p_reason text,
                                                                   p_evidence_ref text default null, p_member_message text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if p_approve is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if not coalesce((select s.unified_economy from sim.reward_settings s where s.id), false) then
    raise exception 'unified_economy_off' using errcode = 'P0001';
  end if;
  if not exists (select 1 from sim.qualifications q where q.member_id = p_member and q.audience = 'consumer' and q.basis = 'connection_score') then
    raise exception 'not_eligible' using errcode = 'P0001';
  end if;
  if exists (select 1 from sim.qualification_decisions d where d.member_id = p_member and d.audience = 'consumer') then
    raise exception 'decision_not_allowed' using errcode = 'P0001';
  end if;
  -- Points on integrity hold never count: approval needs the target without them.
  if p_approve and sim.qualifying_score(p_member) < (sim.connection_settings()).qualification_target then
    raise exception 'below_target_without_held_points' using errcode = 'P0001';
  end if;
  if not p_approve and (nullif(pg_catalog.btrim(coalesce(p_evidence_ref, '')), '') is null
                        or char_length(pg_catalog.btrim(coalesce(p_member_message, ''))) < 3) then
    raise exception 'evidence_required' using errcode = 'P0001';
  end if;
  insert into sim.qualification_decisions (member_id, audience, decision, reason, evidence_ref, member_message, decided_by)
  values (p_member, 'consumer', case when p_approve then 'approved' else 'revoked' end, v_reason,
          nullif(pg_catalog.btrim(coalesce(p_evidence_ref, '')), ''), nullif(pg_catalog.btrim(coalesce(p_member_message, '')), ''),
          'founder:' || v_uid);
  perform sim.release_qualified(p_member);
  return sim.connection_qualification(p_member);
end;
$$;
comment on function public.app_founder_decide_connection_qualification(uuid, boolean, text, text, text) is 'Founder (unified economy): after integrity review, approves a member whose lifetime score reached the target (unlocking every settled allocation not on hold), or rejects it with evidence and a message (they stay locked). Recorded in sim.qualification_decisions.';

create function public.app_founder_hold_award(p_award bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  -- Unified-economy awards only: holds never touch the legacy reward-eligible states.
  if not exists (select 1 from sim.points_ledger l where l.id = p_award and l.economy and l.reverses is null and l.points > 0
                 and sim.award_state(l.id) in ('recognized', 'approved', 'pending_review'))
     or sim.award_held(p_award) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into sim.award_holds (award_id, reason, placed_by) values (p_award, pg_catalog.left(pg_catalog.btrim(p_reason), 500), 'founder:' || v_uid);
end;
$$;
comment on function public.app_founder_hold_award(bigint, text) is 'Founder: holds one unified-economy award (suspicious activity): it stays in the score but leaves the pool and settlement until released. Recorded.';

create function public.app_founder_release_award(p_award bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if not sim.award_held(p_award) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into sim.award_hold_releases (award_id, reason, released_by) values (p_award, pg_catalog.left(pg_catalog.btrim(p_reason), 500), 'founder:' || v_uid);
  -- A released award counts again, so the member may now reach the target.
  perform sim.check_connection_qualification((select l.member_id from sim.points_ledger l where l.id = p_award));
end;
$$;
comment on function public.app_founder_release_award(bigint, text) is 'Founder: releases a held award. Recorded.';

-- Per member: history as it was, the lifetime score under the new definition and what it implies.
create function public.app_founder_points_reconciliation()
returns table (username text, test boolean, historical_recognized bigint, historical_reward_eligible_pending bigint,
               historical_reward_eligible_approved bigint, historical_reward_eligible_settled bigint, referral_recognition bigint,
               lifetime_score bigint, qualifying_score bigint, held_points bigint, economy_unsettled bigint, economy_settled bigint, implication text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform v_uid;
  return query
  select p.username,
         exists (select 1 from ops.member_access a where a.user_id = m.member_id and a.cohort = 'tester'),
         coalesce(sum(l.points) filter (where not l.redeemable and not l.economy and l.action <> 'qualified_referral_recognition'
                                        and l.reverses is null and sim.award_state(l.id) = 'recognized'), 0)::bigint,
         coalesce(sum(l.points) filter (where l.redeemable and not l.economy and l.reverses is null and sim.award_state(l.id) = 'pending_review'), 0)::bigint,
         coalesce(sum(l.points) filter (where l.redeemable and not l.economy and l.reverses is null and sim.award_state(l.id) = 'approved'), 0)::bigint,
         coalesce(sum(l.points) filter (where l.redeemable and not l.economy and l.reverses is null and sim.award_state(l.id) = 'settled'), 0)::bigint,
         coalesce(sum(l.points) filter (where l.action = 'qualified_referral_recognition' and l.reverses is null and sim.award_state(l.id) = 'recognized'), 0)::bigint,
         sim.connection_score(m.member_id),
         sim.qualifying_score(m.member_id),
         sim.connection_score(m.member_id) - sim.qualifying_score(m.member_id),
         (sim.member_accounting(m.member_id) ->> 'unsettled')::bigint,
         (sim.member_accounting(m.member_id) ->> 'settled')::bigint,
         concat_ws(' ',
           case when bool_or(l.redeemable and not l.economy and l.reverses is null)
                then 'Legacy reward-eligible points keep their own review and settlement states. They are not converted, repriced or counted in the lifetime score (their contribution is counted once, through its recognition where one exists).'
                else 'No legacy reward-eligible points.' end,
           case when sim.qualifying_score(m.member_id) < sim.connection_score(m.member_id)
                then 'Points on integrity hold stay in the lifetime score but count toward neither qualification nor settlement until released.' end)
  from (select distinct x.member_id from sim.points_ledger x where x.member_id is not null) m
  join sim.points_ledger l on l.member_id = m.member_id
  left join public.profiles p on p.id = m.member_id
  group by m.member_id, p.username
  order by p.username;
end;
$$;
comment on function public.app_founder_points_reconciliation() is 'Founder: per member, historical recognized and reward-eligible points (pending, approved, settled), referral recognition, the lifetime Connection Score under the new definition, the qualifying score (less points on hold), unified-economy CP, and the implication. Read only; nothing is converted.';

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
  v_set sim.reward_settings%rowtype;
  v_active bigint;
  v_unsettled bigint;
begin
  perform v_uid;
  select * into v_set from sim.reward_settings where id;
  select count(*) into v_active from ops.member_access a
  where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()) and a.cohort not in ('tester', 'founder');
  select coalesce(sum(o.points), 0) into v_unsettled from sim.outstanding() o;
  return (
    with l as (
      select x.* from sim.points_ledger x
      where (not x.redeemable or x.economy or x.action = 'qualified_referral')
        and not exists (select 1 from ops.member_access a where a.user_id = x.member_id and a.cohort = 'tester')
    ), awards as (
      select * from l where l.reverses is null and l.points > 0
    ), scores as (
      select a.user_id, sim.connection_score(a.user_id) as score, sim.qualifying_score(a.user_id) as qualifying from ops.member_access a
      where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()) and a.cohort not in ('tester', 'founder')
    )
    select pg_catalog.jsonb_build_object(
      'generated_at', pg_catalog.now(),
      'rule_version', v_set.rule_version,
      'settings', pg_catalog.jsonb_build_object(
        'unified_economy', v_set.unified_economy,
        'original_posts_in_pool', v_set.original_posts_in_pool,
        'clique_multiplier', v_conn.clique_multiplier,
        'clique_min_age_hours', (extract(epoch from v_conn.clique_min_age) / 3600)::integer,
        'daily_issuance_cap', v_conn.daily_issuance_cap,
        'creator_daily_cap', v_conn.creator_daily_cap,
        'video_required_share', v_conn.video_required_share,
        'video_min_seconds', v_conn.video_min_seconds,
        'share_requires_verification', v_conn.share_requires_verification,
        'qualification_target', v_conn.qualification_target,
        'time_zone', v_conn.time_zone,
        'source', v_conn.source,
        'profile_scores', ops.feature_on('profile_scores')),
      -- Awards by action (Clique, reversals, net). Test accounts excluded throughout.
      'actions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'action', x.action, 'awards', x.awards, 'clique_awards', x.clique_awards, 'reversals', x.reversals, 'net_points', x.net_points)
                    order by x.action)
                 from (select l.action,
                              count(*) filter (where l.reverses is null and l.points > 0) as awards,
                              count(*) filter (where l.reverses is null and l.points > 0 and l.clique) as clique_awards,
                              count(*) filter (where l.reverses is not null and l.points < 0 and l.status <> 'settled') as reversals,
                              sum(l.points) filter (where l.status <> 'settled') as net_points
                       from l group by l.action) x), '[]'::jsonb),
      -- Daily CP by activity, the last 14 days (Toronto).
      'daily', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('day', d.day, 'action', d.action, 'points', d.points, 'clique_points', d.cp) order by d.day, d.action)
                from (select (a.created_at at time zone v_conn.time_zone)::date as day, a.action, sum(a.points) as points,
                             sum(a.points) filter (where a.clique) as cp
                      from awards a where a.created_at >= pg_catalog.now() - interval '14 days' group by 1, 2) d), '[]'::jsonb),
      'general_points', (select coalesce(sum(a.points) filter (where not a.clique), 0) from awards a),
      'clique_points', (select coalesce(sum(a.points) filter (where a.clique), 0) from awards a),
      'video_completion_awards', (select count(*) from awards a where a.action = 'video_completion'),
      'average_score_per_active_member', case when v_active > 0 then (select round(avg(s.score), 1) from scores s) else 0 end,
      'levels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', lv.level, 'name', lv.name, 'threshold', lv.threshold,
                   'members', (select count(*) from scores s where (sim.connection_level(s.score) ->> 'level')::integer = lv.level))
                   order by lv.level)
                 from sim.connection_levels lv where lv.version = v_conn.version),
      -- At the target without held points (points under review never count toward qualification).
      'members_at_target', (select count(*) from scores s where s.qualifying >= v_conn.qualification_target),
      'members_at_target_with_held_points', (select count(*) from scores s where s.score >= v_conn.qualification_target and s.qualifying < v_conn.qualification_target),
      -- Days from a member's first award to the award that took them past the target (held awards left out).
      'median_days_to_target', (select pg_catalog.percentile_cont(0.5) within group (order by t.days) from (
                                  select extract(epoch from (min(c.created_at) filter (where c.running >= v_conn.qualification_target) - min(c.created_at))) / 86400 as days
                                  from (select a.member_id, a.created_at, sum(a.points) over (partition by a.member_id order by a.id) as running
                                        from awards a where (not a.redeemable or a.economy) and sim.award_state(a.id) in ('recognized', 'approved', 'settled')
                                          and not sim.award_held(a.id)) c
                                  group by c.member_id
                                  having max(c.running) >= v_conn.qualification_target) t),
      'members_hitting_limits_today', (select count(distinct u.member_id) from sim.unrewarded u
                                       where u.reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit')
                                         and u.created_at >= sim.day_start(v_conn.time_zone)
                                         and not exists (select 1 from ops.member_access a where a.user_id = u.member_id and a.cohort = 'tester')),
      'unrewarded_by_reason', coalesce((select pg_catalog.jsonb_object_agg(x.reason, x.n) from (
                                select u.reason, count(*) as n from sim.unrewarded u
                                where not exists (select 1 from ops.member_access a where a.user_id = u.member_id and a.cohort = 'tester')
                                group by u.reason) x), '{}'::jsonb),
      -- Concentration: the largest single member's and creator's share of contribution CP.
      'top_member_share_pct', (select coalesce(round(100.0 * max(x.p) / nullif(sum(x.p), 0), 1), 0) from (
                                 select sum(a.points) as p from awards a group by a.member_id) x),
      'top_creator_share_pct', (select coalesce(round(100.0 * max(x.p) / nullif(sum(x.p), 0), 1), 0) from (
                                  select sum(a.points) as p from awards a where a.creator_id is not null group by a.creator_id) x),
      'flags', (select count(*) from sim.integrity_flags f
                where not exists (select 1 from ops.member_access a where a.user_id = f.member_id and a.cohort = 'tester')),
      'held_awards', (select count(*) from sim.award_holds h where sim.award_held(h.award_id)),
      'reversed_awards', (select count(*) from l where l.reverses is not null and l.points < 0 and l.status in ('reversal', 'rejected')),
      'referral_share_pct', (select coalesce(round(100.0 * sum(a.points) filter (where a.action in ('qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'))
                                     / nullif(sum(a.points), 0), 1), 0) from awards a where (not a.redeemable or a.economy)),
      -- Dilution: CP in the pool per simulated pool dollar (null without funds).
      'pool', pg_catalog.jsonb_build_object('open_pool_cents', sim.open_pool_cents(), 'points_in_pool', v_unsettled,
                'points_per_dollar', case when sim.open_pool_cents() > 0 then round(v_unsettled * 100.0 / sim.open_pool_cents(), 2) end),
      -- Engagement on content: rewarded (incentivized) versus not, so reports can tell them apart. Ads are never incentivized.
      'incentivized', pg_catalog.jsonb_build_object(
        'rewarded_interactions', (select count(*) from awards a where a.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')),
        'unrewarded_interactions', (select count(*) from sim.unrewarded u where u.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')),
        'ad_interactions_incentivized', false),
      -- The North Star (WACCC), this Monday-to-Sunday week, unchanged.
      'waccc_this_week', (select count(*) from ops.connections(ops.week_start(pg_catalog.now()), pg_catalog.now()) c where not c.test)));
end;
$$;
comment on function public.app_founder_connection_overview() is 'Founder: the connection economy at a glance: settings, CP by action and day, general versus Clique, video completions, average score, levels, time to the target, limits reached, concentration, flags, holds, reversals, referral share, pool dilution, incentivized versus not, and WACCC. Aggregates only; test accounts excluded.';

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
    'public.app_video_session_start(uuid)',
    'public.app_video_session_report(uuid, jsonb, boolean)',
    'public.app_share_link(uuid, text)',
    'public.app_open_shared(uuid)',
    'public.app_founder_connection_overview()',
    'public.app_founder_points_reconciliation()',
    'public.app_founder_integrity_scan()',
    'public.app_founder_integrity_flags(integer)',
    'public.app_founder_hold_award(bigint, text)',
    'public.app_founder_decide_connection_qualification(uuid, boolean, text, text, text)',
    'public.app_founder_release_award(bigint, text)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
revoke all on function sim.outstanding() from public, anon, authenticated;
revoke all on table sim.connection_rules, sim.connection_levels, sim.unrewarded, sim.award_holds, sim.award_hold_releases,
  sim.integrity_flags, sim.economy_events, sim.video_sessions, sim.share_links, sim.share_opens from public, anon, authenticated;
alter table sim.connection_rules enable row level security;
alter table sim.connection_levels enable row level security;
alter table sim.unrewarded enable row level security;
alter table sim.award_holds enable row level security;
alter table sim.award_hold_releases enable row level security;
alter table sim.integrity_flags enable row level security;
alter table sim.economy_events enable row level security;
alter table sim.video_sessions enable row level security;
alter table sim.share_links enable row level security;
alter table sim.share_opens enable row level security;
