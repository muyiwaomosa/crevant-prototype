-- Staging only: undoes 20270109000000 (SP-MVP-EXT-001 B2: creator correction
-- proposals, direct outcomes and capabilities, the real provider gate, typed
-- segments, the classifier rules). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-classification-corrections-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-classification-corrections.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CLASSIFICATION CORRECTIONS' -f ...
--
-- Restores the five functions it replaced to their earlier definitions
-- (intel.gate, svc_classify_claim, svc_classify_complete and app_my_post_labels
-- from 20270105000000; taxonomy.classifier_snapshot from 20270106500000), drops
-- the proposal tables and every function, trigger and settings column it
-- added, removes 'capability' from the label facets, its five record actions
-- and its three switches, and the migration record. Every earlier label, job,
-- switch and taxonomy version is kept.
--
-- Refuses, changing nothing, if the record or its objects are missing, a later
-- migration is recorded, a proposal, a capability label or removal, or one of
-- its record actions exists (the records are append-only), one of its
-- switches was changed, the rules were changed from their defaults, or another
-- function uses one of its objects.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CLASSIFICATION CORRECTIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CLASSIFICATION CORRECTIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270109000000')
     or to_regclass('intel.label_proposals') is null or to_regclass('intel.label_proposal_events') is null
     or to_regprocedure('intel.derived_candidates(uuid)') is null
     or to_regprocedure('public.app_propose_post_label(uuid, text, text, bigint, text)') is null
     or to_regprocedure('public.app_founder_set_classifier_rules(jsonb, jsonb, text)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'intel' and table_name = 'settings' and column_name = 'input_slots') then
    raise exception 'refused: expected objects are missing (20270109000000 classification corrections), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270109000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from intel.label_proposals) or exists (select 1 from intel.label_proposal_events) then
    raise exception 'refused, nothing changed: creator proposals are recorded';
  end if;
  if exists (select 1 from intel.post_labels where facet = 'capability') or exists (select 1 from intel.label_removals where facet = 'capability') then
    raise exception 'refused, nothing changed: capability labels are recorded';
  end if;
  if exists (select 1 from intel.admin_events where action in ('proposals_viewed', 'proposal_accepted', 'proposal_rejected', 'comparison_viewed', 'rules_changed')) then
    raise exception 'refused, nothing changed: founder records of 20270109000000 exist (the record is kept)';
  end if;
  if exists (select 1 from ops.feature_switches where feature in ('label_proposals', 'classification_outcomes', 'classification_real_provider')
             and (enabled or updated_by <> 'migration'))
     or exists (select 1 from ops.feature_switch_events where feature in ('label_proposals', 'classification_outcomes', 'classification_real_provider')) then
    raise exception 'refused, nothing changed: a switch of 20270109000000 was changed';
  end if;
  if (select eligibility from intel.settings where id)
       <> '{"version": "elig-0.1-unapproved", "min_content_words": 2, "min_content_letters": 6, "count_hashtag_words": false, "extra_ignored_words": []}'::jsonb
     or (select proposal_limits from intel.settings where id)
       <> '{"version": "prop-0.1-unapproved", "per_hour": 5, "per_day": 10, "per_post_day": 3, "pending_max": 20, "rejected_cooldown_days": 30, "throttle_after_rejections": 5, "throttle_window_days": 30, "throttled_per_day": 1}'::jsonb then
    raise exception 'refused, nothing changed: the classifier rules were changed';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where (n.nspname || '.' || p.proname) <> all (array[
                 'public.app_propose_post_label', 'public.app_withdraw_label_proposal', 'public.app_my_label_proposals',
                 'public.app_founder_label_proposals', 'public.app_founder_label_proposal_decide', 'public.app_founder_outcome_comparison',
                 'public.app_founder_set_classifier_rules', 'public.app_my_post_labels', 'public.svc_classify_claim', 'intel.derived_candidates',
                 'intel.node_sensitivity', 'intel.post_sensitivity', 'intel.classifier_segments', 'intel.limit_of', 'intel.proposal_for_author',
                 'intel.proposals_post_deleted', 'intel.label_proposals_guard'])
               and p.prosrc ~ '(label_proposal|derived_candidates|node_sensitivity|post_sensitivity|classifier_segments|intel\.limit_of|app_founder_set_classifier_rules|app_founder_outcome_comparison|app_propose_post_label|app_withdraw_label_proposal|app_my_label_proposals)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270109000000';
  end if;
end $$;

lock table intel.settings, intel.post_labels, intel.label_removals, intel.admin_events, ops.feature_switches in share row exclusive mode;

-- The functions it replaced, as they were.
-- intel.gate, as 20270105000000 defined it.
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
      'max_attempts', s.max_attempts, 'batch_size', s.batch_size));
end;
$$;

-- svc_classify_claim, as 20270105000000 defined it (no segments).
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
           'content_hash', intel.content_hash(coalesce(intel.classifier_input(l.post_id), '')))
         order by l.id desc), '[]'::jsonb)
    into v_jobs
  from leased l join social.posts p on p.id = l.post_id;
  return pg_catalog.jsonb_build_object('state', 'ok', 'settings', v_gate->'settings', 'jobs', v_jobs);
end;
$$;
comment on function public.svc_classify_claim(integer) is 'Worker (service role): leases up to a batch of jobs (skip locked), only while the switch is on and the caps allow.';

-- svc_classify_complete, as 20270105000000 defined it (no capability facet).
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
         or coalesce(l->>'facet', '') not in ('topic', 'purpose', 'problem', 'outcome', 'perspective')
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
comment on function public.svc_classify_complete(bigint, uuid, jsonb) is 'Worker (service role): records one job''s result (lease, staleness and ids checked again; spend recorded).';

-- app_my_post_labels, as 20270105000000 defined it.
create or replace function public.app_my_post_labels(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('content_classification') then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'facet', x.facet, 'node_id', x.node_id, 'role', x.role,
             'source', x.source, 'review_state', x.review_state, 'taxonomy_version', x.taxonomy_version) order by x.facet, x.node_id)
    from intel.post_labels x
    join social.posts p on p.id = x.post_id
    where x.post_id = p_post and p.author_id = v_uid and p.deleted_at is null
      and x.review_state in ('accepted', 'needs_review', 'confirmed')), '[]'::jsonb);
end;
$$;
comment on function public.app_my_post_labels(uuid) is 'The author''s own post''s suggested labels (empty while content_classification is off). Never shown to anyone else.';

-- taxonomy.classifier_snapshot, as 20270106500000 defined it (no outcomes or capabilities).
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

-- Its own objects.
drop trigger label_proposals_post_deleted on social.posts;
drop function public.app_founder_label_proposal_decide(bigint, text, text, boolean);
drop function public.app_founder_label_proposals(integer);
drop function public.app_my_label_proposals(uuid);
drop function public.app_withdraw_label_proposal(bigint);
drop function public.app_propose_post_label(uuid, text, text, bigint, text);
drop function intel.proposal_for_author(intel.label_proposals);
drop table intel.label_proposal_events;
drop table intel.label_proposals;
drop function intel.label_proposals_guard();
drop function intel.proposals_post_deleted();
drop function public.app_founder_outcome_comparison(integer);
drop function intel.derived_candidates(uuid);
drop function intel.post_sensitivity(uuid);
drop function intel.node_sensitivity(text);
drop function intel.classifier_segments(uuid);
drop function public.app_founder_set_classifier_rules(jsonb, jsonb, text);
drop function intel.limit_of(jsonb, text, integer);
alter table intel.settings drop column eligibility, drop column input_slots, drop column proposal_limits;

alter table intel.post_labels drop constraint post_labels_facet_check;
alter table intel.post_labels add constraint post_labels_facet_check
  check (facet in ('topic', 'purpose', 'problem', 'outcome', 'perspective'));
alter table intel.label_removals drop constraint label_removals_facet_check;
alter table intel.label_removals add constraint label_removals_facet_check
  check (facet in ('topic', 'purpose', 'problem', 'outcome', 'perspective'));
comment on column intel.post_labels.facet is null;

do $$
declare
  v_list text[];
  a text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'intel.admin_events'::regclass and c.conname = 'admin_events_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not ('rules_changed' = any (v_list)) then
    raise exception 'the classification record actions could not be read';
  end if;
  foreach a in array array['proposals_viewed', 'proposal_accepted', 'proposal_rejected', 'comparison_viewed', 'rules_changed'] loop
    v_list := pg_catalog.array_remove(v_list, a);
  end loop;
  alter table intel.admin_events drop constraint admin_events_action_check;
  execute pg_catalog.format('alter table intel.admin_events add constraint admin_events_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from ops.feature_switches where feature in ('label_proposals', 'classification_outcomes', 'classification_real_provider');
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('content_classification' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  v_list := pg_catalog.array_remove(pg_catalog.array_remove(pg_catalog.array_remove(v_list, 'label_proposals'), 'classification_outcomes'), 'classification_real_provider');
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270109000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the creator proposals, direct capabilities, real provider gate, segments and classifier rules are removed and the five functions restored; every earlier label, job, switch and taxonomy version was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
