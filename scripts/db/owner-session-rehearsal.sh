#!/usr/bin/env bash
# TEST ONLY. Rehearses the SP-ACT-001 owner session (docs/sp-act-001/OWNER-SESSION.md)
# end to end on a THROWAWAY local database it creates and drops itself. Never a
# hosted Supabase project.
#
#   ADMIN_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/db/owner-session-rehearsal.sh
#
# 1. A stand-in for member Production just before the session: the Supabase
#    test stubs, the member migration set only (scripts/db/members-subset.sh
#    unheld, so the held official account refinements are absent, as there),
#    the founder granted between 20261122000000 and the launch gate as the
#    activation does (gate closed, founder named), tx-0.2 loaded and active,
#    the Dec 5 policy requirements accepted by the founder, D2 capacity with
#    registration paused, loyalty-eb2-a and clique_loyalty on (the handover
#    recorded), ads off. pg_cron is not available on plain PostgreSQL: a small
#    stand-in cron schema (cron.job, cron.schedule, cron.unschedule, same
#    signatures and replace-by-name behaviour) takes its place.
# 2. Every SQL file of docs/sp-act-001/owner-session in order, with <mailbox>
#    and <domain> filled in and the Control Center switch done as the founder.
#    The 23 auth accounts come from step 4a itself (auth.users gets stand-ins
#    for the hosted Auth columns and an auth.identities table). Each step's
#    result is checked, plus the refusals that protect the founder.
set -uo pipefail
cd "$(dirname "$0")/../.."
: "${ADMIN_DATABASE_URL:?Set ADMIN_DATABASE_URL to a local PostgreSQL server}"
case "$ADMIN_DATABASE_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this rehearsal runs only on a local PostgreSQL server." >&2; exit 1 ;;
esac
DIR=docs/sp-act-001/owner-session
DB="ownersession_$$_$RANDOM"
URL=$(sed -E "s#/[^/?]+(\?|$)#/$DB\1#" <<<"$ADMIN_DATABASE_URL")
FOUNDER=00000000-0000-4000-8000-0000000f0001
MAILBOX=ops
DOMAIN=example.test
pass=0; failed=0
ok()  { echo "PASS  $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  $1"; failed=$((failed + 1)); }
tmp=$(mktemp -d)
cleanup() { rm -rf "$tmp"; psql "$ADMIN_DATABASE_URL" -X -q -c "drop database if exists $DB" >/dev/null 2>&1; }
trap cleanup EXIT
P=(psql "$URL" -X -q -v ON_ERROR_STOP=1)
q() { psql "$URL" -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
# run <file>: the file as the SQL Editor would get it (mailbox and domain filled in); output in $out, exit code in $code.
run() { out=$(sed -e "s/'<mailbox>'/'$MAILBOX'/" -e "s/'<domain>'/'$DOMAIN'/" "$1" | psql "$URL" -X -q -v ON_ERROR_STOP=1 2>&1); code=$?; }
as_founder() { # as_founder <sql>: inside a transaction, signed in as the founder (the app, not the SQL Editor)
  psql "$URL" -X -q -At -v ON_ERROR_STOP=1 -c "begin; select set_config('request.jwt.claims', '{\"sub\":\"$FOUNDER\",\"role\":\"authenticated\"}', true); set local role authenticated; $1; commit;" 2>&1
}

# ---------------------------------------------------------------------------
# 1. The stand-in for member Production.
psql "$ADMIN_DATABASE_URL" -X -q -c "create database $DB" >/dev/null || { echo "could not create $DB" >&2; exit 1; }
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null &&
  "${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null &&
  "${P[@]}" -f supabase/tests-local/before/20261125000000.sql >/dev/null || { echo "bootstrap failed" >&2; exit 1; }
# Supabase Auth has banned_until (the provisioning functions set it); the test stub does not.
q "alter table auth.users add column banned_until timestamptz" >/dev/null
# Step 4a writes the hosted Auth columns where present and an auth.identities row: hosted-like stand-ins.
"${P[@]}" >/dev/null <<'SQL' || { echo "could not add the Auth stand-in columns" >&2; exit 1; }
alter table auth.users
  add column instance_id uuid, add column aud varchar(255), add column role varchar(255),
  add column encrypted_password varchar(255), add column raw_app_meta_data jsonb, add column updated_at timestamptz,
  add column confirmation_token varchar(255), add column recovery_token varchar(255),
  add column email_change_token_new varchar(255), add column email_change_token_current varchar(255) default '',
  add column email_change varchar(255), add column phone_change text default '', add column phone_change_token varchar(255) default '',
  add column reauthentication_token varchar(255) default '', add column is_sso_user boolean not null default false,
  add column is_anonymous boolean not null default false,
  add column confirmed_at timestamptz generated always as (email_confirmed_at) stored;
create table auth.identities (
  provider_id text not null, user_id uuid not null references auth.users (id) on delete cascade,
  identity_data jsonb not null, provider text not null, last_sign_in_at timestamptz,
  created_at timestamptz, updated_at timestamptz,
  email text generated always as (lower(identity_data ->> 'email')) stored,
  id uuid primary key default gen_random_uuid(), unique (provider_id, provider));
alter table auth.identities owner to supabase_auth_admin;
SQL
q "create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)" >/dev/null
for v in $(scripts/db/members-subset.sh unheld); do
  f=$(ls supabase/migrations/${v}_*.sql)
  if [ "$v" = 20261122000000 ]; then
    q "set role supabase_auth_admin; insert into auth.users (id, email, email_confirmed_at) values ('$FOUNDER', 'founder@$DOMAIN', now()); reset role;" >/dev/null
  fi
  "${P[@]}" -f "$f" >/dev/null 2>"$tmp/apply.err" || { echo "could not apply $f: $(cat "$tmp/apply.err")" >&2; exit 1; }
  q "insert into supabase_migrations.schema_migrations (version, name) values ('$v', '$(basename "$f" .sql | cut -d_ -f2-)')" >/dev/null
  if [ "$v" = 20261122000000 ]; then
    q "select ops.grant_member_access('$FOUNDER', 'founder', 'founder', null, 'member production activation')" >/dev/null
  fi
done
node scripts/taxonomy/load.mjs --sql --reason "rehearsal: tx-0.2 as on member Production" > "$tmp/taxonomy.sql" 2>/dev/null
"${P[@]}" -f "$tmp/taxonomy.sql" >/dev/null || { echo "taxonomy load failed" >&2; exit 1; }
"${P[@]}" >/dev/null <<SQL || { echo "could not set the pre-session state" >&2; exit 1; }
select taxonomy.activate_version((select max(id) from taxonomy.versions), 'founder', 'rehearsal: tx-0.2 active');
select ops.set_policy_requirements('founder', '1.0-interim', '1.2-interim', '1.0-interim', '1.3-interim', 'rehearsal: the Dec 5 requirements');
select ops.set_registration_settings('founder', 'rehearsal: D2 capacity, paused', true, 103, 50, 25);
select ops.set_loyalty_config('loyalty-eb2-a', 'founder', 'rehearsal: D4');
update public.profiles set username = 'founder_rehearsal', display_name = 'Founder' where id = '$FOUNDER';
insert into ops.policy_acceptances (user_id, document, version, wording_version, source, accepted_at)
select '$FOUNDER', d.key, d.value, 'reaccept-v1', 'in_app', now() from jsonb_each_text(ops.required_policies()) d;
insert into ops.age_attestations (user_id, wording_version, source) values ('$FOUNDER', 'adult-v2', 'registration') on conflict do nothing;
-- pg_cron stand-in: same names and signatures, a job is replaced by name.
create schema cron;
create table cron.job (jobid bigserial primary key, schedule text not null, command text not null, nodename text default 'localhost',
                       nodeport int default 5432, database text default current_database(), username text default current_user,
                       active boolean not null default true, jobname text unique);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language plpgsql as \$f\$
declare v bigint;
begin
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command, active = true
  returning jobid into v;
  return v;
end \$f\$;
create function cron.unschedule(job_id bigint) returns boolean language sql as \$f\$ delete from cron.job where jobid = job_id returning true \$f\$;
select cron.schedule('loyalty-holds', '*/5 * * * *', 'select 1');
SQL
r=$(as_founder "select public.app_founder_set_switch('clique_loyalty', true, 'rehearsal: D4 activation'); select public.app_founder_set_switch('ads', false, 'rehearsal: ads off on Production')")
[ "$(q "select (select retired_at is not null from sim.legacy_handover) and not ops.feature_on('ads')")" = t ] || { echo "could not set the switches: $r" >&2; exit 1; }
echo "Stand-in ready: $(q "select count(*) || ' migrations, latest ' || max(version) from supabase_migrations.schema_migrations")"

# ---------------------------------------------------------------------------
# 2. The session, in order.

# Step 1: read-only pre-checks.
run "$DIR/01-prechecks.sql"
if [ $code -eq 0 ] && [ "$(q "select count(*) from ops.sample_post_queue")" = 0 ]; then
  pre=$(psql "$URL" -X -q -At -f "$DIR/01-prechecks.sql")
  if jq -e '.migrations.latest == "20270124300000" and .migrations.count == 84 and .migrations.sp_act_001_all_eight and .migrations.referral_auto_confirm_released and (.switches.referral_auto_confirm | not) and (.migrations.held_recorded | length == 0)
            and .rewards.consolidated_rules_in_force and .rewards.referral_award_cp_after_handover == 10 and .rewards.loyalty_config_in_force == "loyalty-eb2-a"
            and .registration.total_cap == 103 and .registration.daily_cap == 50 and .registration.per_referrer_daily_cap == 25
            and .launch_gate.launch_founder_set and .launch_gate.gate_trigger_enabled and (.launch_gate.pilot_starts_at == null)
            and .policies_required.privacy == "1.2-interim" and (.switches.registration_funnel | not) and (.official_account_set_up | not)
            and .sample.creators == 0 and .sample.queue_paused and .taxonomy_active == "tx-0.2" and .pg_cron_installed' <<<"$pre" >/dev/null; then
    ok "step 1: pre-checks read the expected state (84 migrations through 20270124300000, referral auto-confirm released and off, consolidated rules with 10 CP referrals, D2 capacity, gate closed with the founder named, nothing provisioned)"
  else bad "step 1: unexpected pre-check values: $pre"; fi
else bad "step 1: pre-checks (exit $code): $out"; fi
echo "      rewards: $(jq -c '.rewards | del(.referral_awards_issued)' <<<"$pre")"

# Step 2: policy requirements (after the publication deploy).
run "$DIR/02-policy-requirements.sql"
if [ $code -eq 0 ] && [ "$(q "select ops.required_policies() = '{\"terms\":\"1.1-interim\",\"privacy\":\"1.3-interim\",\"standards\":\"1.0-interim\",\"rewards\":\"1.4-interim\"}'::jsonb")" = t ] &&
   [ "$(q "select count(*) from ops.policy_requirement_events where reason like 'SP-ACT-001%'")" = 1 ]; then
  ok "step 2: the new versions are required (versions_match true) and the change is recorded"
else bad "step 2 (exit $code): $out"; fi

# Step 3: the founder accepts the updated policies in the app, then turns on registration_funnel in Control Center.
r=$(as_founder "select public.app_founder_set_switch('registration_funnel', true, 'SP-ACT-001 F6: Privacy Notice 1.3-interim published and required')")
if grep -q 'policies_not_accepted' <<<"$r" && [ "$(q "select enabled from ops.feature_switches where feature = 'registration_funnel'")" = f ]; then
  ok "step 3: until the founder accepts the updated policies in the app, Control Center refuses (policies_not_accepted)"
else bad "step 3: the switch before acceptance: $r"; fi
r=$(as_founder "select public.app_accept_current_policies('reaccept-v1', '{\"terms\":\"1.1-interim\",\"privacy\":\"1.3-interim\",\"standards\":\"1.0-interim\",\"rewards\":\"1.4-interim\"}'::jsonb)")
r2=$(as_founder "select public.app_founder_set_switch('registration_funnel', true, 'SP-ACT-001 F6: Privacy Notice 1.3-interim published and required')")
run "$DIR/03-funnel-check.sql"
if [ "$(q "select enabled from ops.feature_switches where feature = 'registration_funnel'")" = t ] &&
   [ "$(q "select count(*) from ops.feature_switch_events where feature = 'registration_funnel' and enabled and reason like 'SP-ACT-001 F6%'")" = 1 ] && [ $code -eq 0 ]; then
  ok "step 3: registration_funnel on with its audited reason; the check query reads it"
else bad "step 3: accept: $r; switch: $r2; check: $out"; fi

# Step 4a: the 23 accounts in one block (in place of the dashboard).
out=$("${P[@]}" -f "$DIR/04a-create-accounts.sql" 2>&1); code=$?
if [ $code -ne 0 ] && grep -q 'replace <mailbox> and <domain>' <<<"$out" && [ "$(q "select count(*) from auth.users")" = 1 ]; then ok "step 4a: refused while <mailbox> and <domain> are not replaced, nothing created"; else bad "step 4a placeholder refusal (exit $code): $out"; fi
# An address that exists but was not made by the block (for example a dashboard account) refuses everything.
r=$(psql "$URL" -X -q -At -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
insert into auth.users (email, email_confirmed_at) values ('$MAILBOX+sample-food@$DOMAIN', now());
$(sed -e "s/'<mailbox>'/'$MAILBOX'/" -e "s/'<domain>'/'$DOMAIN'/" "$DIR/04a-create-accounts.sql")
SQL
)
if grep -q "STOP: 1 address(es) already exist" <<<"$r" && grep -q "sample-food" <<<"$r" && [ "$(q "select count(*) from auth.users")" = 1 ]; then ok "step 4a: an existing address it did not make refuses the whole block, nothing created"; else bad "step 4a existing-address refusal: $r"; fi
# Without a launch founder it refuses (checked in a rolled-back transaction).
r=$(psql "$URL" -X -q -At -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
alter table ops.member_launch_settings disable trigger user;
update ops.member_launch_settings set founder_user_id = null;
$(sed -e "s/'<mailbox>'/'$MAILBOX'/" -e "s/'<domain>'/'$DOMAIN'/" "$DIR/04a-create-accounts.sql")
SQL
)
if grep -q "STOP: the launch founder is not set" <<<"$r" && [ "$(q "select founder_user_id is not null from ops.member_launch_settings")" = t ]; then ok "step 4a: refused where the launch founder is not set"; else bad "step 4a launch founder refusal: $r"; fi
run "$DIR/04a-create-accounts.sql"
acc="u.raw_app_meta_data ->> 'splitpost_created_by' = 'sp-act-001-owner-session'"
r=$(q "select count(*) || ' ' || count(*) filter (where u.email_confirmed_at is not null and u.encrypted_password = '' and u.banned_until > now()
          and u.instance_id = '00000000-0000-0000-0000-000000000000' and u.aud = 'authenticated' and u.role = 'authenticated'
          and u.raw_app_meta_data -> 'providers' = '[\"email\"]' and u.raw_app_meta_data ->> 'provider' = 'email'
          and u.confirmation_token = '' and u.recovery_token = '' and u.email_change = '' and not u.is_sso_user and not u.is_anonymous
          and exists (select 1 from public.profiles p where p.id = u.id and p.username is null)
          and (select count(*) from auth.identities i where i.user_id = u.id and i.provider = 'email' and i.provider_id = u.id::text
               and i.identity_data ->> 'sub' = u.id::text and i.identity_data ->> 'email' = u.email
               and (i.identity_data ->> 'email_verified')::boolean and i.email = u.email) = 1)
        || ' ' || (select count(*) from ops.member_access a join auth.users x on x.id = a.user_id where x.email like '$MAILBOX+%')
        || ' ' || (select count(*) from ops.registrations) || ' ' || (select count(*) from ops.policy_acceptances a join auth.users x on x.id = a.user_id where x.email like '$MAILBOX+%')
        || ' ' || (select count(*) from ops.age_attestations a join auth.users x on x.id = a.user_id where x.email like '$MAILBOX+%')
        from auth.users u where $acc")
if [ $code -eq 0 ] && [ "$r" = "23 23 0 0 0 0" ]; then
  ok "step 4a: 23 accounts as Auth's admin create makes them (confirmed, no password, sign-in disabled, email identity with sub, email, email_verified), profile from the trigger only; no membership, registration, acceptance or attestation"
else bad "step 4a (exit $code): $r $out"; fi
grep -q "Created 23 account" <<<"$out" && ok "step 4a: reports 23 created" || bad "step 4a notice: $out"
run "$DIR/04a-create-accounts.sql"
if [ $code -eq 0 ] && grep -q "Created 0 account(s), kept 23" <<<"$out" && [ "$(q "select count(*) from auth.users")" = 24 ]; then ok "step 4a: running it again keeps the 23 it made, creates nothing"; else bad "step 4a rerun (exit $code): $out"; fi

# Step 4b: the official account, unchanged.
out=$("${P[@]}" -f "$DIR/04b-official-account.sql" 2>&1); code=$?
if [ $code -ne 0 ] && grep -q 'replace <mailbox> and <domain>' <<<"$out"; then ok "step 4b: refused while <mailbox> and <domain> are not replaced"; else bad "step 4b placeholder refusal (exit $code): $out"; fi
run "$DIR/04b-official-account.sql"
if [ $code -eq 0 ] && [ "$(q "select p.username = 'splitpost' and u.banned_until > now() from social.official_account o join public.profiles p on p.id = o.user_id join auth.users u on u.id = o.user_id")" = t ] &&
   [ "$(q "select count(*) from social.official_posts where kind = 'welcome'")" = 1 ]; then
  ok "step 4b: official account set up on the 4a account (@splitpost, sign-in disabled, one welcome post, recorded)"
else bad "step 4b (exit $code): $out"; fi
run "$DIR/04a-create-accounts.sql"
if [ $code -ne 0 ] && grep -q "already provisioned" <<<"$out" && grep -q "official@" <<<"$out"; then ok "step 4a: once an account is provisioned, running 4a again refuses, changing nothing"; else bad "step 4a after 4b (exit $code): $out"; fi

# Step 5: provisioning refuses unless all 22 exist (one removed in a rolled-back transaction), then provisions all.
r=$(psql "$URL" -X -q -At -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
delete from auth.users where email = '$MAILBOX+sample-stories@$DOMAIN';
$(sed -e "s/'<mailbox>'/'$MAILBOX'/" -e "s/'<domain>'/'$DOMAIN'/" "$DIR/05-provision-sample-creators.sql")
SQL
)
if grep -q "not found" <<<"$r" && [ "$(q "select count(*) from ops.managed_accounts") $(q "select count(*) from auth.users")" = "0 24" ]; then ok "step 5: a missing account refuses the whole block, nothing provisioned"; else bad "step 5 missing refusal: $r"; fi
run "$DIR/05-provision-sample-creators.sql"
if [ $code -eq 0 ] && [ "$(q "select count(*) from ops.managed_accounts m join auth.users u on u.id = m.user_id where m.kind = 'sample_creator' and m.retired_at is null and u.banned_until > now()")" = 22 ] &&
   [ "$(q "select count(*) from ops.sample_actions where action = 'provisioned'")" = 22 ] &&
   [ "$(q "select count(*) from ops.member_access a join ops.managed_accounts m using (user_id)") $(q "select count(*) from ops.policy_acceptances a join ops.managed_accounts m using (user_id)") $(q "select count(*) from ops.registrations")" = "0 0 0" ]; then
  ok "step 5: 22 sample creators provisioned on the 4a accounts in one block (sign-in disabled; no membership, acceptance or registration place)"
else bad "step 5 (exit $code): $out"; fi
personas=$(node --input-type=module -e "import { personas } from './scripts/db/owner-session-sql.mjs'; console.log(JSON.stringify(personas()))")
missing=$(q "select coalesce(string_agg(p.username, ','), '') || '|' || count(*) over () from jsonb_to_recordset(\$j\$$personas\$j\$::jsonb) p(topic text, username text, display_name text, bio text)
             where not exists (select 1 from public.profiles x join ops.managed_accounts m on m.user_id = x.id and m.topic = p.topic
                               join social.profile_details d on d.user_id = x.id
                               where x.username = p.username and x.display_name = p.display_name and d.bio = p.bio and d.identity = 'creator')
             group by p.username limit 1")
[ "$(jq length <<<"$personas")" = 22 ] || missing="expected 22 personas"
if [ -z "$missing" ]; then ok "step 5: every persona's topic, username, display name and bio as in PERSONAS.md"; else bad "step 5: personas not provisioned as written: $missing"; fi
run "$DIR/05-provision-sample-creators.sql"
if [ $code -eq 0 ] && [ "$(q "select count(*) from ops.sample_actions where action = 'refreshed'")" = 22 ] && [ "$(q "select count(*) from ops.managed_accounts")" = 22 ]; then ok "step 5: running it again only refreshes (22 refreshed, still 22)"; else bad "step 5 rerun (exit $code): $out"; fi

# Step 6: a file whose first post is already due loads nothing (a late session), then the real files, in order.
node scripts/db/owner-session-sql.mjs --start-date 2026-12-01 --not-before 2026-01-01T00:00:00Z --out "$tmp/late" 2>/dev/null
run "$tmp/late/06-content-1.sql"
if [ $code -ne 0 ] && grep -q 'is already due; nothing loaded' <<<"$out" && [ "$(q "select count(*) from ops.sample_post_queue")" = 0 ]; then ok "step 6: a file generated for a start date already past refuses, nothing loaded"; else bad "step 6 late-file guard (exit $code): $out"; fi
n=0
for f in "$DIR"/06-content-*.sql; do
  run "$f"
  expect=$(grep -oE 'queued_total [0-9]+' "$f" | head -1 | cut -d' ' -f2)
  if [ $code -eq 0 ] && [ "$(q "select count(*) from ops.sample_post_queue")" = "$expect" ]; then ok "step 6: $(basename "$f") loaded ($expect queued)"; n=$((n + 1)); else bad "step 6: $(basename "$f") (exit $code): $(grep -E 'ERROR' <<<"$out" | head -2)"; fi
done
run "$DIR/06-content-1.sql"
if [ $code -ne 0 ] && grep -q 'duplicate key' <<<"$out" && [ "$(q "select count(*) from ops.sample_post_queue")" = 2112 ]; then ok "step 6: loading a file twice is refused and changes nothing"; else bad "step 6 reload (exit $code)"; fi
r=$(q "select count(*) || ' ' || count(distinct user_id) || ' ' || min((scheduled_at at time zone 'America/Toronto')::date) || ' ' || max((scheduled_at at time zone 'America/Toronto')::date)
       || ' ' || (select count(*) from (select user_id, (scheduled_at at time zone 'America/Toronto')::date d from ops.sample_post_queue group by 1, 2 having count(*) <> 2) x)
       || ' ' || (select min(c) || '-' || max(c) from (select count(*) c from ops.sample_post_queue group by user_id) y)
       || ' ' || count(*) filter (where scheduled_at < '2026-12-09 00:00 America/Toronto')
       || ' ' || count(*) filter (where status = 'approved')
       from ops.sample_post_queue")
if [ "$r" = "2112 22 2026-12-09 2027-01-25 0 96-96 0 2112" ]; then
  ok "step 6: 2,112 approved posts, 22 creators, 96 each, exactly 2 a day per creator, 2026-12-09 (seeds) to 2027-01-25 (day 45), none before 2026-12-09"
else bad "step 6 queue shape: $r"; fi
r=$(q "select (select count(*) from ops.sample_post_queue where (scheduled_at at time zone 'America/Toronto')::date between '2026-12-09' and '2026-12-11') || ' ' ||
              (select count(*) from ops.sample_post_queue where (scheduled_at at time zone 'America/Toronto')::date = '2026-12-12')")
if [ "$r" = "132 44" ]; then ok "step 6: the 132 seed posts fall on Dec 9 to 11, and day 1 (Dec 12) has 44"; else bad "step 6 seed and day 1 counts: $r"; fi

# Step 7a: cron jobs.
run "$DIR/07a-cron-jobs.sql"
if [ $code -eq 0 ] && [ "$(q "select string_agg(jobname || '=' || schedule || '=' || command, ';' order by jobname) from cron.job")" = "loyalty-holds=*/5 * * * *=select 1;registration-funnel-retention=41 4 * * *=select analytics.registration_funnel_retention();sample-publishing=* * * * *=select ops.publish_due_sample_posts()" ]; then
  ok "step 7a: the two jobs installed (sample-publishing every minute, funnel retention daily), the existing job untouched"
else bad "step 7a (exit $code): $out"; fi
run "$DIR/07a-cron-jobs.sql"
if [ $code -eq 0 ] && [ "$(q "select count(*) from cron.job")" = 3 ]; then ok "step 7a: running it again replaces, never adds"; else bad "step 7a rerun"; fi
# The worker, while the queue is still paused, publishes nothing.
r=$(q "begin; update ops.sample_post_queue set scheduled_at = now() - interval '1 minute' where content_key = (select content_key from ops.sample_post_queue order by scheduled_at limit 1); select ops.publish_due_sample_posts(); select count(*) from social.posts p join ops.managed_accounts m on m.user_id = p.author_id; rollback;" | tail -1)
if [ "$r" = 0 ]; then ok "step 7a: while paused the worker publishes nothing, even a due post"; else bad "step 7a: paused worker published $r"; fi

# Step 7b: resume.
run "$DIR/07b-resume-queue.sql"
if [ $code -eq 0 ] && [ "$(q "select paused from ops.sample_publishing")" = f ] && [ "$(q "select count(*) from ops.sample_queue_status where not queue_paused and approved_remaining = 96 and failed_total = 0 and not buffer_low")" = 22 ]; then
  ok "step 7b: queue resumed; 22 creators with 96 approved posts each, nothing failed, buffer not low"
else bad "step 7b (exit $code): $out"; fi
# The worker once resumed: a due post is published once, by the next run, then nothing more (rolled back).
r=$(q "begin; update ops.sample_post_queue set scheduled_at = now() - interval '1 minute' where content_key = (select content_key from ops.sample_post_queue order by scheduled_at limit 1); select ops.publish_due_sample_posts(); select ops.publish_due_sample_posts(); select count(*) || ' ' || (select count(*) from ops.sample_post_queue where status = 'published') from social.posts p join ops.managed_accounts m on m.user_id = p.author_id; rollback;" | tail -1)
if [ "$r" = "1 1" ]; then ok "step 7b: the worker publishes a due post exactly once (checked in a rolled-back transaction)"; else bad "step 7b worker: $r"; fi
# The resume guard: a post already due refuses, changing nothing (on a paused copy of the state).
r=$(psql "$URL" -X -q -At -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
select ops.sample_queue_pause('founder', 'rehearsal: guard check');
update ops.sample_post_queue set scheduled_at = now() - interval '1 minute' where id = (select min(id) from ops.sample_post_queue);
\i $DIR/07b-resume-queue.sql
SQL
)
if grep -q 'already due' <<<"$r" && [ "$(q "select paused from ops.sample_publishing")" = f ]; then ok "step 7b: refuses when posts are already due (late session), nothing changed"; else bad "step 7b overdue guard: $r"; fi

# Step 8: capacity (read only).
run "$DIR/08-capacity.sql"
r=$(psql "$URL" -X -q -At -F' ' -f "$DIR/08-capacity.sql" | head -1 | awk '{print $2, $5, $7}')
if [ $code -eq 0 ] && [ "$r" = "103 50 25" ]; then ok "step 8: capacity reads 103, 50, 25 (D2)"; else bad "step 8: $r $out"; fi

# Step 9: the smoke test (read only), every check true.
r=$(psql "$URL" -X -q -At -f "$DIR/09-smoke-test.sql" 2>&1)
if [ "$(jq -c '[del(.cron_jobs)[]] | unique' <<<"$r" 2>/dev/null)" = '[true]' ] && [ "$(jq 'length' <<<"$r")" = 12 ] &&
   [ "$(jq -c .cron_jobs <<<"$r")" = '["registration-funnel-retention","sample-publishing"]' ]; then ok "step 9: smoke test, all 11 checks true and both cron jobs active"; else bad "step 9 smoke test: $r"; fi
# A failing check reads false (the queue paused, in a rolled-back transaction).
r=$(psql "$URL" -X -q -At 2>&1 <<SQL
begin;
select ops.sample_queue_pause('founder', 'rehearsal: smoke check') \g /dev/null
\i $DIR/09-smoke-test.sql
rollback;
SQL
)
if [ "$(jq -c '.queue_running_no_failures' <<<"$r" 2>/dev/null)" = false ]; then ok "step 9: a paused queue reads false"; else bad "step 9 smoke failure case: $r"; fi

# Step 7c (founder-approved change, Dec 8): bring the 132 opening posts forward, then 7d checks them. Run after 9, before 10.
# First the failure path: one of the other 1,980 posts changed makes part 2 stop with the queue left paused; the documented line resumes it.
q "update ops.sample_post_queue set scheduled_at = scheduled_at + interval '1 minute' where id = (select max(id) from ops.sample_post_queue)" >/dev/null
run "$DIR/07c-opening-posts-now.sql"
if [ $code -ne 0 ] && grep -q 'STOP: the other 1,980 posts are not as loaded' <<<"$out" && [ "$(q "select paused from ops.sample_publishing")" = t ] &&
   [ "$(q "select count(*) from ops.sample_post_queue where batch = 'seed-1' and scheduled_at < '2026-12-09 00:00 America/Toronto'")" = 0 ]; then
  ok "step 7c: a changed remaining post stops part 2, no opening post moved, queue left paused"
else bad "step 7c guard (exit $code): $out"; fi
q "update ops.sample_post_queue set scheduled_at = scheduled_at - interval '1 minute' where id = (select max(id) from ops.sample_post_queue)" >/dev/null
q "select ops.sample_queue_resume('founder', 'SP-ACT-001 opening posts: change not made, original schedule kept')" >/dev/null
[ "$(q "select paused from ops.sample_publishing")" = f ] && ok "step 7c: the documented resume line restores the original schedule" || bad "step 7c resume line"
# The real run, with creator_profiles on as on member Production (check 067), so the creator labels are written as there.
r=$(as_founder "select public.app_founder_set_switch('creator_profiles', true, 'rehearsal: on as on member Production (check 067)')")
[ "$(q "select ops.feature_on('creator_profiles')")" = t ] || bad "could not turn creator_profiles on: $r"
before=$(q "select now()")
run "$DIR/07c-opening-posts-now.sql"
r=$(q "select count(*) || ' ' || count(*) filter (where scheduled_at > '$before'::timestamptz + interval '4 minutes' and scheduled_at < '$before'::timestamptz + interval '22 hours')
       || ' ' || (select count(*) from ops.sample_post_queue where batch is distinct from 'seed-1' and status = 'approved' and scheduled_at >= '2026-12-12 00:00 America/Toronto')
       || ' ' || (select paused from ops.sample_publishing)
       || ' ' || (select count(*) from ops.sample_actions where reason like 'SP-ACT-001 opening posts brought forward: 132 seed-1 posts%')
       from ops.sample_post_queue where batch = 'seed-1' and status = 'approved'")
if [ $code -eq 0 ] && [ "$r" = "132 132 1980 false 1" ]; then
  ok "step 7c: 132 opening posts rescheduled within the next 22 hours, the 1,980 others unchanged from Dec 12, queue resumed, recorded once"
else bad "step 7c (exit $code): $r $out"; fi
echo "      7c output: $(grep -E '^ *[0-9]+ \|' <<<"$out" | head -1)"
r=$(q "select (select count(*) from ops.sample_post_queue a join ops.sample_post_queue b on a.user_id = b.user_id and a.id <> b.id and abs(extract(epoch from a.scheduled_at - b.scheduled_at)) < 4 * 3600 where a.batch = 'seed-1')
       || ' ' || (select count(*) from ops.sample_post_queue a join ops.sample_post_queue b on a.user_id <> b.user_id and abs(extract(epoch from a.scheduled_at - b.scheduled_at)) < 180 where a.batch = 'seed-1')
       || ' ' || (select count(distinct x.n) from (select user_id, count(*) n from ops.sample_post_queue where batch = 'seed-1' group by user_id) x)
       || ' ' || round(extract(epoch from max(scheduled_at) - min(scheduled_at)) / 3600, 1)
       from ops.sample_post_queue where batch = 'seed-1'")
if [ "${r% *}" = "0 0 1" ]; then ok "step 7c: no two posts of one creator within 4 hours, none of two creators within 3 minutes (span ${r##* } hours)"; else bad "step 7c spacing: $r"; fi
run "$DIR/07c-opening-posts-now.sql"
if [ $code -ne 0 ] && grep -q 'STOP: already done' <<<"$out" && [ "$(q "select paused from ops.sample_publishing")" = f ]; then ok "step 7c: running it again refuses (already done), nothing changed"; else bad "step 7c rerun (exit $code): $out"; fi
r=$(psql "$URL" -X -q -At -f "$DIR/07d-opening-posts-check.sql" 2>&1)
if [ "$(jq -c '[.opening_published, .all_done, .remaining_1980_approved, .zero_failures]' <<<"$r" 2>/dev/null)" = '[0,false,true,true]' ]; then ok "step 7d: before the posts are due, nothing published and all_done false"; else bad "step 7d before: $r"; fi
# TEST ONLY time travel: move the 132 back by the same amount so all are due now (order kept), then let the worker run as pg_cron would.
q "update ops.sample_post_queue set scheduled_at = scheduled_at - ((select max(scheduled_at) from ops.sample_post_queue where batch = 'seed-1') - now() + interval '1 minute') where batch = 'seed-1'" >/dev/null
runs=""; for i in 1 2 3 4; do runs="$runs $(q "select ops.publish_due_sample_posts()")"; done
r=$(psql "$URL" -X -q -At -f "$DIR/07d-opening-posts-check.sql" 2>&1)
if [ "$runs" = " 50 50 32 0" ] && [ "$(jq -c '[del(.opening_published)[]] | unique' <<<"$r" 2>/dev/null)" = '[true]' ] && [ "$(jq .opening_published <<<"$r")" = 132 ]; then
  ok "step 7d: the worker publishes the 132 in batches of 50 (runs:$runs); 22 creators with 6 each, 1,980 approved with dates unchanged, zero failures, registration still paused"
else bad "step 7d after (runs:$runs): $r"; fi
r=$(q "select count(*) || ' ' || count(*) filter (where p.created_at >= q.updated_at) || ' ' || (select count(*) from intel.post_labels l join ops.sample_post_queue x on x.post_id = l.post_id where x.batch = 'seed-1' and l.facet = 'interest' and l.source = 'creator')
       from ops.sample_post_queue q join social.posts p on p.id = q.post_id and p.client_request_id = q.request_id and p.author_id = q.user_id where q.batch = 'seed-1'")
if [ "$r" = "132 132 132" ]; then ok "step 7d: each opening post published once on its own request id and creator, dated when published (not backdated), with its creator label"; else bad "step 7d posts: $r"; fi
r=$(psql "$URL" -X -q -At -f "$DIR/09-smoke-test.sql" 2>&1)
if [ "$(jq -c '[del(.cron_jobs)[]] | unique' <<<"$r" 2>/dev/null)" = '[true]' ]; then ok "step 9 again after 7c and 7d: all checks still true"; else bad "step 9 after 7c: $r"; fi

# Step 10: opening registration. First, its refusal while an earlier step is missing.
r=$(psql "$URL" -X -q -At -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
select ops.set_registration_settings('founder', 'rehearsal: guard check', null, 200);
\i $DIR/10-open-registration.sql
SQL
)
if grep -q 'capacity is not D2' <<<"$r" && [ "$(q "select external_access_approved from ops.member_launch_settings")" = f ]; then ok "step 10: refuses unless the capacity is D2, nothing opened"; else bad "step 10 guard: $r"; fi
run "$DIR/10-open-registration.sql"
if [ $code -eq 0 ] && [ "$(q "select m.external_access_approved and not s.paused and (select starts_at is null from ops.pilot_baseline) and (s.total_cap, s.daily_cap, s.per_referrer_daily_cap) = (103, 50, 25) from ops.member_launch_settings m cross join ops.registration_settings s")" = t ] &&
   [ "$(q "select count(*) from ops.member_launch_events where action = 'external_access_opened'") $(q "select count(*) from ops.pilot_baseline_events")" = "1 0" ]; then
  ok "step 10: launch gate open, registration unpaused, capacity unchanged, each recorded; the pilot start NOT set"
else bad "step 10 (exit $code): $out"; fi
run "$DIR/10-open-registration.sql"
if [ $code -eq 0 ] && [ "$(q "select count(*) from ops.member_launch_events where action = 'external_access_opened'") $(q "select count(*) from ops.registration_setting_events where reason like 'SP-ACT-001%'")" = "1 1" ]; then
  ok "step 10: running it again changes nothing"
else bad "step 10 rerun (exit $code): $out"; fi

# Step 11: the pilot start, a future time (2026-12-12 00:00 Toronto). First, the guard against a different start already set.
r=$(psql "$URL" -X -q -At -v ON_ERROR_STOP=1 2>&1 <<SQL
begin;
select ops.set_pilot_start('founder', '2026-12-20 00:00 America/Toronto', 'rehearsal: guard check');
\i $DIR/11-pilot-start.sql
SQL
)
if grep -q 'STOP' <<<"$r" && [ "$(q "select starts_at is null from ops.pilot_baseline")" = t ]; then ok "step 11: refuses when a different pilot start is already set, nothing changed"; else bad "step 11 guard: $r"; fi
run "$DIR/11-pilot-start.sql"
if [ $code -eq 0 ] && [ "$(q "select starts_at = '2026-12-12 05:00:00+00' from ops.pilot_baseline")" = t ] && [ "$(q "select count(*) from ops.pilot_baseline_events")" = 1 ]; then
  ok "step 11: pilot start set to 2026-12-12 00:00 America/Toronto (05:00 UTC), a future time, recorded once"
else bad "step 11 (exit $code): $out"; fi
run "$DIR/11-pilot-start.sql"
if [ $code -eq 0 ] && [ "$(q "select count(*) from ops.pilot_baseline_events")" = 1 ]; then ok "step 11: running it again changes nothing"; else bad "step 11 rerun (exit $code): $out"; fi

# After opening: a registration link answers ok, and the sample accounts used no place.
code_=$(q "insert into ops.registration_links (code, kind, owner_id, created_by) values ('0123456789abcdef', 'referral', '$FOUNDER', 'founder') returning code")
r=$(q "select public.app_registration_link_status('0123456789abcdef')")
if [ "$r" = ok ] && [ "$(q "select count(*) from ops.registrations")" = 0 ]; then ok "after step 10: a referral link reads ok; registrations still 0 (sample accounts use no place)"; else bad "after step 10: link status $r"; fi

echo
echo "Owner session rehearsal: $pass passed, $failed failed (database $DB, dropped on exit)."
[ "$failed" = 0 ]
