-- SP-MVP-EXT-001 stream B (WP3, CI-01 to CI-06): the content classification
-- queue, FOUNDATIONS ONLY (docs/sp-mvp-ext-001/05-AI-CONTENT-INTELLIGENCE.md,
-- on branch claude/sp-mvp-ext-001). BUILT INACTIVE: the founder has approved
-- preparatory work only. The provider, model, inputs, caps, thresholds,
-- calibration and any use of labels by Discover are NOT approved (D03).
--
-- Everything sits behind the `content_classification` switch, created OFF.
-- While it is off: the trigger queues nothing, the worker's claim returns
-- nothing, member functions return empty or refuse, and no outside call is
-- made. Nothing here writes social.posts (never posts.topic), and nothing
-- here is read by Home, Discover, ads or creator insights (check 062).
--
-- Independent of stream A (taxonomy, 20270104000000): no table of the
-- taxonomy schema is referenced at migration time. Taxonomy ids and the
-- version are stored as text. The active taxonomy is read at run time
-- through taxonomy.classifier_snapshot() WHEN THAT FUNCTION EXISTS (the
-- integration contract, see intel.taxonomy_snapshot below); until then the
-- version comes from intel.settings.taxonomy_version (founder set, null by
-- default, so nothing can be classified on a real environment before the
-- taxonomy exists) and the worker validates against a snapshot it is given.
--
--   1. ops.feature_switches gains `content_classification`, OFF (widened
--      from the current list, as 20261231900000 does).
--   2. A private `intel` schema: classification_jobs (the queue, the
--      ops.media_deletions design), post_labels, label_removals (creator
--      corrections, remove only), spend_ledger, settings (one row: caps,
--      thresholds, provider), worker_runs and admin_events (append-only).
--      No grants to anon or authenticated; row level security on; function
--      only. Every row tied to a post cascades when the post is deleted, and
--      a post marked deleted or hidden has its jobs, labels and removals
--      removed in the same transaction.
--   3. One deferred trigger on social.posts insert and update of body: it
--      queues a job only while the switch is on, and on an edit only when
--      the edit is material (intel.is_material_edit, the doc's section 7
--      rule). Any error is swallowed: classification never stops a publish.
--   4. Worker functions for the classify-posts Edge Function (service role
--      only): gate (switch and spend caps), claim (skip locked, lease,
--      backoff, dead letter), complete (lease check, stale check, id
--      re-check, labels, spend), release, run record, taxonomy.
--   5. Founder functions: status, review list, review decision, settings,
--      retry a dead job. Creator functions: the author's own labels and
--      remove one (recorded).

-- ---------------------------------------------------------------------------
-- 1. The switch, off.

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
  if not ('content_classification' = any (v_list)) then
    v_list := v_list || 'content_classification'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('content_classification', false);

-- ---------------------------------------------------------------------------
-- 2. The private schema and its tables.

create schema intel;
comment on schema intel is 'Content classification (SP-MVP-EXT-001 WP3, foundations, switched off). Private: function only access.';
revoke all on schema intel from public, anon, authenticated;

create table intel.settings (
  id                  boolean primary key default true check (id),
  -- Spend caps in USD. Null means not set: nothing is claimed until the founder sets both.
  daily_cap_usd       numeric check (daily_cap_usd is null or (daily_cap_usd >= 0 and daily_cap_usd <= 1000)),
  monthly_cap_usd     numeric check (monthly_cap_usd is null or (monthly_cap_usd >= 0 and monthly_cap_usd <= 10000)),
  -- Calibrated confidence thresholds (provisional values from the proposal, D03-d not decided).
  accept_threshold    numeric not null default 0.85 check (accept_threshold > 0 and accept_threshold <= 1),
  review_threshold    numeric not null default 0.70 check (review_threshold > 0 and review_threshold <= 1),
  -- Calibrated precision per "content type:facet:evidence" ("*" matches any). PLACEHOLDER values
  -- until the labelled evaluation set measures them (doc section 5).
  calibration         jsonb not null default '{"*:*:explicit": 0.9, "*:*:implied": 0.75, "*:*:weak": 0.5}'::jsonb
                      check (pg_catalog.jsonb_typeof(calibration) = 'object'),
  -- Shadow mode: labels are stored and reviewed, nothing reads them for ranking (D03-i).
  shadow_mode         boolean not null default true,
  -- Which adapter the worker uses. Only the deterministic stub works today; the Anthropic adapter
  -- refuses unless its function secret and an explicit enabling flag are both set (never in this repository).
  provider            text not null default 'stub' check (provider in ('stub', 'anthropic')),
  model               text not null default 'stub-keyword-v1' check (model ~ '^[a-z0-9][a-z0-9.-]{1,63}$'),
  prompt_version      text not null default 'p0' check (prompt_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  -- Used only while no taxonomy.classifier_snapshot() function exists.
  taxonomy_version    text check (taxonomy_version is null or taxonomy_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  -- Prices for the spend estimate, USD per million tokens.
  price_input_per_mtok_usd  numeric not null default 0 check (price_input_per_mtok_usd >= 0),
  price_output_per_mtok_usd numeric not null default 0 check (price_output_per_mtok_usd >= 0),
  max_attempts        integer not null default 5 check (max_attempts between 1 and 10),
  batch_size          integer not null default 10 check (batch_size between 1 and 50),
  lease_seconds       integer not null default 120 check (lease_seconds between 30 and 900),
  updated_at          timestamptz not null default pg_catalog.now(),
  updated_by          text not null default 'migration' check (char_length(updated_by) between 1 and 100 and strpos(updated_by, '@') = 0),
  constraint settings_thresholds check (review_threshold < accept_threshold),
  constraint settings_caps check (daily_cap_usd is null or monthly_cap_usd is null or daily_cap_usd <= monthly_cap_usd)
);
insert into intel.settings (id) values (true);
comment on table intel.settings is 'Classification settings (one row). Values are placeholders until the founder decides D03. Changed only through public.app_founder_set_classification_settings, always recorded.';

create table intel.classification_jobs (
  id               bigint generated always as identity primary key,
  post_id          uuid not null references social.posts (id) on delete cascade,
  -- sha256 of the classifier input (the post's own words) when the job was queued.
  content_hash     text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  taxonomy_version text not null check (taxonomy_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  reason           text not null check (reason in ('publish', 'material_edit', 'restore', 'manual')),
  status           text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'dead')),
  outcome          text check (outcome is null or outcome in ('accepted', 'needs_review', 'unclassified', 'superseded')),
  attempts         integer not null default 0 check (attempts >= 0),
  next_attempt_at  timestamptz not null default pg_catalog.now(),
  leased_until     timestamptz,
  lease_token      uuid,
  -- A short code only, never post text or a provider message.
  last_error       text check (last_error is null or last_error ~ '^[a-z0-9_]{1,40}$'),
  provider         text check (provider is null or provider in ('stub', 'anthropic')),
  model            text check (model is null or model ~ '^[a-z0-9][a-z0-9.-]{1,63}$'),
  reasons          text[] not null default '{}' check (pg_catalog.cardinality(reasons) <= 20),
  created_at       timestamptz not null default pg_catalog.now(),
  finished_at      timestamptz,
  unique (post_id, content_hash, taxonomy_version)
);
create index classification_jobs_claimable on intel.classification_jobs (next_attempt_at) where status in ('queued', 'failed', 'running');
create index classification_jobs_post on intel.classification_jobs (post_id);
comment on table intel.classification_jobs is 'The classification queue: one job per post, content and taxonomy version. Filled by the posts trigger while content_classification is on; claimed only by the classify-posts worker (skip locked, lease, backoff 1, 5, 25, 120, 720 minutes, dead after max_attempts). Done jobs are removed after 30 days.';

create table intel.post_labels (
  id               bigint generated always as identity primary key,
  post_id          uuid not null references social.posts (id) on delete cascade,
  content_hash     text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  facet            text not null check (facet in ('topic', 'purpose', 'problem', 'outcome', 'perspective')),
  node_id          text not null check (node_id ~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'),
  role             text check (role is null or role in ('primary', 'secondary')),
  evidence         text not null check (evidence in ('explicit', 'implied', 'weak')),
  confidence       numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),
  source           text not null check (source in ('ai', 'creator', 'founder')),
  review_state     text not null check (review_state in ('accepted', 'needs_review', 'confirmed', 'rejected', 'removed')),
  taxonomy_version text not null check (taxonomy_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  model            text check (model is null or model ~ '^[a-z0-9][a-z0-9.-]{1,63}$'),
  prompt_version   text check (prompt_version is null or prompt_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  job_id           bigint,
  created_at       timestamptz not null default pg_catalog.now(),
  reviewed_at      timestamptz,
  reviewed_by      text check (reviewed_by is null or (char_length(reviewed_by) between 1 and 100 and strpos(reviewed_by, '@') = 0)),
  unique (post_id, content_hash, facet, node_id, source)
);
create index post_labels_post on intel.post_labels (post_id);
create index post_labels_review on intel.post_labels (created_at) where review_state = 'needs_review';
comment on table intel.post_labels is 'Labels of a post (ids from the taxonomy, never free text), with provenance: source, evidence, calibrated confidence, taxonomy, model and prompt version, the content revision. Never written to posts.topic; never read by Home, Discover (shadow mode), ads or creator insights. Deleted with the post.';

create table intel.label_removals (
  id          bigint generated always as identity primary key,
  post_id     uuid not null references social.posts (id) on delete cascade,
  facet       text not null check (facet in ('topic', 'purpose', 'problem', 'outcome', 'perspective')),
  node_id     text not null check (node_id ~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'),
  removed_by  uuid not null references auth.users (id) on delete cascade,
  removed_at  timestamptz not null default pg_catalog.now(),
  unique (post_id, facet, node_id)
);
comment on table intel.label_removals is 'Creator corrections (remove only): an AI label the author removed from their own post. A later AI run never adds it back. Deleted with the post.';

create table intel.spend_ledger (
  id             bigint generated always as identity primary key,
  occurred_at    timestamptz not null default pg_catalog.now(),
  day            date not null default (pg_catalog.now() at time zone 'utc')::date,
  -- No foreign key: spend outlives jobs and posts. Ids and token counts only, never content.
  job_id         bigint,
  provider       text not null check (provider in ('stub', 'anthropic')),
  model          text not null check (model ~ '^[a-z0-9][a-z0-9.-]{1,63}$'),
  input_tokens   integer not null default 0 check (input_tokens >= 0),
  output_tokens  integer not null default 0 check (output_tokens >= 0),
  cost_micro_usd bigint not null default 0 check (cost_micro_usd >= 0)
);
create index spend_ledger_day on intel.spend_ledger (day);
comment on table intel.spend_ledger is 'Estimated spend of every provider call, for the daily and monthly caps. Append-only; no content.';
create trigger spend_ledger_no_update before update or delete on intel.spend_ledger
for each row execute function ops.history_append_only();
create trigger spend_ledger_no_truncate before truncate on intel.spend_ledger
for each statement execute function ops.history_append_only();

create table intel.worker_runs (
  id           bigint generated always as identity primary key,
  finished_at  timestamptz not null default pg_catalog.now(),
  state        text not null check (state ~ '^[a-z_]{1,40}$'),
  claimed      integer not null default 0,
  labelled     integer not null default 0,
  unclassified integer not null default 0,
  retried      integer not null default 0,
  dead         integer not null default 0,
  error        text check (error is null or error ~ '^[a-z0-9_]{1,40}$')
);
create index worker_runs_recent on intel.worker_runs (finished_at);
comment on table intel.worker_runs is 'Every pass of the classify-posts worker, for the founder status. Append-only.';
create trigger worker_runs_no_update before update or delete on intel.worker_runs
for each row execute function ops.history_append_only();

create table intel.admin_events (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default pg_catalog.now(),
  actor       text not null check (char_length(actor) between 1 and 100 and strpos(actor, '@') = 0),
  action      text not null check (action in ('settings_changed', 'review_viewed', 'label_confirmed', 'label_rejected', 'job_retried')),
  target      bigint,
  reason      text check (reason is null or char_length(reason) <= 300),
  detail      jsonb
);
comment on table intel.admin_events is 'Append-only record of the founder''s classification settings changes, review views and decisions, and retries.';
create trigger admin_events_no_update before update or delete on intel.admin_events
for each row execute function ops.history_append_only();
create trigger admin_events_no_truncate before truncate on intel.admin_events
for each statement execute function ops.history_append_only();

alter table intel.settings enable row level security;
alter table intel.classification_jobs enable row level security;
alter table intel.post_labels enable row level security;
alter table intel.label_removals enable row level security;
alter table intel.spend_ledger enable row level security;
alter table intel.worker_runs enable row level security;
alter table intel.admin_events enable row level security;
revoke all on all tables in schema intel from public, anon, authenticated;
revoke all on all sequences in schema intel from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Helpers: the taxonomy hook, the classifier input, the material edit rule.

-- The active taxonomy, when stream A's function exists. Contract (to be met
-- by taxonomy.classifier_snapshot(), returning jsonb):
--   {"version": "tx-0.1",
--    "facets": {"topic": [ids], "purpose": [ids], "problem": [ids], "outcome": [ids], "perspective": [ids]},
--    "sensitive": [ids], "allowed_with_topics": {"<problem or outcome id>": [topic ids]},
--    "keywords": {"<id>": [words]}}            (keywords optional, used only by the stub)
-- Null when it does not exist (dynamic, so this migration needs nothing of stream A).
create function intel.taxonomy_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if pg_catalog.to_regprocedure('taxonomy.classifier_snapshot()') is null then
    return null;
  end if;
  execute 'select taxonomy.classifier_snapshot()' into v;
  if v is null or pg_catalog.jsonb_typeof(v) <> 'object' or coalesce(v->>'version', '') !~ '^[a-z0-9][a-z0-9.-]{0,31}$' then
    return null;
  end if;
  return v;
end;
$$;

-- The version jobs are classified at: the active taxonomy's, else the founder's setting, else null.
create function intel.current_taxonomy_version()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(intel.taxonomy_snapshot()->>'version', (select s.taxonomy_version from intel.settings s where s.id));
$$;

-- What the classifier may see: the post's own words only (body, then the
-- photo or video description). Never the author, their profile, goals,
-- focus areas, messages or anyone's comments. Null for a missing or deleted post.
create function intel.classifier_input(p_post uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.array_to_string(array(
           select pg_catalog.btrim(pg_catalog.normalize(x, 'NFKC'))
           from unnest(array[s.body, m.description]) with ordinality as t(x, o)
           where x is not null and pg_catalog.btrim(pg_catalog.normalize(x, 'NFKC')) <> ''
           order by o), pg_catalog.chr(10))
  from social.posts s
  left join social.post_media m on m.post_id = s.id
  where s.id = p_post and s.deleted_at is null;
$$;

create function intel.content_hash(p_input text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_input, ''), 'UTF8')), 'hex');
$$;

-- The distinct words of a text: NFKC, lower case, emoji and symbols dropped,
-- split on spaces and punctuation (mirrors words() in classify-posts/validator.ts).
create function intel.words(p_text text)
returns text[]
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce(array(
    select distinct w
    from pg_catalog.regexp_split_to_table(
           pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.normalize(coalesce(p_text, ''), 'NFKC')),
                                     '[←-⯿️‍\U0001F000-\U0001FAFF]', ' ', 'g'),
           '[[:space:][:punct:]]+') w
    where w <> ''), '{}');
$$;

-- Material edit (doc section 7): the word sets differ by more than 20
-- percent (Jaccard similarity below 0.8), or words were added to a post that
-- had at most three. Whitespace, case, punctuation and emoji never count.
-- Mirrors isMaterialEdit in classify-posts/validator.ts (same test vectors).
create function intel.is_material_edit(p_before text, p_after text)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  a text[] := intel.words(p_before);
  b text[] := intel.words(p_after);
  na integer := pg_catalog.cardinality(a);
  nb integer := pg_catalog.cardinality(b);
  inter integer;
begin
  if na = 0 and nb = 0 then
    return false;
  end if;
  if na <= 3 and nb > na then
    return true;
  end if;
  inter := (select count(*) from unnest(a) x where x = any (b));
  return (na + nb - inter) > 0 and inter::numeric / (na + nb - inter) < 0.8;
end;
$$;

-- Queues a job for one post, only while the switch is on. A newer content
-- supersedes the post's older jobs that have not started.
create function intel.enqueue(p_post uuid, p_reason text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_input text;
  v_hash text;
  v_version text;
  v_id bigint;
begin
  if not ops.feature_on('content_classification') then
    return null;
  end if;
  v_input := intel.classifier_input(p_post);
  if v_input is null then
    return null;
  end if;
  v_hash := intel.content_hash(v_input);
  v_version := coalesce(intel.current_taxonomy_version(), 'none');
  update intel.classification_jobs j set status = 'done', outcome = 'superseded', finished_at = pg_catalog.now()
  where j.post_id = p_post and j.status in ('queued', 'failed') and j.content_hash <> v_hash;
  -- The same words as an earlier, superseded job (an edit undone): that job waits again.
  insert into intel.classification_jobs (post_id, content_hash, taxonomy_version, reason)
  values (p_post, v_hash, v_version, p_reason)
  on conflict (post_id, content_hash, taxonomy_version) do update
    set status = 'queued', outcome = null, reason = excluded.reason, attempts = 0, next_attempt_at = pg_catalog.now(),
        last_error = null, finished_at = null, lease_token = null, leased_until = null
    where intel.classification_jobs.status = 'done' and intel.classification_jobs.outcome = 'superseded'
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The triggers on social.posts. They never write social.posts.

-- Deferred to the end of the transaction, so a new photo or video post's
-- description (inserted after the post row by app_create_post) is included.
create function intel.posts_enqueue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_desc text;
begin
  begin
    if not ops.feature_on('content_classification') then
      return null;
    end if;
    if tg_op = 'INSERT' then
      perform intel.enqueue(new.id, 'publish');
    elsif new.body is distinct from old.body then
      select m.description into v_desc from social.post_media m where m.post_id = new.id;
      if intel.is_material_edit(concat_ws(' ', old.body, v_desc), concat_ws(' ', new.body, v_desc)) then
        perform intel.enqueue(new.id, 'material_edit');
      end if;
    end if;
  exception when others then
    -- Classification must never stop a post being published or edited.
    raise warning 'content classification: the post was not queued (%)', sqlstate;
  end;
  return null;
end;
$$;
create constraint trigger classification_enqueue
after insert or update of body on social.posts
deferrable initially deferred
for each row execute function intel.posts_enqueue();

-- A post marked deleted (members, moderators' hides, account closure) loses
-- its jobs, labels and removals at once. A restored post is queued again.
create function intel.posts_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from intel.classification_jobs where post_id = new.id;
    delete from intel.post_labels where post_id = new.id;
    delete from intel.label_removals where post_id = new.id;
  elsif new.deleted_at is null and old.deleted_at is not null then
    begin
      perform intel.enqueue(new.id, 'restore');
    exception when others then
      raise warning 'content classification: the restored post was not queued (%)', sqlstate;
    end;
  end if;
  return null;
end;
$$;
create trigger classification_deleted
after update of deleted_at on social.posts
for each row when (old.deleted_at is distinct from new.deleted_at)
execute function intel.posts_deleted();

-- ---------------------------------------------------------------------------
-- 5. The worker's gate: the switch and the spend caps, checked before every
--    claim and before every provider call.

create function intel.gate(p_estimate_micro_usd bigint default 0)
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

create function public.svc_classify_gate(p_estimate_micro_usd bigint default 0)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select intel.gate(p_estimate_micro_usd);
$$;

-- The active taxonomy snapshot for the worker (null until stream A's function exists).
create function public.svc_classify_taxonomy()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select intel.taxonomy_snapshot();
$$;

-- Claims up to p_limit jobs, newest first, with a lease. Refuses (no jobs)
-- unless the gate is open. Each job carries only what the classifier may
-- see: the input text and its content type, never an id of the author.
create function public.svc_classify_claim(p_limit integer default null)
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

-- Gives a claimed job back untouched (the worker stopped before calling the provider).
create function public.svc_classify_release(p_job bigint, p_lease uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update intel.classification_jobs j set status = 'queued', attempts = greatest(j.attempts - 1, 0), lease_token = null, leased_until = null
  where j.id = p_job and j.status = 'running' and j.lease_token = p_lease;
  return found;
end;
$$;

-- Records the result of one claimed job. Returns what happened:
--   lease_lost   the job is no longer leased to this run (nothing stored except spend)
--   stale        the post changed or the taxonomy moved on: queued again (or superseded)
--   stored       labels stored (accepted, needs_review) or the post marked unclassified
--   retry        will be tried again after the backoff
--   dead         no attempts left
create function public.svc_classify_complete(p_job bigint, p_lease uuid, p_result jsonb)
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

create function public.svc_classify_run_done(p_state text, p_claimed integer, p_labelled integer, p_unclassified integer,
                                              p_retried integer, p_dead integer, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(p_state, '') !~ '^[a-z_]{1,40}$' or (p_error is not null and p_error !~ '^[a-z0-9_]{1,40}$') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into intel.worker_runs (state, claimed, labelled, unclassified, retried, dead, error)
  values (p_state, greatest(coalesce(p_claimed, 0), 0), greatest(coalesce(p_labelled, 0), 0), greatest(coalesce(p_unclassified, 0), 0),
          greatest(coalesce(p_retried, 0), 0), greatest(coalesce(p_dead, 0), 0), p_error);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The founder: status, review list and decisions, settings, retry.

create function public.app_founder_classification_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  s intel.settings%rowtype;
  v_today date := (pg_catalog.now() at time zone 'utc')::date;
  v_gate jsonb := intel.gate(0);
begin
  select * into s from intel.settings where id;
  return pg_catalog.jsonb_build_object(
    'enabled', ops.feature_on('content_classification'),
    'state', v_gate->>'state',
    'provider', s.provider, 'model', s.model, 'prompt_version', s.prompt_version,
    'taxonomy_version', intel.current_taxonomy_version(),
    'taxonomy_source', case when intel.taxonomy_snapshot() is not null then 'taxonomy' when s.taxonomy_version is not null then 'settings' else 'none' end,
    'shadow_mode', s.shadow_mode,
    'accept_threshold', s.accept_threshold, 'review_threshold', s.review_threshold,
    'daily_cap_usd', s.daily_cap_usd, 'monthly_cap_usd', s.monthly_cap_usd,
    'spend_today_usd', coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l where l.day = v_today), 0) / 1000000.0,
    'spend_month_usd', coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l
                                 where l.day >= pg_catalog.date_trunc('month', v_today)::date), 0) / 1000000.0,
    'queued', (select count(*) from intel.classification_jobs j where j.status = 'queued'),
    'running', (select count(*) from intel.classification_jobs j where j.status = 'running'),
    'failing', (select count(*) from intel.classification_jobs j where j.status = 'failed'),
    'dead', (select count(*) from intel.classification_jobs j where j.status = 'dead'),
    'oldest_waiting_at', (select min(j.created_at) from intel.classification_jobs j where j.status in ('queued', 'failed')),
    'done_7_days', coalesce((select pg_catalog.jsonb_object_agg(x.outcome, x.n) from (
                     select j.outcome, count(*) as n from intel.classification_jobs j
                     where j.status = 'done' and j.finished_at > pg_catalog.now() - interval '7 days' group by j.outcome) x), '{}'::jsonb),
    'errors_7_days', coalesce((select pg_catalog.jsonb_object_agg(x.last_error, x.n) from (
                     select j.last_error, count(*) as n from intel.classification_jobs j
                     where j.last_error is not null and j.created_at > pg_catalog.now() - interval '7 days' group by j.last_error) x), '{}'::jsonb),
    'needs_review', (select count(distinct x.post_id) from intel.post_labels x where x.review_state = 'needs_review'),
    'creator_removals_30_days', (select count(*) from intel.label_removals r where r.removed_at > pg_catalog.now() - interval '30 days'),
    'last_run', (select pg_catalog.jsonb_build_object('at', r.finished_at, 'state', r.state, 'claimed', r.claimed, 'labelled', r.labelled,
                         'unclassified', r.unclassified, 'retried', r.retried, 'dead', r.dead, 'error', r.error)
                 from intel.worker_runs r order by r.finished_at desc, r.id desc limit 1));
end;
$$;

-- Posts with labels waiting for review, oldest first, with the post's own
-- words (what a moderator may already see). Every view is recorded.
create function public.app_founder_classification_review(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v jsonb;
begin
  with posts as (
    select x.post_id, min(x.created_at) as since
    from intel.post_labels x join social.posts p on p.id = x.post_id and p.deleted_at is null
    where x.review_state = 'needs_review'
    group by x.post_id
    order by min(x.created_at), x.post_id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'post_id', q.post_id, 'since', q.since,
           'text', pg_catalog.left(coalesce(intel.classifier_input(q.post_id), ''), 600),
           'reasons', coalesce((select j.reasons from intel.classification_jobs j where j.post_id = q.post_id and j.status = 'done'
                                order by j.finished_at desc, j.id desc limit 1), '{}'),
           'labels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'facet', x.facet, 'node_id', x.node_id,
                              'role', x.role, 'evidence', x.evidence, 'confidence', x.confidence) order by x.facet, x.node_id)
                      from intel.post_labels x where x.post_id = q.post_id and x.review_state = 'needs_review'))
         order by q.since, q.post_id), '[]'::jsonb)
    into v
  from posts q;
  insert into intel.admin_events (actor, action, detail)
  values ('founder:' || v_uid::text, 'review_viewed', pg_catalog.jsonb_build_object('posts', pg_catalog.jsonb_array_length(v)));
  return v;
end;
$$;

create function public.app_founder_classification_decide(p_label bigint, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if p_decision is null or p_decision not in ('confirm', 'reject') or char_length(coalesce(p_reason, '')) > 300 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update intel.post_labels x set review_state = case p_decision when 'confirm' then 'confirmed' else 'rejected' end,
         reviewed_at = pg_catalog.now(), reviewed_by = 'founder:' || v_uid::text
  where x.id = p_label and x.review_state in ('needs_review', 'accepted');
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into intel.admin_events (actor, action, target, reason)
  values ('founder:' || v_uid::text, case p_decision when 'confirm' then 'label_confirmed' else 'label_rejected' end, p_label, nullif(pg_catalog.btrim(p_reason), ''));
end;
$$;

create function public.app_founder_classification_retry(p_job bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if char_length(pg_catalog.btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  update intel.classification_jobs j set status = 'queued', attempts = 0, next_attempt_at = pg_catalog.now(), last_error = null,
         finished_at = null, lease_token = null, leased_until = null
  where j.id = p_job and j.status = 'dead';
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into intel.admin_events (actor, action, target, reason) values ('founder:' || v_uid::text, 'job_retried', p_job, pg_catalog.btrim(p_reason));
end;
$$;

-- Every argument is required (null keeps nothing: the founder sends the whole set), with a reason.
create function public.app_founder_set_classification_settings(
  p_daily_cap_usd numeric, p_monthly_cap_usd numeric, p_accept_threshold numeric, p_review_threshold numeric,
  p_shadow_mode boolean, p_provider text, p_model text, p_prompt_version text, p_taxonomy_version text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_before jsonb;
begin
  if char_length(pg_catalog.btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_accept_threshold is null or p_review_threshold is null or p_shadow_mode is null or p_provider is null or p_model is null or p_prompt_version is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select pg_catalog.to_jsonb(s) - 'id' into v_before from intel.settings s where s.id;
  begin
    update intel.settings set daily_cap_usd = p_daily_cap_usd, monthly_cap_usd = p_monthly_cap_usd,
           accept_threshold = p_accept_threshold, review_threshold = p_review_threshold, shadow_mode = p_shadow_mode,
           provider = p_provider, model = p_model, prompt_version = p_prompt_version, taxonomy_version = nullif(p_taxonomy_version, ''),
           updated_at = pg_catalog.now(), updated_by = 'founder:' || v_uid::text
    where id;
  exception when check_violation then
    raise exception 'invalid_request' using errcode = 'P0001';
  end;
  insert into intel.admin_events (actor, action, reason, detail)
  values ('founder:' || v_uid::text, 'settings_changed', pg_catalog.btrim(p_reason),
          pg_catalog.jsonb_build_object('before', v_before, 'after', (select pg_catalog.to_jsonb(s) - 'id' from intel.settings s where s.id)));
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. The author: their own post's suggestions, and removing one (remove only).

create function public.app_my_post_labels(p_post uuid)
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

create function public.app_remove_post_label(p_label bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  x intel.post_labels%rowtype;
begin
  if not ops.feature_on('content_classification') then
    raise exception 'unavailable' using errcode = 'P0001';
  end if;
  select l.* into x from intel.post_labels l join social.posts p on p.id = l.post_id
  where l.id = p_label and p.author_id = v_uid and p.deleted_at is null and l.source = 'ai'
    and l.review_state in ('accepted', 'needs_review', 'confirmed')
  for update of l;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update intel.post_labels set review_state = 'removed', reviewed_at = pg_catalog.now(), reviewed_by = 'creator:' || v_uid::text
  where id = x.id;
  insert into intel.label_removals (post_id, facet, node_id, removed_by) values (x.post_id, x.facet, x.node_id, v_uid)
  on conflict (post_id, facet, node_id) do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Comments and grants.

comment on function intel.taxonomy_snapshot() is 'The active taxonomy from taxonomy.classifier_snapshot() when stream A has provided it; null otherwise. Server only.';
comment on function intel.classifier_input(uuid) is 'The only text the classifier may see: the post body and its photo or video description. Never member identity, focus areas, messages or comments. Server only.';
comment on function intel.is_material_edit(text, text) is 'Whether an edit could change labels (doc 05 section 7): Jaccard word similarity below 0.8, or words added to a post of at most three. Server only.';
comment on function public.svc_classify_gate(bigint) is 'Worker (service role): whether a provider call of this estimated cost may be made now (switch, caps, taxonomy).';
comment on function public.svc_classify_taxonomy() is 'Worker (service role): the active taxonomy snapshot, or null.';
comment on function public.svc_classify_claim(integer) is 'Worker (service role): leases up to a batch of jobs (skip locked), only while the switch is on and the caps allow.';
comment on function public.svc_classify_release(bigint, uuid) is 'Worker (service role): gives back a claimed job that was not sent to the provider.';
comment on function public.svc_classify_complete(bigint, uuid, jsonb) is 'Worker (service role): records one job''s result (lease, staleness and ids checked again; spend recorded).';
comment on function public.svc_classify_run_done(text, integer, integer, integer, integer, integer, text) is 'Worker (service role): records one pass.';
comment on function public.app_founder_classification_status() is 'Founder: classification queue, failures, spend against the caps, review count, last run.';
comment on function public.app_founder_classification_review(integer) is 'Founder: posts with labels waiting for review (recorded view).';
comment on function public.app_founder_classification_decide(bigint, text, text) is 'Founder: confirm or reject one label (recorded).';
comment on function public.app_founder_classification_retry(bigint, text) is 'Founder: queue a dead job again (recorded).';
comment on function public.app_founder_set_classification_settings(numeric, numeric, numeric, numeric, boolean, text, text, text, text, text) is 'Founder: caps, thresholds, shadow mode, provider, model, prompt and fallback taxonomy version, with a recorded reason.';
comment on function public.app_my_post_labels(uuid) is 'The author''s own post''s suggested labels (empty while content_classification is off). Never shown to anyone else.';
comment on function public.app_remove_post_label(bigint) is 'The author removes an AI label from their own post (remove only, recorded; never added back).';

do $$
declare
  f text;
begin
  foreach f in array array[
    'intel.taxonomy_snapshot()', 'intel.current_taxonomy_version()', 'intel.classifier_input(uuid)', 'intel.content_hash(text)',
    'intel.words(text)', 'intel.is_material_edit(text, text)', 'intel.enqueue(uuid, text)', 'intel.posts_enqueue()',
    'intel.posts_deleted()', 'intel.gate(bigint)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.app_founder_classification_status()', 'public.app_founder_classification_review(integer)',
    'public.app_founder_classification_decide(bigint, text, text)', 'public.app_founder_classification_retry(bigint, text)',
    'public.app_founder_set_classification_settings(numeric, numeric, numeric, numeric, boolean, text, text, text, text, text)',
    'public.app_my_post_labels(uuid)', 'public.app_remove_post_label(bigint)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.svc_classify_gate(bigint)', 'public.svc_classify_taxonomy()', 'public.svc_classify_claim(integer)',
    'public.svc_classify_release(bigint, uuid)', 'public.svc_classify_complete(bigint, uuid, jsonb)',
    'public.svc_classify_run_done(text, integer, integer, integer, integer, integer, text)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
    execute pg_catalog.format('grant execute on function %s to service_role', f);
  end loop;
end $$;
