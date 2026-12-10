-- SP-UX-002 v1.3 — Engagement & Experience Update, stream S5: Home recommendations, coverage protection and reach
-- evaluation. docs/sp-ux-002/v1.3/04-TECHNICAL-IMPACT.md §2, 06-FINAL-APPROVAL-PACK.md §2.
--
-- Invisible while ux13_home_suggestions is off (created off by 20270126000000): app_home_page then returns exactly
-- the rows and order of 20270126100000 (the five new columns at the end are null), the member's "Show fewer" refuses
-- (not_available), and nothing is suggested.
--
--   1. Tiers 1 to 3 are exactly public.app_home_feed_page (unchanged; check 054): unseen Clique, followed creators,
--      reposts. Tier 4, labelled suggestions, is ADDED by public.app_home_page (five new columns at the end:
--      is_suggestion, suggestion_reason, suggestion_topic, suggestion_label, divider). Relationship rows keep their
--      exact order and none is removed; the page grows.
--        * Mixing: with home_rec_min_relationship (4) or more relationship rows on the page, at most 1 suggestion in
--          every home_rec_every_n (5) positions, counted as the app shows the page (the unseen Clique block, the
--          app's app_home_priority(10), first), never after a row of that block.
--        * Cold start: fewer relationship rows: they come first, then up to one page of suggestions under the
--          divider "Picked for you" (no relationship row) or "More from your interests": interest matches first, then
--          popular posts of the last 7 days ("Popular on Splitpost").
--        * Candidates (ops.home_suggest): live posts of the last 7 days, inside the page's own time window (so pages
--          never repeat one), from visible creators in good standing the member does not follow; never the member's
--          own, sample, official or other managed accounts, muted or blocked either way, already viewed, reposted by
--          someone the member follows (it may still arrive as a relationship row), hidden, deleted or reported and
--          awaiting moderation. Topics: the creator's own topic labels (accepted or confirmed, active taxonomy),
--          read only through ops.home_topic_labels; interests from social.member_interest_nodes (a high-sensitivity
--          area only with consent). At most 2 per creator on a page, at least 1 in 3 from a new creator when one is
--          available. Labels: "Suggested for you · because you like <interest>" (a neutral "based on your interests"
--          for high-sensitivity topics, which are never named) or "Popular on Splitpost · suggested while you find
--          people to follow". A post on a high-sensitivity topic is never a popular suggestion: only an interest match
--          the member chose, with consent.
--        * Not suggested: while the member turned suggestions off (social.member_interest_settings), while Home
--          measurement is unhealthy (fail-safe, analytics.home_measure_healthy), for the reach comparison group once
--          it is held back (1,000 active members), and in the Following and Clique filters.
--      Only relationship rows are recorded as served (ops.home_record, coverage).
--   2. "Show fewer posts like this" (public.app_home_show_fewer): a 30-day per-member topic snooze
--      (social.member_topic_snoozes), rate limited with the other settings, only while the switch is on.
--   3. Coverage protection (any pilot size): every Home page with the switch on is checked (ops.home_coverage_check):
--      a relationship row missing or out of order switches ux13_home_suggestions off in the same transaction, with
--      history (ops.feature_switch_events, actor system:ux13-home-protection) and a founder alert (ops.home_alerts),
--      and the page still returns every relationship row. Turning the switch back on is the founder's
--      app_founder_set_switch, with a reason, as for every switch.
--   4. The daily job ops.home_daily_check (scheduled by the operator after analytics.home_measure): the fail-safe
--      (no successful measurement within coverage_failsafe_hours switches the switch off, with history and an alert),
--      the reach statistics of the day (analytics.home_reach_collect, numbers only) and its evaluation
--      (analytics.home_reach_evaluate): insufficient_data, normal, warning or confirmed_deterioration, with every
--      threshold from ops.ux13_settings. Below comparison_min_members active members the state is always
--      insufficient_data and nothing acts. Confirmed deterioration (decline above reach_suspend_decline with the
--      one-sided 95% bound below 1, follower-clustered ratio estimator, reach_confirm_days days in a row, minimums met
--      reach_min_days days in a row) switches the switch off with history and an alert.
--   5. The founder's read, public.app_founder_home_recommendations: switch and suspension state with its reason, the
--      alerts, coverage status, the last fail-safe check, the reach states and the before-and-after view (each
--      member's reach in the baseline week before the first activation, against since). Founder only, numbers only.
--   6. Measures (AC-10-1 to 10-3, 04-TECHNICAL-IMPACT §10), in the same founder read under "measures" (28 days,
--      counts only): suggestion share (analytics.home_mix_daily, written by app_home_page through ops.home_mix_record),
--      topic pages opened from a topic or from a post's tag (topic_page_viewed events, 20270126300000), follows by
--      source (a Follow on a Home suggestion now records the source 'suggestion'; no point or reward reads a source)
--      and topics per post (ops.post_topic_counts). Coverage (delivery and reach) stays app_founder_home_measurement.
--      Every measure, and the reach pairs and active members above, counts genuine activity only: reporting class 1
--      (analytics.reporting_class), never a sample or managed creator, a synthetic fan, a test account or the
--      official account (AC-10-3).

-- ---------------------------------------------------------------------------
-- 1. Settings: the size of the reach comparison group (approved: 10%), held back only from comparison_min_members.

alter table ops.ux13_settings
  add column reach_comparison_share numeric not null default 0.10 check (reach_comparison_share > 0 and reach_comparison_share <= 0.5);
comment on column ops.ux13_settings.reach_comparison_share is 'Share of members held back from Home suggestions as the reach comparison group, only once there are comparison_min_members active members (06-FINAL-APPROVAL-PACK §2.2; 20270126600000).';

-- ---------------------------------------------------------------------------
-- 2. Records: alerts, daily checks, reach statistics and states, topic snoozes

create table ops.home_alerts (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default pg_catalog.now(),
  kind         text not null check (kind in ('coverage', 'failsafe', 'reach_confirmed', 'reach_warning')),
  reason       text not null check (char_length(reason) between 3 and 300),
  detail       jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(detail) = 'object'),
  suspended    boolean not null default false
);
comment on table ops.home_alerts is 'Founder alerts about Home suggestions: a displaced followed post (coverage), measurement not healthy (fail-safe), reach warnings and confirmed deterioration; suspended when the alert switched ux13_home_suggestions off. Numbers only. Append-only (SP-UX-002 v1.3, 20270126600000).';
alter table ops.home_alerts enable row level security;
revoke all on table ops.home_alerts from public, anon, authenticated, service_role;
create trigger home_alerts_append_only
before update or delete on ops.home_alerts
for each row execute function ops.history_append_only();

create table ops.home_daily_checks (
  id               bigint generated always as identity primary key,
  checked_at       timestamptz not null default pg_catalog.now(),
  day              date not null,
  measure_healthy  boolean not null,
  switch_was_on    boolean not null,
  failsafe_acted   boolean not null,
  reach_state      text not null
);
comment on table ops.home_daily_checks is 'Every run of ops.home_daily_check: whether Home measurement was healthy, whether the fail-safe switched suggestions off, and the reach state of the day (20270126600000).';
alter table ops.home_daily_checks enable row level security;
revoke all on table ops.home_daily_checks from public, anon, authenticated, service_role;

create table analytics.home_reach_daily (
  day               date not null,
  grp               text not null check (grp in ('treatment', 'comparison')),
  pairs             bigint not null check (pairs >= 0),
  viewed            bigint not null check (viewed >= 0 and viewed <= pairs),
  followers         integer not null check (followers >= 0),
  active_followers  integer not null check (active_followers >= 0),
  creators          integer not null check (creators >= 0),
  sum_n2            numeric not null default 0,
  sum_y2            numeric not null default 0,
  sum_ny            numeric not null default 0,
  completeness      numeric not null check (completeness >= 0 and completeness <= 1),
  computed_at       timestamptz not null default pg_catalog.now(),
  primary key (day, grp)
);
comment on table analytics.home_reach_daily is 'Reach of followed posts whose 7-day window closed (posted 8 to 14 days before the day), per group: eligible follower-post pairs, viewed, followers, active followers (Home on 3 of the last 7 days), creators, the per-follower sums of squares for clustered errors, and data completeness. Numbers only, no member ids (20270126600000).';
alter table analytics.home_reach_daily enable row level security;
revoke all on table analytics.home_reach_daily from public, anon, authenticated, service_role;

create table analytics.home_reach_states (
  day               date primary key,
  state             text not null check (state in ('insufficient_data', 'normal', 'warning', 'confirmed_deterioration')),
  active_members    integer not null,
  minimums_met      boolean not null,
  met_days          integer not null,
  decline           numeric,
  upper_ratio       numeric,
  confirmed_signal  boolean not null default false,
  short             jsonb not null default '{}'::jsonb,
  acted             boolean not null default false,
  evaluated_at      timestamptz not null default pg_catalog.now()
);
comment on table analytics.home_reach_states is 'The daily reach evaluation: insufficient_data (with the minimums that are short), normal, warning or confirmed_deterioration; the relative decline of the suggested group against the comparison group and the one-sided 95% upper bound of their reach ratio (follower-clustered). Numbers only (20270126600000).';
alter table analytics.home_reach_states enable row level security;
revoke all on table analytics.home_reach_states from public, anon, authenticated, service_role;

create table social.member_topic_snoozes (
  member_id      uuid not null references public.profiles (id) on delete cascade,
  node_id        text not null check (char_length(node_id) between 1 and 120),
  snoozed_until  timestamptz not null,
  created_at     timestamptz not null default pg_catalog.now(),
  primary key (member_id, node_id)
);
comment on table social.member_topic_snoozes is 'A member''s own "Show fewer posts like this": Home suggests nothing carrying the topic (or, for an interest, any of its topics) until snoozed_until (30 days). Private to the member; written only by public.app_home_show_fewer (SP-UX-002 v1.3, 20270126600000).';
alter table social.member_topic_snoozes enable row level security;
revoke all on table social.member_topic_snoozes from public, anon, authenticated, service_role;

-- "Show fewer" shares the hourly limit log of the other settings (social.content_rate_check) under its own name.
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'social.content_actions'::regclass and c.conname = 'content_actions_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('save' = any (v_list)) then
    raise exception 'the content action names could not be read';
  end if;
  if not ('home_fewer' = any (v_list)) then
    v_list := v_list || 'home_fewer'::text;
  end if;
  alter table social.content_actions drop constraint content_actions_action_check;
  execute pg_catalog.format('alter table social.content_actions add constraint content_actions_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- ---------------------------------------------------------------------------
-- 3. Suspension: the one automatic path that switches ux13_home_suggestions off

create function ops.home_suspend(p_kind text, p_reason text, p_detail jsonb)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acted boolean;
begin
  update ops.feature_switches set enabled = false, updated_at = pg_catalog.now(), updated_by = 'system:ux13-home-protection'
  where feature = 'ux13_home_suggestions' and enabled;
  v_acted := found;
  if v_acted then
    insert into ops.feature_switch_events (feature, enabled, reason, changed_by)
    values ('ux13_home_suggestions', false, pg_catalog.left('Automatic suspension (' || p_kind || '): ' || p_reason, 300), 'system:ux13-home-protection');
  end if;
  insert into ops.home_alerts (kind, reason, detail, suspended)
  values (p_kind, pg_catalog.left(p_reason, 300), coalesce(p_detail, '{}'::jsonb), v_acted);
  return v_acted;
end;
$$;
comment on function ops.home_suspend(text, text, jsonb) is 'Switches ux13_home_suggestions off (if on) with history in ops.feature_switch_events (actor system:ux13-home-protection) and records a founder alert (ops.home_alerts). Reactivation is the founder''s app_founder_set_switch. Server only (20270126600000).';
revoke all on function ops.home_suspend(text, text, jsonb) from public, anon, authenticated, service_role;

-- Coverage: the relationship rows Home returns must be exactly the feed page's, in its order. Any difference is a
-- defect: suggestions are suspended at once and the founder is alerted (ids are never recorded, only counts).
create function ops.home_coverage_check(p_member uuid, p_expected uuid[], p_served uuid[])
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if coalesce(p_expected, '{}'::uuid[]) = coalesce(p_served, '{}'::uuid[]) then
    return true;
  end if;
  perform ops.home_suspend('coverage', 'A followed post was missing or out of order on a Home page with suggestions',
    pg_catalog.jsonb_build_object(
      'expected', pg_catalog.cardinality(coalesce(p_expected, '{}'::uuid[])),
      'served', pg_catalog.cardinality(coalesce(p_served, '{}'::uuid[])),
      'missing', (select pg_catalog.count(*) from unnest(coalesce(p_expected, '{}'::uuid[])) x
                  where not (x = any (coalesce(p_served, '{}'::uuid[]))))));
  return false;
end;
$$;
comment on function ops.home_coverage_check(uuid, uuid[], uuid[]) is 'Coverage protection: true when Home returned exactly the relationship rows of app_home_feed_page in their order; otherwise suspends ux13_home_suggestions (ops.home_suspend, kind coverage) and returns false, and app_home_page returns the relationship rows only. Server only (20270126600000).';
revoke all on function ops.home_coverage_check(uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Suggestions

-- The reach comparison group: a fixed share of members by a hash of the account id.
create function ops.home_comparison_bucket(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_member is not null
     and ((pg_catalog.hashtextextended('ux13-reach-comparison:' || p_member::text, 0) % 10000) + 10000) % 10000
         < (select s.reach_comparison_share from ops.ux13_settings s where s.id) * 10000;
$$;
comment on function ops.home_comparison_bucket(uuid) is 'Whether a member falls in the reach comparison group (reach_comparison_share of members, by a hash of the id). Held back from suggestions only through ops.home_in_comparison. Server only (20270126600000).';
revoke all on function ops.home_comparison_bucket(uuid) from public, anon, authenticated, service_role;

create function ops.home_in_comparison(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select st.active_members from analytics.home_reach_states st order by st.day desc limit 1), 0)
           >= (select s.comparison_min_members from ops.ux13_settings s where s.id)
     and ops.home_comparison_bucket(p_member);
$$;
comment on function ops.home_in_comparison(uuid) is 'Whether a member is held back from suggestions as the reach comparison group: only once the latest daily evaluation counted comparison_min_members active members (20270126600000). Server only.';
revoke all on function ops.home_in_comparison(uuid) from public, anon, authenticated, service_role;

-- The one read of labels for Home suggestions: the creator's own topic and subject labels of the given posts,
-- accepted or confirmed, only while ux13_home_suggestions is on (pinned in checks 063 and 079).
create function ops.home_topic_labels(p_posts uuid[])
returns table (post_id uuid, node_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.post_id, x.node_id
  from intel.post_labels x
  where ops.feature_on('ux13_home_suggestions')
    and x.post_id = any (coalesce(p_posts, '{}'::uuid[]))
    and x.source = 'creator' and x.facet in ('topic', 'interest')
    and x.review_state in ('accepted', 'confirmed');
$$;
comment on function ops.home_topic_labels(uuid[]) is 'The topics a creator chose for their own posts (source creator, topic and subject facets, accepted or confirmed), for Home suggestions only, only while ux13_home_suggestions is on. Reads no member data. Server only (20270126600000).';
revoke all on function ops.home_topic_labels(uuid[]) from public, anon, authenticated, service_role;

-- The suggestions for one Home page: where each goes (after which relationship row) and why.
create function ops.home_suggest(p_member uuid, p_filter text, p_page uuid[], p_limit integer, p_before timestamptz, p_floor timestamptz)
returns table (s_after integer, s_seq integer, s_post uuid, s_reason text, s_topic text, s_label text, s_divider text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_set ops.ux13_settings;
  v_ver bigint;
  v_page uuid[] := coalesce(p_page, '{}'::uuid[]);
  v_n integer := pg_catalog.cardinality(coalesce(p_page, '{}'::uuid[]));
  v_lim integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_upper timestamptz := least(coalesce(p_before, pg_catalog.now()), pg_catalog.now());
  v_lower timestamptz := pg_catalog.now() - interval '7 days';
  v_cold boolean;
  v_clique uuid[];
  v_slots integer[] := '{}';
  v_pos integer;
  v_need integer;
  i integer;
  j integer;
  v_ids uuid[];
  v_authors uuid[];
  v_new boolean[];
  v_reasons text[];
  v_topics text[];
  v_labels text[];
  v_used boolean[];
  v_count jsonb := '{}'::jsonb;
  v_picked integer := 0;
  v_new_in_triple boolean := false;
  v_choice integer;
begin
  if p_member is null or coalesce(p_filter, 'all') <> 'all' or not ops.feature_on('ux13_home_suggestions') then
    return;
  end if;
  -- Fail-safe: no suggestion unless coverage is being measured.
  if not analytics.home_measure_healthy() then
    return;
  end if;
  if not coalesce((select m.suggestions_on from social.member_interest_settings m where m.member_id = p_member), true) then
    return;
  end if;
  if ops.home_in_comparison(p_member) then
    return;
  end if;
  v_ver := taxonomy.active_version();
  select * into v_set from ops.ux13_settings s where s.id;
  v_cold := v_n < v_set.home_rec_min_relationship;

  if v_cold then
    -- Cold start: up to one page in all, below the relationship rows.
    v_need := v_lim - v_n;
  else
    -- A full page covers only its own time span, so the next page's suggestions never repeat these.
    if v_n >= v_lim and p_floor is not null then
      v_lower := greatest(v_lower, p_floor);
    end if;
    -- The unseen Clique block as the app shows it (app_home_priority(10): unseen posts of the member's Clique, 7
    -- days, newest first) comes first on screen; positions are counted from its end and no suggestion follows one
    -- of its rows.
    v_clique := array(
      select s.id
      from social.clique_members m
      join social.follows f on f.follower_id = p_member and f.creator_id = m.creator_id
      join social.posts s on s.author_id = m.creator_id
      join social.visible_members vm on vm.id = s.author_id
      where m.fan_id = p_member and m.removed_at is null
        and s.deleted_at is null
        and s.created_at >= f.followed_at
        and s.created_at >= pg_catalog.now() - interval '7 days'
        and not exists (select 1 from social.post_views v where v.viewer_id = p_member and v.post_id = s.id)
        and not exists (select 1 from social.mutes mu where mu.member_id = p_member and mu.creator_id = s.author_id)
      order by s.created_at desc, s.id desc
      limit 10);
    v_pos := (select pg_catalog.count(*)::integer from unnest(v_page) x where x = any (v_clique));
    for i in 1 .. v_n loop
      continue when v_page[i] = any (v_clique);
      v_pos := v_pos + 1;
      if (v_pos + 1) % v_set.home_rec_every_n = 0 then
        v_slots := v_slots || i;
        v_pos := v_pos + 1;
      end if;
    end loop;
    v_need := pg_catalog.cardinality(v_slots);
  end if;
  if v_need <= 0 or v_ver is null then
    return;
  end if;

  with cand as (
    select p.id, p.author_id, p.created_at,
           (select pg_catalog.count(*) from social.post_views v where v.post_id = p.id) as viewers,
           -- A new creator: the one rule shared with Discover (social.is_new_creator, 20270126300000).
           social.is_new_creator(p.author_id) as is_new
    from social.posts p
    join social.visible_members vm on vm.id = p.author_id
    where p.deleted_at is null and p.hidden_at is null
      and p.created_at > v_lower and p.created_at <= v_upper
      and p.author_id <> p_member
      and not (p.id = any (v_page))
      and not exists (select 1 from social.follows f where f.follower_id = p_member and f.creator_id = p.author_id)
      and not ops.is_managed(p.author_id)
      and not social.is_official(p.author_id)
      and ops.member_standing(p.author_id) is null
      and not exists (select 1 from social.blocks b where (b.blocker_id = p_member and b.blocked_id = p.author_id)
                                                     or (b.blocker_id = p.author_id and b.blocked_id = p_member))
      and not exists (select 1 from social.mutes mu where (mu.member_id = p_member and mu.creator_id = p.author_id)
                                                     or (mu.member_id = p.author_id and mu.creator_id = p_member))
      and not exists (select 1 from social.post_views v where v.viewer_id = p_member and v.post_id = p.id)
      and not exists (select 1 from social.reposts r join social.follows f on f.follower_id = p_member and f.creator_id = r.reposter_id
                      where r.post_id = p.id)
      and not exists (select 1 from ops.content_reports cr where cr.target_type = 'post' and cr.target_id = p.id and cr.status = 'open')
    order by p.created_at desc, p.id desc
    limit 500
  ),
  lab as (
    select l.post_id, l.node_id, n.kind,
           case when n.kind = 'topic' then n.parent_id else n.id end as area,
           (n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high') as high
    from ops.home_topic_labels(array(select c.id from cand c)) l
    join taxonomy.nodes n on n.version_id = v_ver and n.id = l.node_id and n.kind in ('topic', 'interest')
    left join taxonomy.nodes par on par.version_id = v_ver and par.id = n.parent_id
  ),
  snoozed as (
    select z.node_id from social.member_topic_snoozes z where z.member_id = p_member and z.snoozed_until > pg_catalog.now()
  ),
  mine as (
    select m.node_id, coalesce(n.member_label, n.label) as label,
           case when n.kind = 'interest' then n.id else n.parent_id end as area,
           (n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high') as high,
           m.consented_at is not null as consented
    from social.member_interest_nodes m
    join taxonomy.nodes n on n.version_id = v_ver and n.id = m.node_id and n.kind in ('interest', 'topic')
    left join taxonomy.nodes par on par.version_id = v_ver and par.id = n.parent_id
    where m.member_id = p_member
  ),
  -- Consent is asked per area: a high-sensitivity topic is used only where the member consented in its area.
  consented_areas as (select distinct mi.area from mine mi where mi.consented),
  eligible as (
    select c.* from cand c
    where not exists (select 1 from lab l where l.post_id = c.id and (l.node_id in (select z.node_id from snoozed z)
                                                                     or l.area in (select z.node_id from snoozed z)))
  ),
  matched as (
    select distinct on (l.post_id) l.post_id, l.node_id as topic, mi.label, (mi.high or l.high) as sensitive
    from lab l
    join mine mi on mi.node_id = l.node_id or (mi.node_id = l.area and l.kind = 'topic')
    where (not (mi.high or l.high)) or l.area in (select a.area from consented_areas a)
    order by l.post_id, (mi.node_id = l.node_id) desc, (l.kind = 'topic') desc, l.node_id, mi.node_id
  ),
  main_topic as (
    select distinct on (l.post_id) l.post_id, l.node_id
    from lab l
    order by l.post_id, (l.kind = 'topic') desc, l.node_id
  ),
  ranked as (
    select e.id, e.author_id, e.is_new,
           case when m.post_id is not null then 'interest' else 'popular' end as reason,
           coalesce(m.topic, mt.node_id) as topic,
           case when m.post_id is null then 'Popular on Splitpost · suggested while you find people to follow'
                when m.sensitive then 'Suggested for you · based on your interests'
                else 'Suggested for you · because you like ' || m.label end as label,
           pg_catalog.row_number() over (order by (m.post_id is not null) desc, e.viewers desc, e.created_at desc, e.id desc) as rk
    from eligible e
    left join matched m on m.post_id = e.id
    left join main_topic mt on mt.post_id = e.id
    -- Popular posts only at cold start, and never one on a high-sensitivity topic: a member sees such a post only as
    -- an interest match they chose, with consent.
    where m.post_id is not null
       or (v_cold and not exists (select 1 from lab l where l.post_id = e.id and l.high))
  )
  select coalesce(pg_catalog.array_agg(r.id order by r.rk), '{}'), coalesce(pg_catalog.array_agg(r.author_id order by r.rk), '{}'),
         coalesce(pg_catalog.array_agg(r.is_new order by r.rk), '{}'), coalesce(pg_catalog.array_agg(r.reason order by r.rk), '{}'),
         coalesce(pg_catalog.array_agg(r.topic order by r.rk), '{}'), coalesce(pg_catalog.array_agg(r.label order by r.rk), '{}')
  into v_ids, v_authors, v_new, v_reasons, v_topics, v_labels
  from ranked r;

  v_used := pg_catalog.array_fill(false, array[pg_catalog.cardinality(v_ids)]);
  while v_picked < v_need loop
    v_choice := null;
    -- At least 1 in 3 from a new creator: the third of each group of three is a new creator's when one is left.
    if v_picked % 3 = 2 and not v_new_in_triple then
      for j in 1 .. coalesce(pg_catalog.cardinality(v_ids), 0) loop
        if not v_used[j] and v_new[j] and coalesce((v_count ->> v_authors[j]::text)::integer, 0) < 2 then
          v_choice := j;
          exit;
        end if;
      end loop;
    end if;
    if v_choice is null then
      for j in 1 .. coalesce(pg_catalog.cardinality(v_ids), 0) loop
        -- At most 2 per creator.
        if not v_used[j] and coalesce((v_count ->> v_authors[j]::text)::integer, 0) < 2 then
          v_choice := j;
          exit;
        end if;
      end loop;
    end if;
    exit when v_choice is null;
    v_used[v_choice] := true;
    v_count := v_count || pg_catalog.jsonb_build_object(v_authors[v_choice]::text, coalesce((v_count ->> v_authors[v_choice]::text)::integer, 0) + 1);
    if v_picked % 3 = 0 then
      v_new_in_triple := false;
    end if;
    v_new_in_triple := v_new_in_triple or v_new[v_choice];
    v_picked := v_picked + 1;
    s_post := v_ids[v_choice];
    s_reason := v_reasons[v_choice];
    s_topic := v_topics[v_choice];
    s_label := v_labels[v_choice];
    if v_cold then
      s_after := v_n;
      s_seq := v_picked;
      s_divider := case when v_picked = 1 then case when v_n = 0 then 'Picked for you' else 'More from your interests' end end;
    else
      s_after := v_slots[v_picked];
      s_seq := 1;
      s_divider := null;
    end if;
    return next;
  end loop;
end;
$$;
comment on function ops.home_suggest(uuid, text, uuid[], integer, timestamptz, timestamptz) is 'The labelled suggestions for one Home page (SP-UX-002 v1.3, 20270126600000): only while ux13_home_suggestions is on, Home measurement is healthy, the member has suggestions on and is not in the held-back comparison group, and in the all view. Mixing (4 or more relationship rows): at most 1 in every home_rec_every_n positions counted after the unseen Clique block, interest matches only, within the page''s time span. Cold start: up to one page below the relationship rows, interest matches then popular posts of 7 days (never one on a high-sensitivity topic), with the divider. Exclusions, caps (2 per creator, 1 in 3 from a new creator) and labels as in the migration header. Server only.';
revoke all on function ops.home_suggest(uuid, text, uuid[], integer, timestamptz, timestamptz) from public, anon, authenticated, service_role;

-- Suggestion share (AC-10-2): how many rows the all view of Home returned per Toronto day, relationship rows and
-- suggestions by reason. Counts only, no member or post id; genuine members only (AC-10-3).
create table analytics.home_mix_daily (
  day           date primary key,
  pages         bigint not null default 0 check (pages >= 0),
  relationship  bigint not null default 0 check (relationship >= 0),
  interest      bigint not null default 0 check (interest >= 0),
  popular       bigint not null default 0 check (popular >= 0)
);
comment on table analytics.home_mix_daily is 'Suggestion share (AC-10-2): per Toronto day, the all-view Home pages genuine members loaded and the rows they returned: relationship rows, interest suggestions and popular suggestions. Counts only, no ids; written only by ops.home_mix_record while Home is measured (SP-UX-002 v1.3, 20270126600000).';
alter table analytics.home_mix_daily enable row level security;
revoke all on table analytics.home_mix_daily from public, anon, authenticated, service_role;

-- The one writer of the suggestion share counts. Server only: called by public.app_home_page for the signed-in member
-- it resolved, with the rows that page returned.
create function ops.home_mix_record(p_member uuid, p_filter text, p_relationship integer, p_interest integer, p_popular integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_member is null or coalesce(p_filter, 'all') <> 'all'
     or not coalesce((select s.measure_home from ops.ux13_settings s where s.id), false)
     -- AC-10-3: sample, synthetic, test and official accounts stay out of the measures.
     or analytics.reporting_class(p_member, null) <> 1 then
    return false;
  end if;
  insert into analytics.home_mix_daily as d (day, pages, relationship, interest, popular)
  values ((pg_catalog.now() at time zone 'America/Toronto')::date, 1, greatest(coalesce(p_relationship, 0), 0),
          greatest(coalesce(p_interest, 0), 0), greatest(coalesce(p_popular, 0), 0))
  on conflict (day) do update set pages = d.pages + 1, relationship = d.relationship + excluded.relationship,
    interest = d.interest + excluded.interest, popular = d.popular + excluded.popular;
  return true;
end;
$$;
comment on function ops.home_mix_record(uuid, text, integer, integer, integer) is 'Suggestion share (AC-10-2): adds one all-view Home page and its relationship rows and suggestions (interest, popular) to the day''s counts in analytics.home_mix_daily, while Home is measured, for genuine members only (reporting class 1). Counts only. Server only; called by public.app_home_page (SP-UX-002 v1.3, 20270126600000).';
revoke all on function ops.home_mix_record(uuid, text, integer, integer, integer) from public, anon, authenticated, service_role;

-- Home: the same page as before, with suggestions added (never replacing or moving a relationship row).
drop function public.app_home_page(text, timestamptz, uuid, integer);
create function public.app_home_page(p_filter text default 'all', p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20)
returns table (id uuid, author_id uuid, author_username text, author_display_name text, body text, created_at timestamptz,
               like_count bigint, comment_count bigint, liked_by_me boolean, author_in_my_clique boolean, is_mine boolean,
               media jsonb, activity_at timestamptz, reposted_by_id uuid, reposted_by_username text,
               reposted_by_display_name text, reposters jsonb, reposter_count integer,
               is_suggestion boolean, suggestion_reason text, suggestion_topic text, suggestion_label text, divider text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ux13_home_suggestions') then
    -- Exactly as 20270126100000: the feed page's rows and order, recorded while measurement is on.
    return query
    with page as materialized (
      select f.* from public.app_home_feed_page(p_filter, p_before_at, p_before_id, p_limit) f
    ),
    rec as materialized (
      select ops.home_record(v_uid, array(select pg.id from page pg)) as recorded,
             ops.home_mix_record(v_uid, p_filter, (select pg_catalog.count(*)::integer from page pg), 0, 0) as mixed
    )
    select pg.id, pg.author_id, pg.author_username, pg.author_display_name, pg.body, pg.created_at,
           pg.like_count, pg.comment_count, pg.liked_by_me, pg.author_in_my_clique, pg.is_mine,
           pg.media, pg.activity_at, pg.reposted_by_id, pg.reposted_by_username,
           pg.reposted_by_display_name, pg.reposters, pg.reposter_count,
           null::boolean, null::text, null::text, null::text, null::text
    from page pg
    cross join rec
    order by pg.activity_at desc, pg.id desc;
    if not found then
      perform ops.home_record(v_uid, '{}'::uuid[]);
    end if;
    return;
  end if;

  return query
  with page as materialized (
    select f.*, pg_catalog.row_number() over (order by f.activity_at desc, f.id desc)::integer as rn
    from public.app_home_feed_page(p_filter, p_before_at, p_before_id, p_limit) f
  ),
  -- Only relationship rows count as served (coverage); suggestions are not followed posts.
  rec as materialized (
    select ops.home_record(v_uid, array(select pg.id from page pg)) as recorded
  ),
  sug as materialized (
    select s.* from ops.home_suggest(v_uid, p_filter, array(select pg.id from page pg order by pg.rn), p_limit, p_before_at,
                                     (select pg_catalog.min(pg.activity_at) from page pg)) s
  ),
  merged as materialized (
    select pg.id as post_id, false as sugg, pg.rn as k1, 0 as k2, 0 as k3 from page pg
    union all
    select s.s_post, true, s.s_after, 1, s.s_seq from sug s
  ),
  chk as materialized (
    select ops.home_coverage_check(v_uid,
                                   array(select pg.id from page pg order by pg.rn),
                                   array(select m.post_id from merged m where not m.sugg order by m.k1, m.k2, m.k3)) as ok
  ),
  -- Suggestion share (AC-10-2): the rows this page returns (no suggestion after a failed coverage check).
  mix as materialized (
    select ops.home_mix_record(v_uid, p_filter, (select pg_catalog.count(*)::integer from page pg),
                               case when c.ok then (select pg_catalog.count(*)::integer from sug s where s.s_reason = 'interest') else 0 end,
                               case when c.ok then (select pg_catalog.count(*)::integer from sug s where s.s_reason = 'popular') else 0 end) as mixed
    from chk c
  )
  select coalesce(pg.id, sp.id), coalesce(pg.author_id, sp.author_id),
         case when m.sugg then pr.username else pg.author_username end,
         case when m.sugg then pr.display_name else pg.author_display_name end,
         coalesce(pg.body, sp.body), coalesce(pg.created_at, sp.created_at),
         case when m.sugg then (select pg_catalog.count(*) from social.likes l where l.post_id = sp.id) else pg.like_count end,
         case when m.sugg then (select pg_catalog.count(*) from social.comments c where c.post_id = sp.id and c.deleted_at is null) else pg.comment_count end,
         case when m.sugg then exists (select 1 from social.likes l where l.post_id = sp.id and l.user_id = v_uid) else pg.liked_by_me end,
         case when m.sugg then false else pg.author_in_my_clique end,
         case when m.sugg then false else pg.is_mine end,
         case when m.sugg then social.post_media_json(sp.id) else pg.media end,
         case when m.sugg then sp.created_at else pg.activity_at end,
         pg.reposted_by_id, pg.reposted_by_username, pg.reposted_by_display_name,
         case when m.sugg then '[]'::jsonb else pg.reposters end,
         case when m.sugg then 0 else pg.reposter_count end,
         m.sugg,
         s.s_reason, s.s_topic, s.s_label, s.s_divider
  from merged m
  cross join chk
  cross join rec
  cross join mix
  left join page pg on not m.sugg and pg.id = m.post_id
  left join sug s on m.sugg and s.s_post = m.post_id
  left join social.posts sp on m.sugg and sp.id = m.post_id
  left join public.profiles pr on m.sugg and pr.id = sp.author_id
  -- A failed coverage check (suggestions now suspended) still returns every relationship row.
  where not m.sugg or chk.ok
  order by m.k1, m.k2, m.k3;
  if not found then
    perform ops.home_record(v_uid, '{}'::uuid[]);
  end if;
end;
$$;
comment on function public.app_home_page(text, timestamptz, uuid, integer) is 'Home for the signed-in member: exactly the rows and order of app_home_feed_page, and, while measurement is on, a record of what was served (ids only) and that Home was loaded today (SP-UX-002 v1.3, 20270126100000). Recommendations are added here later behind ux13_home_suggestions. SP-UX-002 v1.3 S5 (20270126600000): while ux13_home_suggestions is on, labelled suggestions (is_suggestion, suggestion_reason interest or popular, suggestion_topic for Show fewer, suggestion_label, divider) are added between or after the relationship rows by ops.home_suggest, which never removes or moves one; every page is checked (ops.home_coverage_check) and any displacement suspends suggestions and returns the relationship rows only. Only relationship rows are recorded as served; the rows of each all-view page are counted for the suggestion share (ops.home_mix_record, AC-10-2). Off: the five new columns are null and everything else is as before.';
revoke all on function public.app_home_page(text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.app_home_page(text, timestamptz, uuid, integer) to authenticated;

-- "Show fewer posts like this": the topic is snoozed for the member for 30 days.
create function public.app_home_show_fewer(p_topic text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint;
  v_until timestamptz := pg_catalog.now() + interval '30 days';
begin
  if not ops.feature_on('ux13_home_suggestions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_ver := taxonomy.active_version();
  if v_ver is null then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if not exists (select 1 from taxonomy.nodes n where n.version_id = v_ver and n.id = p_topic and n.kind in ('interest', 'topic')) then
    raise exception 'invalid_topic' using errcode = 'P0001';
  end if;
  -- At most 60 an hour, shared log with the other settings.
  perform social.content_rate_check(v_uid, array['home_fewer'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'home_fewer');
  delete from social.member_topic_snoozes z where z.member_id = v_uid and z.snoozed_until <= pg_catalog.now();
  insert into social.member_topic_snoozes as z (member_id, node_id, snoozed_until)
  values (v_uid, p_topic, v_until)
  on conflict (member_id, node_id) do update set snoozed_until = excluded.snoozed_until, created_at = pg_catalog.now();
  return pg_catalog.jsonb_build_object('topic', p_topic, 'until', v_until);
end;
$$;
comment on function public.app_home_show_fewer(text) is 'SP-UX-002 v1.3 S5 (20270126600000): "Show fewer posts like this" on a Home suggestion: Home suggests nothing carrying that topic (an interest or topic of the active taxonomy) to the signed-in member for 30 days. The member''s own rows only; rate limited (60 an hour, shared with the other settings). Only while ux13_home_suggestions is on (not_available otherwise).';
revoke all on function public.app_home_show_fewer(text) from public, anon;
grant execute on function public.app_home_show_fewer(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reach: eligible follower-post pairs, the daily statistics and the four states

-- Each eligible follower of each followed post posted between two days (Toronto) whose 7-day window has closed, as
-- analytics.home_measure counts them (following before the post, no block either way, not muting, active on Home
-- in the window, measurement started before the post), and whether they viewed it within the window.
create function analytics.home_reach_pairs(p_from date, p_to date)
returns table (follower_id uuid, post_id uuid, author_id uuid, viewed boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select f.follower_id, p.id, p.author_id,
         exists (select 1 from social.post_views v where v.post_id = p.id and v.viewer_id = f.follower_id
                 and v.viewed_at <= p.created_at + interval '7 days')
  from social.posts p
  join social.follows f on f.creator_id = p.author_id and f.followed_at <= p.created_at and f.follower_id <> p.author_id
  where p.deleted_at is null and p.hidden_at is null
    -- AC-10-3: genuine pairs only, as analytics.home_measure (reporting class 1: never a sample or managed creator, a
    -- synthetic fan, a test account or the official account on either side).
    and analytics.reporting_class(f.follower_id, p.author_id) = 1
    and (p.created_at at time zone 'America/Toronto')::date between p_from and p_to
    and p.created_at + interval '7 days' <= pg_catalog.now()
    and exists (select 1 from analytics.home_loads l where l.day <= (p.created_at at time zone 'America/Toronto')::date)
    and not exists (select 1 from social.blocks b where (b.blocker_id = f.follower_id and b.blocked_id = p.author_id)
                                                   or (b.blocker_id = p.author_id and b.blocked_id = f.follower_id))
    and not exists (select 1 from social.mutes mu where mu.member_id = f.follower_id and mu.creator_id = p.author_id)
    and exists (select 1 from analytics.home_loads l where l.member_id = f.follower_id
                and l.day between (p.created_at at time zone 'America/Toronto')::date
                              and ((p.created_at + interval '7 days') at time zone 'America/Toronto')::date);
$$;
comment on function analytics.home_reach_pairs(date, date) is 'Eligible follower-post pairs of followed posts posted between two Toronto days whose 7-day window has closed, with whether the follower viewed the post within it (the rules of analytics.home_measure; genuine pairs only, reporting class 1). Read by the reach statistics and the founder''s before-and-after view only. Server only (20270126600000).';
revoke all on function analytics.home_reach_pairs(date, date) from public, anon, authenticated, service_role;

-- The day's statistics: posts of the 7 days whose windows closed most recently (8 to 14 days before), per group.
create function analytics.home_reach_collect(p_day date)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_complete numeric;
begin
  -- Completeness: the share of the last 7 days with a successful Home measurement run (serving log and views read).
  select pg_catalog.count(distinct (r.ran_at at time zone 'America/Toronto')::date)::numeric / 7 into v_complete
  from analytics.home_measure_runs r
  where r.ok and (r.ran_at at time zone 'America/Toronto')::date between p_day - 6 and p_day;
  delete from analytics.home_reach_daily d where d.day = p_day;
  with pairs as (
    select pr.*, case when ops.home_comparison_bucket(pr.follower_id) then 'comparison' else 'treatment' end as grp
    from analytics.home_reach_pairs(p_day - 14, p_day - 8) pr
  ),
  fol as (
    select pa.grp, pa.follower_id, pg_catalog.count(*)::numeric as n, pg_catalog.count(*) filter (where pa.viewed)::numeric as y
    from pairs pa group by pa.grp, pa.follower_id
  ),
  act as (
    select l.member_id from analytics.home_loads l where l.day between p_day - 6 and p_day
      and analytics.reporting_class(l.member_id, null) = 1
    group by l.member_id having pg_catalog.count(*) >= 3
  )
  insert into analytics.home_reach_daily (day, grp, pairs, viewed, followers, active_followers, creators, sum_n2, sum_y2, sum_ny, completeness)
  select p_day, g.grp,
         coalesce((select pg_catalog.sum(fo.n) from fol fo where fo.grp = g.grp), 0)::bigint,
         coalesce((select pg_catalog.sum(fo.y) from fol fo where fo.grp = g.grp), 0)::bigint,
         (select pg_catalog.count(*) from fol fo where fo.grp = g.grp)::integer,
         (select pg_catalog.count(*) from fol fo where fo.grp = g.grp and fo.follower_id in (select a.member_id from act a))::integer,
         (select pg_catalog.count(distinct pa.author_id) from pairs pa where pa.grp = g.grp)::integer,
         coalesce((select pg_catalog.sum(fo.n * fo.n) from fol fo where fo.grp = g.grp), 0),
         coalesce((select pg_catalog.sum(fo.y * fo.y) from fol fo where fo.grp = g.grp), 0),
         coalesce((select pg_catalog.sum(fo.n * fo.y) from fol fo where fo.grp = g.grp), 0),
         least(v_complete, 1)
  from (values ('treatment'), ('comparison')) g (grp);
end;
$$;
comment on function analytics.home_reach_collect(date) is 'Writes the day''s reach statistics per group (suggested and comparison, by ops.home_comparison_bucket): pairs, viewed, followers, active followers, creators, the per-follower sums for clustered errors and completeness. Numbers only, no member ids. Server only (20270126600000).';
revoke all on function analytics.home_reach_collect(date) from public, anon, authenticated, service_role;

-- The day's state from the statistics and the settings. Below comparison_min_members active members it is always
-- insufficient_data and nothing acts.
create function analytics.home_reach_evaluate(p_day date)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_set ops.ux13_settings;
  t analytics.home_reach_daily;
  c analytics.home_reach_daily;
  v_active integer;
  v_short jsonb := '{}'::jsonb;
  v_met boolean;
  v_met_days integer;
  v_prev analytics.home_reach_states;
  v_state text;
  v_rt numeric;
  v_rc numeric;
  v_vt numeric;
  v_vc numeric;
  v_q numeric;
  v_se numeric;
  v_upper numeric;
  v_decline numeric;
  v_signal boolean := false;
  v_acted boolean := false;
  g analytics.home_reach_daily;
begin
  select * into v_set from ops.ux13_settings s where s.id;
  select * into t from analytics.home_reach_daily d where d.day = p_day and d.grp = 'treatment';
  select * into c from analytics.home_reach_daily d where d.day = p_day and d.grp = 'comparison';
  select pg_catalog.count(*)::integer into v_active
  -- Active members are genuine members only (AC-10-3: no sample, synthetic, test or official account).
  from (select l.member_id from analytics.home_loads l where l.day between p_day - 6 and p_day
          and analytics.reporting_class(l.member_id, null) = 1
        group by l.member_id having pg_catalog.count(*) >= 3) a;
  if v_active < v_set.comparison_min_members then
    v_short := v_short || pg_catalog.jsonb_build_object('active_members', pg_catalog.jsonb_build_object('have', v_active, 'need', v_set.comparison_min_members));
  end if;
  if t.day is null or c.day is null then
    v_short := v_short || pg_catalog.jsonb_build_object('statistics', pg_catalog.jsonb_build_object('have', 0, 'need', 1));
  else
    foreach g in array array[t, c] loop
      if g.pairs < v_set.reach_min_pairs then
        v_short := v_short || pg_catalog.jsonb_build_object(g.grp || '.pairs', pg_catalog.jsonb_build_object('have', g.pairs, 'need', v_set.reach_min_pairs));
      end if;
      if g.active_followers < v_set.reach_min_followers then
        v_short := v_short || pg_catalog.jsonb_build_object(g.grp || '.active_followers', pg_catalog.jsonb_build_object('have', g.active_followers, 'need', v_set.reach_min_followers));
      end if;
      if g.creators < v_set.reach_min_creators then
        v_short := v_short || pg_catalog.jsonb_build_object(g.grp || '.creators', pg_catalog.jsonb_build_object('have', g.creators, 'need', v_set.reach_min_creators));
      end if;
    end loop;
    if t.completeness < v_set.reach_min_completeness then
      v_short := v_short || pg_catalog.jsonb_build_object('completeness', pg_catalog.jsonb_build_object('have', t.completeness, 'need', v_set.reach_min_completeness));
    end if;
  end if;
  v_met := v_short = '{}'::jsonb;
  select * into v_prev from analytics.home_reach_states st where st.day = p_day - 1;
  v_met_days := case when not v_met then 0
                     when v_prev.day is not null and v_prev.minimums_met then v_prev.met_days + 1
                     else 1 end;
  if v_met and v_met_days < v_set.reach_min_days then
    v_short := v_short || pg_catalog.jsonb_build_object('consecutive_days', pg_catalog.jsonb_build_object('have', v_met_days, 'need', v_set.reach_min_days));
  end if;

  if v_short = '{}'::jsonb then
    v_rt := t.viewed::numeric / nullif(t.pairs, 0);
    v_rc := c.viewed::numeric / nullif(c.pairs, 0);
    if coalesce(v_rt, 0) = 0 or coalesce(v_rc, 0) = 0 or t.followers < 2 or c.followers < 2 then
      v_short := pg_catalog.jsonb_build_object('reach', pg_catalog.jsonb_build_object('have', 0, 'need', 1));
    else
      -- Ratio estimators with follower clusters: Var(R) = k/(k-1) * sum_i (y_i - R n_i)^2 / (sum_i n_i)^2.
      v_vt := (t.followers::numeric / (t.followers - 1)) * greatest(t.sum_y2 - 2 * v_rt * t.sum_ny + v_rt * v_rt * t.sum_n2, 0) / (t.pairs::numeric * t.pairs);
      v_vc := (c.followers::numeric / (c.followers - 1)) * greatest(c.sum_y2 - 2 * v_rc * c.sum_ny + v_rc * v_rc * c.sum_n2, 0) / (c.pairs::numeric * c.pairs);
      v_q := v_rt / v_rc;
      -- The one-sided 95% upper bound of the reach ratio (delta method on the log ratio).
      v_se := pg_catalog.sqrt(v_vt / (v_rt * v_rt) + v_vc / (v_rc * v_rc));
      v_upper := pg_catalog.exp(pg_catalog.ln(v_q) + 1.6449 * v_se);
      v_decline := 1 - v_q;
      v_signal := v_decline > v_set.reach_suspend_decline and v_upper < 1;
    end if;
  end if;

  if v_short <> '{}'::jsonb then
    v_state := 'insufficient_data';
    v_signal := false;
  elsif v_signal and v_set.reach_confirm_days <= 1 + (
          select pg_catalog.count(*) from analytics.home_reach_states st
          where st.day between p_day - (v_set.reach_confirm_days - 1) and p_day - 1 and st.confirmed_signal
            and st.state <> 'insufficient_data') then
    v_state := 'confirmed_deterioration';
  elsif v_decline > v_set.reach_warn_decline then
    v_state := 'warning';
  else
    v_state := 'normal';
  end if;

  if v_state = 'confirmed_deterioration' then
    v_acted := ops.home_suspend('reach_confirmed',
      pg_catalog.format('Reach of followed posts declined %s%% against the comparison group, confirmed %s days in a row',
                        pg_catalog.round(v_decline * 100, 1), v_set.reach_confirm_days),
      pg_catalog.jsonb_build_object('day', p_day, 'decline', pg_catalog.round(v_decline, 4), 'upper_ratio', pg_catalog.round(v_upper, 4)));
  elsif v_state = 'warning' and not exists (select 1 from ops.home_alerts a where a.kind = 'reach_warning' and a.detail ->> 'day' = p_day::text) then
    insert into ops.home_alerts (kind, reason, detail)
    values ('reach_warning', pg_catalog.format('Reach of followed posts declined %s%% against the comparison group', pg_catalog.round(v_decline * 100, 1)),
            pg_catalog.jsonb_build_object('day', p_day, 'decline', pg_catalog.round(v_decline, 4), 'upper_ratio', pg_catalog.round(v_upper, 4)));
  end if;

  insert into analytics.home_reach_states as st (day, state, active_members, minimums_met, met_days, decline, upper_ratio, confirmed_signal, short, acted)
  values (p_day, v_state, v_active, v_met, v_met_days, pg_catalog.round(v_decline, 4), pg_catalog.round(v_upper, 4), v_signal, v_short, v_acted)
  on conflict (day) do update set state = excluded.state, active_members = excluded.active_members, minimums_met = excluded.minimums_met,
    met_days = excluded.met_days, decline = excluded.decline, upper_ratio = excluded.upper_ratio,
    confirmed_signal = excluded.confirmed_signal, short = excluded.short, acted = st.acted or excluded.acted,
    evaluated_at = pg_catalog.now();
  return v_state;
end;
$$;
comment on function analytics.home_reach_evaluate(date) is 'The day''s reach state (06-FINAL-APPROVAL-PACK §2.2): insufficient_data while any minimum is short (listed; always below comparison_min_members active members, when nothing acts), normal, warning (decline above reach_warn_decline; founder alert) or confirmed_deterioration (decline above reach_suspend_decline with the one-sided 95% upper bound of the follower-clustered reach ratio below 1, reach_confirm_days days in a row, after the minimums held reach_min_days days in a row), which suspends suggestions. Server only (20270126600000).';
revoke all on function analytics.home_reach_evaluate(date) from public, anon, authenticated, service_role;

-- The daily job: the fail-safe, then the day's reach. Scheduled by the operator after analytics.home_measure, for
-- example select cron.schedule('ux13-home-daily-check', '47 5 * * *', 'select ops.home_daily_check()').
create function ops.home_daily_check(p_day date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_day date := coalesce(p_day, (pg_catalog.now() at time zone 'America/Toronto')::date);
  v_on boolean := ops.feature_on('ux13_home_suggestions');
  v_healthy boolean := analytics.home_measure_healthy();
  v_acted boolean := false;
  v_state text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ux13:home_daily_check', 0));
  if v_on and not v_healthy then
    v_acted := ops.home_suspend('failsafe',
      pg_catalog.format('Home coverage has not been measured successfully within %s hours', (select s.coverage_failsafe_hours from ops.ux13_settings s where s.id)),
      pg_catalog.jsonb_build_object('day', v_day));
  end if;
  perform analytics.home_reach_collect(v_day);
  v_state := analytics.home_reach_evaluate(v_day);
  insert into ops.home_daily_checks (day, measure_healthy, switch_was_on, failsafe_acted, reach_state)
  values (v_day, v_healthy, v_on, v_acted, v_state);
  return pg_catalog.jsonb_build_object('day', v_day, 'measure_healthy', v_healthy, 'failsafe_acted', v_acted, 'reach_state', v_state);
end;
$$;
comment on function ops.home_daily_check(date) is 'Daily (after analytics.home_measure): the coverage fail-safe (suggestions switched off, with history and a founder alert, when no successful measurement ran within coverage_failsafe_hours), then the day''s reach statistics and state. Recorded in ops.home_daily_checks. Schedule from pg_cron, for example select cron.schedule(''ux13-home-daily-check'', ''47 5 * * *'', ''select ops.home_daily_check()'') (20270126600000).';
revoke all on function ops.home_daily_check(date) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5b. Measures on the founder dashboard (AC-10-1, AC-10-2, AC-10-3; 04-TECHNICAL-IMPACT §10)

-- Follows from a Home suggestion record their own source, 'suggestion' (before, the app sent 'post'). A follow source
-- is a journey label only: no point action, reward, referral rule or loyalty rule reads it (sim.capture awards a
-- qualified referral on any first follow, whatever its source), so nothing about points or rewards changes.
alter table social.follow_events drop constraint follow_events_source;
alter table social.follow_events add constraint follow_events_source
  check (source is null
         or (action = 'followed' and source in ('profile', 'discover', 'post', 'catch_up', 'comment', 'search', 'other', 'suggestion'))
         or (action = 'unfollowed' and source = 'block'));

create or replace function public.app_follow(p_creator uuid, p_source text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_creator is null or p_creator = v_uid then
    raise exception 'cannot_follow_self' using errcode = 'P0001';
  end if;
  if p_source is not null and p_source not in ('profile', 'discover', 'post', 'catch_up', 'comment', 'search', 'other', 'suggestion') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not social.is_member(p_creator) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from social.follows where follower_id = v_uid and creator_id = p_creator) then
    return; -- already following: nothing changes, nothing is recorded twice
  end if;
  perform social.rate_check('follow', v_uid);
  insert into social.follows (follower_id, creator_id) values (v_uid, p_creator);
  insert into social.follow_events (follower_id, creator_id, action, source) values (v_uid, p_creator, 'followed', p_source);
  -- A new follow starts fresh: an old mute of this creator ends.
  if exists (select 1 from social.mutes m where m.member_id = v_uid and m.creator_id = p_creator) then
    delete from social.mutes m where m.member_id = v_uid and m.creator_id = p_creator;
    insert into social.mute_events (member_id, creator_id, action) values (v_uid, p_creator, 'unmuted');
  end if;
end;
$$;
comment on function public.app_follow(uuid, text) is 'Follows a member, recording where the follow started (profile, discover, post, catch_up, comment, search, other; since SP-UX-002 v1.3 S5, 20270126600000, also suggestion: the Follow on a Home suggestion). The source is a journey label only, never read by points or rewards. Following someone never adds them to the Clique.';

-- Topics per post (AC-10-2): live posts of genuine creators (reporting class 1) posted in the last p_days days, by the
-- number of topics their creator chose (creator topic labels, accepted or confirmed). Counts only, founder only.
create function ops.post_topic_counts(p_days integer)
returns table (topics integer, posts bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select t.n, pg_catalog.count(*)::bigint
  from (select p.id,
               least((select pg_catalog.count(distinct x.node_id) from intel.post_labels x
                      where x.post_id = p.id and x.source = 'creator' and x.facet = 'topic'
                        and x.review_state in ('accepted', 'confirmed')), 3)::integer as n
        from social.posts p
        where p.deleted_at is null and p.hidden_at is null
          and p.created_at > pg_catalog.now() - pg_catalog.make_interval(days => least(greatest(coalesce(p_days, 28), 1), 90))
          and analytics.reporting_class(p.author_id, p.author_id) = 1) t
  group by t.n
  order by t.n;
$$;
comment on function ops.post_topic_counts(integer) is 'Topics per post (AC-10-2): live posts by genuine creators (reporting class 1: never sample, synthetic, test or official accounts) of the last p_days days (1 to 90), by how many topics their creator chose (0 to 3; creator topic labels, accepted or confirmed). Counts only. Server only; read by ops.home_measures_report (SP-UX-002 v1.3, 20270126600000).';
revoke all on function ops.post_topic_counts(integer) from public, anon, authenticated, service_role;

-- The founder's measures (AC-10-2), counts only, sample and synthetic activity left out (AC-10-3: reporting class 1).
create function ops.home_measures_report(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select least(greatest(coalesce(p_days, 28), 1), 90) as days,
                    pg_catalog.now() - pg_catalog.make_interval(days => least(greatest(coalesce(p_days, 28), 1), 90)) as since)
  select pg_catalog.jsonb_build_object(
    'days', d.days,
    -- Suggestion share: suggestions among all rows the all view of Home returned.
    'suggestion_share', (
      select pg_catalog.jsonb_build_object(
        'pages', coalesce(pg_catalog.sum(m.pages), 0), 'relationship', coalesce(pg_catalog.sum(m.relationship), 0),
        'interest', coalesce(pg_catalog.sum(m.interest), 0), 'popular', coalesce(pg_catalog.sum(m.popular), 0),
        'share', round((coalesce(pg_catalog.sum(m.interest), 0) + coalesce(pg_catalog.sum(m.popular), 0))::numeric
                       / nullif(coalesce(pg_catalog.sum(m.relationship), 0) + coalesce(pg_catalog.sum(m.interest), 0) + coalesce(pg_catalog.sum(m.popular), 0), 0), 4))
      from analytics.home_mix_daily m
      where m.day > (pg_catalog.now() at time zone 'America/Toronto')::date - d.days),
    -- Topic pages opened, from a post's tag or from anywhere else (topic taps).
    'topic_taps', (
      select pg_catalog.jsonb_build_object(
        'topic', pg_catalog.count(*) filter (where coalesce(e.props ->> 'via', 'topic') <> 'tag'),
        'tag', pg_catalog.count(*) filter (where e.props ->> 'via' = 'tag'))
      from analytics.events e
      where e.name = 'topic_page_viewed' and e.occurred_at > d.since
        and analytics.reporting_class(e.actor_id, null) = 1),
    'follows_by_source', coalesce((
      select pg_catalog.jsonb_object_agg(x.src, x.n)
      from (select coalesce(f.source, 'unknown') as src, pg_catalog.count(*) as n
            from social.follow_events f
            where f.action = 'followed' and f.occurred_at > d.since
              and analytics.reporting_class(f.follower_id, f.creator_id) = 1
            group by 1) x), '{}'::jsonb),
    'topics_per_post', coalesce((
      select pg_catalog.jsonb_object_agg(t.topics::text, t.posts) from ops.post_topic_counts(d.days) t), '{}'::jsonb))
  from d;
$$;
comment on function ops.home_measures_report(integer) is 'The founder''s SP-UX-002 v1.3 measures over the last p_days days (1 to 90; AC-10-2): suggestion share (all-view Home rows: relationship, interest and popular suggestions), topic pages opened from a topic or from a post''s tag, follows by source and topics per post. Counts only; sample, synthetic, test and official accounts left out (reporting class 1, AC-10-3). Server only; read by ops.home_recommendations_report (20270126600000).';
revoke all on function ops.home_measures_report(integer) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. The founder's read

create function ops.home_recommendations_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_on boolean := ops.feature_on('ux13_home_suggestions');
  v_last ops.feature_switch_events;
  v_first_on timestamptz;
  v_first_day date;
  v_today date := (pg_catalog.now() at time zone 'America/Toronto')::date;
begin
  select * into v_last from ops.feature_switch_events e where e.feature = 'ux13_home_suggestions' order by e.id desc limit 1;
  select pg_catalog.min(e.changed_at) into v_first_on
  from ops.feature_switch_events e where e.feature = 'ux13_home_suggestions' and e.enabled;
  v_first_day := (v_first_on at time zone 'America/Toronto')::date;
  return pg_catalog.jsonb_build_object(
    'switch_on', v_on,
    'suspended', not v_on and coalesce(v_last.changed_by like 'system:%', false),
    'suspension', case when not v_on and coalesce(v_last.changed_by like 'system:%', false)
                       then pg_catalog.jsonb_build_object('reason', v_last.reason, 'at', v_last.changed_at,
                              'kind', (select a.kind from ops.home_alerts a where a.suspended order by a.id desc limit 1)) end,
    'coverage', pg_catalog.jsonb_build_object(
      -- displacement_detected while suggestions stay suspended for a displacement (until the founder turns them on).
      'status', case when not v_on and coalesce(v_last.changed_by like 'system:%', false)
                          and (select a.kind from ops.home_alerts a where a.suspended order by a.id desc limit 1) = 'coverage'
                     then 'displacement_detected' else 'ok' end,
      'displacements', (select pg_catalog.count(*) from ops.home_alerts a where a.kind = 'coverage'),
      'last_displacement_at', (select pg_catalog.max(a.occurred_at) from ops.home_alerts a where a.kind = 'coverage'),
      'measure_healthy', analytics.home_measure_healthy(),
      'last_measured', (select pg_catalog.max(r.ran_at) from analytics.home_measure_runs r where r.ok)),
    'last_check', (select pg_catalog.jsonb_build_object('at', d.checked_at, 'day', d.day, 'measure_healthy', d.measure_healthy,
                                                        'failsafe_acted', d.failsafe_acted, 'reach_state', d.reach_state)
                   from ops.home_daily_checks d order by d.id desc limit 1),
    'alerts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('kind', a.kind, 'reason', a.reason, 'at', a.occurred_at,
                                                                                  'suspended', a.suspended, 'detail', a.detail) order by a.id desc)
                        from (select * from ops.home_alerts a order by a.id desc limit 20) a), '[]'::jsonb),
    'reach', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('day', s.day, 'state', s.state, 'active_members', s.active_members,
                                                                                 'decline', s.decline, 'upper_ratio', s.upper_ratio, 'met_days', s.met_days,
                                                                                 'short', s.short, 'acted', s.acted) order by s.day desc)
                       from (select * from analytics.home_reach_states s order by s.day desc limit 28) s), '[]'::jsonb),
    -- Before and after, for the founder's weekly judgement (never acts): each member's reach of followed posts in
    -- the baseline week before the first activation against the posts since (windows closed).
    'before_after', pg_catalog.jsonb_build_object(
      'activated_at', v_first_on,
      'members', case when v_first_on is null then '[]'::jsonb else coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('member', x.follower_id, 'baseline_eligible', x.be, 'baseline_viewed', x.bv,
                                                                  'baseline_reach', round(x.bv::numeric / nullif(x.be, 0), 4),
                                                                  'since_eligible', x.se, 'since_viewed', x.sv,
                                                                  'since_reach', round(x.sv::numeric / nullif(x.se, 0), 4)) order by x.follower_id)
        from (select pr.follower_id,
                     pg_catalog.count(*) filter (where pr.posted < v_first_day) as be,
                     pg_catalog.count(*) filter (where pr.posted < v_first_day and pr.viewed) as bv,
                     pg_catalog.count(*) filter (where pr.posted >= v_first_day) as se,
                     pg_catalog.count(*) filter (where pr.posted >= v_first_day and pr.viewed) as sv
              from (select a.follower_id, a.viewed,
                           (select (p.created_at at time zone 'America/Toronto')::date from social.posts p where p.id = a.post_id) as posted
                    from analytics.home_reach_pairs(v_first_day - 7, v_today) a) pr
              group by pr.follower_id
              limit 2000) x), '[]'::jsonb) end),
    -- The measures of 04-TECHNICAL-IMPACT §10 (AC-10-2), 28 days, counts only.
    'measures', ops.home_measures_report(28));
end;
$$;
comment on function ops.home_recommendations_report() is 'The founder''s Home recommendations status, numbers only: switch, suspension and its reason, coverage, the last fail-safe check, alerts, reach states and the before-and-after view. Also the measures of the last 28 days (ops.home_measures_report: suggestion share, topic and tag taps, follows by source, topics per post). Server only; read by public.app_founder_home_recommendations (20270126600000).';
revoke all on function ops.home_recommendations_report() from public, anon, authenticated, service_role;

create function public.app_founder_home_recommendations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.home_recommendations_report();
end;
$$;
comment on function public.app_founder_home_recommendations() is 'Founder only (SP-UX-002 v1.3, 20270126600000): Home recommendations: whether ux13_home_suggestions is on or automatically suspended (with the reason), coverage status, the last fail-safe check, alerts, the daily reach states (insufficient data with what is short, normal, warning, confirmed deterioration) and each member''s reach before and since activation. Also the measures of the last 28 days (suggestion share, topic and tag taps, follows by source, topics per post; AC-10-2). Numbers only. Turning suggestions back on is app_founder_set_switch.';
revoke all on function public.app_founder_home_recommendations() from public, anon;
grant execute on function public.app_founder_home_recommendations() to authenticated;
