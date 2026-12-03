-- SP-MVP-EXT-001 stream D, EXT-WP4 (FR-01, DI-01 to DI-06, CR-09): the
-- intentional Discover ranking framework. FOUNDATIONS ONLY, BUILT INACTIVE
-- behind the goal_discover switch, created OFF. The ranking logic is
-- documented in docs/sp-mvp-ext-001/16-DISCOVER-RANKING.md; the founder
-- reviews it (FR-01) before activation. Every weight and parameter lives in a
-- versioned configuration row marked UNAPPROVED; nothing here is an approved
-- value.
--
-- HELD from member Production (supabase/members-held-migrations.txt): it
-- reads the taxonomy (20270104000000), the focus store (20270104100000), the
-- creator profile store (20270104200000) and the labels (20270105000000),
-- all held.
--
-- It changes no existing function, table or switch: Home
-- (app_home_feed_page and the other feed functions) and today's Discover
-- (public.app_discover_feed, 20261231900000) are untouched. The new ranking
-- is a new member function, public.app_discover_for_you, which the app does
-- not mount yet (src/app/api/discoverRanking.ts, no screen).
--
--   1. Switch goal_discover, OFF (the name in 02-REQUIREMENT-ASSESSMENT OPS-1).
--      While off, app_discover_for_you answers available: false with no
--      items, and the settings setters refuse to turn anything on.
--   2. Schema discover, PRIVATE (no role but the owner can use it):
--        ranking_config   versioned parameters (draft, active, retired;
--                         approved false until the founder approves values).
--                         Seeded with dr-0.1, active, UNAPPROVED.
--        member_settings  the member's own Discover choices: behavioural
--                         personalisation (default OFF, decision P9's
--                         recommended default) and optional perspectives.
--                         Private, deleted with the account.
--   3. Readers, each the single place a private source is read (so the
--      isolation checks 060 and 063 can name them):
--        discover.focus_selections   the focus store (switch focus_areas on,
--                                    not paused, consent active)
--        discover.post_labels        accepted or confirmed labels only, only
--                                    while content_classification is on and
--                                    shadow mode is off
--        discover.creator_observed_topics
--                                    observed creator topics, only for creators
--                                    who opted in (P18) through
--                                    discover.creator_observed_opt_in, which
--                                    asks stream A2's P18 answer,
--                                    signals.observed_summary_allowed(uuid)
--                                    (20270108000000: false unless its
--                                    switches are on and the creator opted in)
--        discover.learned_interests  behavioural interests, only when the
--                                    member turned it on (default off)
--   4. discover.member_targets(member): what the member declared, as weighted
--      targets (declared interests, aspirations through outcome, capability
--      and topic with the context rule, the dimension's topics, behavioural
--      interests), computed on read. discover.rank(member, limit, targets):
--      the ranking (relevance, creator signals, perspectives, freshness,
--      exploration, diversity, fair creator exposure and cold start). Never
--      reads likes, views, opens, shares, follower counts, points, ledgers,
--      rewards, earnings or ads (check 074).
--   5. public.app_discover_for_you(p_limit): For you, ranked; with no
--      declarations it falls back to public.app_discover_feed (today's
--      Discover, unchanged). Each item carries its explanation.
--   6. Member controls (own data only): app_discover_ranking_settings,
--      app_set_discover_ranking_settings, app_clear_discover_ranking_settings.
--   7. Founder configuration: read, propose a version, activate a version
--      (each with a reason; approval of values recorded separately).

-- ---------------------------------------------------------------------------
-- 1. The switch, off. The list is widened from its current definition.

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
  if not ('goal_discover' = any (v_list)) then
    v_list := v_list || 'goal_discover'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('goal_discover', false);

-- ---------------------------------------------------------------------------
-- 2. The private schema and its tables.

create schema discover;
comment on schema discover is 'SP-MVP-EXT-001 stream D: the intentional Discover ranking (switch goal_discover, off). PRIVATE: no role but the owner can use it; members reach it only through public.app_discover_for_you and the Discover ranking settings functions. Never read by ads, Home, classification or creator insights (checks 073 and 074).';
revoke all on schema discover from public, anon, authenticated, service_role;
alter default privileges in schema discover revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema discover revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema discover revoke all on functions from public, anon, authenticated, service_role;

create table discover.ranking_config (
  version            text primary key check (version ~ '^dr-[0-9]+\.[0-9]+[a-z0-9.-]{0,20}$'),
  params             jsonb not null check (pg_catalog.jsonb_typeof(params) = 'object'),
  status             text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  approved           boolean not null default false,
  reason             text not null check (char_length(reason) between 3 and 300),
  created_by         text not null check (char_length(created_by) between 1 and 100 and strpos(created_by, '@') = 0),
  created_at         timestamptz not null default pg_catalog.now(),
  activated_at       timestamptz,
  activated_by       text check (activated_by is null or (char_length(activated_by) between 1 and 100 and strpos(activated_by, '@') = 0)),
  activation_reason  text check (activation_reason is null or char_length(activation_reason) between 3 and 300),
  retired_at         timestamptz,
  constraint ranking_config_dates check (
    (status = 'draft' and activated_at is null and retired_at is null)
    or (status = 'active' and activated_at is not null and retired_at is null)
    or (status = 'retired' and activated_at is not null and retired_at is not null))
);
create unique index ranking_config_one_active on discover.ranking_config ((true)) where status = 'active';
comment on table discover.ranking_config is 'Versioned Discover ranking parameters (weights, freshness, exploration, diversity, fair exposure). Exactly one active version; approved stays false until the founder approves the values (FR-01). Parameters never change in place: a new version is proposed and activated, both with a reason.';
alter table discover.ranking_config enable row level security;
revoke all on table discover.ranking_config from public, anon, authenticated, service_role;

-- Parameters never change in place; versions are never removed.
create function discover.config_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or tg_op = 'TRUNCATE' then
    raise exception 'Discover ranking versions are never removed';
  end if;
  if (new.version, new.params, new.reason, new.created_by, new.created_at) is distinct from
     (old.version, old.params, old.reason, old.created_by, old.created_at) then
    raise exception 'a Discover ranking version''s parameters never change: propose a new version';
  end if;
  return new;
end;
$$;
revoke all on function discover.config_guard() from public, anon, authenticated, service_role;
create trigger ranking_config_guard before update or delete on discover.ranking_config for each row execute function discover.config_guard();
create trigger ranking_config_no_truncate before truncate on discover.ranking_config for each statement execute function discover.config_guard();

create table discover.member_settings (
  member_id          uuid primary key references public.profiles (id) on delete cascade,
  behavioural        boolean not null default false,
  behavioural_since  timestamptz,
  perspectives       text[] not null default '{}'
                     check (pg_catalog.cardinality(perspectives) <= 5 and pg_catalog.array_position(perspectives, null) is null),
  updated_at         timestamptz not null default pg_catalog.now()
);
comment on table discover.member_settings is 'The member''s own Discover ranking choices: whether Discover may also use what they saved, commented on or reposted (behavioural, default OFF, P9; only activity after behavioural_since counts) and optional perspectives they would like to see more of (taxonomy perspective ids). Private: read only by the discover functions and the member''s own settings functions; never by ads. Deleted with the account.';
alter table discover.member_settings enable row level security;
revoke all on table discover.member_settings from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Parameters. Every key is required; a proposed version is validated
-- against these bounds. ILLUSTRATIVE values (dr-0.1), UNAPPROVED.

create function discover.param_bounds()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{
    "w_declared_interest":        [0, 5],
    "w_aspiration":               [0, 5],
    "w_dimension":                [0, 5],
    "w_dimension_interest":       [0, 5],
    "w_capability_anchored":      [0, 5],
    "w_behavioural":              [0, 5],
    "w_creator_subject":          [0, 2],
    "w_creator_observed":         [0, 2],
    "w_perspective":              [0, 2],
    "w_explore":                  [0, 2],
    "priority_multiplier":        [1, 3],
    "relevance_cap":              [0.5, 10],
    "freshness_half_life_hours":  [6, 720],
    "freshness_floor":            [0, 1],
    "max_age_days":               [1, 30],
    "max_per_creator":            [1, 5],
    "creator_repeat_factor":      [0.1, 1],
    "topic_repeat_factor":        [0.1, 1],
    "topic_cap_share":            [0.1, 1],
    "explore_every":              [0, 20],
    "cold_start_every":           [0, 20],
    "cold_start_days":            [1, 90],
    "cold_start_max_posts":       [0, 20],
    "candidate_pool":             [50, 1000],
    "behavioural_window_days":    [1, 90],
    "behavioural_min_posts":      [1, 10],
    "behavioural_max_interests":  [0, 5],
    "observed_min_posts":         [1, 20],
    "creator_subjects_public_only": "boolean",
    "explain_sensitive_generic":    "boolean"
  }'::jsonb;
$$;
comment on function discover.param_bounds() is 'Every Discover ranking parameter with its allowed range (or boolean). Server use only.';
revoke all on function discover.param_bounds() from public, anon, authenticated, service_role;

-- The problems a proposed version has (empty: valid).
create function discover.param_problems(p_params jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array(
    select b.key || ': missing' from pg_catalog.jsonb_each(discover.param_bounds()) b where not (p_params ? b.key)
    union all
    select p.key || ': unknown parameter' from pg_catalog.jsonb_each(p_params) p where not (discover.param_bounds() ? p.key)
    union all
    select b.key || ': must be true or false' from pg_catalog.jsonb_each(discover.param_bounds()) b
    where p_params ? b.key and b.value = '"boolean"'::jsonb and pg_catalog.jsonb_typeof(p_params -> b.key) <> 'boolean'
    union all
    select b.key || ': must be a number from ' || (b.value ->> 0) || ' to ' || (b.value ->> 1)
    from pg_catalog.jsonb_each(discover.param_bounds()) b
    where p_params ? b.key and pg_catalog.jsonb_typeof(b.value) = 'array'
      and (pg_catalog.jsonb_typeof(p_params -> b.key) <> 'number'
           or (p_params ->> b.key)::numeric < (b.value ->> 0)::numeric or (p_params ->> b.key)::numeric > (b.value ->> 1)::numeric)
    order by 1), '{}');
$$;
comment on function discover.param_problems(jsonb) is 'Why a proposed Discover ranking version is invalid (empty when valid). Server use only.';
revoke all on function discover.param_problems(jsonb) from public, anon, authenticated, service_role;

insert into discover.ranking_config (version, params, status, approved, reason, created_by, activated_at, activated_by, activation_reason)
values ('dr-0.1', '{
    "w_declared_interest": 1.0,
    "w_aspiration": 1.2,
    "w_dimension": 0.8,
    "w_dimension_interest": 0.5,
    "w_capability_anchored": 0.4,
    "w_behavioural": 0.5,
    "w_creator_subject": 0.3,
    "w_creator_observed": 0.2,
    "w_perspective": 0.2,
    "w_explore": 0.5,
    "priority_multiplier": 1.5,
    "relevance_cap": 3.0,
    "freshness_half_life_hours": 72,
    "freshness_floor": 0.35,
    "max_age_days": 30,
    "max_per_creator": 2,
    "creator_repeat_factor": 0.6,
    "topic_repeat_factor": 0.85,
    "topic_cap_share": 0.4,
    "explore_every": 7,
    "cold_start_every": 5,
    "cold_start_days": 14,
    "cold_start_max_posts": 3,
    "candidate_pool": 400,
    "behavioural_window_days": 30,
    "behavioural_min_posts": 2,
    "behavioural_max_interests": 3,
    "observed_min_posts": 2,
    "creator_subjects_public_only": true,
    "explain_sensitive_generic": true
  }'::jsonb, 'active', false,
  'Illustrative starting values for FR-01 review (16-DISCOVER-RANKING.md); not approved', 'migration',
  pg_catalog.now(), 'migration', 'Built inactive behind goal_discover; values unapproved');
do $$
begin
  if pg_catalog.cardinality(discover.param_problems((select c.params from discover.ranking_config c where c.version = 'dr-0.1'))) > 0 then
    raise exception 'the seeded Discover ranking parameters are invalid: %', discover.param_problems((select c.params from discover.ranking_config c where c.version = 'dr-0.1'));
  end if;
end $$;

create function discover.active_params()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select c.params || pg_catalog.jsonb_build_object('_version', c.version, '_approved', c.approved)
  from discover.ranking_config c where c.status = 'active';
$$;
comment on function discover.active_params() is 'The active Discover ranking parameters, with _version and _approved. Server use only.';
revoke all on function discover.active_params() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The readers of private sources (one each).

-- An interest key: the interest node id of a legacy slug in the active
-- taxonomy, or the slug itself when there is none (so declared interests
-- still work while no taxonomy is active).
create function discover.interest_key(p_slug text, p_version bigint)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select n.id from taxonomy.nodes n
                   where n.version_id = p_version and n.kind = 'interest' and n.legacy_slug = p_slug and n.status <> 'deprecated'
                   limit 1), p_slug);
$$;
comment on function discover.interest_key(text, bigint) is 'The interest node id of a legacy topic slug in the given taxonomy version, or the slug. Server use only.';
revoke all on function discover.interest_key(text, bigint) from public, anon, authenticated, service_role;

-- The focus store: the only reader outside the focus functions (check 060).
-- Nothing while focus_areas is off or the member paused personalisation; a
-- selection under a dimension that needs consent only while that consent is
-- active (withdrawing deletes them anyway; this is a second guard).
create function discover.focus_selections(p_member uuid)
returns table (node_id text, kind text, dimension_id text, is_priority boolean)
language sql
stable
set search_path = ''
as $$
  select s.node_id, s.kind, s.dimension_id, s.is_priority
  from focus.member_selections s
  where s.member_id = p_member
    and ops.feature_on('focus_areas')
    and not coalesce((select st.personalisation_paused from focus.member_settings st where st.member_id = p_member), false)
    and (not focus.needs_consent(s.dimension_id)
         or exists (select 1 from focus.member_consents c
                    where c.member_id = p_member and c.dimension_id = s.dimension_id and c.ended_at is null));
$$;
comment on function discover.focus_selections(uuid) is 'The member''s usable focus areas for Discover: none while focus_areas is off or personalisation is paused; sensitive dimensions only with active consent. Server use only; the only reader of the focus store outside its own functions.';
revoke all on function discover.focus_selections(uuid) from public, anon, authenticated, service_role;

-- Labels: accepted or confirmed only, only while content_classification is
-- on and shadow mode is off, only ids of the active taxonomy (not
-- deprecated), and only topics and perspectives (never problems, purposes or
-- outcomes). The parent interest key comes with a topic.
create function discover.post_labels(p_posts uuid[], p_version bigint)
returns table (post_id uuid, facet text, node_id text, parent_key text, sensitivity text)
language sql
stable
set search_path = ''
as $$
  select x.post_id, x.facet, x.node_id, par.id, n.sensitivity
  from intel.post_labels x
  join taxonomy.nodes n on n.version_id = p_version and n.id = x.node_id and n.status = 'active' and n.kind = x.facet
  left join taxonomy.nodes par on par.version_id = p_version and par.id = n.parent_id and par.kind = 'interest'
  where x.post_id = any (p_posts)
    and x.facet in ('topic', 'perspective')
    and x.review_state in ('accepted', 'confirmed')
    and ops.feature_on('content_classification')
    and not coalesce((select s.shadow_mode from intel.settings s where s.id), true);
$$;
comment on function discover.post_labels(uuid[], bigint) is 'Accepted or confirmed topic and perspective labels of the given posts, only while content_classification is on and shadow mode is off, only active ids of the given taxonomy version. Server use only; reads no member data.';
revoke all on function discover.post_labels(uuid[], bigint) from public, anon, authenticated, service_role;

-- P18: an observed creator summary is a creator-level signal only for a
-- creator who opted in. Stream A2 (20270108000000) owns the answer:
-- signals.observed_summary_allowed(uuid) is false unless the
-- observed_summary_consent, content_classification and creator_profiles
-- switches are on and the creator's latest decision is an opt-in.
create function discover.creator_observed_opt_in(p_creators uuid[])
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(c), '{}')
  from unnest(p_creators) c
  where signals.observed_summary_allowed(c);
$$;
comment on function discover.creator_observed_opt_in(uuid[]) is 'P18: the creators among p_creators who opted in to their observed summary being used as a recommendation signal, through stream A2''s signals.observed_summary_allowed(uuid) (switches on and an opt-in). Server use only.';
revoke all on function discover.creator_observed_opt_in(uuid[]) from public, anon, authenticated, service_role;

-- Observed creator topics: accepted or confirmed topic labels on the
-- creator's live posts (at least p_min_posts posts each), never a topic of
-- high sensitivity, only for creators who opted in (P18), only while labels
-- may be read at all (switch on, shadow mode off).
create function discover.creator_observed_topics(p_creators uuid[], p_version bigint, p_min_posts integer)
returns table (creator_id uuid, node_id text, parent_key text)
language sql
stable
set search_path = ''
as $$
  select p.author_id, x.node_id, par.id
  from social.posts p
  join intel.post_labels x on x.post_id = p.id and x.facet = 'topic' and x.review_state in ('accepted', 'confirmed')
  join taxonomy.nodes n on n.version_id = p_version and n.id = x.node_id and n.kind = 'topic' and n.status = 'active' and n.sensitivity <> 'high'
  left join taxonomy.nodes par on par.version_id = p_version and par.id = n.parent_id and par.kind = 'interest'
  where p.author_id = any (discover.creator_observed_opt_in(p_creators))
    and p.deleted_at is null
    and ops.feature_on('content_classification')
    and not coalesce((select s.shadow_mode from intel.settings s where s.id), true)
  group by p.author_id, x.node_id, par.id
  having count(distinct p.id) >= p_min_posts;
$$;
comment on function discover.creator_observed_topics(uuid[], bigint, integer) is 'Observed topics of creators who opted in (P18), from accepted or confirmed labels on their live posts; never high sensitivity; nothing while labels are shadowed or classification is off. Server use only.';
revoke all on function discover.creator_observed_topics(uuid[], bigint, integer) from public, anon, authenticated, service_role;

-- Behavioural interests: only when the member turned it on (default off) and
-- has not turned Discover personalisation off in the earlier settings
-- (20261231900000). Saves, meaningful comments and current reposts of other
-- people's posts after behavioural_since and the earlier reset, in the
-- window; only inferable topics (never health, faith or family); never one
-- the member declared. Never likes, views, opens, watch time or shares.
create function discover.learned_interests(p_member uuid, p_params jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_on boolean;
  v_since timestamptz;
  v_personal boolean;
  v_reset timestamptz;
  v_from timestamptz;
begin
  select s.behavioural, s.behavioural_since into v_on, v_since from discover.member_settings s where s.member_id = p_member;
  if not coalesce(v_on, false) or (p_params ->> 'behavioural_max_interests')::integer = 0 then
    return '{}';
  end if;
  select d.discover_personalised, d.discover_learning_reset_at into v_personal, v_reset
  from social.profile_details d where d.user_id = p_member;
  if not coalesce(v_personal, true) then
    return '{}';
  end if;
  v_from := greatest(pg_catalog.now() - pg_catalog.make_interval(days => (p_params ->> 'behavioural_window_days')::integer),
                     coalesce(v_since, 'infinity'::timestamptz), coalesce(v_reset, '-infinity'::timestamptz));
  return array(
    select p.topic
    from (
      select sv.post_id, sv.saved_at as at from social.saves sv
      where sv.member_id = p_member and sv.saved_at > v_from
      union all
      select c.post_id, c.created_at from social.comments c
      where c.author_id = p_member and c.deleted_at is null and c.created_at > v_from and social.meaningful_comment(c.body)
      union all
      select r.post_id, r.created_at from social.reposts r
      where r.reposter_id = p_member and r.created_at > v_from
    ) s
    join social.posts p on p.id = s.post_id
    join social.topics t on t.slug = p.topic and t.active
    where p.deleted_at is null and p.author_id <> p_member and p.topic is not null
      and p.topic = any (social.discover_inferable_topics())
      and not exists (select 1 from social.member_topics mt where mt.user_id = p_member and mt.topic = p.topic)
    group by p.topic, t.sort_order
    having count(distinct s.post_id) >= (p_params ->> 'behavioural_min_posts')::integer
    order by count(distinct s.post_id) desc, max(s.at) desc, t.sort_order
    limit (p_params ->> 'behavioural_max_interests')::integer);
end;
$$;
comment on function discover.learned_interests(uuid, jsonb) is 'Behavioural interests for Discover ranking: empty unless the member turned behavioural personalisation on (default off) and did not turn it off in the earlier Discover settings; only activity after they turned it on; only inferable topics they did not declare. Server use only.';
revoke all on function discover.learned_interests(uuid, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The member's targets: what Discover may treat as relevant, computed on
-- read. Each target is {key, kind (interest or topic), route, w, dim, sens,
-- label}. Routes, in precedence order:
--   declared_interest   an interest the member chose (social.member_topics)
--   aspiration          a topic reached from a selected focus area, domain or
--                       dimension: focus area leads_to outcome, outcome needs
--                       capability, capability maps_to topic, AND the topic is
--                       in the selection's context (its interest is one the
--                       dimension explores)
--   dimension           a topic the selected dimension explores
--   dimension_interest  an interest in the selected dimension's context
--   capability          a topic reached through a capability but OUTSIDE the
--                       context: counted only for a post that also carries a
--                       context key of the same dimension (the context rule:
--                       a shared capability alone never makes content relevant)
--   behavioural         an interest learned from activity (opt in, default off)
--   context             weight 0, the anchor keys of each selected dimension
-- A priority multiplies a selection's weights (ranks, never excludes).

create function discover.member_targets(p_member uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  c jsonb := discover.active_params();
  v_ver bigint := taxonomy.active_version();
  v_prio numeric := (c ->> 'priority_multiplier')::numeric;
begin
  return coalesce((
    with
    declared as (
      select discover.interest_key(mt.topic, v_ver) as key, mt.topic as slug, t.label
      from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
      where mt.user_id = p_member
    ),
    sel as (
      select s.node_id, s.kind, s.dimension_id, s.is_priority,
             case when s.is_priority then v_prio else 1 end as m
      from discover.focus_selections(p_member) s
      where v_ver is not null
        and exists (select 1 from taxonomy.nodes d where d.version_id = v_ver and d.id = s.dimension_id and d.kind = 'dimension' and d.status = 'active')
    ),
    -- The focus areas (goals) each selection stands for.
    goals as (
      select sel.node_id as sel_id, sel.dimension_id as dim, sel.m, g.id as goal_id
      from sel
      join taxonomy.nodes g on g.version_id = v_ver and g.kind = 'focus_area' and g.status = 'active'
      left join taxonomy.nodes dom on dom.version_id = v_ver and dom.id = g.parent_id
      where g.id = sel.node_id or g.parent_id = sel.node_id or dom.parent_id = sel.node_id
    ),
    -- Integration 2: only mappings in use (20270108000000: proposed_active or human reviewed active); a mapping
    -- pending human review is stored but never served, here as in taxonomy.usable_mappings().
    explores as (
      select distinct sel.dimension_id as dim, max(sel.m) over (partition by sel.dimension_id) as m, mp.to_id as topic
      from sel join taxonomy.mappings mp on mp.version_id = v_ver and mp.from_id = sel.dimension_id and mp.relation = 'explores'
        and mp.review_status in ('proposed_active', 'active')
    ),
    ctx_interest as (
      select distinct e.dim, e.m, par.id as interest_id, par.id as key, coalesce(par.member_label, par.label) as label, par.sensitivity
      from explores e
      join taxonomy.nodes t on t.version_id = v_ver and t.id = e.topic and t.kind = 'topic'
      join taxonomy.nodes par on par.version_id = v_ver and par.id = t.parent_id and par.kind = 'interest' and par.status = 'active'
    ),
    ctx_topic as (
      select distinct ci.dim, t.id as topic
      from ctx_interest ci join taxonomy.nodes t on t.version_id = v_ver and t.parent_id = ci.interest_id and t.kind = 'topic' and t.status = 'active'
    ),
    cap_topic as (
      select g.dim, max(g.m) as m, m3.to_id as topic
      from goals g
      join taxonomy.mappings m1 on m1.version_id = v_ver and m1.from_id = g.goal_id and m1.relation = 'leads_to' and m1.review_status in ('proposed_active', 'active')
      join taxonomy.mappings m2 on m2.version_id = v_ver and m2.from_id = m1.to_id and m2.relation = 'needs' and m2.review_status in ('proposed_active', 'active')
      join taxonomy.mappings m3 on m3.version_id = v_ver and m3.from_id = m2.to_id and m3.relation = 'maps_to' and m3.review_status in ('proposed_active', 'active')
      join taxonomy.nodes t on t.version_id = v_ver and t.id = m3.to_id and t.kind = 'topic' and t.status = 'active'
      group by g.dim, m3.to_id
    ),
    learned as (
      select discover.interest_key(x.slug, v_ver) as key, t.label
      from unnest(discover.learned_interests(p_member, c)) x(slug) join social.topics t on t.slug = x.slug
    ),
    targets as (
      select d.key, 'interest' as kind, 'declared_interest' as route, (c ->> 'w_declared_interest')::numeric as w, null::text as dim,
             coalesce(n.sensitivity, 'standard') as sens, coalesce(n.member_label, d.label) as label
      from declared d left join taxonomy.nodes n on n.version_id = v_ver and n.id = d.key
      union all
      select ct.topic, 'topic', 'aspiration', (c ->> 'w_aspiration')::numeric * ct.m, ct.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from cap_topic ct join taxonomy.nodes n on n.version_id = v_ver and n.id = ct.topic
      where exists (select 1 from ctx_topic x where x.dim = ct.dim and x.topic = ct.topic)
      union all
      select ct.topic, 'topic', 'capability', (c ->> 'w_capability_anchored')::numeric * ct.m, ct.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from cap_topic ct join taxonomy.nodes n on n.version_id = v_ver and n.id = ct.topic
      where not exists (select 1 from ctx_topic x where x.dim = ct.dim and x.topic = ct.topic)
      union all
      select e.topic, 'topic', 'dimension', (c ->> 'w_dimension')::numeric * e.m, e.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from explores e join taxonomy.nodes n on n.version_id = v_ver and n.id = e.topic and n.status = 'active'
      union all
      select ci.key, 'interest', 'dimension_interest', (c ->> 'w_dimension_interest')::numeric * ci.m, ci.dim, ci.sensitivity, ci.label
      from ctx_interest ci
      union all
      select l.key, 'interest', 'behavioural', (c ->> 'w_behavioural')::numeric, null, 'standard', l.label
      from learned l
      union all
      select x.topic, 'topic', 'context', 0, x.dim, null, null from ctx_topic x
      union all
      select ci.key, 'interest', 'context', 0, ci.dim, null, null from ctx_interest ci
    )
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', t.key, 'kind', t.kind, 'route', t.route, 'w', t.w, 'dim', t.dim,
                                                              'sens', t.sens, 'label', t.label)
                                order by t.route, t.key, t.dim)
    from targets t), '[]'::jsonb);
end;
$$;
comment on function discover.member_targets(uuid) is 'The member''s Discover targets (declared interests, aspirations through outcomes, capabilities and topics with the context rule, the dimension''s topics and interests, behavioural interests when turned on, and the context anchors), weighted by the active parameters; priorities multiply, never exclude. Computed on read; nothing stored. Server use only.';
revoke all on function discover.member_targets(uuid) from public, anon, authenticated, service_role;

-- Whether the targets give Discover anything to rank by (context anchors alone do not).
create function discover.has_signals(p_targets jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.jsonb_array_elements(coalesce(p_targets, '[]'::jsonb)) t
                 where t ->> 'route' <> 'context' and (t ->> 'w')::numeric > 0);
$$;
revoke all on function discover.has_signals(jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. The ranking.
--
-- Eligibility (today's Discover): live posts with a topic, newer than
-- max_age_days, not the member's own, creator visible (no block, not
-- suspended), not followed, not muted, and never a post the member saved,
-- commented on or reposted.
--
-- relevance  = min(relevance_cap, sum over routes of the route's best weight)
--              (a capability target counts only on a post anchored in the
--              same dimension's context)
-- bonus      = w_creator_subject  (the creator declared that subject; public
--                                  only, while creator_subjects_public_only)
--            + w_creator_observed (opted-in creator often posts about it, P18)
--            + w_perspective      (an accepted perspective label the member chose)
--              bonuses only add to a relevant post; never make one relevant
-- freshness  = 2 ^ (- age_hours / freshness_half_life_hours)
-- score      = (relevance + bonus) * (freshness_floor + (1 - freshness_floor) * freshness)
--              for a post with no relevance (exploration):
--              w_explore * (freshness_floor + (1 - freshness_floor) * freshness)
-- Ties: the daily creator rotation md5(author || UTC day), then newest, then id.
--
-- Page assembly, one position at a time (greedy): the best remaining post by
--   score * creator_repeat_factor ^ (creator's posts on the page)
--         * topic_repeat_factor ^ (posts of its topic on the page),
-- never more than max_per_creator per creator; a topic over
-- floor(topic_cap_share * limit) is deferred (pass 2), never emptying a page.
-- Every explore_every-th position takes an exploration post (no relevance)
-- when one exists; every cold_start_every-th position a cold-start creator's
-- post (relevant first). A cold-start creator: first live post within
-- cold_start_days, or at most cold_start_max_posts live posts in 30 days.
-- Never likes, views, opens, shares, follower counts, points, ledgers,
-- rewards, earnings or ads.

create function discover.rank(p_member uuid, p_limit integer, p_targets jsonb)
returns table (post_id uuid, ord integer, tier integer, source text, cold_start boolean, label text, sensitivity text,
               signals text[], score double precision)
language plpgsql
stable
set search_path = ''
as $$
declare
  c jsonb := discover.active_params();
  v_ver bigint := taxonomy.active_version();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
  v_engaged uuid[];
  v_persp text[];
  v_subjects_on boolean := ops.feature_on('creator_profiles');
  v_public_only boolean := (c ->> 'creator_subjects_public_only')::boolean;
  v_floor double precision := (c ->> 'freshness_floor')::double precision;
  v_half double precision := (c ->> 'freshness_half_life_hours')::double precision;
  v_max_creator integer := (c ->> 'max_per_creator')::integer;
  v_cf double precision := (c ->> 'creator_repeat_factor')::double precision;
  v_tf double precision := (c ->> 'topic_repeat_factor')::double precision;
  v_topic_cap integer;
  v_explore_every integer := (c ->> 'explore_every')::integer;
  v_cold_every integer := (c ->> 'cold_start_every')::integer;
  a_id uuid[]; a_auth uuid[]; a_slug text[]; a_rel boolean[]; a_cold boolean[]; a_score double precision[];
  a_route text[]; a_label text[]; a_sens text[]; a_sig text[];
  a_used boolean[];
  n integer;
  v_cc jsonb := '{}';
  v_tc jsonb := '{}';
  v_pos integer;
  v_pass integer;
  v_mode text;
  v_modes text[];
  v_best integer;
  v_best_eff double precision;
  v_eff double precision;
  v_ccount integer;
  v_tcount integer;
  i integer;
  o_id uuid[] := '{}'; o_mode text[] := '{}';
begin
  if c is null then
    return;
  end if;
  v_topic_cap := greatest(pg_catalog.floor((c ->> 'topic_cap_share')::numeric * v_limit)::integer, 1);
  v_engaged := array(select sv.post_id from social.saves sv where sv.member_id = p_member
                     union select cm.post_id from social.comments cm where cm.author_id = p_member and cm.deleted_at is null
                     union select rf.post_id from social.repost_firsts rf where rf.reposter_id = p_member
                     union select r.post_id from social.reposts r where r.reposter_id = p_member);
  v_persp := coalesce((select s.perspectives from discover.member_settings s where s.member_id = p_member), '{}');

  with
  t as (
    select x.key, x.kind, x.route, x.w, x.dim, x.sens, x.label
    from pg_catalog.jsonb_to_recordset(coalesce(p_targets, '[]'::jsonb)) as x(key text, kind text, route text, w numeric, dim text, sens text, label text)
  ),
  cand as (
    select s.id, s.author_id, s.created_at, s.topic, tp.label as topic_label
    from social.posts s
    join social.visible_members vm on vm.id = s.author_id
    join social.topics tp on tp.slug = s.topic
    where s.deleted_at is null
      and s.topic is not null
      and s.author_id <> p_member
      and s.created_at > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'max_age_days')::integer)
      and not (s.id = any (v_engaged))
      and not exists (select 1 from social.follows f where f.follower_id = p_member and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = p_member and mu.creator_id = s.author_id)
  ),
  lab as (
    select l.* from discover.post_labels(array(select cand.id from cand), v_ver) l
  ),
  keys as (
    select cand.id as post_id, discover.interest_key(cand.topic, v_ver) as key, 'interest' as kind from cand
    union
    select lab.post_id, lab.node_id, 'topic' from lab where lab.facet = 'topic'
    union
    select lab.post_id, lab.parent_key, 'interest' from lab where lab.facet = 'topic' and lab.parent_key is not null
  ),
  anchored as (
    select distinct k.post_id, t.dim from keys k join t on t.route = 'context' and t.key = k.key and t.kind = k.kind
  ),
  m as (
    select k.post_id, t.route, t.w, t.key, t.kind, t.sens, t.label
    from keys k join t on t.key = k.key and t.kind = k.kind and t.route <> 'context' and t.w > 0
    where t.route <> 'capability'
       or exists (select 1 from anchored a where a.post_id = k.post_id and a.dim = t.dim)
  ),
  per_route as (
    select m.post_id, m.route, max(m.w) as w from m group by m.post_id, m.route
  ),
  rel as (
    select pr.post_id, least(sum(pr.w), (c ->> 'relevance_cap')::numeric) as rel,
           pg_catalog.array_agg(pr.route order by pr.route) as routes
    from per_route pr group by pr.post_id
  ),
  -- The match the explanation names: the highest weight, then route precedence.
  best as (
    select distinct on (m.post_id) m.post_id, m.route, m.label, m.sens
    from m
    order by m.post_id, m.w desc,
             pg_catalog.array_position(array['declared_interest', 'aspiration', 'dimension', 'dimension_interest', 'capability', 'behavioural'], m.route),
             m.key
  ),
  subj as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join social.creator_subjects cs on cs.user_id = cand.author_id and cs.node_id = m.key
    where v_subjects_on
      and (not v_public_only
           or exists (select 1 from social.creator_profile_settings st where st.user_id = cand.author_id and st.subjects_public))
  ),
  obs as (
    select o.* from discover.creator_observed_topics(array(select distinct cand.author_id from cand), v_ver,
                                                     (c ->> 'observed_min_posts')::integer) o
  ),
  obsm as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join obs o on o.creator_id = cand.author_id
              and ((m.kind = 'topic' and o.node_id = m.key) or (m.kind = 'interest' and o.parent_key = m.key))
  ),
  persp as (
    select distinct lab.post_id from lab where lab.facet = 'perspective' and lab.node_id = any (v_persp)
  ),
  cold as (
    select a.author_id,
           (min(p.created_at) > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'cold_start_days')::integer)
            or count(*) filter (where p.created_at > pg_catalog.now() - interval '30 days') <= (c ->> 'cold_start_max_posts')::integer) as is_cold
    from (select distinct cand.author_id from cand) a
    join social.posts p on p.author_id = a.author_id and p.deleted_at is null
    group by a.author_id
  ),
  scored as (
    select cand.id, cand.author_id, cand.topic, cand.created_at, cand.topic_label,
           coalesce(rel.rel, 0) > 0 as is_rel,
           coalesce(cold.is_cold, false) as is_cold,
           rel.routes,
           b.route, b.label, b.sens,
           subj.post_id is not null as has_subj, obsm.post_id is not null as has_obs, persp.post_id is not null as has_persp,
           v_floor + (1 - v_floor) * pg_catalog.power(2::double precision,
             - (extract(epoch from (pg_catalog.now() - cand.created_at)) / 3600.0) / v_half) as fresh,
           coalesce(rel.rel, 0)::double precision as relevance
    from cand
    left join rel on rel.post_id = cand.id
    left join best b on b.post_id = cand.id
    left join subj on subj.post_id = cand.id
    left join obsm on obsm.post_id = cand.id
    left join persp on persp.post_id = cand.id
    left join cold on cold.author_id = cand.author_id
  ),
  final as (
    select s.*,
           case when s.is_rel
                then (s.relevance
                      + case when s.has_subj then (c ->> 'w_creator_subject')::double precision else 0 end
                      + case when s.has_obs then (c ->> 'w_creator_observed')::double precision else 0 end
                      + case when s.has_persp then (c ->> 'w_perspective')::double precision else 0 end) * s.fresh
                else (c ->> 'w_explore')::double precision * s.fresh end as score
    from scored s
  ),
  pool as (
    select f.* from final f
    order by f.is_rel desc, f.score desc, pg_catalog.md5(f.author_id::text || v_day), f.created_at desc, f.id
    limit (c ->> 'candidate_pool')::integer
  )
  select pg_catalog.array_agg(p.id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.author_id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.topic order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_rel order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_cold order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.score order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.route, 'explore') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.label, p.topic_label) order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.sens, 'standard') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(pg_catalog.array_to_string(
           coalesce(p.routes, '{}'::text[])
           || case when p.has_subj then array['creator_subject'] else '{}'::text[] end
           || case when p.has_obs then array['creator_observed'] else '{}'::text[] end
           || case when p.has_persp then array['perspective'] else '{}'::text[] end
           || case when p.is_cold then array['cold_start'] else '{}'::text[] end
           || case when not p.is_rel then array['explore'] else '{}'::text[] end, ',')
           order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id)
    into a_id, a_auth, a_slug, a_rel, a_cold, a_score, a_route, a_label, a_sens, a_sig
  from pool p;

  n := coalesce(pg_catalog.cardinality(a_id), 0);
  if n = 0 then
    return;
  end if;
  a_used := pg_catalog.array_fill(false, array[n]);

  for v_pos in 1 .. v_limit loop
    v_modes := case
      when v_explore_every > 0 and v_pos % v_explore_every = 0 then array['explore', 'relevant']
      when v_cold_every > 0 and v_pos % v_cold_every = 0 then array['cold_relevant', 'cold_explore', 'relevant', 'explore']
      else array['relevant', 'explore'] end;
    v_best := null;
    -- Pass 1 keeps the topic cap; pass 2 (only when nothing fits) defers it, never emptying a page.
    for v_pass in 1 .. 2 loop
      foreach v_mode in array v_modes loop
        v_best_eff := -1;
        for i in 1 .. n loop
          continue when a_used[i];
          continue when (v_mode in ('relevant', 'cold_relevant') and not a_rel[i])
                     or (v_mode in ('explore', 'cold_explore') and a_rel[i])
                     or (v_mode like 'cold%' and not a_cold[i]);
          v_ccount := coalesce((v_cc ->> a_auth[i]::text)::integer, 0);
          continue when v_ccount >= v_max_creator;
          v_tcount := coalesce((v_tc ->> a_slug[i])::integer, 0);
          continue when v_pass = 1 and v_tcount >= v_topic_cap;
          v_eff := a_score[i] * pg_catalog.power(v_cf, v_ccount) * pg_catalog.power(v_tf, v_tcount);
          -- Strictly greater: on a tie the earlier post (rotation, newest, id) keeps its place.
          if v_eff > v_best_eff then
            v_best := i;
            v_best_eff := v_eff;
          end if;
        end loop;
        exit when v_best is not null;
      end loop;
      exit when v_best is not null;
    end loop;
    exit when v_best is null;
    a_used[v_best] := true;
    v_cc := v_cc || pg_catalog.jsonb_build_object(a_auth[v_best]::text, coalesce((v_cc ->> a_auth[v_best]::text)::integer, 0) + 1);
    v_tc := v_tc || pg_catalog.jsonb_build_object(a_slug[v_best], coalesce((v_tc ->> a_slug[v_best])::integer, 0) + 1);
    o_id := o_id || a_id[v_best];
    o_mode := o_mode || v_mode;
  end loop;

  return query
  select x.pid, x.ord::integer,
         case when a_rel[x.idx] then 1 else 2 end,
         case when x.mode like 'cold%' and a_cold[x.idx] then 'cold_start'
              when a_rel[x.idx] then a_route[x.idx] else 'explore' end,
         a_cold[x.idx], a_label[x.idx], a_sens[x.idx],
         pg_catalog.string_to_array(a_sig[x.idx], ','),
         a_score[x.idx]
  from (
    select u.pid, u.ord, u.mode, pg_catalog.array_position(a_id, u.pid) as idx
    from unnest(o_id, o_mode) with ordinality as u(pid, mode, ord)
  ) x
  order by x.ord;
end;
$$;
comment on function discover.rank(uuid, integer, jsonb) is 'The intentional Discover ranking (FR-01 proposal, 16-DISCOVER-RANKING.md): relevance from the member''s targets, creator subject and opted-in observed creator bonuses, chosen perspectives, freshness, exploration, diversity and fair creator exposure with cold start, under the active (unapproved) parameters. Never likes, views, opens, shares, follower counts, points, ledgers, rewards, earnings or ads. Server use only.';
revoke all on function discover.rank(uuid, integer, jsonb) from public, anon, authenticated, service_role;

-- The explanation of one ranked item (the member's own screen only).
create function discover.explain(p_source text, p_cold boolean, p_label text, p_sensitivity text, p_generic boolean)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'kind', case when p_source in ('declared_interest', 'aspiration', 'dimension', 'dimension_interest', 'capability') then 'interest'
                 when p_source = 'behavioural' then 'activity'
                 when p_source = 'cold_start' or (p_source = 'explore' and p_cold) then 'new_creator'
                 else 'explore' end,
    'label', case when p_generic and p_sensitivity = 'high' then null else p_label end,
    'text', case
      when p_source = 'cold_start' or (p_source = 'explore' and p_cold) then
        case when p_generic and p_sensitivity = 'high' then 'New creator on Splitpost' else 'New creator in ' || p_label end
      when p_source = 'explore' then 'Something new: ' || p_label
      when p_generic and p_sensitivity = 'high' then 'Picked for what matters to you'
      when p_source = 'behavioural' then 'Because you''ve enjoyed posts about ' || p_label
      else 'Because you''re into ' || p_label end);
$$;
comment on function discover.explain(text, boolean, text, text, boolean) is 'The explanation of a ranked Discover item: kind (interest, activity, new_creator, explore), label and text. A high-sensitivity label is never named when explain_sensitive_generic is on. Server use only.';
revoke all on function discover.explain(text, boolean, text, text, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. For you, ranked. Off: available false, no items. No declarations:
-- today's Discover (public.app_discover_feed, unchanged), mode fallback.

create function public.app_discover_for_you(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  c jsonb;
  v_targets jsonb;
begin
  if not ops.feature_on('goal_discover') then
    return pg_catalog.jsonb_build_object('available', false, 'mode', null, 'items', '[]'::jsonb);
  end if;
  c := discover.active_params();
  v_targets := discover.member_targets(v_uid);
  if c is null or not discover.has_signals(v_targets) then
    return pg_catalog.jsonb_build_object(
      'available', true, 'mode', 'fallback', 'config_version', c ->> '_version', 'approved', coalesce((c ->> '_approved')::boolean, false),
      'items', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'id', f.id, 'author_id', f.author_id, 'author_username', f.author_username, 'author_display_name', f.author_display_name,
                 'body', f.body, 'created_at', f.created_at, 'like_count', f.like_count, 'comment_count', f.comment_count,
                 'liked_by_me', f.liked_by_me, 'author_in_my_clique', f.author_in_my_clique, 'is_mine', f.is_mine, 'media', f.media,
                 'topic', f.topic, 'topic_label', f.topic_label, 'reason', f.reason, 'tier', f.tier, 'source', 'fallback',
                 'signals', '[]'::jsonb,
                 'explanation', pg_catalog.jsonb_build_object('kind', 'fallback', 'label', f.topic_label, 'text', f.reason))
               order by f.ordinality)
        from public.app_discover_feed(null, v_limit) with ordinality as f), '[]'::jsonb));
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true, 'mode', 'ranked', 'config_version', c ->> '_version', 'approved', coalesce((c ->> '_approved')::boolean, false),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', s.id, 'author_id', s.author_id, 'author_username', p.username, 'author_display_name', p.display_name,
               'body', s.body, 'created_at', s.created_at,
               -- Display only (as today's Discover shows them); the ranking never reads them.
               'like_count', (select count(*) from social.likes l where l.post_id = s.id),
               'comment_count', (select count(*) from social.comments cm where cm.post_id = s.id and cm.deleted_at is null),
               'liked_by_me', exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
               'author_in_my_clique', false, 'is_mine', false, 'media', social.post_media_json(s.id),
               'topic', s.topic, 'topic_label', tp.label,
               'reason', e.x ->> 'text', 'tier', r.tier, 'source', r.source, 'signals', pg_catalog.to_jsonb(r.signals),
               'explanation', e.x)
             order by r.ord)
      from discover.rank(v_uid, v_limit, v_targets) r
      join social.posts s on s.id = r.post_id
      join social.visible_members p on p.id = s.author_id
      join social.topics tp on tp.slug = s.topic
      cross join lateral (select discover.explain(r.source, r.cold_start, r.label, r.sensitivity,
                                                   coalesce((c ->> 'explain_sensitive_generic')::boolean, true)) as x) e), '[]'::jsonb));
end;
$$;
comment on function public.app_discover_for_you(integer) is 'SP-MVP-EXT-001 FR-01: For you, ranked intentionally (16-DISCOVER-RANKING.md) behind the goal_discover switch (off: available false, no items). With no declarations, today''s Discover (app_discover_feed, unchanged), mode fallback. Each item: the post (as Discover shows it), tier, source, signal codes and its explanation. No scores. Own feed only.';
revoke all on function public.app_discover_for_you(integer) from public, anon;
grant execute on function public.app_discover_for_you(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. The member's own settings (also their access copy of this store).

create function public.app_discover_ranking_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  s discover.member_settings%rowtype;
  v_ver bigint := taxonomy.active_version();
  v_on boolean := ops.feature_on('goal_discover');
begin
  select * into s from discover.member_settings m where m.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'available', v_on,
    'behavioural', coalesce(s.behavioural, false),
    'behavioural_since', s.behavioural_since,
    'perspectives', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'label', n.label) order by x.ord)
                              from unnest(s.perspectives) with ordinality as x(id, ord)
                              left join taxonomy.nodes n on n.version_id = v_ver and n.id = x.id), '[]'::jsonb),
    'learned', case when v_on and coalesce(s.behavioural, false) and discover.active_params() is not null then
                 coalesce((select pg_catalog.jsonb_agg(t.label order by x.ord)
                           from unnest(discover.learned_interests(v_uid, discover.active_params())) with ordinality as x(slug, ord)
                           join social.topics t on t.slug = x.slug), '[]'::jsonb)
               else '[]'::jsonb end,
    'updated_at', s.updated_at);
end;
$$;
comment on function public.app_discover_ranking_settings() is 'The signed-in member''s Discover ranking choices, everything stored about them here (their access copy): available (goal_discover), behavioural (default off) and since when, chosen perspectives, and the interests Discover learned (only while on). Own data only.';
revoke all on function public.app_discover_ranking_settings() from public, anon;
grant execute on function public.app_discover_ranking_settings() to authenticated;

-- Turning things on (behavioural, more perspectives) needs the switch;
-- turning them off and removing perspectives always works.
create function public.app_set_discover_ranking_settings(p_behavioural boolean, p_perspectives text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  s discover.member_settings%rowtype;
  v_ver bigint := taxonomy.active_version();
  v_persp text[];
begin
  if p_behavioural is null or p_perspectives is null or pg_catalog.cardinality(p_perspectives) > 5
     or pg_catalog.array_position(p_perspectives, null) is not null then
    raise exception 'invalid_discover_setting' using errcode = 'P0001';
  end if;
  v_persp := array(select distinct x from unnest(p_perspectives) x order by x);
  select * into s from discover.member_settings m where m.member_id = v_uid;
  if not ops.feature_on('goal_discover')
     and ((p_behavioural and not coalesce(s.behavioural, false)) or not (v_persp <@ coalesce(s.perspectives, '{}'))) then
    raise exception 'discover_ranking_unavailable' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_persp) x
             where not (x = any (coalesce(s.perspectives, '{}')))
               and not exists (select 1 from taxonomy.nodes n where n.version_id = v_ver and n.id = x and n.kind = 'perspective' and n.status = 'active')) then
    raise exception 'invalid_discover_setting' using errcode = 'P0001', detail = 'Perspectives are perspective ids of the active taxonomy.';
  end if;
  perform social.content_rate_check(v_uid, array['discover_setting'], 30);
  insert into social.content_actions (member_id, action) values (v_uid, 'discover_setting');
  -- Turning behavioural on starts afresh: activity before that moment is never used.
  insert into discover.member_settings as d (member_id, behavioural, behavioural_since, perspectives, updated_at)
  values (v_uid, p_behavioural, case when p_behavioural then pg_catalog.now() end, v_persp, pg_catalog.now())
  on conflict (member_id) do update
    set behavioural = excluded.behavioural,
        behavioural_since = case when excluded.behavioural and not d.behavioural then pg_catalog.now()
                                 when not excluded.behavioural then null
                                 else d.behavioural_since end,
        perspectives = excluded.perspectives,
        updated_at = pg_catalog.now();
  return public.app_discover_ranking_settings();
end;
$$;
comment on function public.app_set_discover_ranking_settings(boolean, text[]) is 'Sets the member''s Discover ranking choices: behavioural personalisation (turning it on starts afresh) and up to 5 perspectives. Turning on needs the goal_discover switch (discover_ranking_unavailable otherwise); turning off and removing always work. 30 settings changes an hour, shared with the other Discover settings. Own data only.';
revoke all on function public.app_set_discover_ranking_settings(boolean, text[]) from public, anon;
grant execute on function public.app_set_discover_ranking_settings(boolean, text[]) to authenticated;

create function public.app_clear_discover_ranking_settings()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  delete from discover.member_settings m where m.member_id = v_uid;
  return public.app_discover_ranking_settings();
end;
$$;
comment on function public.app_clear_discover_ranking_settings() is 'Deletes everything stored about the member''s Discover ranking choices (works whatever the switch). Own data only.';
revoke all on function public.app_clear_discover_ranking_settings() from public, anon;
grant execute on function public.app_clear_discover_ranking_settings() to authenticated;

-- ---------------------------------------------------------------------------
-- 9. The founder's configuration (works whatever the switch, so values can be
-- prepared before activation). Each change carries a reason.

create function public.app_founder_discover_ranking_config()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return pg_catalog.jsonb_build_object(
    'switch', ops.feature_on('goal_discover'),
    'bounds', discover.param_bounds(),
    'versions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                  'version', c.version, 'status', c.status, 'approved', c.approved, 'params', c.params, 'reason', c.reason,
                  'created_by', c.created_by, 'created_at', c.created_at, 'activated_at', c.activated_at,
                  'activated_by', c.activated_by, 'activation_reason', c.activation_reason, 'retired_at', c.retired_at)
                  order by c.created_at desc, c.version desc) from discover.ranking_config c), '[]'::jsonb));
end;
$$;
comment on function public.app_founder_discover_ranking_config() is 'Founder: the Discover ranking switch, the parameter bounds and every version (status, approval, parameters, reasons). Contains no member data.';
revoke all on function public.app_founder_discover_ranking_config() from public, anon;
grant execute on function public.app_founder_discover_ranking_config() to authenticated;

create function public.app_founder_discover_ranking_propose(p_version text, p_params jsonb, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_problems text[];
begin
  if char_length(pg_catalog.btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_version is null or p_version !~ '^dr-[0-9]+\.[0-9]+[a-z0-9.-]{0,20}$' or p_params is null or pg_catalog.jsonb_typeof(p_params) <> 'object' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  v_problems := discover.param_problems(p_params);
  if pg_catalog.cardinality(v_problems) > 0 then
    raise exception 'invalid_parameters' using errcode = 'P0001', detail = pg_catalog.array_to_string(v_problems, '; ');
  end if;
  if exists (select 1 from discover.ranking_config c where c.version = p_version) then
    raise exception 'version_exists' using errcode = 'P0001';
  end if;
  insert into discover.ranking_config (version, params, reason, created_by)
  values (p_version, p_params, pg_catalog.btrim(p_reason), 'founder:' || v_uid::text);
  return public.app_founder_discover_ranking_config();
end;
$$;
comment on function public.app_founder_discover_ranking_propose(text, jsonb, text) is 'Founder: stores a new Discover ranking version as a draft (every parameter, within bounds), with a reason. Nothing uses a draft.';
revoke all on function public.app_founder_discover_ranking_propose(text, jsonb, text) from public, anon;
grant execute on function public.app_founder_discover_ranking_propose(text, jsonb, text) to authenticated;

create function public.app_founder_discover_ranking_activate(p_version text, p_approved boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if char_length(pg_catalog.btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_approved is null or not exists (select 1 from discover.ranking_config c where c.version = p_version and c.status = 'draft') then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Only a draft version can be activated.';
  end if;
  update discover.ranking_config set status = 'retired', retired_at = pg_catalog.now() where status = 'active';
  update discover.ranking_config
    set status = 'active', approved = p_approved, activated_at = pg_catalog.now(), activated_by = 'founder:' || v_uid::text,
        activation_reason = pg_catalog.btrim(p_reason)
    where version = p_version;
  return public.app_founder_discover_ranking_config();
end;
$$;
comment on function public.app_founder_discover_ranking_activate(text, boolean, text) is 'Founder: makes a draft Discover ranking version the active one (the previous one is retired), recording whether its values are approved and why. Never changes the goal_discover switch.';
revoke all on function public.app_founder_discover_ranking_activate(text, boolean, text) from public, anon;
grant execute on function public.app_founder_discover_ranking_activate(text, boolean, text) to authenticated;
