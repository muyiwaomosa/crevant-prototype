-- SP-MVP-EXT-001 integration of streams A, B and C (foundations, switched
-- off): docs/sp-mvp-ext-001/14-INTEGRATION-VERIFICATION.md. Held from member
-- Production with the five stream migrations (supabase/members-held-migrations.txt);
-- applied on staging and locally.
--
-- Within approved CR-07 and CI scope, behind the EXISTING switches (no new
-- switch). It creates only new objects and widens one founder record list:
--
--   1. taxonomy.classifier_snapshot(): the integration contract stream B
--      defined in 20270105000000 (intel.taxonomy_snapshot) and stream A did
--      not provide. The ACTIVE taxonomy version as the classifier's allowed
--      ids per facet: topics, purposes, problems and perspectives that are
--      active (proposed and deprecated ids are never offered); outcomes are
--      left empty, as the draft seed says ("not classified in MVP: derived at
--      match time"); the high-sensitivity ids (accepted only on explicit
--      evidence); synonyms as the stub's keywords. Null while no version is
--      active, so nothing is classified before the founder activates one.
--   2. public.app_observed_creator_profile(member): CR-07, the OBSERVED
--      creator profile, computed on read from the labels of the creator's
--      live posts, by topic and purpose only (never problems, perspectives
--      or anything about the person; high-sensitivity topics are withheld).
--      Distinct from the declared profile (social.creator_*, never read or
--      written here) and from impact (not built). Only the creator
--      themself (accepted and confirmed labels) and the founder (also the
--      unreviewed shadow labels) get an answer; it is never public and no
--      ranking, ads, rewards or insights function reads it (check 066).
--      Available only while content_classification AND creator_profiles are
--      on. P18 (whether the observed profile needs the creator's opt-in) is
--      PENDING: the answer says so, and no screen shows it.
--   3. public.app_founder_classification_backfill(limit, reason): the
--      founder queues existing live posts, newest first, that have no job
--      for their current words and the current taxonomy version. Capped by
--      the count asked (at most 500), by the daily and monthly spend caps
--      (refused unless the gate is open; at most what the remaining budget
--      buys at the worst-case estimate per post), and idempotent (a second
--      call queues nothing new). Refused while content_classification is off.
--      Recorded in intel.admin_events ('backfill_queued').

-- ---------------------------------------------------------------------------
-- 0. The founder record list gains 'backfill_queued' (widened from the list in force).

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'intel.admin_events'::regclass and c.conname = 'admin_events_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('job_retried' = any (v_list)) then
    raise exception 'the classification record actions could not be read';
  end if;
  if not ('backfill_queued' = any (v_list)) then
    v_list := v_list || 'backfill_queued'::text;
  end if;
  alter table intel.admin_events drop constraint admin_events_action_check;
  execute pg_catalog.format('alter table intel.admin_events add constraint admin_events_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- ---------------------------------------------------------------------------
-- 1. The classifier snapshot (stream A's side of the stream B contract).

create function taxonomy.classifier_snapshot()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select x.id, x.release from taxonomy.versions x where x.status = 'active'
  ),
  n as (
    select d.id, d.kind, d.sensitivity, d.synonyms, d.sort_order
    from taxonomy.nodes d join v on d.version_id = v.id
    where d.status = 'active' and d.kind in ('topic', 'purpose', 'problem', 'perspective')
  )
  select case when v.id is null then null else pg_catalog.jsonb_build_object(
    'version', v.release,
    'facets', pg_catalog.jsonb_build_object(
      'topic', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'topic'), '[]'::jsonb),
      'purpose', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'purpose'), '[]'::jsonb),
      'problem', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'problem'), '[]'::jsonb),
      -- Outcomes are derived at match time, not classified (draft seed, facets.outcomes): none offered.
      'outcome', '[]'::jsonb,
      'perspective', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'perspective'), '[]'::jsonb)),
    'sensitive', coalesce((select pg_catalog.jsonb_agg(n.id order by n.id) from n where n.sensitivity = 'high'), '[]'::jsonb),
    'allowed_with_topics', '{}'::jsonb,
    'keywords', coalesce((select pg_catalog.jsonb_object_agg(n.id, pg_catalog.to_jsonb(n.synonyms))
                          from n where pg_catalog.cardinality(n.synonyms) > 0), '{}'::jsonb)) end
  from (select 1) one left join v on true;
$$;
comment on function taxonomy.classifier_snapshot() is 'The active taxonomy as the classifier''s allowed ids (the contract of intel.taxonomy_snapshot in 20270105000000): active topics, purposes, problems and perspectives; no outcomes (derived, not classified); high-sensitivity ids (explicit evidence only); synonyms as the stub''s keywords. Null while no version is active. Server only.';
revoke all on function taxonomy.classifier_snapshot() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The observed creator profile (CR-07), computed on read.

create function public.app_observed_creator_profile(p_member uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_target uuid := coalesce(p_member, v_uid);
  v_founder boolean := false;
  v_states text[] := array['accepted', 'confirmed'];
  v_version bigint := taxonomy.active_version();
  v_shadow boolean := coalesce((select s.shadow_mode from intel.settings s where s.id), true);
begin
  if v_target <> v_uid then
    -- Anyone else's observed profile: the founder only (raises not_founder otherwise).
    perform social.current_founder();
    v_founder := true;
  else
    v_founder := exists (select 1 from ops.member_access a where a.user_id = v_uid and a.cohort = 'founder');
  end if;
  if not ops.feature_on('content_classification') or not ops.feature_on('creator_profiles') or v_version is null then
    return pg_catalog.jsonb_build_object('available', false, 'opt_in', 'pending_p18', 'topics', '[]'::jsonb, 'purposes', '[]'::jsonb);
  end if;
  if v_founder then
    v_states := v_states || 'needs_review'::text;
  end if;
  return (
    with live as (
      select p.id from social.posts p where p.author_id = v_target and p.deleted_at is null
    ),
    lab as (
      select x.post_id, x.facet, x.node_id, x.review_state, x.created_at
      from intel.post_labels x join live on live.id = x.post_id
      where x.facet in ('topic', 'purpose') and x.review_state = any (v_states)
    ),
    agg as (
      select lab.facet, lab.node_id, count(distinct lab.post_id) as posts, max(lab.created_at) as last_at,
             bool_or(lab.review_state = 'needs_review') as includes_shadow,
             n.label, n.sensitivity, n.sort_order
      from lab join taxonomy.nodes n on n.version_id = v_version and n.id = lab.node_id and n.status <> 'deprecated'
      group by lab.facet, lab.node_id, n.label, n.sensitivity, n.sort_order
    )
    select pg_catalog.jsonb_build_object(
      'available', true,
      'kind', 'observed',
      'opt_in', 'pending_p18',
      'viewer', case when v_target = v_uid then 'self' else 'founder' end,
      'includes_shadow', v_founder,
      'shadow_mode', v_shadow,
      'live_posts', (select count(*) from live),
      'classified_posts', (select count(distinct lab.post_id) from lab),
      'topics', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.node_id, 'label', a.label, 'posts', a.posts,
                                  'last_at', a.last_at, 'shadow', a.includes_shadow) order by a.posts desc, a.sort_order, a.node_id)
                          from agg a where a.facet = 'topic' and a.sensitivity <> 'high'), '[]'::jsonb),
      'purposes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.node_id, 'label', a.label, 'posts', a.posts,
                                    'last_at', a.last_at, 'shadow', a.includes_shadow) order by a.posts desc, a.sort_order, a.node_id)
                            from agg a where a.facet = 'purpose'), '[]'::jsonb),
      'withheld_sensitive_topics', (select count(*) from agg a where a.facet = 'topic' and a.sensitivity = 'high'),
      'computed_at', pg_catalog.now()));
end;
$$;
comment on function public.app_observed_creator_profile(uuid) is 'CR-07 foundations: what a creator''s live posts are about (topics and purposes from accepted or confirmed labels, counted per post), computed on read. Only the creator (own, p_member null or self) and the founder (any member, also unreviewed shadow labels) get an answer. Never public, never used for ranking, ads, rewards or insights. Distinct from the declared profile, which it never reads or changes. No problems, perspectives or high-sensitivity topics. available false while content_classification or creator_profiles is off or no taxonomy is active. Opt-in (P18) pending.';

-- ---------------------------------------------------------------------------
-- 3. The founder's controlled backfill.

create function public.app_founder_classification_backfill(p_limit integer, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_gate jsonb;
  s intel.settings%rowtype;
  v_version text;
  v_est bigint;
  v_budget_posts bigint;
  v_cap integer;
  v_queued integer := 0;
  v_skipped integer := 0;
  r record;
  v_id bigint;
begin
  if not ops.feature_on('content_classification') then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  if char_length(pg_catalog.btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Between 1 and 500 posts.';
  end if;
  select * into s from intel.settings where id;
  -- The worst-case cost of one post (the provider adapter's estimate: a 4,000 token prefix, about
  -- 1,000 tokens of post, 1,024 output tokens), against what is left of the daily and monthly caps.
  v_est := pg_catalog.ceil(5000 * greatest(s.price_input_per_mtok_usd, 0) + 1024 * greatest(s.price_output_per_mtok_usd, 0))::bigint;
  v_gate := intel.gate(v_est);
  if not (v_gate->>'go')::boolean then
    raise exception 'backfill_refused' using errcode = 'P0001', detail = v_gate->>'state';
  end if;
  v_version := v_gate->'settings'->>'taxonomy_version';
  v_cap := p_limit;
  if v_est > 0 then
    -- What is already waiting is paid for first.
    v_budget_posts := (v_gate->>'remaining_micro_usd')::bigint / v_est
                      - (select count(*) from intel.classification_jobs j where j.status in ('queued', 'failed', 'running'));
    v_cap := least(v_cap, greatest(v_budget_posts, 0))::integer;
  end if;

  for r in
    select p.id from social.posts p
    where p.deleted_at is null
      and intel.classifier_input(p.id) is not null
      -- No job for these words at this taxonomy version, and nothing already waiting for the post.
      and not exists (select 1 from intel.classification_jobs j
                      where j.post_id = p.id
                        and ((j.content_hash = intel.content_hash(intel.classifier_input(p.id)) and j.taxonomy_version = v_version
                              and not (j.status = 'done' and j.outcome = 'superseded'))
                             or j.status in ('queued', 'failed', 'running')))
    order by p.created_at desc, p.id desc
    limit v_cap
  loop
    v_id := intel.enqueue(r.id, 'manual');
    if v_id is null then
      v_skipped := v_skipped + 1;
    else
      v_queued := v_queued + 1;
    end if;
  end loop;

  insert into intel.admin_events (actor, action, reason, detail)
  values ('founder:' || v_uid::text, 'backfill_queued', pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('asked', p_limit, 'cap', v_cap, 'queued', v_queued, 'skipped', v_skipped,
                                        'estimate_micro_usd', v_est, 'taxonomy_version', v_version));
  return pg_catalog.jsonb_build_object('queued', v_queued, 'skipped', v_skipped, 'asked', p_limit, 'cap', v_cap,
                                       'estimate_micro_usd', v_est, 'taxonomy_version', v_version);
end;
$$;
comment on function public.app_founder_classification_backfill(integer, text) is 'Founder: queues existing live posts for classification, newest first, that have no job for their current words and taxonomy version. At most p_limit (1 to 500) and what the remaining daily and monthly budget buys; refused unless the spend gate is open and while content_classification is off. Idempotent. Recorded with its reason.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_observed_creator_profile(uuid)', 'public.app_founder_classification_backfill(integer, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
