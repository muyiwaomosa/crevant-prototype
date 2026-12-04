-- STAGING ONLY. SP-MVP-EXT-001 staging configuration, one transaction.
-- Platform neutral: no shell backtick, so it runs the same from Windows
-- PowerShell, macOS or Linux (docs/STAGING-CONFIG-WINDOWS.md).
--
--   1. From the repository root, at the staging tip, write the payload file
--      next to this script (it prints the file's sha256 and the payload's md5):
--        node scripts/taxonomy/write-payload-sql.mjs
--   2. Run this script:
--        psql "$STAGING_DB_URL" -X -f scripts/db/staging-config.sql
--
-- Loads and activates taxonomy tx-0.2 as the founder, sets token caps for the
-- free stand-in classifier, and proves all twelve switches are off.
-- Turns no switch on. Spends nothing. Refuses anywhere but staging, and
-- refuses, changing nothing, if the payload file is missing or does not match
-- its own md5, length and release (scripts/db/staging-config-test.sh).
\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

-- Guards: not member Production, the staging schema, exactly one founder, nothing active yet.
do $$
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused, nothing changed: this is the member Production database (env_identity.marker); staging only';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270115000000') then
    raise exception 'refused: 20270115000000 is not recorded here; this is not the released staging database';
  end if;
  if (select count(*) from ops.member_access where cohort = 'founder') <> 1 then
    raise exception 'refused: expected exactly one founder account here';
  end if;
  if exists (select 1 from taxonomy.versions where release = 'tx-0.2') then
    raise exception 'refused, nothing changed: tx-0.2 is already loaded here (see taxonomy.versions)';
  end if;
  if exists (select 1 from ops.feature_switches where enabled and feature in (
      'focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences',
      'observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider',
      'clique_loyalty','goal_discover','taxonomy_delegated_review')) then
    raise exception 'refused, nothing changed: an SP-MVP-EXT switch is already on';
  end if;
end
$$;

-- Act as the founder for this transaction only (the functions record the actor).
select user_id as founder from ops.member_access where cohort = 'founder' \gset
select set_config('request.jwt.claims', json_build_object('sub', :'founder', 'role', 'authenticated')::text, true) is not null as acting_as_founder;

-- 1. Taxonomy tx-0.2: load as a draft, then activate (values unapproved).
-- v3: the payload comes from staging-config-payload.sql, written next to this
-- script by node scripts/taxonomy/write-payload-sql.mjs (no shell backtick,
-- which runs cmd.exe on Windows; no pipe, which once cut the payload at 64 KiB).
-- It sets payload_release, payload_md5 and payload_bytes and fills the
-- temporary table staging_config_payload, dropped when this transaction ends.
-- If the file is missing, psql stops here and nothing is changed.
\ir staging-config-payload.sql
select set_config('staging_config.payload_release', :'payload_release', true) is not null as payload_release_set,
       set_config('staging_config.payload_md5', :'payload_md5', true) is not null as payload_md5_set,
       set_config('staging_config.payload_bytes', :'payload_bytes', true) is not null as payload_bytes_set;
select octet_length(payload) as payload_bytes, md5(payload) as payload_md5 from staging_config_payload;
do $$
declare
  n integer;
  p text;
begin
  select count(*), max(payload) into n, p from staging_config_payload;
  if n <> 1 then
    raise exception 'refused, nothing changed: expected one payload, found %', n;
  end if;
  if md5(p) <> current_setting('staging_config.payload_md5')
     or octet_length(p) <> current_setting('staging_config.payload_bytes')::bigint then
    raise exception 'refused, nothing changed: the payload (% bytes, md5 %) is not the one its file names (% bytes, md5 %); write it again',
      octet_length(p), md5(p), current_setting('staging_config.payload_bytes'), current_setting('staging_config.payload_md5');
  end if;
  if p::jsonb ->> 'release' is distinct from 'tx-0.2' or current_setting('staging_config.payload_release') <> 'tx-0.2' then
    raise exception 'refused, nothing changed: the payload is release %, not tx-0.2', p::jsonb ->> 'release';
  end if;
end
$$;
select public.app_founder_taxonomy_load((select payload::jsonb from staging_config_payload), 'staging acceptance: tx-0.2 draft') as tx_version \gset
select public.app_founder_taxonomy_activate(:tx_version, 'staging acceptance: tx-0.2 for evaluation, values unapproved');

-- 2. Stand-in classifier: token caps of one cent, provider stub, shadow mode.
--    Unset caps refuse even the free stand-in, and a zero cap counts as reached.
select public.app_founder_set_classification_settings(
  0.01, 0.01, s.accept_threshold, s.review_threshold, true, 'stub', 'stub-keyword-v1', s.prompt_version, '',
  'staging acceptance: token caps for the free stand-in only; paid provider stays off')
from intel.settings s where s.id;

-- Proof, inside the same transaction.
do $$
declare s intel.settings%rowtype;
begin
  select * into s from intel.settings where id;
  if s.provider <> 'stub' or not s.shadow_mode or s.daily_cap_usd <> 0.01 or s.monthly_cap_usd <> 0.01
     or s.price_input_per_mtok_usd <> 0 or s.price_output_per_mtok_usd <> 0 then
    raise exception 'refused: classification settings are not the stand-in configuration';
  end if;
  if (select count(*) from ops.feature_switches where not enabled and feature in (
      'focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences',
      'observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider',
      'clique_loyalty','goal_discover','taxonomy_delegated_review')) <> 12 then
    raise exception 'refused: the twelve switches are not all present and off';
  end if;
end
$$;

commit;

\echo '--- result ---'
select id, release, status, activated_at is not null as active from taxonomy.versions order by id;
select provider, model, shadow_mode, daily_cap_usd, monthly_cap_usd, price_input_per_mtok_usd, price_output_per_mtok_usd from intel.settings;
select feature, enabled from ops.feature_switches where feature in (
  'focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences',
  'observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider',
  'clique_loyalty','goal_discover','taxonomy_delegated_review') order by 1;
select jobname, schedule, active from cron.job where jobname in ('classify-posts', 'loyalty-hold-expiry') order by 1;
