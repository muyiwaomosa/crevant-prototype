#!/usr/bin/env bash
# TEST ONLY (a throwaway database of its own): the SP-UX-002 v1.3 member Production founder file for Groups A and B
# (docs/sp-ux-002/v1.3/production/01-production-v13-activate-ab.sql), run exactly as the founder runs it in the SQL
# editor (the whole file, one psql -f), on a database shaped like member Production: only the member subset of
# migrations (supabase/members-held-migrations.txt left out, so the Group D migrations 20270126400000 and
# 20270126500000 are absent; the Champions objects come only from 20270131700000), the identity marker present, one
# launch founder, tx-0.2 active, the launch gate closed,
# pg_cron stood in for, genuine members with points, a qualification and accepted policies who must never be touched,
# and the sample publishing queue's subjects. Run by scripts/db/test.sh.
#
# Proves, each refusal changing nothing:
#   * the tx-0.3 statement in the file is what scripts/taxonomy/load.mjs gives today;
#   * it refuses a database without the identity marker (Staging), one without a released v1.3 migration, one
#     without pg_cron, and one where a Group C or D switch is on;
#   * on member Production it loads, copies and activates tx-0.3 (22 interests, 257 topics, 254 selectable),
#     schedules the two Home jobs once each (no Champions job), turns on exactly the seven Group A and B switches
#     through app_founder_set_switch with the reason recorded, and changes no other switch, point rule, reward
#     setting or genuine member; Groups C and D stay off;
#   * every tx-0.2 subject a sample queue row can carry keeps its id and legacy slug (ops.sample_publish_one reads
#     the queue row's topic, legacy slug and selectable subject, so the sample publishing queue is unaffected);
#   * run again, it changes nothing.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database server}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run: throwaway databases only." >&2; exit 1 ;;
esac
DB=${V13_PROD_TEST_DB:-production_v13_founder_test}
ADMIN="${DATABASE_URL%/*}/postgres"
URL="${DATABASE_URL%/*}/$DB"
FILE=docs/sp-ux-002/v1.3/production/01-production-v13-activate-ab.sql
AB="ux13_navigation ux13_post_layout ux13_layout ux13_three_topics ux13_my_interests ux13_discover ux13_feedback"
REASON='SP-UX-002 v1.3 Groups A and B on member Production (founder authorized)'
fail() { echo "FAIL: production v1.3 founder file: $1" >&2; exit 1; }
pass() { echo "PASS: production v1.3 founder file: $1"; }
OUT="$(mktemp)"
psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null
if [ -z "${KEEP_DB:-}" ]; then
  trap 'rm -f "$OUT"; psql "$ADMIN" -q -X -c "drop database if exists '"$DB"' with (force)" >/dev/null 2>&1 || true' EXIT
else
  trap 'rm -f "$OUT"' EXIT
fi
P=(psql "$URL" -v ON_ERROR_STOP=1 -q -X)
q() { "${P[@]}" -At -c "$1"; }
run() { "${P[@]}" -f "$1" >"$OUT" 2>&1; }

node scripts/db/staging-v13-founder-sql.mjs --check >/dev/null || fail "the tx-0.3 load statement is out of date"
# One statement (the Gate 4 lesson of December 9): no transaction control, exactly one do block, and after it only the
# read-only summary, so however the SQL editor sends the file, it does everything or nothing.
grep -qiE '^\s*(begin|commit|rollback)\s*;' "$FILE" && fail "the file has transaction control; it must be one statement"
[ "$(grep -c '^do \$v13\$$' "$FILE")" = 1 ] && [ "$(grep -c '^end \$v13\$;$' "$FILE")" = 1 ] || fail "the file is not exactly one do block"
[ "$(grep -ciE '^\s*(do \$|create temp)' "$FILE")" = 1 ] || fail "the file has another do block or a temporary table"
pass "the tx-0.3 load statement in the file is exactly the loader's output"

# ---------------------------------------------------------------------------
# A database shaped like member Production: the member subset only.
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
UNHELD=$(bash scripts/db/members-subset.sh unheld)
grep -qx 20270126600000 <<<"$UNHELD" || fail "test setup: 20270126600000 is not in the member subset"
! grep -qx 20270126400000 <<<"$UNHELD" || fail "test setup: 20270126400000 should be held"
! grep -qx 20270126500000 <<<"$UNHELD" || fail "test setup: 20270126500000 should be held"
for v in $UNHELD; do
  f=$(ls supabase/migrations/${v}_*.sql)
  "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"
done
# Group D stays held: feedback recognition (20270126400000) is absent. The Champions objects exist only because the
# v8.1 Champions release (20270131700000, never held) carries them; 20270126500000 itself stays held. Its daily
# refresh job is not scheduled here: pg_cron is stood in for only after the migrations (so the Home jobs checked
# below are the only ux13- jobs).
grep -qx 20270131700000 <<<"$UNHELD" || fail "test setup: 20270131700000 is not in the member subset"
[ "$(q "select to_regclass('sim.recognition_settings') is null")" = t ] || fail "test setup: a held Group D object exists (feedback recognition)"
[ "$(q "select to_regclass('sim.champions_totals') is not null")" = t ] || fail "test setup: the v8.1 Champions objects (20270131700000) are missing"
F=00000000-0000-4000-8000-00000000f13f
"${P[@]}" >/dev/null <<SQL
create schema supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key);
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$F', 'v13-founder@example.test', now(), '{}');
update public.profiles p set username = 'v13_founder', display_name = 'Test founder' where p.id = '$F';
select ops.set_launch_founder('v13-test', '$F', 'SET THE LAUNCH FOUNDER');
select ops.grant_member_access('$F', 'founder', 'v13-test');
insert into ops.age_attestations (user_id, wording_version, source) values ('$F', 'adult-v1', 'test') on conflict do nothing;
update ops.feature_switches set enabled = true where feature in ('creator_profiles', 'clique_loyalty', 'reading_sessions');
update sim.reward_settings set paused = false where id;
SQL
for v in $UNHELD; do q "insert into supabase_migrations.schema_migrations values ('$v') on conflict do nothing" >/dev/null; done
node scripts/taxonomy/load.mjs --sql --release tx-0.2 --reason "v1.3 production founder test: tx-0.2 as on member Production" docs/sp-mvp-ext-001/taxonomy 2>/dev/null >"$OUT"
"${P[@]}" -f "$OUT" >/dev/null
q "select taxonomy.activate_version((select id from taxonomy.versions where release = 'tx-0.2'), 'v13-test', 'tx-0.2 as on member Production')" >/dev/null

"${P[@]}" -f supabase/tests-local/005_launch_gate_open_for_tests.sql >/dev/null 2>&1 || fail "test setup: could not open the gate"
"${P[@]}" >/dev/null <<'SQL'
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000a0001', 'genuine-one@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-0000000a0002', 'genuine-two@example.test', now(), '{}');
select ops.grant_member_access(u, 'fan', 'v13-test') from unnest(array['00000000-0000-4000-8000-0000000a0001',
                                                                     '00000000-0000-4000-8000-0000000a0002']::uuid[]) u;
update public.profiles set username = 'genuine_one', display_name = 'Genuine One' where id = '00000000-0000-4000-8000-0000000a0001';
update public.profiles set username = 'genuine_two', display_name = 'Genuine Two' where id = '00000000-0000-4000-8000-0000000a0002';
insert into ops.age_attestations (user_id, wording_version, source)
select u, 'adult-v1', 'test' from unnest(array['00000000-0000-4000-8000-0000000a0001', '00000000-0000-4000-8000-0000000a0002']::uuid[]) u
on conflict do nothing;
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
select '00000000-0000-4000-8000-0000000a0001', 'save', 5, true, 'recognized', r.rule_version, 'v13-test:genuine-1' from sim.reward_settings r where r.id;
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
select '00000000-0000-4000-8000-0000000a0002', 'comment', 7, false, 'recognized', r.rule_version, 'v13-test:genuine-2' from sim.reward_settings r where r.id;
select ops.set_external_access('local-tests', false);
SQL
q "insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source) values ('00000000-0000-4000-8000-0000000a0001', 'terms', 'v13-test', 'v13-test', now(), 'registration')" >/dev/null
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "test setup: the launch gate is not closed"

genuine() { q "select concat_ws('|',
  coalesce(md5((select string_agg(row(l.*)::text, ',' order by l.id) from sim.points_ledger l)), '-'),
  coalesce(md5((select string_agg(row(a.*)::text, ',' order by a.user_id) from ops.member_access a)), '-'),
  coalesce(md5((select string_agg(row(p.*)::text, ',' order by p::text) from ops.policy_acceptances p)), '-'),
  coalesce(md5((select string_agg(row(x.*)::text, ',' order by x::text) from sim.qualifications x)), '-'),
  coalesce(md5((select string_agg(row(r.*)::text, ',' order by r.version, r.action) from sim.point_rules r)), '-'),
  coalesce(md5((select row(s.*)::text from sim.reward_settings s where s.id)), '-'),
  coalesce(md5((select string_agg(row(g.*)::text, ',' order by g.id) from sim.goal_versions g)), '-'),
  coalesce(md5((select string_agg(row(r.*)::text, ',' order by r::text) from ops.policy_requirements r)), '-'),
  coalesce(md5((select row(m.*)::text from ops.member_launch_settings m where m.id)), '-'),
  coalesce(md5((select row(m.*)::text from ops.media_settings m where m.id)), '-'),
  coalesce(md5((select string_agg(sim.eligible_member(u.id)::text || sim.in_good_standing(u.id)::text, ',' order by u.id) from auth.users u)), '-'),
  (select md5(string_agg(coalesce(sim.earnings_summary(u.id)::text, ''), ',' order by u.id)) from auth.users u))"; }
GENUINE=$(genuine)
OTHER_SWITCHES() { q "select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not in ('$(sed "s/ /','/g" <<<"$AB")')"; }
SW0=$(OTHER_SWITCHES)
state() { q "select (select count(*) from taxonomy.versions), (select count(*) from ops.feature_switch_events), (select string_agg(feature, ',' order by feature) from ops.feature_switches where enabled), (select count(*) from taxonomy.changes)"; }

# Every tx-0.2 subject a sample queue row can carry, with its legacy slug, before.
SUBJECTS() { q "select string_agg(n.id || '=' || coalesce(n.legacy_slug, '') || '=' || taxonomy.selectable_subject(taxonomy.active_version(), n.id)::text, ',' order by n.id) from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.kind = 'interest'"; }
SUB0=$(SUBJECTS)
[ "$(q "select count(*) from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.kind = 'interest'")" = 22 ] || fail "test setup: tx-0.2 has not 22 subjects"

# ---------------------------------------------------------------------------
# Refusals, each changing nothing.
S0=$(state)
if run $FILE; then fail "it ran without pg_cron"; fi
grep -q "pg_cron is not enabled" "$OUT" || grep -q "not the member Production database" "$OUT" || fail "wrong refusal without pg_cron: $(cat "$OUT")"
"${P[@]}" >/dev/null <<'SQL'
create schema cron;
create table cron.job (jobid bigserial primary key, schedule text not null, command text not null, nodename text default 'localhost',
                       nodeport int default 5432, database text default current_database(), username text default current_user,
                       active boolean not null default true, jobname text unique);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language plpgsql as $f$
declare v bigint;
begin
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command, active = true
  returning jobid into v;
  return v;
end $f$;
create function cron.unschedule(job_id bigint) returns boolean language sql as $f$ delete from cron.job where jobid = job_id returning true $f$;
select cron.schedule('sample-publishing', '* * * * *', 'select 1');
select cron.schedule('post-media-drain', '*/15 * * * *', 'select 2');
SQL
JOBS0=$(q "select string_agg(jobname || ' ' || schedule || ' ' || command, '; ' order by jobname) from cron.job")
if run $FILE; then fail "it ran on a database without the identity marker"; fi
grep -q "this is not the member Production database" "$OUT" || fail "wrong refusal without the marker: $(cat "$OUT")"
q "create schema env_identity; create table env_identity.marker (id boolean primary key default true, label text, marker_sha256 text); insert into env_identity.marker (label, marker_sha256) values ('splitpost-members-production', repeat('0', 64))" >/dev/null
q "delete from supabase_migrations.schema_migrations where version = '20270126600000'" >/dev/null
if run $FILE; then fail "it ran without 20270126600000 recorded"; fi
grep -q "the v1.3 migrations 20270126600000 are not applied here" "$OUT" || fail "wrong refusal without a v1.3 migration: $(cat "$OUT")"
q "insert into supabase_migrations.schema_migrations values ('20270126600000')" >/dev/null
for c in ux13_home_suggestions; do
  q "update ops.feature_switches set enabled = true where feature = '$c'" >/dev/null
  if run $FILE; then fail "it ran with $c on"; fi
  grep -q "$c is on; Groups C and D must be off" "$OUT" || fail "wrong refusal with $c on: $(cat "$OUT")"
  q "update ops.feature_switches set enabled = false where feature = '$c'" >/dev/null
done
[ "$(state)" = "$S0" ] || fail "a refused run changed something"
pass "refuses without the identity marker, without a released v1.3 migration, without pg_cron and with Group C on; nothing changed"

# A subject with a legacy slug, as the sample publishing queue carries.
SAMPLE_TOPIC=$(q "select n.id from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.kind = 'interest' and n.legacy_slug is not null order by n.id limit 1")
[ -n "$SAMPLE_TOPIC" ] || fail "test setup: no subject with a legacy slug"

# ---------------------------------------------------------------------------
# The run.
run $FILE || fail "it failed on member Production: $(cat "$OUT")"
[ -z "${DUMP_DIR:-}" ] || cp "$OUT" "$DUMP_DIR/production-01.out"
SUMMARY=$(cat "$OUT")
grep -q '"active_release": "tx-0.3"' "$OUT" || fail "summary: tx-0.3 not active: $SUMMARY"
grep -q '"interests": 22' "$OUT" && grep -q '"topics": 257' "$OUT" && grep -q '"selectable_topics": 254' "$OUT" \
  && grep -q '"deprecated_topics": 3' "$OUT" && grep -q '"tx_0_2": "retired"' "$OUT" || fail "summary counts: $SUMMARY"
grep -q '"groups_c_d_still_off": true' "$OUT" || fail "summary: Groups C or D not off: $SUMMARY"
grep -q '"home_measurement_healthy": true' "$OUT" || fail "Home measurement not healthy: $SUMMARY"
[ "$(q "select count(*) from taxonomy.changes c join taxonomy.versions v on v.id = c.version_id where v.release = 'tx-0.3' and c.reason like 'SP-UX-002 v1.3 tx-0.3 activation copy:%'")" = 176 ] \
  || fail "the activation copy did not record 176 changes"
[ "$(q "select string_agg(jobname || ' ' || schedule || ' ' || command, '; ' order by jobname) from cron.job where jobname like 'ux13-%'")" = \
  "ux13-home-daily-check 47 5 * * * select ops.home_daily_check(); ux13-home-measure 23 5 * * * select analytics.home_measure()" ] \
  || fail "the Home jobs are not as expected: $(q "select string_agg(jobname, '; ') from cron.job")"
[ "$(q "select string_agg(jobname || ' ' || schedule || ' ' || command, '; ' order by jobname) from cron.job where jobname not like 'ux13-%'")" = "$JOBS0" ] \
  || fail "another scheduled job changed"
[ "$(q "select count(*) from ops.feature_switch_events where enabled and reason = '$REASON' and changed_by = 'founder:$F'")" = 7 ] \
  || fail "the seven switch changes are not recorded as the founder's with the reason"
for s in $AB; do [ "$(q "select enabled from ops.feature_switches where feature = '$s'")" = t ] || fail "$s is not on"; done
for s in ux13_home_suggestions; do [ "$(q "select enabled from ops.feature_switches where feature = '$s'")" = f ] || fail "$s is on"; done
[ "$(q "select count(*) from ops.feature_switches where feature in ('feedback_recognition', 'community_champions') and enabled")" = 0 ] || fail "a Group D switch is on"
[ "$(OTHER_SWITCHES)" = "$SW0" ] || fail "another switch changed"
[ "$(genuine)" = "$GENUINE" ] || fail "a genuine member, a point rule, a reward, launch or media setting changed (parts before | after: $GENUINE | $(genuine))"
SUB1=$(SUBJECTS)
[ "$SUB1" = "$SUB0" ] || fail "a subject's id, legacy slug or selectability changed for the sample queue: $SUB0 then $SUB1"
pass "on member Production: tx-0.3 loaded, copied (176) and activated; 22/257/254/3; two Home jobs once each (other jobs untouched); seven Group A and B switches on as the founder with the reason; Groups C and D off; no other switch, genuine member, rule, launch or media setting changed; all 22 subjects keep their ids and legacy slugs"

S1=$(state)
run $FILE || fail "it failed when run again: $(cat "$OUT")"
[ "$(state)" = "$S1" ] || fail "run again, it changed something"
[ "$(q "select count(*) from cron.job where jobname like 'ux13-%'")" = 2 ] || fail "run again, it duplicated a job"
pass "run again: nothing changed"
