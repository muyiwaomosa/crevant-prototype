-- SP-PRODUCT-003 v3.1 Package A (Staging): one consolidated migration for the My Split clarity work, membership
-- interest and repost muting. Founder authorization of Dec 12, 2026 (the previously approved consolidated Staging
-- migration). Held from member Production (supabase/members-held-migrations.txt) until a separate release approval.
--
-- Nothing here changes an earning rule, a balance, a ledger row or a reward. The rules in force stay exactly as they
-- are; this migration only lets the app SHOW them from the database, so the explanation can never drift from them.
--
--   1. Three switches, created off and independent of each other (ops.feature_switches, app_features):
--        my_split_tabs        My Split as three tabs (Overview, How to Earn, History), explained from app_earning_rules.
--        membership_interest  the Support dialog offers $5, $10, $15, $25 or a custom whole-dollar amount a month.
--        repost_mutes         "Mute reposts" on a member's profile menu.
--      Off: the app is exactly as before.
--   2. public.app_earning_rules(): read-only, members only. The earning rules in force, read from the same rows and
--      functions the engine uses: the loyalty configuration in force (sim.loyalty_config_current), the reading rules
--      in force (sim.reading_rules_current), the video playback rate limit (sim.video_attention_policy), the referral
--      points (sim.referral_points, new, the value sim.referral_award writes), the review hold and the content-ad split
--      (sim.split). No value per point, no conversion rate and no pilot (shadow) figure.
--   3. Membership interest (intent.support_intents, still non-binding: never a payment, pledge or revenue):
--        * choice: 'not_sure', 'withdrawn' or 'usd_<n>' for n whole dollars from 1 to 500. Every earlier row stays
--          valid ('usd_3', 'usd_5', 'usd_10' are of that form).
--        * app_record_support_intent: the same rules (advisory lock, no-op changes skipped, 30 an hour), the wider
--          choice, and no new interest toward a sample or synthetic account (withdrawing stays possible; the official account keeps
--          its own refusal).
--        * app_record_support_interest_step: the dialog's funnel (opened, amount_selected, confirmed, cancelled) into
--          the event stream, while membership_interest is on; 120 an hour per member.
--        * app_founder_membership_interest: founder only. Current interest by amount, unique members and creators,
--          the hypothetical monthly total, and the 28-day funnel. Genuine activity only (reporting class 1). Labelled
--          interest, never revenue.
--   4. Repost muting: social.repost_mutes and social.repost_mute_events (append-only; each change also into the event stream);
--      app_mute_reposts, app_unmute_reposts, app_reposts_muted. public.app_home_feed_page leaves out reposts by a
--      member whose reposts are muted (one line in its sharers; their own posts are unaffected). app_home_page reads
--      app_home_feed_page for both the rows and the coverage check, so Group C coverage stays exact.
--
-- Rollback: scripts/db/staging-rollback-pkga-my-split.sql (tested by scripts/db/rollback-pkga-my-split-test.sh).

-- ---------------------------------------------------------------------------
-- 1. Switches

do $$
declare
  v_list text[];
  v_new text[] := array['my_split_tabs', 'membership_interest', 'repost_mutes'];
  v_x text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  foreach v_x in array v_new loop
    if not (v_x = any (v_list)) then
      v_list := v_list || v_x;
    end if;
  end loop;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled)
select f, false from unnest(array['my_split_tabs', 'membership_interest', 'repost_mutes']) f
on conflict (feature) do nothing;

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
    'member_preferences', ops.feature_on('member_preferences'),
    'observed_summary_consent', ops.feature_on('observed_summary_consent'),
    'label_proposals', ops.feature_on('label_proposals'),
    'classification_outcomes', ops.feature_on('classification_outcomes'),
    'classification_real_provider', ops.feature_on('classification_real_provider'),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'goal_discover', ops.feature_on('goal_discover'),
    'taxonomy_delegated_review', ops.feature_on('taxonomy_delegated_review'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    -- 20270116000000: legacy content awards retired (the app then shows no legacy award text, schedule or daily limit).
    'legacy_content_retired', sim.legacy_content_retired(),
    -- 20270117000000: the rewards consolidation acts (it is applied and the handover is recorded).
    'rewards_consolidated', sim.legacy_content_retired(),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false))
    -- 20270126000000: SP-UX-002 v1.3 switches (all off until each release is approved).
    || pg_catalog.jsonb_build_object(
    'ux13_navigation', ops.feature_on('ux13_navigation'),
    'ux13_post_layout', ops.feature_on('ux13_post_layout'),
    'ux13_three_topics', ops.feature_on('ux13_three_topics'),
    'ux13_my_interests', ops.feature_on('ux13_my_interests'),
    'ux13_discover', ops.feature_on('ux13_discover'),
    'ux13_home_suggestions', ops.feature_on('ux13_home_suggestions'),
    'ux13_layout', ops.feature_on('ux13_layout'),
    'ux13_feedback', ops.feature_on('ux13_feedback'),
    'feedback_recognition', ops.feature_on('feedback_recognition'),
    'community_champions', ops.feature_on('community_champions'))
    -- 20270126900000: SP-PRODUCT-003 v3.1 Package A switches (all off until the founder turns each on).
    || pg_catalog.jsonb_build_object(
    'my_split_tabs', ops.feature_on('my_split_tabs'),
    'membership_interest', ops.feature_on('membership_interest'),
    'repost_mutes', ops.feature_on('repost_mutes'));
end;
$$;


-- ---------------------------------------------------------------------------
-- 2. The earning rules in force, for My Split.

create function sim.referral_points()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 10;
$$;
comment on function sim.referral_points() is 'Package A (20270126900000): the Connection Points of one referral award, the value sim.referral_award (20270117000000) writes. Checked against it by supabase/tests/103 (its source) and tests-local/850 (an award). Server use only.';
revoke all on function sim.referral_points() from public, anon, authenticated;

create function public.app_earning_rules()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  c record;
  r record;
  s record;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- Through the engine's own readers, never the configuration tables directly (check 072).
  select * into c from sim.loyalty_config_current();
  select * into r from sim.reading_rules_current();
  select * into s from sim.split('content_ad', 10000);
  return pg_catalog.jsonb_build_object(
    'rewards_paused', coalesce((select x.paused from sim.reward_settings x limit 1), false),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'loyalty', case when c.version is null then null else pg_catalog.jsonb_build_object(
      'version', c.version,
      'time_zone', c.time_zone,
      'base_points', c.base_points,
      'bonus_mechanism', c.bonus_mechanism,
      'bonus_period_days', c.bonus_period_days,
      'periodic_bonus_intro', c.periodic_bonus_intro,
      'periodic_bonus_boosted', c.periodic_bonus_boosted,
      'member_bonus_budget', c.member_bonus_budget,
      'consistency_period_days', c.consistency_period_days,
      'consistency_share', c.consistency_share,
      'consistency_min_latest_posts', c.consistency_min_latest_posts,
      'new_content_window_hours', c.new_content_window_hours,
      'require_post_after_clique_join', c.require_post_after_clique_join,
      'max_earning_creators', c.max_earning_creators,
      'replacement_cooldown_hours', c.replacement_cooldown_hours,
      'review_hold_days', c.review_hold_days) end,
    'reading', case when r.version is null then null else pg_catalog.jsonb_build_object(
      'version', r.version,
      'text_words_per_second', r.text_words_per_second,
      'text_floor_ms', r.text_floor_ms,
      'text_cap_ms', r.text_cap_ms,
      'photo_ms', r.photo_ms,
      'photo_caption_time', r.photo_caption_time,
      'video_required_share', r.video_required_share,
      'video_min_ms', r.video_min_ms,
      'video_cap_ms', r.video_cap_ms,
      'visible_share', r.visible_share,
      'viewport_share', r.viewport_share,
      'video_max_rate', (sim.video_attention_policy() ->> 'max_rate')::numeric) end,
    'referral', pg_catalog.jsonb_build_object('points', sim.referral_points()),
    'content_ad_split', pg_catalog.jsonb_build_object(
      'creator_pct', s.creator_cents / 100, 'pool_pct', s.pool_cents / 100, 'splitpost_pct', s.splitpost_cents / 100));
end;
$$;
comment on function public.app_earning_rules() is 'Package A (20270126900000): the earning rules in force, read from the rows and functions the engine uses (loyalty configuration, reading rules, video playback limit, referral points, review hold, content-ad split), so My Split explains exactly what applies. Read-only, members only. No value per point, conversion rate or pilot figure.';
revoke all on function public.app_earning_rules() from public, anon;
grant execute on function public.app_earning_rules() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Membership interest (non-binding).

do $$
declare
  v_name text;
begin
  select c.conname into v_name from pg_catalog.pg_constraint c
  where c.conrelid = 'intent.support_intents'::regclass and c.contype = 'c'
    and pg_catalog.pg_get_constraintdef(c.oid) ~ 'usd_3' and pg_catalog.pg_get_constraintdef(c.oid) ~ 'not_sure';
  if v_name is null then
    raise exception 'the Support Intent choice check could not be found';
  end if;
  execute pg_catalog.format('alter table intent.support_intents drop constraint %I', v_name);
end $$;
create function intent.support_amount(p_choice text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_choice ~ '^usd_[1-9][0-9]{0,2}$' and pg_catalog.substr(p_choice, 5)::integer <= 500
              then pg_catalog.substr(p_choice, 5)::integer end;
$$;
comment on function intent.support_amount(text) is 'Package A (20270126900000): the whole-dollar monthly amount of a Support Intent choice (usd_<n>, 1 to 500), else null. Server use only.';
revoke all on function intent.support_amount(text) from public, anon, authenticated;
alter table intent.support_intents add constraint support_intents_choice_check
  check (choice in ('not_sure', 'withdrawn') or intent.support_amount(choice) is not null);
comment on column intent.support_intents.choice is 'not_sure, withdrawn or usd_<n>: n whole dollars a month, 1 to 500 (20270126900000; earlier rows were usd_3, usd_5 or usd_10). Non-binding interest, never a payment.';

create or replace function public.app_record_support_intent(p_creator uuid, p_choice text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_current text;
begin
  if p_creator is null or p_creator = v_uid then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_choice is null or not (p_choice in ('not_sure', 'withdrawn') or intent.support_amount(p_choice) is not null) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not social.is_member(p_creator) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Package A: no new interest toward a sample or synthetic account; withdrawing stays possible. (The official
  -- account is refused by its own trigger, support_intents_not_official, as before.)
  if p_choice <> 'withdrawn' and ops.is_managed(p_creator) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:support_intent:' || v_uid::text, 0));
  select i.choice into v_current from intent.support_intents i
  where i.member_id = v_uid and i.creator_id = p_creator
  order by i.recorded_at desc, i.id desc limit 1;
  if v_current is not distinct from p_choice or (v_current is null and p_choice = 'withdrawn') then
    return; -- nothing changes, nothing is recorded twice
  end if;
  if (select count(*) from intent.support_intents i where i.member_id = v_uid and i.recorded_at > pg_catalog.now() - interval '1 hour') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into intent.support_intents (member_id, creator_id, choice) values (v_uid, p_creator, p_choice);
end;
$$;
comment on function public.app_record_support_intent(uuid, text) is 'Records a non-binding Support Intent: a whole-dollar monthly amount (usd_<n>, 1 to 500; Package A, 20270126900000), not sure yet, or withdrawn. Never toward a sample or synthetic account (the official account is refused by its own trigger). Never a payment or pledge; nothing is charged.';

create function ops.support_interest_record(p_member uuid, p_creator uuid, p_step text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_member is null or p_creator is null or p_step is null
     or p_step not in ('opened', 'amount_selected', 'confirmed', 'cancelled') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('membership_interest') or p_creator = p_member or not social.is_member(p_creator) then
    return false;
  end if;
  if (select pg_catalog.count(*) from analytics.events e
      where e.actor_id = p_member and e.name like 'support\_interest\_%' and e.occurred_at > pg_catalog.now() - interval '1 hour') >= 120 then
    return false;
  end if;
  perform analytics.record('support_interest_' || p_step, p_member, p_creator, null);
  return true;
end;
$$;
comment on function ops.support_interest_record(uuid, uuid, text) is 'Package A (20270126900000): writes one membership interest dialog step (opened, amount_selected, confirmed, cancelled) into the event stream while membership_interest is on; 120 an hour per member; nothing about amounts. Called only by public.app_record_support_interest_step.';
revoke all on function ops.support_interest_record(uuid, uuid, text) from public, anon, authenticated, service_role;

create function public.app_record_support_interest_step(p_creator uuid, p_step text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return ops.support_interest_record(social.current_member(), p_creator, p_step);
end;
$$;
comment on function public.app_record_support_interest_step(uuid, text) is 'Package A (20270126900000): one step of the membership interest dialog (opened, amount_selected, confirmed, cancelled), through ops.support_interest_record; false while membership_interest is off or over 120 an hour. The choice itself is the Support Intent.';
revoke all on function public.app_record_support_interest_step(uuid, text) from public, anon;
grant execute on function public.app_record_support_interest_step(uuid, text) to authenticated;

create function ops.membership_interest_report()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    with cur as (
      select distinct on (i.member_id, i.creator_id) i.member_id, i.creator_id, i.choice
      from intent.support_intents i
      order by i.member_id, i.creator_id, i.recorded_at desc, i.id desc
    ),
    genuine as (
      select c.*, intent.support_amount(c.choice) as amount from cur c
      where c.choice <> 'withdrawn' and analytics.reporting_class(c.member_id, c.creator_id) = 1
    ),
    funnel as (
      select pg_catalog.substr(e.name, 18) as step, pg_catalog.count(*) as n, pg_catalog.count(distinct e.actor_id) as members
      from analytics.events e
      where e.name like 'support_interest_%' and e.occurred_at > pg_catalog.now() - interval '28 days'
        and analytics.reporting_class(e.actor_id, e.creator_id) = 1
      group by 1
    )
    select pg_catalog.jsonb_build_object(
      'label', 'Membership interest only: non-binding, never a payment, pledge or revenue.',
      'switch_on', ops.feature_on('membership_interest'),
      'confirmed_interest', (select pg_catalog.count(*) from genuine g where g.amount is not null),
      'not_sure', (select pg_catalog.count(*) from genuine g where g.amount is null),
      'unique_members', (select pg_catalog.count(distinct g.member_id) from genuine g where g.amount is not null),
      'unique_creators', (select pg_catalog.count(distinct g.creator_id) from genuine g where g.amount is not null),
      'hypothetical_monthly_dollars', coalesce((select sum(g.amount) from genuine g), 0),
      'by_amount', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('amount', x.amount, 'count', x.n) order by x.amount)
                             from (select g.amount, pg_catalog.count(*) as n from genuine g where g.amount is not null group by 1) x), '[]'::jsonb),
      'custom_amounts', (select pg_catalog.count(*) from genuine g where g.amount is not null and g.amount not in (3, 5, 10, 15, 25)),
      'funnel_28d', coalesce((select pg_catalog.jsonb_object_agg(f.step, pg_catalog.jsonb_build_object('events', f.n, 'members', f.members)) from funnel f), '{}'::jsonb));
$$;
comment on function ops.membership_interest_report() is 'Package A (20270126900000): the founder''s membership interest counts (current interest by amount, unique members and creators, the hypothetical monthly total, the 28-day dialog funnel), genuine activity only (reporting class 1). Counts only. Called only by public.app_founder_membership_interest.';
revoke all on function ops.membership_interest_report() from public, anon, authenticated, service_role;

create function public.app_founder_membership_interest()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if social.current_founder() is null then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;
  return ops.membership_interest_report();
end;
$$;
comment on function public.app_founder_membership_interest() is 'Package A (20270126900000), founder only: current non-binding membership interest by amount, unique members and creators, the hypothetical monthly total in whole dollars and the 28-day dialog funnel (ops.membership_interest_report). Genuine activity only (reporting class 1: no sample, synthetic, test or official account). Interest, never revenue. Counts only.';
revoke all on function public.app_founder_membership_interest() from public, anon;
grant execute on function public.app_founder_membership_interest() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Repost muting.

create table social.repost_mutes (
  member_id   uuid not null references auth.users (id) on delete cascade,
  reposter_id uuid not null references auth.users (id) on delete cascade,
  muted_at    timestamptz not null default pg_catalog.now(),
  primary key (member_id, reposter_id),
  constraint repost_mutes_not_self check (member_id <> reposter_id)
);
comment on table social.repost_mutes is 'Package A (20270126900000): members whose reposts a member has muted: their reposts introduce nothing on that member''s Home. Their own posts, the follow and the Clique are unaffected. Every change is also in social.repost_mute_events.';
alter table social.repost_mutes enable row level security;
revoke all on table social.repost_mutes from public, anon, authenticated;

create table social.repost_mute_events (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references auth.users (id) on delete cascade,
  reposter_id uuid not null references auth.users (id) on delete cascade,
  action      text not null check (action in ('reposts_muted', 'reposts_unmuted')),
  occurred_at timestamptz not null default pg_catalog.now(),
  constraint repost_mute_events_not_self check (member_id <> reposter_id)
);
comment on table social.repost_mute_events is 'Package A (20270126900000): every repost mute and unmute, append-only.';
create index repost_mute_events_by_member_time on social.repost_mute_events (member_id, occurred_at);
alter table social.repost_mute_events enable row level security;
revoke all on table social.repost_mute_events from public, anon, authenticated;

-- The mute history guard (20261201000000) keeps this history append-only too; account deletion still cascades.
create trigger repost_mute_events_append_only
  before update or delete on social.repost_mute_events
  for each row when (pg_trigger_depth() = 0)
  execute function social.mute_history_is_append_only();

create function ops.repost_mute_record(p_member uuid, p_reposter uuid, p_action text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_action not in ('reposts_muted', 'reposts_unmuted') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  perform analytics.record(p_action, p_member, p_reposter, null);
end;
$$;
comment on function ops.repost_mute_record(uuid, uuid, text) is 'Package A (20270126900000): one repost mute or unmute into the event stream. Called only by public.app_mute_reposts and public.app_unmute_reposts.';
revoke all on function ops.repost_mute_record(uuid, uuid, text) from public, anon, authenticated, service_role;

create function public.app_mute_reposts(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_member is null or p_member = v_uid then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('repost_mutes') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if not social.is_member(p_member) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.repost_mute:' || v_uid::text, 0));
  if exists (select 1 from social.repost_mutes m where m.member_id = v_uid and m.reposter_id = p_member) then
    return;
  end if;
  if (select count(*) from social.repost_mute_events e where e.member_id = v_uid and e.occurred_at > pg_catalog.now() - interval '1 hour') >= 120 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into social.repost_mutes (member_id, reposter_id) values (v_uid, p_member);
  insert into social.repost_mute_events (member_id, reposter_id, action) values (v_uid, p_member, 'reposts_muted');
  perform ops.repost_mute_record(v_uid, p_member, 'reposts_muted');
end;
$$;
comment on function public.app_mute_reposts(uuid) is 'Package A (20270126900000): mutes another member''s reposts on the member''s Home, while repost_mutes is on. Their own posts, the follow and the Clique are unaffected. 120 changes an hour.';
revoke all on function public.app_mute_reposts(uuid) from public, anon;
grant execute on function public.app_mute_reposts(uuid) to authenticated;

create function public.app_unmute_reposts(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social.repost_mute:' || v_uid::text, 0));
  if not exists (select 1 from social.repost_mutes m where m.member_id = v_uid and m.reposter_id = p_member) then
    return;
  end if;
  if (select count(*) from social.repost_mute_events e where e.member_id = v_uid and e.occurred_at > pg_catalog.now() - interval '1 hour') >= 120 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  delete from social.repost_mutes m where m.member_id = v_uid and m.reposter_id = p_member;
  insert into social.repost_mute_events (member_id, reposter_id, action) values (v_uid, p_member, 'reposts_unmuted');
  perform ops.repost_mute_record(v_uid, p_member, 'reposts_unmuted');
end;
$$;
comment on function public.app_unmute_reposts(uuid) is 'Package A (20270126900000): ends a repost mute (also with the switch off, so a member can always undo it). Does nothing if not muted.';
revoke all on function public.app_unmute_reposts(uuid) from public, anon;
grant execute on function public.app_unmute_reposts(uuid) to authenticated;

create function public.app_reposts_muted(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from social.repost_mutes m where m.member_id = social.current_member() and m.reposter_id = p_member);
$$;
comment on function public.app_reposts_muted(uuid) is 'Package A (20270126900000): whether the signed-in member has muted this member''s reposts.';
revoke all on function public.app_reposts_muted(uuid) from public, anon;
grant execute on function public.app_reposts_muted(uuid) to authenticated;

-- Home: as 20261231700000 wrote it, with muted reposters left out of the sharers.
create or replace function public.app_home_feed_page(
  p_filter text default 'all', p_before_at timestamptz default null, p_before_id uuid default null,
  p_limit integer default 20
)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  activity_at timestamptz, reposted_by_id uuid, reposted_by_username text, reposted_by_display_name text,
  reposters jsonb, reposter_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_filter text := coalesce(p_filter, 'all');
  v_official uuid;
begin
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  if v_filter not in ('all', 'following', 'clique') then
    raise exception 'invalid_filter' using errcode = 'P0001';
  end if;
  -- The official account (held 20261225000000) exists only where that migration is applied; Home leaves its
  -- posts out (they have their own slot). Read dynamically, so nothing here depends on the held migration.
  if pg_catalog.to_regclass('social.' || 'official_account') is not null then
    execute 'select o.user_id from social.' || 'official_account o' into v_official;
  end if;
  return query
  with sharers as (
    -- People the member follows whose reposts may introduce a post: visible to the member (no block either
    -- way, not suspended), profile not hidden by moderation, not muted. in_clique: in the member's Clique.
    select f.creator_id as reposter_id,
           exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = f.creator_id and m.removed_at is null) as in_clique
    from social.follows f
    join social.visible_members vm on vm.id = f.creator_id
    where f.follower_id = v_uid
      and f.creator_id <> v_uid  -- UX-43: the member's own reposts are never a source
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = f.creator_id)
      -- Package A (20270126900000): reposts muted by the member introduce nothing (their own posts are unaffected).
      and not exists (select 1 from social.repost_mutes rm where rm.member_id = v_uid and rm.reposter_id = f.creator_id)
      and not exists (select 1 from social.profile_details d where d.user_id = f.creator_id and d.hidden_at is not null)
  ),
  introduced as (
    -- Each post's introduction for this member: the earliest first-ever repost (append-only, undone ones
    -- included) among eligible reposters. It never moves while one of them still reposts the post.
    select rf.post_id, pg_catalog.min(rf.first_at) as at,
           pg_catalog.bool_or(r.post_id is not null) as active,
           pg_catalog.bool_or(r.post_id is not null and sh.in_clique) as active_clique
    from sharers sh
    join social.repost_firsts rf on rf.reposter_id = sh.reposter_id
    left join social.reposts r on r.reposter_id = rf.reposter_id and r.post_id = rf.post_id
    group by rf.post_id
  ),
  items as (
    -- Originals: followed (or the Clique's) posts at their publishing time, never moved by reposts. Never the
    -- member's own (UX-43).
    select s.id as post_id, s.created_at as at, false as via_repost
    from social.posts s
    where s.deleted_at is null
      and s.author_id <> v_uid
      and (v_official is null or s.author_id <> v_official)
      and case when v_filter = 'clique'
               then exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null)
               else exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
          end
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    union all
    -- Reposted: creators the member does not follow (never the member's own posts, UX-43), at the introduction time.
    select i.post_id, i.at, true
    from introduced i
    join social.posts s on s.id = i.post_id
    where i.active
      and (v_filter <> 'clique' or i.active_clique)
      and s.deleted_at is null
      and s.author_id <> v_uid
      and (v_official is null or s.author_id <> v_official)
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  page as (
    select i.post_id, i.at, i.via_repost
    from items i
    join social.posts s on s.id = i.post_id
    join social.visible_members p on p.id = s.author_id
    where (p_before_at is null or (i.at, i.post_id) < (p_before_at, p_before_id))
    order by i.at desc, i.post_id desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ),
  attribution as (
    -- Eligible reposters with an active repost, for the reposted entries on this page only; the same names
    -- and count in every filter.
    select pg.post_id, vm.id as reposter_id, vm.username, vm.display_name,
           pg_catalog.row_number() over (partition by pg.post_id
             order by coalesce(rf.first_at, r.created_at), vm.id) as n,
           pg_catalog.count(*) over (partition by pg.post_id) as total
    from page pg
    join social.reposts r on r.post_id = pg.post_id
    join sharers sh on sh.reposter_id = r.reposter_id
    join social.visible_members vm on vm.id = r.reposter_id
    left join social.repost_firsts rf on rf.reposter_id = r.reposter_id and rf.post_id = r.post_id
    where pg.via_repost
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select pg_catalog.count(*) from social.likes l where l.post_id = s.id),
         (select pg_catalog.count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         pg.at,
         a1.reposter_id, a1.username, a1.display_name,
         case when pg.via_repost then
           coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.reposter_id, 'username', a.username, 'display_name', a.display_name) order by a.n)
                     from attribution a where a.post_id = pg.post_id and a.n <= 2), '[]'::jsonb)
         else '[]'::jsonb end,
         coalesce(a1.total, 0)::integer
  from page pg
  join social.posts s on s.id = pg.post_id
  join social.visible_members p on p.id = s.author_id
  left join attribution a1 on a1.post_id = pg.post_id and a1.n = 1
  order by pg.at desc, pg.post_id desc;
end;
$$;
comment on function public.app_home_feed_page(text, timestamptz, uuid, integer) is 'Home (SP-UX-002 M4, 20261231700000): one row per original post, newest first, paged on (activity_at, id). Never the member''s own posts or reposts (UX-43). Followed (or, with ''clique'', the Clique''s) posts at their publishing time, never moved by reposts; posts by creators the member does not follow, introduced by reposts of people the member follows (or the Clique) at the earliest first-ever repost among them, never moved again; up to two reposter names the member may see and the reposter count. No muted, blocked, suspended, hidden, deleted or official posts. Package A (20270126900000): reposts by members whose reposts the member muted introduce nothing.';
