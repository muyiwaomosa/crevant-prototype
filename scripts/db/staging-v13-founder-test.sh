#!/usr/bin/env bash
# TEST ONLY (a throwaway database of its own): the SP-UX-002 v1.3 Staging founder files
# (docs/sp-ux-002/v1.3/staging), run exactly as the founder runs them in the SQL editor (the whole file, one psql -f),
# on a database shaped like Staging: every migration recorded, one launch founder, tx-0.2 active, the launch gate
# closed, pg_cron stood in for, and the staging review fixture's accounts made by the real
# scripts/db/staging-review-fixture.sql (journey loyalty), plus genuine members with points, a qualification and
# accepted policies, who must never be touched. Run by scripts/db/test.sh.
#
# Proves, each refusal changing nothing:
#   * the tx-0.3 statement in both files is what scripts/taxonomy/load.mjs gives today;
#   * 01 refuses member Production (env_identity.marker), a database without the six v1.3 migrations, and one
#     without pg_cron; on Staging it loads, copies and activates tx-0.3 (22 interests, 257 topics, 254 selectable),
#     schedules the three jobs once each, turns the ten switches on through app_founder_set_switch with the reason
#     recorded, and changes no other switch, point rule, reward setting or genuine member; run again, it changes nothing;
#   * 02 refuses before 01, refuses member Production, refuses without the fixture accounts, and refuses when an
#     account it would act on is not a fixture account (a genuine member given a fixture creator's address); on
#     Staging it seeds the review content on fixture accounts only, recognises one item through
#     sim.feedback_recognition_award (50 points, not redeemable, a test account), opts the test accounts into
#     Champions and refreshes; genuine members' points, rewards eligibility, qualification and policy acceptance are
#     byte for byte unchanged; run again, it adds nothing;
#   * 03 removes what 02 made (the recognition reversed), leaves genuine members unchanged, and is harmless twice;
#     02 then seeds again.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database server}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run: throwaway databases only." >&2; exit 1 ;;
esac
DB=${V13_TEST_DB:-staging_v13_founder_test}
ADMIN="${DATABASE_URL%/*}/postgres"
URL="${DATABASE_URL%/*}/$DB"
D=docs/sp-ux-002/v1.3/staging
fail() { echo "FAIL: staging v1.3 founder files: $1" >&2; exit 1; }
pass() { echo "PASS: staging v1.3 founder files: $1"; }
OUT="$(mktemp)"
psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null
if [ -z "${KEEP_DB:-}" ]; then
  trap 'rm -f "$OUT"; psql "$ADMIN" -q -X -c "drop database if exists '"$DB"' with (force)" >/dev/null 2>&1 || true' EXIT
else
  trap 'rm -f "$OUT"' EXIT
fi
P=(psql "$URL" -v ON_ERROR_STOP=1 -q -X)
q() { "${P[@]}" -At -c "$1"; }
# A founder file, as the SQL editor runs it: the whole file, stopping at the first error.
run() { "${P[@]}" -f "$1" >"$OUT" 2>&1; }

node scripts/db/staging-v13-founder-sql.mjs --check >/dev/null || fail "the tx-0.3 load statement is out of date"
pass "the tx-0.3 load statement in tx-0.3-load.sql and 01 is exactly the loader's output"

# ---------------------------------------------------------------------------
# A database shaped like Staging.
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"; done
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
for f in supabase/migrations/*.sql; do q "insert into supabase_migrations.schema_migrations values ('$(basename "$f" | cut -d_ -f1)') on conflict do nothing" >/dev/null; done
# tx-0.2 active, as on Staging since the SP-MVP-EXT-001 configuration.
node scripts/taxonomy/load.mjs --sql --release tx-0.2 --reason "v1.3 founder test: tx-0.2 as on Staging" docs/sp-mvp-ext-001/taxonomy 2>/dev/null >"$OUT"
"${P[@]}" -f "$OUT" >/dev/null
q "select taxonomy.activate_version((select id from taxonomy.versions where release = 'tx-0.2'), 'v13-test', 'tx-0.2 as on Staging')" >/dev/null

# Genuine members (never test accounts): two members with redeemable and recognized points, one with a policy
# accepted. Everything about them is fingerprinted and must never change. The gate is opened for them by the local
# tests' own setup file, and closed again at once (Staging keeps it closed).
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
[ "$(q "select count(*) from ops.policy_acceptances where user_id = '00000000-0000-4000-8000-0000000a0001'")" -ge 1 ] || fail "test setup: no policy acceptance for the genuine member"
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "test setup: the launch gate is not closed"

# Everything about genuine members, and every rule, in one fingerprint.
genuine() { q "select md5(concat_ws('|',
  (select string_agg(row(l.*)::text, ',' order by l.id) from sim.points_ledger l where l.member_id in (select id from auth.users where coalesce(raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true')),
  (select string_agg(row(a.*)::text, ',' order by a.user_id) from ops.member_access a where a.user_id in (select id from auth.users where coalesce(raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true')),
  (select string_agg(row(p.*)::text, ',' order by p::text) from ops.policy_acceptances p where p.user_id in (select id from auth.users where coalesce(raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true')),
  (select string_agg(row(x.*)::text, ',' order by x::text) from sim.qualifications x where x.member_id in (select id from auth.users where coalesce(raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true')),
  (select string_agg(row(r.*)::text, ',' order by r.version, r.action) from sim.point_rules r),
  (select row(s.*)::text from sim.reward_settings s where s.id),
  (select string_agg(row(g.*)::text, ',' order by g.id) from sim.goal_versions g),
  (select string_agg(row(r.*)::text, ',' order by r::text) from ops.policy_requirements r),
  (select string_agg(sim.eligible_member(u.id)::text || sim.in_good_standing(u.id)::text, ',' order by u.id) from auth.users u where coalesce(raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true'),
  (select string_agg(coalesce(sim.earnings_summary(u.id)::text, ''), ',' order by u.id) from auth.users u where coalesce(raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true')))"; }
GENUINE=$(genuine)
OTHER_SWITCHES() { q "select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not like 'ux13_%' and feature not in ('feedback_recognition', 'community_champions')"; }
SW0=$(OTHER_SWITCHES)

# ---------------------------------------------------------------------------
# 01: refusals (each changes nothing), then the run.
state01() { q "select (select count(*) from taxonomy.versions), (select count(*) from ops.feature_switch_events), (select string_agg(feature, ',') from ops.feature_switches where enabled and (feature like 'ux13_%' or feature in ('feedback_recognition', 'community_champions')))"; }
S0=$(state01)
if run $D/01-staging-v13-activate.sql; then fail "01 ran without pg_cron"; fi
grep -q "pg_cron is not enabled" "$OUT" || fail "wrong refusal without pg_cron: $(cat "$OUT")"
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
select cron.schedule('ux13-home-measure', '0 0 * * *', 'select 1');
select cron.schedule('some-other-job', '*/5 * * * *', 'select 2');
SQL
q "create schema env_identity; create table env_identity.marker (id int)" >/dev/null
if run $D/01-staging-v13-activate.sql; then fail "01 ran on member Production"; fi
grep -q "member Production database" "$OUT" || fail "wrong refusal on member Production: $(cat "$OUT")"
q "drop schema env_identity cascade" >/dev/null
q "delete from supabase_migrations.schema_migrations where version = '20270126500000'" >/dev/null
if run $D/01-staging-v13-activate.sql; then fail "01 ran without the Champions migration recorded"; fi
grep -q "the v1.3 migrations 20270126500000 are not applied here" "$OUT" || fail "wrong refusal without a v1.3 migration: $(cat "$OUT")"
q "insert into supabase_migrations.schema_migrations values ('20270126500000')" >/dev/null
[ "$(state01)" = "$S0" ] || fail "a refused 01 changed something"
# 02 before 01.
if run $D/02-staging-v13-review-seed.sql; then fail "02 ran before 01"; fi
grep -q "refused" "$OUT" || fail "wrong refusal of 02 before 01: $(cat "$OUT")"
[ "$(state01)" = "$S0" ] || fail "a refused 02 changed something"
pass "01 and 02 refuse member Production, missing v1.3 migrations, missing pg_cron, and 02 before 01; nothing changed"

run $D/01-staging-v13-activate.sql || fail "01 failed on Staging: $(cat "$OUT")"
[ -z "${DUMP_DIR:-}" ] || cp "$OUT" "$DUMP_DIR/01.out"
SUMMARY=$(cat "$OUT")
grep -q '"active_release": "tx-0.3"' "$OUT" || fail "01 summary: tx-0.3 not active: $SUMMARY"
grep -q '"interests": 22' "$OUT" && grep -q '"topics": 257' "$OUT" && grep -q '"selectable_topics": 254' "$OUT" \
  && grep -q '"deprecated_topics": 3' "$OUT" && grep -q '"tx_0_2": "retired"' "$OUT" || fail "01 summary counts: $SUMMARY"
[ "$(q "select count(*) from taxonomy.changes c join taxonomy.versions v on v.id = c.version_id where v.release = 'tx-0.3' and c.action = 'activate' and c.reason = 'SP-UX-002 v1.3 tx-0.3 (approved Dec 9, 2026)' and c.changed_by = 'sql-editor'")" = 1 ] \
  || fail "the activation is not recorded with the reason"
[ "$(q "select count(*) from taxonomy.changes c join taxonomy.versions v on v.id = c.version_id where v.release = 'tx-0.3' and c.reason like 'SP-UX-002 v1.3 tx-0.3 activation copy:%'")" = 176 ] \
  || fail "the activation copy did not record 176 changes"
[ "$(q "select string_agg(jobname || ' ' || schedule || ' ' || command, '; ' order by jobname) from cron.job")" = \
  "some-other-job */5 * * * * select 2; ux13-champions-refresh 53 5 * * * select sim.champions_refresh(); ux13-home-daily-check 47 5 * * * select ops.home_daily_check(); ux13-home-measure 23 5 * * * select analytics.home_measure()" ] \
  || fail "the jobs are not as expected: $(q "select string_agg(jobname || ' ' || schedule, '; ') from cron.job")"
[ "$(q "select count(*) from ops.feature_switch_events where enabled and reason = 'SP-UX-002 v1.3 on Staging only (approved Dec 9, 2026)' and changed_by = 'founder:$F'")" = 10 ] \
  || fail "the ten switch changes are not recorded as the founder's with the reason"
[ "$(q "select count(*) from ops.feature_switches where enabled and (feature like 'ux13_%' or feature in ('feedback_recognition', 'community_champions'))")" = 10 ] || fail "not all ten switches on"
[ "$(OTHER_SWITCHES)" = "$SW0" ] || fail "01 changed another switch"
[ "$(genuine)" = "$GENUINE" ] || fail "01 changed a genuine member, a point rule or a reward setting"
grep -q '"home_measurement_healthy": true' "$OUT" || fail "Home measurement not healthy after 01: $SUMMARY"
pass "01 on Staging: tx-0.3 loaded, copied (176) and activated with the reason; 22/257/254/3; three jobs once each (another job untouched); ten switches on as the founder with the reason; nothing else changed"
S1=$(state01)
run $D/01-staging-v13-activate.sql || fail "01 failed when run again: $(cat "$OUT")"
[ "$(state01)" = "$S1" ] || fail "01 run again changed something"
[ "$(q "select count(*) from cron.job where jobname like 'ux13-%'")" = 3 ] || fail "01 run again duplicated a job"
pass "01 run again: nothing changed"

# ---------------------------------------------------------------------------
# 02. Without the fixture accounts it refuses; then the real staging review fixture makes them (journey loyalty).
S2() { q "select (select count(*) from auth.users), (select count(*) from social.posts), (select count(*) from ops.feedback), (select count(*) from sim.points_ledger), (select count(*) from social.follows)"; }
B=$(S2)
if run $D/02-staging-v13-review-seed.sql; then fail "02 ran without the fixture accounts"; fi
grep -q "Staging review fixture" "$OUT" || fail "wrong refusal without the fixture accounts: $(cat "$OUT")"
[ "$(S2)" = "$B" ] || fail "a refused 02 changed something: $B then $(S2)"
EMAIL=v13-supporter@example.test
STAGING_FOUNDER_ACCOUNT_ID=$F STAGING_FIXTURE_MEMBER_EMAIL=$EMAIL "${P[@]}" -v mode=seed -v journey=loyalty -f scripts/db/staging-review-fixture.sql >"$OUT" 2>&1 \
  || fail "the staging review fixture (loyalty) failed: $(cat "$OUT")"
[ "$(q "select count(*) from auth.users where raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 16 ] || fail "the fixture did not make its 16 accounts"
GENUINE=$(genuine)
SUP=$(q "select id from public.profiles where username = 'review_fixture_supporter'")

# A genuine account that carries a fixture name: 02 must refuse to act at all.
q "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-0000000a0003', 'genuine-three@example.test', now(), '{}')" >/dev/null
q "update public.profiles set username = 'review_fixture_c11', display_name = 'Genuine three' where id = '00000000-0000-4000-8000-0000000a0003'" >/dev/null
B=$(S2)
if run $D/02-staging-v13-review-seed.sql; then fail "02 ran with a genuine account named like a fixture account"; fi
grep -q "is not a fixture tester; the seed acts on test accounts only" "$OUT" || fail "wrong refusal for a genuine account with a fixture name: $(cat "$OUT")"
[ "$(S2)" = "$B" ] || fail "a refused 02 changed something: $B then $(S2)"
q "delete from auth.users where id = '00000000-0000-4000-8000-0000000a0003'" >/dev/null
B=$(S2)
# A fixture creator that is not a fixture tester (its membership given by someone else): refused.
C1=$(q "select id from auth.users where email = 'review-fixture-creator-1@staging-fixture.invalid'")
q "update ops.member_access set updated_by = 'someone-else' where user_id = '$C1'" >/dev/null
if run $D/02-staging-v13-review-seed.sql; then fail "02 ran with a fixture creator whose membership the fixture did not give"; fi
grep -q "refused, nothing changed" "$OUT" || fail "wrong refusal for a foreign membership: $(cat "$OUT")"
q "update ops.member_access set updated_by = 'staging-review-fixture' where user_id = '$C1'" >/dev/null
q "create schema env_identity; create table env_identity.marker (id int)" >/dev/null
if run $D/02-staging-v13-review-seed.sql; then fail "02 ran on member Production"; fi
grep -q "member Production database" "$OUT" || fail "wrong refusal of 02 on member Production: $(cat "$OUT")"
q "drop schema env_identity cascade" >/dev/null 2>&1
[ "$(S2)" = "$B" ] || fail "a refused 02 changed something: $B then $(S2)"
GENUINE=$(genuine)
pass "02 refuses without the fixture accounts, with a genuine account named like a fixture account, with a fixture account it did not make a tester, and on member Production; nothing changed"

GATE_EVENTS() { q "select count(*) filter (where action = 'external_access_opened') || ' ' || count(*) filter (where action = 'external_access_closed') from ops.member_launch_events where actor = 'staging-review-fixture'"; }
run $D/02-staging-v13-review-seed.sql || fail "02 failed on Staging: $(cat "$OUT")"
[ -z "${DUMP_DIR:-}" ] || cp "$OUT" "$DUMP_DIR/02.out"
grep -q '"genuine_members_unchanged": true' "$OUT" || fail "02 summary: $(cat "$OUT")"
NEW=$(q "select id from public.profiles where username = 'review_fixture_new'")
[ -n "$NEW" ] || fail "the new review member was not made"
[ "$(q "select (select count(*) from social.follows where follower_id = '$NEW') + (select count(*) from social.clique_members where fan_id = '$NEW') + (select count(*) from social.member_interest_nodes where member_id = '$NEW')")" = 0 ] || fail "the new review member has follows, Clique or interests"
[ "$(q "select cohort || ' ' || updated_by || ' ' || status from ops.member_access where user_id = '$NEW'")" = "tester staging-review-fixture active" ] || fail "the new review member is not a fixture tester"
[ "$(q "select lower(email) from auth.users where id = '$NEW'")" = "v13-supporter+v13new@example.test" ] || fail "the new review member's address is not the supporter's plus address"
[ "$(q "select count(*) || ' ' || count(*) filter (where clique) from (select f.creator_id, exists (select 1 from social.clique_members m where m.fan_id = f.follower_id and m.creator_id = f.creator_id and m.removed_at is null) clique from social.follows f where f.follower_id = '$SUP') x")" = "4 3" ] || fail "the established member does not follow 4 with 3 in its Clique"
[ "$(q "select count(*) from social.posts s join auth.users u on u.id = s.author_id where s.body like '%(Staging review content, test data.)' and u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 30 ] || fail "not 30 review posts by fixture creators"
[ "$(q "select count(distinct l.post_id) from intel.post_labels l join social.posts s on s.id = l.post_id where s.body like '%(Staging review content, test data.)' and l.source = 'creator' and l.facet = 'topic'")" = 30 ] || fail "not every review post is labelled with tx-0.3 topics"
[ "$(q "select max(n) from (select count(*) n from intel.post_labels l join social.posts s on s.id = l.post_id where s.body like '%(Staging review content, test data.)' and l.source = 'creator' and l.facet = 'topic' group by l.post_id) x")" = 3 ] || fail "no review post has 3 topics"
[ "$(q "select count(*) from auth.users u where u.email like 'review-fixture-creator-%' and social.is_new_creator(u.id) and (select count(*) from social.posts s where s.author_id = u.id) <= 3")" -ge 2 ] || fail "c09 and c10 do not count as new creators"
[ "$(q "select string_agg(status, ',' order by status) from ops.feedback where submitter_id = '$SUP'")" = "building,new,recognised" ] || fail "the established member's feedback statuses: $(q "select string_agg(status, ',') from ops.feedback where submitter_id = '$SUP'")"
[ "$(q "select string_agg(distinct status, ',' order by status) from ops.feedback where body like '%(Staging review, test data, ref %'")" = "accepted,building,linked,new,recognised" ] || fail "the feedback statuses are not all there"
[ "$(q "select sim.feedback_recognition_points('$SUP')::text")" = '{"awards": 1, "points": 50}' ] || fail "the supporter does not have 50 recognition points"
[ "$(q "select count(*) || ' ' || bool_and(not redeemable and not economy and status = 'recognized') from sim.points_ledger where action = 'feedback_recognition'")" = "1 true" ] || fail "the recognition entry is not one non-redeemable, non-economy recognized entry"
[ "$(q "select count(*) from sim.points_ledger l join auth.users u on u.id = l.member_id where l.action = 'feedback_recognition' and coalesce(u.raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true'")" = 0 ] || fail "recognition points on a genuine account"
[ "$(q "select count(*) from sim.recognition_awards w join auth.users u on u.id = w.member_id where u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 1 ] || fail "the award is not on the test account"
[ "$(q "select count(*) from social.champion_preferences where show_in_champions")" = 11 ] || fail "the 11 fixture accounts did not opt in to Champions"
[ "$(q "select count(*) from sim.champions_totals t join auth.users u on u.id = t.member_id where u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 0 ] || fail "a test account is counted in Champions"
[ "$(genuine)" = "$GENUINE" ] || fail "02 changed a genuine member's points, eligibility, qualification, membership or policy acceptance, or a rule"
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "02 left the launch gate open"
[ "$(GATE_EVENTS)" = "17 17" ] || fail "the gate openings are not paired: $(GATE_EVENTS)"
# Home, as the two review members see it.
home() { q "select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', false) is null; set role authenticated; select count(*) || ' ' || count(*) filter (where is_suggestion) || ' ' || count(*) filter (where reposted_by_id is not null) from public.app_home_page('all')" | tail -1; }
[ "$(home "$NEW")" = "18 18 0" ] || fail "the new member's Home is not 18 labelled suggestions: $(home "$NEW")"
read -r rows sugg reposts <<<"$(home "$SUP")"
[ "$sugg" -ge 1 ] && [ "$reposts" = 1 ] && [ "$rows" -gt "$sugg" ] || fail "the established member's Home: $rows rows, $sugg suggestions, $reposts reposts"
pass "02 on Staging: new review member (no follows, Clique or interests; Home all labelled suggestions); established member (4 follows, 3 in Clique, a repost, $sugg labelled suggestion(s) among $rows rows); 30 posts with 1 to 3 tx-0.3 topics; new creators; feedback in 5 statuses; 50 recognition points, not redeemable, on the test account only; 11 Champions opt-ins, no test account counted; genuine members and rules unchanged; gate as it began"

C02=$(q "select (select count(*) from auth.users), (select count(*) from social.posts), (select count(*) from ops.feedback), (select count(*) from sim.points_ledger), (select count(*) from social.follows), (select count(*) from intel.post_labels), (select count(*) from sim.recognition_awards), (select count(*) from social.member_interest_nodes)")
run $D/02-staging-v13-review-seed.sql || fail "02 failed when run again: $(cat "$OUT")"
[ "$(q "select (select count(*) from auth.users), (select count(*) from social.posts), (select count(*) from ops.feedback), (select count(*) from sim.points_ledger), (select count(*) from social.follows), (select count(*) from intel.post_labels), (select count(*) from sim.recognition_awards), (select count(*) from social.member_interest_nodes)")" = "$C02" ] || fail "02 run again added something"
pass "02 run again: nothing added"

# ---------------------------------------------------------------------------
# 03: removal, twice; then seed again; then the fixture's own remove takes the new review member with it.
run $D/03-staging-v13-review-seed-remove.sql || fail "03 failed: $(cat "$OUT")"
[ -z "${DUMP_DIR:-}" ] || cp "$OUT" "$DUMP_DIR/03.out"
[ "$(q "select count(*) from social.posts where deleted_at is null and body like '%(Staging review content, test data.)'")" = 0 ] || fail "review posts left after 03"
[ "$(q "select count(*) from auth.users where raw_user_meta_data ->> 'staging_v13_review' = 'true'")" = 0 ] || fail "the new review member is left after 03"
[ "$(q "select (sim.feedback_recognition_points('$SUP') ->> 'points')")" = 0 ] || fail "the recognition was not reversed"
[ "$(q "select string_agg(status, ',') from ops.feedback where body like '%(Staging review, test data, ref %'")" = verified ] || fail "feedback left after 03 is not just the verified, reversed item"
[ "$(q "select count(*) from social.follows where follower_id = '$SUP'") $(q "select count(*) from social.member_interest_nodes where member_id = '$SUP'") $(q "select count(*) from social.champion_preferences")" = "0 0 0" ] || fail "follows, interests or Champions opt-ins left after 03"
[ "$(genuine)" = "$GENUINE" ] || fail "03 changed a genuine member or a rule"
[ "$(q "select count(*) from auth.users where raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 16 ] || fail "03 touched the fixture's own accounts"
C03=$(q "select (select count(*) from auth.users), (select count(*) from social.posts where deleted_at is null), (select count(*) from ops.feedback), (select count(*) from sim.points_ledger), (select count(*) from social.follows)")
run $D/03-staging-v13-review-seed-remove.sql || fail "03 failed when run again: $(cat "$OUT")"
[ "$(q "select (select count(*) from auth.users), (select count(*) from social.posts where deleted_at is null), (select count(*) from ops.feedback), (select count(*) from sim.points_ledger), (select count(*) from social.follows)")" = "$C03" ] || fail "03 run again changed something"
pass "03 removes the review content (recognition reversed through sim.reverse, new member deleted), leaves the fixture accounts and genuine members unchanged, and is harmless twice"

if run $D/02-staging-v13-review-seed.sql; then fail "02 ran again within the member feedback limit's 10 minutes"; fi
grep -q "sent feedback in the last 10 minutes" "$OUT" || fail "wrong refusal within 10 minutes: $(cat "$OUT")"
# Ten minutes later (the test moves the kept item's time back rather than waiting).
q "update ops.feedback set created_at = created_at - interval '11 minutes' where submitter_id = '$SUP'" >/dev/null
run $D/02-staging-v13-review-seed.sql || fail "02 failed after a removal: $(cat "$OUT")"
[ "$(q "select sim.feedback_recognition_points('$SUP') ->> 'points'")" = 50 ] || fail "02 after a removal: no recognition"
[ "$(genuine)" = "$GENUINE" ] || fail "02 after a removal changed a genuine member"
STAGING_FOUNDER_ACCOUNT_ID=$F "${P[@]}" -v mode=remove -f scripts/db/staging-review-fixture.sql >"$OUT" 2>&1 || fail "the fixture's remove failed after the v1.3 seed: $(cat "$OUT")"
[ "$(q "select count(*) from auth.users where raw_user_meta_data ->> 'staging_review_fixture' = 'true'")" = 0 ] || fail "fixture accounts left after the fixture's remove"
[ "$(genuine)" = "$GENUINE" ] || fail "the fixture's remove changed a genuine member"
pass "02 seeds again after 03; the staging review fixture's own remove then deletes every fixture account, the new review member included; genuine members unchanged"

# ---------------------------------------------------------------------------
# The undo of 01, as README.md gives it: switches off as the founder, the jobs unscheduled, the taxonomy rollback;
# 01 then refuses (a rolled back tx-0.3 returns with the roll forward file, not with 01).
"${P[@]}" >/dev/null <<SQL
select set_config('request.jwt.claims', json_build_object('sub', '$F', 'role', 'authenticated')::text, false);
set role authenticated;
select public.app_founder_set_switch(f, false, 'SP-UX-002 v1.3 Staging undo')
from unnest(array['community_champions', 'feedback_recognition', 'ux13_home_suggestions', 'ux13_feedback', 'ux13_discover', 'ux13_my_interests',
                  'ux13_three_topics', 'ux13_layout', 'ux13_post_layout', 'ux13_navigation']) f;
reset role;
SQL
"${P[@]}" -c "select cron.unschedule(jobid) from cron.job where jobname in ('ux13-home-measure', 'ux13-home-daily-check', 'ux13-champions-refresh')" >/dev/null
"${P[@]}" -f scripts/db/taxonomy-rollback-to-tx02.sql >/dev/null 2>&1 || fail "the taxonomy rollback failed after 01"
[ "$(q "select release from taxonomy.versions where id = taxonomy.active_version()")" = tx-0.2 ] || fail "tx-0.2 is not active after the rollback"
[ "$(q "select count(*) from ops.feature_switches where enabled and (feature like 'ux13_%' or feature in ('feedback_recognition', 'community_champions'))")" = 0 ] || fail "a v1.3 switch is still on after the undo"
[ "$(q "select string_agg(jobname, ',') from cron.job")" = some-other-job ] || fail "the jobs are not unscheduled"
if run $D/01-staging-v13-activate.sql; then fail "01 ran after a taxonomy rollback"; fi
grep -q "taxonomy-roll-forward-to-tx03.sql" "$OUT" || fail "wrong refusal of 01 after a rollback: $(cat "$OUT")"
[ "$(OTHER_SWITCHES)" = "$SW0" ] && [ "$(genuine)" = "$GENUINE" ] || fail "the undo changed another switch or a genuine member"
pass "the undo of 01 (switches off, jobs unscheduled, taxonomy rollback) leaves everything else as it was; 01 then refuses and names the roll forward file"
