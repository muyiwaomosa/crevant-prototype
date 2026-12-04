-- SP-MVP-EXT-001 stream B2 (classification, founder direction of Dec 3,
-- sections 4, 5 "Sensitive topics" and 9): FOUNDATIONS ONLY, held from member
-- Production (supabase/members-held-migrations.txt) like the six SP-MVP-EXT-001
-- migrations before it; applied on staging and locally. Every capability
-- here sits behind a NEW switch created OFF, and the values (eligibility
-- thresholds, proposal limits) are UNAPPROVED provisional configuration,
-- versioned in intel.settings and changeable by the founder with a reason.
--
--   1. Three switches, OFF: label_proposals (creator correction proposals),
--      classification_outcomes (the classifier may confirm outcomes and
--      capabilities directly) and classification_real_provider (any external,
--      paid provider; the worker and the gate both refuse without it).
--   2. Facets: post labels and removals gain 'capability'. Direct outcome and
--      capability labels come only from the classifier (source ai) or an
--      accepted creator proposal; taxonomy-derived candidates are computed on
--      read by intel.derived_candidates and never stored (check 070).
--   3. intel.settings gains eligibility (the meaningful-content rule the
--      worker applies before any provider call), input_slots (transcript and
--      media, held to off by a check constraint: turning one on needs a
--      migration) and proposal_limits. public.app_founder_set_classifier_rules
--      changes the first and last, recorded with a reason.
--   4. taxonomy.classifier_snapshot() (replacing 20270106500000's): while
--      classification_outcomes is on it also offers the active outcomes and
--      capabilities, with allowed_with_topics from the needs matrix mappings
--      (capability maps_to topic; outcome needs capability). Off: as before.
--   5. intel.gate (replacing 20270105000000's): an external provider is
--      refused (real_provider_off, shadow_required) unless
--      classification_real_provider is on and shadow mode is on; the
--      settings it returns name the switch, whether the caps are set, the
--      eligibility rule and the input slots. svc_classify_claim adds each
--      job's typed text segments (intel.classifier_segments: body, photo
--      description, video caption). svc_classify_complete accepts the
--      capability facet (ids still checked against the snapshot).
--   6. Derived candidates and the comparison: intel.derived_candidates(post)
--      (asserted: false, basis topic_mapping) and
--      public.app_founder_outcome_comparison(limit), founder only, so the
--      evaluation can compare direct against derived (section 4).
--   7. Sensitive topics (section 5): intel.node_sensitivity and
--      intel.post_sensitivity (the most protective tier of a post's labels;
--      an unknown id counts as high). public.app_my_post_labels (replacing
--      20270105000000's) says every label is about the content, with that
--      effective sensitivity. Nothing here describes a person.
--   8. Creator correction proposals (14-INTEGRATION-VERIFICATION.md (c)):
--      intel.label_proposals and its append-only history; the author proposes
--      a replacement or an added label from the ACTIVE controlled taxonomy
--      (topic, purpose, problem as a statement about the content, outcome,
--      capability; never perspective, never a commercial attribute), rate
--      limited and throttled after repeated rejections; nothing happens until
--      the founder accepts with a reason (high sensitivity needs an explicit
--      acknowledgement). Accepting writes one confirmed label (source
--      creator) and removes the replaced AI label. A proposal never touches
--      Discover, points, rewards, financial eligibility or advertising
--      (checks 069 and 070).
--
-- Privacy: function-only access (row level security on, no grants), the
-- author's own proposals only (app_my_label_proposals is also their access
-- copy), cascade deletion with the post (also when it is marked deleted or
-- hidden) and with the account. The post deletion register already covers
-- posts, so no new register kind is needed. Never read by Home, Discover, ads,
-- rewards, creator insights or the classification worker.

-- ---------------------------------------------------------------------------
-- 1. The switches, off (widened from the list in force, the 20261231900000 pattern).

do $$
declare
  v_list text[];
  f text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) or not ('content_classification' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  foreach f in array array['label_proposals', 'classification_outcomes', 'classification_real_provider'] loop
    if not (f = any (v_list)) then
      v_list := v_list || f;
    end if;
  end loop;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled)
values ('label_proposals', false), ('classification_outcomes', false), ('classification_real_provider', false);

-- ---------------------------------------------------------------------------
-- 2. The capability facet; the founder record actions.

alter table intel.post_labels drop constraint post_labels_facet_check;
alter table intel.post_labels add constraint post_labels_facet_check
  check (facet in ('topic', 'purpose', 'problem', 'outcome', 'capability', 'perspective'));
alter table intel.label_removals drop constraint label_removals_facet_check;
alter table intel.label_removals add constraint label_removals_facet_check
  check (facet in ('topic', 'purpose', 'problem', 'outcome', 'capability', 'perspective'));
comment on column intel.post_labels.facet is 'topic, purpose, problem, outcome, capability or perspective. An outcome or capability label is a DIRECT statement about the content (the classifier, or an accepted creator proposal); taxonomy-derived candidates are never stored here (intel.derived_candidates).';

do $$
declare
  v_list text[];
  a text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'intel.admin_events'::regclass and c.conname = 'admin_events_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('job_retried' = any (v_list)) then
    raise exception 'the classification record actions could not be read';
  end if;
  foreach a in array array['proposals_viewed', 'proposal_accepted', 'proposal_rejected', 'comparison_viewed', 'rules_changed'] loop
    if not (a = any (v_list)) then
      v_list := v_list || a;
    end if;
  end loop;
  alter table intel.admin_events drop constraint admin_events_action_check;
  execute pg_catalog.format('alter table intel.admin_events add constraint admin_events_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- ---------------------------------------------------------------------------
-- 3. Settings: the eligibility rule, the input slots (off), the proposal limits.

alter table intel.settings
  add column eligibility jsonb not null default
    '{"version": "elig-0.1-unapproved", "min_content_words": 2, "min_content_letters": 6, "count_hashtag_words": false, "extra_ignored_words": []}'::jsonb
    constraint settings_eligibility check (pg_catalog.jsonb_typeof(eligibility) = 'object'),
  add column input_slots jsonb not null default '{"transcript": false, "media": false}'::jsonb
    constraint settings_input_slots_off check (input_slots = '{"transcript": false, "media": false}'::jsonb),
  add column proposal_limits jsonb not null default
    '{"version": "prop-0.1-unapproved", "per_hour": 5, "per_day": 10, "per_post_day": 3, "pending_max": 20, "rejected_cooldown_days": 30, "throttle_after_rejections": 5, "throttle_window_days": 30, "throttled_per_day": 1}'::jsonb
    constraint settings_proposal_limits check (pg_catalog.jsonb_typeof(proposal_limits) = 'object');
comment on column intel.settings.eligibility is 'The meaningful-content rule the classify-posts worker applies before any provider call (supabase/functions/classify-posts/eligibility.ts): min_content_words, min_content_letters, count_hashtag_words, extra_ignored_words. UNAPPROVED provisional values.';
comment on column intel.settings.input_slots is 'The transcript and media input slots: held off by a check constraint. Turning one on needs a migration and a founder decision (cost, privacy, accuracy, MVP value).';
comment on column intel.settings.proposal_limits is 'Creator correction proposal limits: per_hour, per_day, per_post_day, pending_max, rejected_cooldown_days, and a throttle (throttled_per_day) after throttle_after_rejections rejections within throttle_window_days. UNAPPROVED provisional values.';

-- Reads one non-negative integer of a limits object, else the default.
create function intel.limit_of(p_limits jsonb, p_key text, p_default integer)
returns integer
language sql
immutable
security invoker
set search_path = ''
as $$
  select case when pg_catalog.jsonb_typeof(p_limits -> p_key) = 'number' and (p_limits ->> p_key) ~ '^[0-9]{1,4}$'
              then (p_limits ->> p_key)::integer else p_default end;
$$;

create function public.app_founder_set_classifier_rules(p_eligibility jsonb, p_proposal_limits jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_before jsonb;
  k text;
begin
  if char_length(pg_catalog.btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if pg_catalog.jsonb_typeof(p_eligibility) is distinct from 'object' or pg_catalog.jsonb_typeof(p_proposal_limits) is distinct from 'object'
     or coalesce(p_eligibility ->> 'version', '') !~ '^[a-z0-9][a-z0-9.-]{0,39}$'
     or coalesce(p_proposal_limits ->> 'version', '') !~ '^[a-z0-9][a-z0-9.-]{0,39}$'
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_eligibility) e(x)
                where e.x not in ('version', 'min_content_words', 'min_content_letters', 'count_hashtag_words', 'extra_ignored_words'))
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_proposal_limits) e(x)
                where e.x not in ('version', 'per_hour', 'per_day', 'per_post_day', 'pending_max', 'rejected_cooldown_days',
                                  'throttle_after_rejections', 'throttle_window_days', 'throttled_per_day'))
     -- Never looser than one word, never a rule that sends every post.
     or intel.limit_of(p_eligibility, 'min_content_words', 0) not between 1 and 20
     or intel.limit_of(p_eligibility, 'min_content_letters', 0) not between 1 and 200
     or (p_eligibility ? 'count_hashtag_words' and pg_catalog.jsonb_typeof(p_eligibility -> 'count_hashtag_words') <> 'boolean')
     or (p_eligibility ? 'extra_ignored_words' and (pg_catalog.jsonb_typeof(p_eligibility -> 'extra_ignored_words') <> 'array'
         or pg_catalog.jsonb_array_length(p_eligibility -> 'extra_ignored_words') > 200)) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  foreach k in array array['per_hour', 'per_day', 'per_post_day', 'pending_max', 'rejected_cooldown_days', 'throttle_after_rejections',
                           'throttle_window_days', 'throttled_per_day'] loop
    if intel.limit_of(p_proposal_limits, k, -1) not between 0 and 1000 then
      raise exception 'invalid_request' using errcode = 'P0001', detail = k;
    end if;
  end loop;
  select pg_catalog.jsonb_build_object('eligibility', s.eligibility, 'proposal_limits', s.proposal_limits) into v_before from intel.settings s where s.id;
  update intel.settings set eligibility = p_eligibility, proposal_limits = p_proposal_limits,
         updated_at = pg_catalog.now(), updated_by = 'founder:' || v_uid::text
  where id;
  insert into intel.admin_events (actor, action, reason, detail)
  values ('founder:' || v_uid::text, 'rules_changed', pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('before', v_before, 'after', pg_catalog.jsonb_build_object('eligibility', p_eligibility, 'proposal_limits', p_proposal_limits)));
  return pg_catalog.jsonb_build_object('eligibility', p_eligibility, 'proposal_limits', p_proposal_limits);
end;
$$;
comment on function public.app_founder_set_classifier_rules(jsonb, jsonb, text) is 'Founder: the meaningful-content eligibility rule and the creator proposal limits (both unapproved provisional configuration), with a recorded reason.';

-- ---------------------------------------------------------------------------
-- 4. The classifier snapshot, with direct outcomes and capabilities behind classification_outcomes.

create or replace function taxonomy.classifier_snapshot()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select x.id, x.release from taxonomy.versions x where x.status = 'active'
  ),
  sw as (
    select ops.feature_on('classification_outcomes') as outcomes_on
  ),
  n as (
    select d.id, d.kind, d.sensitivity, d.synonyms, d.sort_order
    from taxonomy.nodes d join v on d.version_id = v.id, sw
    where d.status = 'active'
      and (d.kind in ('topic', 'purpose', 'problem', 'perspective') or (sw.outcomes_on and d.kind in ('outcome', 'capability')))
  ),
  -- Direct outcomes and capabilities are kept only beside a topic the needs matrix maps them to (integration 2:
  -- through mappings in use only, 20270108000000; a mapping pending human review is never served).
  cap_topics as (
    select m.from_id as id, pg_catalog.jsonb_agg(distinct m.to_id) as topics
    from taxonomy.mappings m join v on m.version_id = v.id
    join n c on c.id = m.from_id and c.kind = 'capability'
    join n t on t.id = m.to_id and t.kind = 'topic'
    where m.relation = 'maps_to' and m.review_status in ('proposed_active', 'active')
    group by m.from_id
  ),
  out_topics as (
    select o.from_id as id, pg_catalog.jsonb_agg(distinct c.to_id) as topics
    from taxonomy.mappings o join v on o.version_id = v.id
    join n oo on oo.id = o.from_id and oo.kind = 'outcome'
    join taxonomy.mappings c on c.version_id = v.id and c.relation = 'maps_to' and c.from_id = o.to_id
      and c.review_status in ('proposed_active', 'active')
    join n t on t.id = c.to_id and t.kind = 'topic'
    where o.relation = 'needs' and o.review_status in ('proposed_active', 'active')
    group by o.from_id
  )
  select case when v.id is null then null else pg_catalog.jsonb_build_object(
    'version', v.release,
    'facets', pg_catalog.jsonb_build_object(
      'topic', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'topic'), '[]'::jsonb),
      'purpose', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'purpose'), '[]'::jsonb),
      'problem', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'problem'), '[]'::jsonb),
      -- Empty while classification_outcomes is off: outcomes are then only derived candidates, never classified.
      'outcome', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'outcome'), '[]'::jsonb),
      'capability', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'capability'), '[]'::jsonb),
      'perspective', coalesce((select pg_catalog.jsonb_agg(n.id order by n.sort_order, n.id) from n where n.kind = 'perspective'), '[]'::jsonb)),
    'sensitive', coalesce((select pg_catalog.jsonb_agg(n.id order by n.id) from n where n.sensitivity = 'high'), '[]'::jsonb),
    'allowed_with_topics', coalesce((select pg_catalog.jsonb_object_agg(x.id, x.topics)
                                     from (select * from cap_topics union all select * from out_topics) x), '{}'::jsonb),
    'keywords', coalesce((select pg_catalog.jsonb_object_agg(n.id, pg_catalog.to_jsonb(n.synonyms))
                          from n where pg_catalog.cardinality(n.synonyms) > 0), '{}'::jsonb)) end
  from (select 1) one left join v on true;
$$;
comment on function taxonomy.classifier_snapshot() is 'The active taxonomy as the classifier''s allowed ids (the contract of intel.taxonomy_snapshot in 20270105000000): active topics, purposes, problems and perspectives; active outcomes and capabilities only while classification_outcomes is on (with allowed_with_topics from the needs matrix); high-sensitivity ids (explicit evidence only); synonyms as the stub''s keywords. Null while no version is active. Server only.';
revoke all on function taxonomy.classifier_snapshot() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The gate (external providers refused unless switched on and in shadow mode), the claim's
--    segments, and the capability facet in the result.

create or replace function intel.gate(p_estimate_micro_usd bigint default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s intel.settings%rowtype;
  v_today date := (pg_catalog.now() at time zone 'utc')::date;
  v_day bigint;
  v_month bigint;
  v_version text := intel.current_taxonomy_version();
  v_state text := 'ok';
  v_left bigint;
  v_real boolean := ops.feature_on('classification_real_provider');
begin
  select * into s from intel.settings where id;
  v_day := coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l where l.day = v_today), 0);
  v_month := coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l
                       where l.day >= pg_catalog.date_trunc('month', v_today)::date), 0);
  v_left := least(coalesce((s.daily_cap_usd * 1000000)::bigint, 0) - v_day,
                  coalesce((s.monthly_cap_usd * 1000000)::bigint, 0) - v_month);
  if not ops.feature_on('content_classification') then
    v_state := 'off';
  elsif s.daily_cap_usd is null or s.monthly_cap_usd is null then
    v_state := 'caps_not_set';
  elsif s.provider <> 'stub' and not v_real then
    -- Any external (paid) provider: refused unless its own switch is on ...
    v_state := 'real_provider_off';
  elsif s.provider <> 'stub' and not s.shadow_mode then
    -- ... and labels stay in shadow mode.
    v_state := 'shadow_required';
  elsif v_month + greatest(coalesce(p_estimate_micro_usd, 0), 0) > (s.monthly_cap_usd * 1000000)::bigint
        or v_month >= (s.monthly_cap_usd * 1000000)::bigint then
    v_state := 'monthly_cap_reached';
  elsif v_day + greatest(coalesce(p_estimate_micro_usd, 0), 0) > (s.daily_cap_usd * 1000000)::bigint
        or v_day >= (s.daily_cap_usd * 1000000)::bigint then
    v_state := 'daily_cap_reached';
  elsif v_version is null then
    v_state := 'no_taxonomy';
  end if;
  return pg_catalog.jsonb_build_object(
    'go', v_state = 'ok',
    'state', v_state,
    'remaining_micro_usd', greatest(v_left, 0),
    'settings', pg_catalog.jsonb_build_object(
      'provider', s.provider, 'model', s.model, 'prompt_version', s.prompt_version,
      'taxonomy_version', v_version,
      'accept_threshold', s.accept_threshold, 'review_threshold', s.review_threshold,
      'calibration', s.calibration, 'shadow_mode', s.shadow_mode,
      'price_input_per_mtok_usd', s.price_input_per_mtok_usd, 'price_output_per_mtok_usd', s.price_output_per_mtok_usd,
      'max_attempts', s.max_attempts, 'batch_size', s.batch_size,
      'real_provider_switch', v_real,
      'caps_set', s.daily_cap_usd is not null and s.monthly_cap_usd is not null,
      'eligibility', s.eligibility,
      'input_slots', s.input_slots,
      'outcomes_switch', ops.feature_on('classification_outcomes')));
end;
$$;

-- The post's own words as typed segments, in the order and form of intel.classifier_input
-- (joined with a newline they are exactly that text): the body (a video's body is its
-- caption), then the photo or video description. Null for a missing or deleted post.
create function intel.classifier_segments(p_post uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('kind', x.kind, 'text', x.txt) order by x.o), '[]'::jsonb)
  from social.posts s
  left join social.post_media m on m.post_id = s.id
  cross join lateral (values
    (1, case when s.media_kind = 'video' then 'video_caption' else 'body' end, pg_catalog.btrim(pg_catalog.normalize(s.body, 'NFKC'))),
    (2, case when s.media_kind = 'video' then 'video_caption' else 'photo_description' end, pg_catalog.btrim(pg_catalog.normalize(m.description, 'NFKC')))
  ) as x(o, kind, txt)
  where s.id = p_post and s.deleted_at is null and x.txt is not null and x.txt <> '';
$$;
comment on function intel.classifier_segments(uuid) is 'The classifier input as typed segments (body, photo_description, video_caption); joined with a newline it equals intel.classifier_input. Server only.';

-- svc_classify_claim (20270105000000), unchanged except that each job also carries its typed
-- text segments (intel.classifier_segments) for the worker's input bundle.
create or replace function public.svc_classify_claim(p_limit integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb := intel.gate(0);
  s intel.settings%rowtype;
  v_version text;
  v_jobs jsonb;
begin
  if not (v_gate->>'go')::boolean then
    return pg_catalog.jsonb_build_object('state', v_gate->>'state', 'settings', v_gate->'settings', 'jobs', '[]'::jsonb);
  end if;
  select * into s from intel.settings where id;
  v_version := v_gate->'settings'->>'taxonomy_version';
  -- Retention: finished jobs are kept 30 days.
  delete from intel.classification_jobs j where j.status = 'done' and j.finished_at < pg_catalog.now() - interval '30 days';
  -- A lease that ran out on the last attempt is a dead job.
  update intel.classification_jobs j set status = 'dead', last_error = 'lease_expired', leased_until = null, lease_token = null,
         finished_at = pg_catalog.now()
  where j.status = 'running' and j.leased_until < pg_catalog.now() and j.attempts >= s.max_attempts;
  -- Waiting jobs of an older taxonomy version move to the current one (one per post and content).
  update intel.classification_jobs j set status = 'done', outcome = 'superseded', finished_at = pg_catalog.now()
  where j.status in ('queued', 'failed') and j.taxonomy_version <> v_version
    and exists (select 1 from intel.classification_jobs k
                where k.post_id = j.post_id and k.content_hash = j.content_hash and k.id <> j.id
                  and (k.taxonomy_version = v_version or (k.id > j.id and k.status in ('queued', 'failed'))));
  update intel.classification_jobs j set taxonomy_version = v_version
  where j.status in ('queued', 'failed') and j.taxonomy_version <> v_version;

  with eligible as (
    select j.id from intel.classification_jobs j
    join social.posts p on p.id = j.post_id and p.deleted_at is null
    where j.taxonomy_version = v_version
      and ((j.status in ('queued', 'failed') and j.next_attempt_at <= pg_catalog.now())
           or (j.status = 'running' and j.leased_until < pg_catalog.now()))
    order by j.created_at desc, j.id desc
    limit least(greatest(coalesce(p_limit, s.batch_size), 1), s.batch_size)
    for update of j skip locked
  ),
  leased as (
    update intel.classification_jobs d
    set status = 'running', attempts = d.attempts + 1, lease_token = gen_random_uuid(),
        leased_until = pg_catalog.now() + pg_catalog.make_interval(secs => s.lease_seconds)
    from eligible e where d.id = e.id
    returning d.id, d.post_id, d.lease_token, d.attempts, d.taxonomy_version
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', l.id, 'lease', l.lease_token, 'attempts', l.attempts, 'taxonomy_version', l.taxonomy_version,
           'content_type', case p.media_kind when 'photo' then 'photo_caption' when 'video' then 'video_caption' else 'text' end,
           'input', coalesce(intel.classifier_input(l.post_id), ''),
           -- B2: the same words as typed segments (body, photo_description, video_caption).
           'segments', coalesce(intel.classifier_segments(l.post_id), '[]'::jsonb),
           'content_hash', intel.content_hash(coalesce(intel.classifier_input(l.post_id), '')))
         order by l.id desc), '[]'::jsonb)
    into v_jobs
  from leased l join social.posts p on p.id = l.post_id;
  return pg_catalog.jsonb_build_object('state', 'ok', 'settings', v_gate->'settings', 'jobs', v_jobs);
end;
$$;

-- svc_classify_complete (20270105000000), unchanged except that the capability facet is
-- accepted (a direct capability still has to be in the active snapshot, which offers
-- capabilities only while classification_outcomes is on).
create or replace function public.svc_classify_complete(p_job bigint, p_lease uuid, p_result jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s intel.settings%rowtype;
  j intel.classification_jobs%rowtype;
  v_outcome text := p_result->>'outcome';
  v_error text := nullif(p_result->>'error', '');
  v_provider text := p_result->>'provider';
  v_model text := p_result->>'model';
  v_snap jsonb;
  v_version text;
  v_hash text;
  v_decision text := p_result->>'decision';
  v_reasons text[] := '{}';
  l jsonb;
  v_backoff integer[] := array[1, 5, 25, 120, 720];
  v_unknown boolean := false;
begin
  if p_job is null or p_lease is null or pg_catalog.jsonb_typeof(p_result) is distinct from 'object'
     or v_outcome is null or v_outcome not in ('labelled', 'unclassified', 'retry', 'dead')
     or (v_error is not null and v_error !~ '^[a-z0-9_]{1,40}$')
     or v_provider is null or v_provider not in ('stub', 'anthropic')
     or v_model is null or v_model !~ '^[a-z0-9][a-z0-9.-]{1,63}$' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into s from intel.settings where id;

  -- Spend is recorded whatever happens next: the call was made.
  if pg_catalog.jsonb_typeof(p_result->'usage') = 'object' then
    insert into intel.spend_ledger (job_id, provider, model, input_tokens, output_tokens, cost_micro_usd)
    values (p_job, v_provider, v_model,
            greatest(coalesce((p_result->'usage'->>'input_tokens')::integer, 0), 0),
            greatest(coalesce((p_result->'usage'->>'output_tokens')::integer, 0), 0),
            greatest(coalesce((p_result->'usage'->>'cost_micro_usd')::bigint, 0), 0));
  end if;

  select * into j from intel.classification_jobs x where x.id = p_job for update;
  if not found or j.status <> 'running' or j.lease_token is distinct from p_lease then
    return 'lease_lost';
  end if;
  if pg_catalog.jsonb_typeof(p_result->'reasons') = 'array' then
    v_reasons := array(select r from pg_catalog.jsonb_array_elements_text(p_result->'reasons') r
                       where r ~ '^[a-z0-9_]{1,40}$' limit 20);
  end if;

  if v_outcome in ('retry', 'dead') then
    if v_outcome = 'dead' or j.attempts >= s.max_attempts then
      update intel.classification_jobs set status = 'dead', last_error = coalesce(v_error, 'failed'), lease_token = null, leased_until = null,
             provider = v_provider, model = v_model, finished_at = pg_catalog.now()
      where id = j.id;
      return 'dead';
    end if;
    update intel.classification_jobs set status = 'failed', last_error = coalesce(v_error, 'failed'), lease_token = null, leased_until = null,
           provider = v_provider, model = v_model,
           next_attempt_at = pg_catalog.now() + pg_catalog.make_interval(mins => v_backoff[least(greatest(j.attempts, 1), 5)])
    where id = j.id;
    return 'retry';
  end if;

  -- Stale: the post is gone or changed, or the taxonomy moved on since the claim.
  v_version := intel.current_taxonomy_version();
  v_hash := intel.content_hash(intel.classifier_input(j.post_id));
  if intel.classifier_input(j.post_id) is null
     or v_hash is distinct from p_result->>'content_hash'
     or v_version is distinct from j.taxonomy_version
     or p_result->>'taxonomy_version' is distinct from j.taxonomy_version then
    if intel.classifier_input(j.post_id) is null
       or exists (select 1 from intel.classification_jobs k where k.post_id = j.post_id and k.id <> j.id and k.status in ('queued', 'failed', 'running')) then
      update intel.classification_jobs set status = 'done', outcome = 'superseded', lease_token = null, leased_until = null, finished_at = pg_catalog.now()
      where id = j.id;
    else
      update intel.classification_jobs set status = 'queued', attempts = greatest(attempts - 1, 0), lease_token = null, leased_until = null,
             next_attempt_at = pg_catalog.now(), last_error = 'stale'
      where id = j.id;
    end if;
    return 'stale';
  end if;

  -- The database checks every id again (defence in depth): the form always,
  -- and membership of the active taxonomy when it is available.
  v_snap := intel.taxonomy_snapshot();
  if v_outcome = 'labelled' then
    if pg_catalog.jsonb_typeof(p_result->'labels') is distinct from 'array' or v_decision is null or v_decision not in ('accepted', 'needs_review') then
      raise exception 'invalid_request' using errcode = 'P0001';
    end if;
  else
    v_decision := 'unclassified';
  end if;

  -- An AI run replaces earlier AI suggestions; it never touches creator or
  -- founder decisions, and never adds back what the author removed or the founder rejected.
  delete from intel.post_labels x where x.post_id = j.post_id and x.source = 'ai' and x.review_state in ('accepted', 'needs_review');
  if v_outcome = 'labelled' then
    for l in select * from pg_catalog.jsonb_array_elements(p_result->'labels') loop
      if pg_catalog.jsonb_typeof(l) <> 'object'
         or coalesce(l->>'facet', '') not in ('topic', 'purpose', 'problem', 'outcome', 'capability', 'perspective')
         or coalesce(l->>'id', '') !~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'
         or coalesce(l->>'evidence', '') not in ('explicit', 'implied', 'weak')
         or coalesce(l->>'decision', '') not in ('accepted', 'needs_review')
         or (l ? 'role' and l->>'role' is not null and l->>'role' not in ('primary', 'secondary'))
         or (v_snap is not null and not coalesce(v_snap->'facets'->(l->>'facet') ? (l->>'id'), false)) then
        v_unknown := true;
        continue;
      end if;
      if exists (select 1 from intel.label_removals r where r.post_id = j.post_id and r.facet = l->>'facet' and r.node_id = l->>'id')
         or exists (select 1 from intel.post_labels x where x.post_id = j.post_id and x.facet = l->>'facet' and x.node_id = l->>'id'
                    and x.review_state in ('rejected', 'removed', 'confirmed')) then
        continue;
      end if;
      insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, confidence, source, review_state,
                                     taxonomy_version, model, prompt_version, job_id)
      values (j.post_id, v_hash, l->>'facet', l->>'id', l->>'role', l->>'evidence',
              least(greatest(coalesce((l->>'confidence')::numeric, 0), 0), 1), 'ai',
              case when v_decision = 'needs_review' then 'needs_review' else l->>'decision' end,
              j.taxonomy_version, v_model, s.prompt_version, j.id)
      on conflict (post_id, content_hash, facet, node_id, source) do nothing;
    end loop;
    if v_unknown then
      -- An id the database does not know: never stored, and a person looks at the rest.
      v_decision := 'needs_review';
      v_reasons := v_reasons || 'db_unknown_id'::text;
      update intel.post_labels x set review_state = 'needs_review'
      where x.post_id = j.post_id and x.source = 'ai' and x.review_state = 'accepted';
    end if;
  end if;
  update intel.classification_jobs set status = 'done', outcome = v_decision, lease_token = null, leased_until = null,
         last_error = null, provider = v_provider, model = v_model, reasons = v_reasons[1:20], finished_at = pg_catalog.now()
  where id = j.id;
  return 'stored';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Derived candidates (never stored, never asserted) and the founder's comparison.

-- What the needs matrix suggests from a post's topics: capabilities that map to one of its
-- topics, and outcomes that need one of those capabilities. A CANDIDATE only: it never says
-- the post addresses an outcome (asserted false), is computed on read and is never written
-- to intel.post_labels. Used only by the founder's comparison.
create function intel.derived_candidates(p_post uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with v as (select taxonomy.active_version() as id),
  t as (
    select distinct x.node_id from intel.post_labels x
    where x.post_id = p_post and x.facet = 'topic' and x.review_state in ('accepted', 'needs_review', 'confirmed')
  ),
  c as (
    select m.from_id as id, pg_catalog.array_agg(distinct m.to_id order by m.to_id) as via
    from taxonomy.mappings m join v on m.version_id = v.id
    join taxonomy.nodes n on n.version_id = v.id and n.id = m.from_id and n.kind = 'capability' and n.status = 'active'
    where m.relation = 'maps_to' and m.review_status in ('proposed_active', 'active') and m.to_id in (select node_id from t)
    group by m.from_id
  ),
  o as (
    select m.from_id as id, pg_catalog.array_agg(distinct m.to_id order by m.to_id) as via
    from taxonomy.mappings m join v on m.version_id = v.id
    join taxonomy.nodes n on n.version_id = v.id and n.id = m.from_id and n.kind = 'outcome' and n.status = 'active'
    where m.relation = 'needs' and m.review_status in ('proposed_active', 'active') and m.to_id in (select id from c)
    group by m.from_id
  )
  select pg_catalog.jsonb_build_object(
    'basis', 'topic_mapping',
    'asserted', false,
    'capabilities', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.id, 'via_topics', pg_catalog.to_jsonb(c.via)) order by c.id) from c), '[]'::jsonb),
    'outcomes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', o.id, 'via_capabilities', pg_catalog.to_jsonb(o.via)) order by o.id) from o), '[]'::jsonb));
$$;
comment on function intel.derived_candidates(uuid) is 'Taxonomy-derived outcome and capability CANDIDATES of a post (from its topic labels through the needs matrix). Never asserted, never stored, read only by the founder''s comparison. Server only.';

-- ---------------------------------------------------------------------------
-- 7. Sensitive topics: the most protective tier.

-- A node's tier in the active version; an id the active version does not know counts as high.
create function intel.node_sensitivity(p_node text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select n.sensitivity from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = p_node), 'high');
$$;

-- The most protective tier among a post's live labels (overlapping classifications: the strictest rule wins).
create function intel.post_sensitivity(p_post uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce(max(case intel.node_sensitivity(x.node_id) when 'high' then 3 when 'elevated' then 2 else 1 end), 1)
           when 3 then 'high' when 2 then 'elevated' else 'standard' end
  from intel.post_labels x
  where x.post_id = p_post and x.review_state in ('accepted', 'needs_review', 'confirmed');
$$;

create function public.app_founder_outcome_comparison(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v jsonb;
begin
  if not ops.feature_on('content_classification') then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  with posts as (
    select x.post_id, max(x.created_at) as at
    from intel.post_labels x join social.posts p on p.id = x.post_id and p.deleted_at is null
    where x.facet = 'topic' and x.review_state in ('accepted', 'needs_review', 'confirmed')
    group by x.post_id
    order by max(x.created_at) desc, x.post_id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ),
  per as (
    select q.post_id, q.at, intel.derived_candidates(q.post_id) as derived, intel.post_sensitivity(q.post_id) as sensitivity,
      coalesce((select pg_catalog.jsonb_agg(x.node_id order by x.node_id) from intel.post_labels x
                where x.post_id = q.post_id and x.facet = 'outcome' and x.review_state in ('accepted', 'needs_review', 'confirmed')), '[]'::jsonb) as direct_outcomes,
      coalesce((select pg_catalog.jsonb_agg(x.node_id order by x.node_id) from intel.post_labels x
                where x.post_id = q.post_id and x.facet = 'capability' and x.review_state in ('accepted', 'needs_review', 'confirmed')), '[]'::jsonb) as direct_capabilities
    from posts q
  ),
  cmp as (
    select per.*,
      (select coalesce(pg_catalog.jsonb_agg(e ->> 'id' order by e ->> 'id'), '[]'::jsonb) from pg_catalog.jsonb_array_elements(per.derived -> 'outcomes') e) as derived_outcomes,
      (select coalesce(pg_catalog.jsonb_agg(e ->> 'id' order by e ->> 'id'), '[]'::jsonb) from pg_catalog.jsonb_array_elements(per.derived -> 'capabilities') e) as derived_capabilities
    from per
  )
  select pg_catalog.jsonb_build_object(
    'switch_on', ops.feature_on('classification_outcomes'),
    'posts', coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'post_id', c.post_id, 'labelled_at', c.at, 'sensitivity', c.sensitivity,
      'direct', pg_catalog.jsonb_build_object('outcomes', c.direct_outcomes, 'capabilities', c.direct_capabilities),
      'derived', c.derived,
      'agree', pg_catalog.jsonb_build_object(
        'outcomes', (select coalesce(pg_catalog.jsonb_agg(d order by d), '[]'::jsonb) from pg_catalog.jsonb_array_elements_text(c.direct_outcomes) d where c.derived_outcomes ? d),
        'capabilities', (select coalesce(pg_catalog.jsonb_agg(d order by d), '[]'::jsonb) from pg_catalog.jsonb_array_elements_text(c.direct_capabilities) d where c.derived_capabilities ? d)))
      order by c.at desc, c.post_id), '[]'::jsonb),
    'totals', pg_catalog.jsonb_build_object(
      'posts', count(*),
      'direct_outcomes', coalesce(sum(pg_catalog.jsonb_array_length(c.direct_outcomes)), 0),
      'derived_outcomes', coalesce(sum(pg_catalog.jsonb_array_length(c.derived_outcomes)), 0),
      'direct_capabilities', coalesce(sum(pg_catalog.jsonb_array_length(c.direct_capabilities)), 0),
      'derived_capabilities', coalesce(sum(pg_catalog.jsonb_array_length(c.derived_capabilities)), 0),
      'outcomes_in_both', coalesce(sum((select count(*) from pg_catalog.jsonb_array_elements_text(c.direct_outcomes) d where c.derived_outcomes ? d)), 0),
      'capabilities_in_both', coalesce(sum((select count(*) from pg_catalog.jsonb_array_elements_text(c.direct_capabilities) d where c.derived_capabilities ? d)), 0)))
    into v
  from cmp c;
  insert into intel.admin_events (actor, action, detail)
  values ('founder:' || v_uid::text, 'comparison_viewed', pg_catalog.jsonb_build_object('posts', v -> 'totals' -> 'posts'));
  return v;
end;
$$;
comment on function public.app_founder_outcome_comparison(integer) is 'Founder (evaluation): per recently labelled live post, the classifier''s DIRECT outcomes and capabilities beside the taxonomy-DERIVED candidates (never asserted), with what both name, and totals. Ids only, no post text. Recorded. Refused while content_classification is off.';

-- The author's own post's labels, each a statement about the CONTENT with its effective
-- sensitivity (the post's most protective tier). Never shown to anyone else.
create or replace function public.app_my_post_labels(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_post_tier text;
begin
  if not ops.feature_on('content_classification') then
    return '[]'::jsonb;
  end if;
  if not exists (select 1 from social.posts p where p.id = p_post and p.author_id = v_uid and p.deleted_at is null) then
    return '[]'::jsonb;
  end if;
  v_post_tier := intel.post_sensitivity(p_post);
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'facet', x.facet, 'node_id', x.node_id, 'role', x.role,
             'source', x.source, 'review_state', x.review_state, 'taxonomy_version', x.taxonomy_version,
             'about', 'content', 'sensitivity', v_post_tier,
             'proposable', x.facet <> 'perspective' and x.source = 'ai') order by x.facet, x.node_id)
    from intel.post_labels x
    where x.post_id = p_post and x.review_state in ('accepted', 'needs_review', 'confirmed')), '[]'::jsonb);
end;
$$;
comment on function public.app_my_post_labels(uuid) is 'The author''s own post''s labels (empty while content_classification is off): each about the content, never the author, with the post''s most protective sensitivity tier and whether a replacement can be proposed. Never shown to anyone else.';

-- ---------------------------------------------------------------------------
-- 8. Creator correction proposals.

create table intel.label_proposals (
  id               bigint generated always as identity primary key,
  post_id          uuid not null references social.posts (id) on delete cascade,
  proposer_id      uuid not null references auth.users (id) on delete cascade,
  facet            text not null check (facet in ('topic', 'purpose', 'problem', 'outcome', 'capability')),
  node_id          text not null check (node_id ~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'),
  -- The AI label it would replace (kept as an id and a node: the label row may be replaced by a later run).
  replaces_label   bigint references intel.post_labels (id) on delete set null,
  replaces_node    text check (replaces_node is null or replaces_node ~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'),
  taxonomy_version text not null check (taxonomy_version ~ '^[a-z0-9][a-z0-9._-]{0,39}$'),
  -- The most protective tier when proposed: the node's and the post's labels'.
  sensitivity      text not null check (sensitivity in ('standard', 'elevated', 'high')),
  -- Always a statement about the content, never about a person.
  statement        text not null default 'content' check (statement = 'content'),
  note             text check (note is null or (char_length(note) between 1 and 200 and note !~ '[\u0001-\u001F\u007F-\u009F]')),
  status           text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at       timestamptz not null default pg_catalog.now(),
  decided_at       timestamptz,
  decided_by       text check (decided_by is null or (char_length(decided_by) between 1 and 100 and strpos(decided_by, '@') = 0)),
  decision_reason  text check (decision_reason is null or char_length(decision_reason) between 3 and 300),
  accepted_label   bigint,
  constraint label_proposals_decided check ((status = 'pending') = (decided_at is null))
);
create unique index label_proposals_one_pending on intel.label_proposals (post_id, facet) where status = 'pending';
create index label_proposals_by_proposer on intel.label_proposals (proposer_id, created_at);
create index label_proposals_pending on intel.label_proposals (created_at) where status = 'pending';
comment on table intel.label_proposals is 'Creator correction proposals (founder direction Dec 3 section 4): the author proposes a controlled taxonomy label for their own post, as a statement about the content. Never a classification until the founder accepts it; never read by Home, Discover, ads, rewards, insights or the worker. Deleted with the post (also when it is marked deleted or hidden) and the account.';

create table intel.label_proposal_events (
  id          bigint generated always as identity primary key,
  proposal_id bigint not null references intel.label_proposals (id) on delete cascade,
  occurred_at timestamptz not null default pg_catalog.now(),
  actor       text not null check (char_length(actor) between 1 and 100 and strpos(actor, '@') = 0),
  event       text not null check (event in ('proposed', 'withdrawn', 'accepted', 'rejected')),
  reason      text check (reason is null or char_length(reason) <= 300)
);
create index label_proposal_events_by_proposal on intel.label_proposal_events (proposal_id, id);
comment on table intel.label_proposal_events is 'The audit history of every proposal (proposed, withdrawn, accepted, rejected): never changed; removed only with its proposal (post or account deletion).';
create trigger label_proposal_events_no_update before update on intel.label_proposal_events
for each row execute function ops.history_append_only();

-- A proposal's identity never changes; only a pending one moves on, once.
create function intel.label_proposals_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.post_id, new.proposer_id, new.facet, new.node_id, new.replaces_node, new.taxonomy_version, new.sensitivity, new.statement, new.created_at)
     is distinct from (old.id, old.post_id, old.proposer_id, old.facet, old.node_id, old.replaces_node, old.taxonomy_version, old.sensitivity, old.statement, old.created_at)
     or (old.status <> 'pending' and (new.status, new.decided_at, new.decided_by, new.decision_reason, new.accepted_label)
                                     is distinct from (old.status, old.decided_at, old.decided_by, old.decision_reason, old.accepted_label)) then
    raise exception 'a label proposal changes only once, from pending';
  end if;
  return new;
end;
$$;
revoke all on function intel.label_proposals_guard() from public, anon, authenticated;
create trigger label_proposals_guard before update on intel.label_proposals for each row execute function intel.label_proposals_guard();

alter table intel.label_proposals enable row level security;
alter table intel.label_proposal_events enable row level security;
revoke all on intel.label_proposals, intel.label_proposal_events from public, anon, authenticated;

-- A post marked deleted or hidden loses its proposals at once (and their history with them).
create function intel.proposals_post_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from intel.label_proposals where post_id = new.id;
  return null;
end;
$$;
revoke all on function intel.proposals_post_deleted() from public, anon, authenticated;
create trigger label_proposals_post_deleted
after update of deleted_at on social.posts
for each row when (old.deleted_at is null and new.deleted_at is not null)
execute function intel.proposals_post_deleted();

-- A proposal as its author sees it (no founder reason, no founder id).
create function intel.proposal_for_author(p intel.label_proposals)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', p.id, 'post_id', p.post_id, 'facet', p.facet, 'node_id', p.node_id, 'replaces_node', p.replaces_node,
    'about', p.statement, 'sensitivity', p.sensitivity, 'note', p.note, 'status', p.status,
    'taxonomy_version', p.taxonomy_version, 'created_at', p.created_at, 'decided_at', p.decided_at,
    'history', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('event', e.event, 'at', e.occurred_at) order by e.id)
                         from intel.label_proposal_events e where e.proposal_id = p.id), '[]'::jsonb));
$$;

create function public.app_propose_post_label(p_post uuid, p_facet text, p_node text, p_replaces bigint default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  s intel.settings%rowtype;
  v_version bigint;
  v_release text;
  n record;
  r intel.post_labels%rowtype;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_tier text;
  v_per_day integer;
  v_id bigint;
  p intel.label_proposals%rowtype;
begin
  if not ops.feature_on('content_classification') or not ops.feature_on('label_proposals') then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  if not exists (select 1 from social.posts x where x.id = p_post and x.author_id = v_uid and x.deleted_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Perspectives describe a stance of the author, and commercial attributes are never the creator's to set.
  if p_facet is null or p_facet not in ('topic', 'purpose', 'problem', 'outcome', 'capability') then
    raise exception 'not_proposable' using errcode = 'P0001';
  end if;
  v_version := taxonomy.active_version();
  if v_version is null then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  select x.release into v_release from taxonomy.versions x where x.id = v_version;
  select d.kind, d.sensitivity, d.status, d.attributes into n from taxonomy.nodes d where d.version_id = v_version and d.id = p_node;
  if not found or n.status <> 'active' or n.kind <> p_facet then
    raise exception 'invalid_label' using errcode = 'P0001';
  end if;
  if coalesce(n.attributes ->> 'commercial', 'false') <> 'false' or n.attributes ? 'advertising' or n.attributes ? 'sponsored' then
    raise exception 'not_proposable' using errcode = 'P0001';
  end if;
  if p_replaces is not null then
    select x.* into r from intel.post_labels x
    where x.id = p_replaces and x.post_id = p_post and x.source = 'ai' and x.facet = p_facet
      and x.review_state in ('accepted', 'needs_review', 'confirmed');
    if not found or r.node_id = p_node then
      raise exception 'invalid_replacement' using errcode = 'P0001';
    end if;
  end if;
  if v_note is not null and (char_length(v_note) > 200 or v_note ~ '[\u0001-\u001F\u007F-\u009F]') then
    raise exception 'note_invalid' using errcode = 'P0001';
  end if;
  if exists (select 1 from intel.post_labels x where x.post_id = p_post and x.facet = p_facet and x.node_id = p_node
             and x.review_state in ('accepted', 'needs_review', 'confirmed')) then
    raise exception 'already_labelled' using errcode = 'P0001';
  end if;

  -- One member at a time, so the limits hold under concurrent requests.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('intel.label_proposals:' || v_uid::text, 0));
  select * into s from intel.settings where id;
  if exists (select 1 from intel.label_proposals x where x.post_id = p_post and x.facet = p_facet and x.status = 'pending') then
    raise exception 'proposal_pending' using errcode = 'P0001';
  end if;
  -- The same proposal, rejected recently, is not made again.
  if exists (select 1 from intel.label_proposals x where x.post_id = p_post and x.facet = p_facet and x.node_id = p_node and x.status = 'rejected'
             and x.decided_at > pg_catalog.now() - pg_catalog.make_interval(days => intel.limit_of(s.proposal_limits, 'rejected_cooldown_days', 30))) then
    raise exception 'recently_rejected' using errcode = 'P0001';
  end if;
  -- Throttled after repeated rejections.
  v_per_day := intel.limit_of(s.proposal_limits, 'per_day', 10);
  if (select count(*) from intel.label_proposals x where x.proposer_id = v_uid and x.status = 'rejected'
      and x.decided_at > pg_catalog.now() - pg_catalog.make_interval(days => intel.limit_of(s.proposal_limits, 'throttle_window_days', 30)))
     >= greatest(intel.limit_of(s.proposal_limits, 'throttle_after_rejections', 5), 1) then
    v_per_day := least(v_per_day, intel.limit_of(s.proposal_limits, 'throttled_per_day', 1));
  end if;
  if (select count(*) from intel.label_proposals x where x.proposer_id = v_uid and x.created_at > pg_catalog.now() - interval '1 hour')
       >= intel.limit_of(s.proposal_limits, 'per_hour', 5)
     or (select count(*) from intel.label_proposals x where x.proposer_id = v_uid and x.created_at > pg_catalog.now() - interval '1 day') >= v_per_day
     or (select count(*) from intel.label_proposals x where x.proposer_id = v_uid and x.post_id = p_post and x.created_at > pg_catalog.now() - interval '1 day')
       >= intel.limit_of(s.proposal_limits, 'per_post_day', 3)
     or (select count(*) from intel.label_proposals x where x.proposer_id = v_uid and x.status = 'pending')
       >= intel.limit_of(s.proposal_limits, 'pending_max', 20) then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  -- The most protective tier: the proposed node's, or any live label's on the post.
  v_tier := case greatest(case n.sensitivity when 'high' then 3 when 'elevated' then 2 else 1 end,
                          case intel.post_sensitivity(p_post) when 'high' then 3 when 'elevated' then 2 else 1 end)
              when 3 then 'high' when 2 then 'elevated' else 'standard' end;
  insert into intel.label_proposals (post_id, proposer_id, facet, node_id, replaces_label, replaces_node, taxonomy_version, sensitivity, note)
  values (p_post, v_uid, p_facet, p_node, r.id, r.node_id, v_release, v_tier, v_note)
  returning * into p;
  insert into intel.label_proposal_events (proposal_id, actor, event) values (p.id, 'creator:' || v_uid::text, 'proposed');
  return intel.proposal_for_author(p);
end;
$$;
comment on function public.app_propose_post_label(uuid, text, text, bigint, text) is 'The author proposes a controlled taxonomy label (topic, purpose, problem as a statement about the content, outcome or capability; never perspective or a commercial attribute) for their own live post, optionally replacing one of its AI labels, with an optional note (200 characters). Pending until the founder decides; changes nothing else. Rate limited and throttled after repeated rejections. Refused while content_classification or label_proposals is off.';

create function public.app_withdraw_label_proposal(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  p intel.label_proposals%rowtype;
begin
  -- Withdrawing only takes something away: it works whatever the switches say.
  update intel.label_proposals x set status = 'withdrawn', decided_at = pg_catalog.now(), decided_by = 'creator:' || v_uid::text, note = null
  where x.id = p_id and x.proposer_id = v_uid and x.status = 'pending'
  returning * into p;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into intel.label_proposal_events (proposal_id, actor, event) values (p.id, 'creator:' || v_uid::text, 'withdrawn');
  return intel.proposal_for_author(p);
end;
$$;
comment on function public.app_withdraw_label_proposal(bigint) is 'The author withdraws one of their pending proposals (its note is cleared). Always available.';

create function public.app_my_label_proposals(p_post uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('content_classification') or not ops.feature_on('label_proposals') then
    return '[]'::jsonb;
  end if;
  return coalesce((select pg_catalog.jsonb_agg(intel.proposal_for_author(x) order by x.created_at desc, x.id desc)
                   from intel.label_proposals x where x.proposer_id = v_uid and (p_post is null or x.post_id = p_post)), '[]'::jsonb);
end;
$$;
comment on function public.app_my_label_proposals(uuid) is 'The member''s own proposals (all, or one post''s) with their history: also their access copy of this data. Empty while content_classification or label_proposals is off.';

-- The founder's review list: pending proposals, oldest first, with the post's own words, its
-- current labels, staleness and the proposer's recent record (a gaming signal). Recorded.
create function public.app_founder_label_proposals(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_version bigint := taxonomy.active_version();
  v_release text := (select x.release from taxonomy.versions x where x.id = taxonomy.active_version());
  v jsonb;
begin
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', q.id, 'post_id', q.post_id, 'facet', q.facet, 'node_id', q.node_id, 'replaces_node', q.replaces_node,
           'about', q.statement, 'sensitivity', q.sensitivity, 'note', q.note, 'created_at', q.created_at,
           'taxonomy_version', q.taxonomy_version,
           'stale', q.taxonomy_version is distinct from v_release
                    or not exists (select 1 from taxonomy.nodes d where d.version_id = v_version and d.id = q.node_id and d.status = 'active'),
           'text', pg_catalog.left(coalesce(intel.classifier_input(q.post_id), ''), 600),
           'labels', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'facet', x.facet, 'node_id', x.node_id,
                                       'source', x.source, 'review_state', x.review_state) order by x.facet, x.node_id)
                               from intel.post_labels x where x.post_id = q.post_id and x.review_state in ('accepted', 'needs_review', 'confirmed')), '[]'::jsonb),
           'proposer_30_days', (select pg_catalog.jsonb_build_object(
                                  'proposed', count(*),
                                  'accepted', count(*) filter (where y.status = 'accepted'),
                                  'rejected', count(*) filter (where y.status = 'rejected'))
                                from intel.label_proposals y where y.proposer_id = q.proposer_id and y.created_at > pg_catalog.now() - interval '30 days'))
         order by q.created_at, q.id), '[]'::jsonb)
    into v
  from (select x.* from intel.label_proposals x join social.posts p on p.id = x.post_id and p.deleted_at is null
        where x.status = 'pending' order by x.created_at, x.id limit least(greatest(coalesce(p_limit, 20), 1), 50)) q;
  insert into intel.admin_events (actor, action, detail)
  values ('founder:' || v_uid::text, 'proposals_viewed', pg_catalog.jsonb_build_object('proposals', pg_catalog.jsonb_array_length(v)));
  return v;
end;
$$;
comment on function public.app_founder_label_proposals(integer) is 'Founder: pending creator label proposals, oldest first, with the post''s words, its labels, staleness and the proposer''s 30-day record (recorded view).';

create function public.app_founder_label_proposal_decide(p_id bigint, p_decision text, p_reason text, p_sensitive_ack boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_actor text := 'founder:' || v_uid::text;
  p intel.label_proposals%rowtype;
  r intel.post_labels%rowtype;
  v_version bigint := taxonomy.active_version();
  v_label bigint;
  v_hash text;
begin
  if p_decision is null or p_decision not in ('accept', 'reject') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if char_length(pg_catalog.btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  select x.* into p from intel.label_proposals x join social.posts s on s.id = x.post_id and s.deleted_at is null
  where x.id = p_id and x.status = 'pending' for update of x;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_decision = 'accept' then
    -- A proposal made against another taxonomy version, or for a node no longer active, can only be rejected.
    if p.taxonomy_version is distinct from (select x.release from taxonomy.versions x where x.id = v_version)
       or not exists (select 1 from taxonomy.nodes d where d.version_id = v_version and d.id = p.node_id and d.status = 'active' and d.kind = p.facet) then
      raise exception 'stale' using errcode = 'P0001';
    end if;
    -- The most protective rule: a high-sensitivity proposal needs an explicit acknowledgement.
    if (p.sensitivity = 'high' or intel.node_sensitivity(p.node_id) = 'high' or intel.post_sensitivity(p.post_id) = 'high')
       and p_sensitive_ack is distinct from true then
      raise exception 'sensitive_ack_required' using errcode = 'P0001';
    end if;
    v_hash := intel.content_hash(intel.classifier_input(p.post_id));
    if p.replaces_label is not null then
      select x.* into r from intel.post_labels x where x.id = p.replaces_label and x.review_state in ('accepted', 'needs_review', 'confirmed') for update;
      if found then
        update intel.post_labels set review_state = 'removed', reviewed_at = pg_catalog.now(), reviewed_by = v_actor where id = r.id;
        -- The model never writes the replaced label back.
        insert into intel.label_removals (post_id, facet, node_id, removed_by) values (r.post_id, r.facet, r.node_id, p.proposer_id)
        on conflict (post_id, facet, node_id) do nothing;
      end if;
    end if;
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, confidence, source, review_state,
                                   taxonomy_version, reviewed_at, reviewed_by)
    values (p.post_id, v_hash, p.facet, p.node_id, case when p.facet = 'purpose' then coalesce(r.role, 'primary') end, 'explicit', null,
            'creator', 'confirmed', p.taxonomy_version, pg_catalog.now(), v_actor)
    on conflict (post_id, content_hash, facet, node_id, source) do update
      set review_state = 'confirmed', reviewed_at = pg_catalog.now(), reviewed_by = v_actor
    returning id into v_label;
  end if;
  update intel.label_proposals set status = case p_decision when 'accept' then 'accepted' else 'rejected' end,
         decided_at = pg_catalog.now(), decided_by = v_actor, decision_reason = pg_catalog.btrim(p_reason), accepted_label = v_label
  where id = p.id;
  insert into intel.label_proposal_events (proposal_id, actor, event, reason)
  values (p.id, v_actor, case p_decision when 'accept' then 'accepted' else 'rejected' end, pg_catalog.btrim(p_reason));
  insert into intel.admin_events (actor, action, target, reason, detail)
  values (v_actor, case p_decision when 'accept' then 'proposal_accepted' else 'proposal_rejected' end, p.id, pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('facet', p.facet, 'node_id', p.node_id, 'replaces_node', p.replaces_node, 'sensitivity', p.sensitivity,
                                        'label', v_label, 'sensitive_ack', coalesce(p_sensitive_ack, false)));
  return pg_catalog.jsonb_build_object('id', p.id, 'status', case p_decision when 'accept' then 'accepted' else 'rejected' end, 'label', v_label);
end;
$$;
comment on function public.app_founder_label_proposal_decide(bigint, text, text, boolean) is 'Founder: accept or reject one pending proposal with a reason (3 to 300 characters). Accepting writes one confirmed label (source creator) and removes the replaced AI label (never written back); a stale proposal can only be rejected; a high-sensitivity one needs p_sensitive_ack. Recorded. Never touches Discover, points, rewards, eligibility or advertising.';

-- ---------------------------------------------------------------------------
-- 9. Grants.

do $$
declare
  f text;
begin
  foreach f in array array[
    'intel.limit_of(jsonb, text, integer)', 'intel.classifier_segments(uuid)', 'intel.derived_candidates(uuid)',
    'intel.node_sensitivity(text)', 'intel.post_sensitivity(uuid)', 'intel.proposal_for_author(intel.label_proposals)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.app_founder_set_classifier_rules(jsonb, jsonb, text)', 'public.app_founder_outcome_comparison(integer)',
    'public.app_propose_post_label(uuid, text, text, bigint, text)', 'public.app_withdraw_label_proposal(bigint)',
    'public.app_my_label_proposals(uuid)', 'public.app_founder_label_proposals(integer)',
    'public.app_founder_label_proposal_decide(bigint, text, text, boolean)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
