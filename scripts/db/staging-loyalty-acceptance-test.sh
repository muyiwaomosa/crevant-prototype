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

# A database shaped like staging: every migration recorded, one launch founder, external access closed, the hourly
# hold expiry scheduled, and a member who already earned in the hosted app (the founder's own test).
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"; done
"${P[@]}" >/dev/null <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key);
create schema if not exists cron;
create table if not exists cron.job (jobname text, schedule text, active boolean);
insert into cron.job values ('loyalty-hold-expiry', '17 * * * *', true);
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000f001', 'la-founder@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-00000000f002', 'la-member@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-00000000f003', 'la-creator@example.test', now(), '{}');
update public.profiles p set username = 'la_' || right(p.id::text, 4), display_name = 'Test ' || right(p.id::text, 4)
where p.id in ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000f003');
update ops.member_launch_settings set founder_user_id = '00000000-0000-4000-8000-00000000f001' where id;
select ops.grant_member_access('00000000-0000-4000-8000-00000000f001', 'founder', 'loyalty-acceptance-test');
select ops.set_external_access('loyalty-acceptance-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(u, 'tester', 'loyalty-acceptance-test')
from unnest(array['00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000f003']::uuid[]) u;
select ops.set_external_access('loyalty-acceptance-test', false);
insert into ops.age_attestations (user_id, wording_version, source)
select u, 'adult-v1', 'test' from unnest(array['00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f002',
                                               '00000000-0000-4000-8000-00000000f003']::uuid[]) u on conflict do nothing;
insert into social.follows (follower_id, creator_id, followed_at)
values ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000f003', now() - interval '2 hours');
insert into social.clique_members (fan_id, creator_id, added_at)
values ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000f003', now() - interval '1 hour');
SQL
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

# The founder's own hosted read: a qualified reading of a new Clique post, awarded at once.
q "with p as (insert into social.posts (author_id, body) values ('00000000-0000-4000-8000-00000000f003', 'A hosted test post after joining') returning id)
   insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
   select '00000000-0000-4000-8000-00000000f002', p.id, '00000000-0000-4000-8000-00000000f003', 'text', 'reading', gen_random_uuid(), 'reading-v0', 3000, 3100, now() from p" >/dev/null
[ "$(q "select outcome || ':' || base_points from sim.loyalty_awards")" = "issued:4" ] || fail "the hosted read was not awarded"

# The trace, read only.
before=$(state)
out=$(psql "$URL" -X -q -v member=la-member@example.test -f scripts/db/staging-loyalty-trace.sql 2>&1 || true)
grep -q "| issued " <<<"$out" || fail "the trace does not show the award"
[ "$(psql "$URL" -X -q -v member=nobody@example.test -f scripts/db/staging-loyalty-trace.sql 2>&1)" = "No account with that email here. Check the address and run it again." ] \
  || fail "the trace does not say an unknown address plainly"
[ "$(state)" = "$before" ] || fail "the trace changed something"
echo "PASS: the trace shows the award, says an unknown address plainly, changes nothing"

# The acceptance: without policy requirements, then with them (as staging may be).
for policies in none current; do
  if [ "$policies" = current ]; then
    q "insert into ops.policy_requirements (document, version, set_at, set_by) values ('terms', '1.0', now(), 'test'), ('rewards', '1.0', now(), 'test')" >/dev/null
    q "insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
       select u, d, '1.0', 'test', now(), 'in_app'
       from unnest(array['00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f002',
                         '00000000-0000-4000-8000-00000000f003']::uuid[]) u, unnest(array['terms', 'rewards']) d" >/dev/null
  fi
  before=$(state)
  out=$(accept)
  grep -q "LOYALTY ACCEPTANCE: PASS" <<<"$out" || { echo "$out" | grep -E "FAIL|ERROR" >&2; fail "the acceptance did not pass (policies: $policies)"; }
  [ "$(state)" = "$before" ] || fail "the acceptance left something behind (policies: $policies): $before -> $(state)"
  echo "PASS: LOYALTY ACCEPTANCE: PASS with policy requirements $policies; nothing kept"
done

# Never on member Production.
q "create schema if not exists env_identity; create table if not exists env_identity.marker (id boolean primary key)" >/dev/null
before=$(state)
out=$(accept || true)
grep -q "refused: this is the member Production database" <<<"$out" || fail "it did not refuse member Production"
[ "$(state)" = "$before" ] || fail "the Production refusal changed something"
echo "PASS: the acceptance refuses member Production and changes nothing"
echo "Staging loyalty acceptance checks passed"
