#!/usr/bin/env bash
# TEST ONLY (a throwaway database of its own): the staging loyalty scripts, exactly as the founder runs them on
# staging, in order, on a database shaped like staging. Run by scripts/db/test.sh.
#
#   scripts/db/staging-loyalty-activate.sql    (run once on staging, Dec 4)
#   scripts/db/staging-loyalty-verify.sql      must end LOYALTY ACTIVE: PASS
#   scripts/db/staging-loyalty-trace.sql       read only, for one member
#   scripts/db/staging-loyalty-acceptance.sql  must end LOYALTY ACCEPTANCE: PASS and leave the database unchanged
#
# Proves: the acceptance script refuses member Production (env_identity.marker) and an inactive engine, changing
# nothing; it passes on a staging-shaped database with and without current policy requirements; and every table it
# touches is byte-for-byte the same count afterwards (one transaction, always rolled back).
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database server}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run: throwaway databases only." >&2; exit 1 ;;
esac
DB=loyalty_acceptance_test
ADMIN="${DATABASE_URL%/*}/postgres"
URL="${DATABASE_URL%/*}/$DB"
fail() { echo "FAIL: staging loyalty acceptance: $1" >&2; exit 1; }
psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" -c "create database $DB"
[ -n "${KEEP_DB:-}" ] || trap 'psql "$ADMIN" -q -X -c "drop database if exists '"$DB"' with (force)" >/dev/null 2>&1 || true' EXIT
P=(psql "$URL" -v ON_ERROR_STOP=1 -q -X)
q() { "${P[@]}" -At -c "$1"; }

# A database shaped like staging: every migration recorded, one launch founder, external access CLOSED, the hourly
# hold expiry scheduled, the staging review fixture seeded by its own script (as its workflow seeds staging), and the
# fixture supporter's hosted read (the founder's own test). This test never opens the launch gate itself.
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"; done
F=00000000-0000-4000-8000-00000000f001
"${P[@]}" >/dev/null <<SQL
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key);
create schema if not exists cron;
create table if not exists cron.job (jobname text, schedule text, active boolean);
insert into cron.job values ('loyalty-hold-expiry', '17 * * * *', true);
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$F', 'la-founder@example.test', now(), '{}');
update public.profiles p set username = 'la_founder', display_name = 'Test founder' where p.id = '$F';
update ops.member_launch_settings set founder_user_id = '$F' where id;
select ops.grant_member_access('$F', 'founder', 'loyalty-acceptance-test');
insert into ops.age_attestations (user_id, wording_version, source) values ('$F', 'adult-v1', 'test') on conflict do nothing;
-- What the review fixture needs on staging (its own prerequisites): sharing and progression on, rewards running.
update ops.feature_switches set enabled = true where feature in ('sharing', 'progression');
insert into ops.feature_switches (feature, enabled) select 'progression', true where not exists (select 1 from ops.feature_switches where feature = 'progression');
update sim.reward_settings set paused = false where id;
SQL
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "external access is not closed"
# The approved supporter goals in force, set as the founder through the founder function.
APPROVED='{"clique_creators": 10, "meaningful_engagements": 30, "engaged_creators": 3, "supporting_weeks": 4, "external_shares": 5, "qualified_referrals": 5}'
if [ "$(q "select (select targets from sim.goal_versions where audience = 'consumer' order by id desc limit 1) is distinct from '$APPROVED'::jsonb")" = t ]; then
  q "select pg_catalog.set_config('request.jwt.claims', '{\"sub\":\"$F\",\"role\":\"authenticated\"}', false);
     set role authenticated;
     select public.app_founder_set_goals('consumer', '$APPROVED', 'test setup: the approved supporter benchmarks, as on staging')" >/dev/null
fi
out=$(STAGING_FOUNDER_ACCOUNT_ID=$F STAGING_FIXTURE_MEMBER_EMAIL=la-supporter@example.test \
      psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=seed -v journey=supporter -f scripts/db/staging-review-fixture.sql 2>&1) \
  || fail "the staging review fixture did not seed: $(tail -5 <<<"$out")"
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "the gate is not closed after the fixture"
S=$(q "select id from auth.users where email = 'la-supporter@example.test'")
[ -n "$S" ] || fail "no fixture supporter"
for f in supabase/migrations/*.sql; do q "insert into supabase_migrations.schema_migrations values ('$(basename "$f" | cut -d_ -f1)') on conflict do nothing"; done

state() { q "select (select count(*) from auth.users), (select count(*) from ops.member_access), (select count(*) from social.posts),
                    (select count(*) from social.clique_members), (select count(*) from sim.reading_qualifications),
                    (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                    (select count(*) from sim.integrity_flags), (select count(*) from sim.loyalty_control_events),
                    (select count(*) from ops.feature_switch_events), (select count(*) from ops.member_launch_events),
                    (select count(*) from ops.policy_acceptances), ops.feature_on('clique_loyalty'),
                    (select external_access_approved from ops.member_launch_settings where id),
                    (select row(e.*)::text from sim.loyalty_emergency e where e.id), (select retired_at from sim.legacy_handover where id)"; }
accept() { psql "$URL" -X -f scripts/db/staging-loyalty-acceptance.sql 2>&1; }

# Refused before activation, changing nothing.
before=$(state)
out=$(accept || true)
grep -q "refused: reading_sessions and clique_loyalty are not both on" <<<"$out" || fail "it did not refuse an inactive engine: $(tail -3 <<<"$out")"
[ "$(state)" = "$before" ] || fail "the refusal changed something"
echo "PASS: the acceptance refuses before activation and changes nothing"

# Activation and verify, as on staging.
psql "$URL" -X -f scripts/db/staging-loyalty-activate.sql >/dev/null 2>&1 || fail "activation: $(psql "$URL" -X -f scripts/db/staging-loyalty-activate.sql 2>&1 | grep -m1 -i error)"
out=$(psql "$URL" -X -f scripts/db/staging-loyalty-verify.sql 2>&1 || true)
grep -q "LOYALTY ACTIVE: PASS" <<<"$out" || fail "verify did not pass"
echo "PASS: activation, then verify: LOYALTY ACTIVE: PASS"

# The founder's own hosted read: the fixture supporter joins the founder's Clique, reads a new post, awarded at once.
q "insert into social.follows (follower_id, creator_id, followed_at) values ('$S', '$F', now() - interval '2 hours') on conflict do nothing;
   insert into social.clique_members (fan_id, creator_id, added_at) values ('$S', '$F', now() - interval '1 hour')" >/dev/null
q "with p as (insert into social.posts (author_id, body) values ('$F', 'A hosted test post after joining') returning id)
   insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
   select '$S', p.id, '$F', 'text', 'reading', gen_random_uuid(), 'reading-v0', 3000, 3100, now() from p" >/dev/null
[ "$(q "select outcome || ':' || base_points from sim.loyalty_awards")" = "issued:4" ] || fail "the hosted read was not awarded"

# The trace, read only.
before=$(state)
out=$(psql "$URL" -X -q -v member=la-supporter@example.test -f scripts/db/staging-loyalty-trace.sql 2>&1 || true)
grep -q "| issued " <<<"$out" || fail "the trace does not show the award"
[ "$(psql "$URL" -X -q -v member=nobody@example.test -f scripts/db/staging-loyalty-trace.sql 2>&1)" = "No account with that email here. Check the address and run it again." ] \
  || fail "the trace does not say an unknown address plainly"
[ "$(state)" = "$before" ] || fail "the trace changed something"
echo "PASS: the trace shows the award, says an unknown address plainly, changes nothing"

# The acceptance: without policy requirements, then with them (as staging may be).
for policies in none current; do
  if [ "$policies" = current ]; then
    q "insert into ops.policy_requirements (document, version, set_at, set_by) values ('terms', '1.0', now(), 'test'), ('rewards', '1.0', now(), 'test')" >/dev/null
    # The founder and the supporter accepted in the app; the 15 fixture accounts have not (the acceptance accepts
    # for them through the member function, inside its transaction).
    q "insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
       select u, d, '1.0', 'test', now(), 'in_app' from unnest(array['$F', '$S']::uuid[]) u, unnest(array['terms', 'rewards']) d" >/dev/null
  fi
  before=$(state)
  out=$(accept)
  grep -q "LOYALTY ACCEPTANCE: PASS" <<<"$out" || { echo "$out" | grep -E "FAIL|ERROR" >&2; fail "the acceptance did not pass (policies: $policies)"; }
  [ "$(state)" = "$before" ] || fail "the acceptance left something behind (policies: $policies): $before -> $(state)"
  [ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "the gate is not closed"
  echo "PASS: LOYALTY ACCEPTANCE: PASS with policy requirements $policies; nothing kept"
done

# Staging with no fixture yet, after the handover and with member documents required: the review fixture's loyalty
# journey makes the accounts (as registrations, documents accepted), never leaving the gate open; the acceptance passes.
fx() { STAGING_FOUNDER_ACCOUNT_ID=$F STAGING_FIXTURE_MEMBER_EMAIL=la-supporter@example.test \
       psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v journey="$2" -f scripts/db/staging-review-fixture.sql 2>&1; }
out=$(fx remove supporter) || fail "the fixture did not remove: $(tail -3 <<<"$out")"
[ "$(q "select count(*) from auth.users where raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 0 ] || fail "fixture accounts left"
out=$(fx seed supporter || true)
grep -q "did not reach review" <<<"$out" || fail "the supporter journey was expected to stop after the handover: $(tail -2 <<<"$out")"
out=$(fx seed loyalty) || fail "the loyalty journey did not seed: $(grep -m2 -E 'ERROR|DETAIL' <<<"$out")"
grep -q "15 supporting accounts, all active testers" <<<"$out" || fail "the loyalty journey did not report its accounts"
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "the gate is not closed after the loyalty journey"
[ "$(q "select count(*) from ops.policy_acceptances a join auth.users u on u.id = a.user_id
        where u.email like 'review-fixture-%@staging-fixture.invalid' and a.source = 'registration'")" = 30 ] \
  || fail "the fixture accounts did not accept the required documents at registration"
out=$(fx seed loyalty) || fail "the loyalty journey is not repeatable"
[ "$(q "select count(*) from auth.users where raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 16 ] || fail "a repeat seed added accounts"
before=$(state)
out=$(accept)
grep -q "LOYALTY ACCEPTANCE: PASS" <<<"$out" || { echo "$out" | grep -E "FAIL|ERROR" >&2; fail "the acceptance did not pass on the loyalty journey's accounts"; }
[ "$(state)" = "$before" ] || fail "the acceptance left something behind (loyalty journey)"
echo "PASS: the review fixture's loyalty journey seeds after the handover with documents required; LOYALTY ACCEPTANCE: PASS; nothing kept"

# Refused without all 15 fixture accounts (one renamed for this check, then put back), changing nothing.
q "update auth.users set email = 'moved-' || email where email = 'review-fixture-creator-10@staging-fixture.invalid'" >/dev/null
before=$(state)
out=$(accept || true)
grep -q "supporting accounts are not all here (found 14)" <<<"$out" || fail "it did not refuse a missing fixture account: $(grep -m1 -iE 'refused|error' <<<"$out")"
[ "$(state)" = "$before" ] || fail "the missing-fixture refusal changed something"
q "update auth.users set email = substr(email, 7) where email = 'moved-review-fixture-creator-10@staging-fixture.invalid'" >/dev/null
echo "PASS: the acceptance refuses without the review fixture's accounts and changes nothing"

# The acceptance never names the launch gate's switch (it creates no account and grants nothing).
! grep -q "set_external_access" scripts/db/staging-loyalty-acceptance.sql || fail "the acceptance names the launch gate's switch"

# Never on member Production.
q "create schema if not exists env_identity; create table if not exists env_identity.marker (id boolean primary key)" >/dev/null
before=$(state)
out=$(accept || true)
grep -q "refused: this is the member Production database" <<<"$out" || fail "it did not refuse member Production"
[ "$(state)" = "$before" ] || fail "the Production refusal changed something"
echo "PASS: the acceptance refuses member Production and changes nothing"
echo "Staging loyalty acceptance checks passed"
