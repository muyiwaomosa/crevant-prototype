#!/usr/bin/env bash
# TEST ONLY (a throwaway database of its own): the SP-UX-002 v1.3 hosted acceptance accounts
# (scripts/db/staging-acceptance-ux13-accounts.sql), exactly as the workflow "Staging acceptance" (suite ux13) runs
# them, on a database shaped like staging with v1.3 ready (every v1.3 switch on, tx-0.3 loaded, activated and its
# activation copy made, Home measurement healthy, the loyalty activation done). Run by scripts/db/test.sh.
#
# Proves: check refuses, naming what is missing, while a switch is off, the taxonomy is not tx-0.3 or Home measurement
# is not healthy, changing nothing; it refuses member Production and another founder. seed makes the accounts with
# the run's password (never printed) and the content the journeys need (Home mixes the established members' page
# with labelled suggestions outside the Clique block, at most 1 in 5; a new member gets the cold start; the topics,
# feedback and Champions opt-in are there, and no recognition is awarded: nothing records the founder as an approver), and the existing removal
# (scripts/db/staging-acceptance-accounts.sql -v mode=remove) leaves every count as it was, apart from the records an
# account deletion always keeps (named below).
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database server}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run: throwaway databases only." >&2; exit 1 ;;
esac
DB="${UX13_ACCEPTANCE_TEST_DB:-staging_acceptance_ux13_test}"
ADMIN="${DATABASE_URL%/*}/postgres"
URL="${DATABASE_URL%/*}/$DB"
WORK="$(mktemp -d)"
fail() { echo "FAIL: staging acceptance ux13: $1" >&2; exit 1; }
psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" -c "create database $DB"
cleanup() {
  rm -rf "$WORK"
  [ -n "${KEEP_DB:-}" ] || psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" >/dev/null 2>&1 || true
}
trap cleanup EXIT
P=(psql "$URL" -v ON_ERROR_STOP=1 -q -X)
q() { "${P[@]}" -At -c "$1"; }

# A database shaped like staging (as scripts/db/staging-acceptance-test.sh makes it), then v1.3 made ready as
# 10-STAGING-READINESS.md section 3 leaves it.
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"; done
F=00000000-0000-4000-8000-00000000f001
O=00000000-0000-4000-8000-00000000f0a1
"${P[@]}" >/dev/null <<SQL
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key);
create schema if not exists cron;
create table if not exists cron.job (jobname text, schedule text, active boolean);
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
alter table auth.users add column if not exists encrypted_password text, add column if not exists banned_until timestamptz,
  add column if not exists aud text, add column if not exists role text, add column if not exists raw_app_meta_data jsonb,
  add column if not exists updated_at timestamptz;
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  provider_id text not null, provider text not null, identity_data jsonb not null, created_at timestamptz, updated_at timestamptz,
  unique (provider_id, provider));
alter table auth.identities owner to supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$F', 'ux13-founder@example.test', now(), '{}');
update public.profiles p set username = 'ux13_founder', display_name = 'Test founder' where p.id = '$F';
update ops.member_launch_settings set founder_user_id = '$F' where id;
select ops.grant_member_access('$F', 'founder', 'staging-acceptance-ux13-test');
insert into ops.age_attestations (user_id, wording_version, source) values ('$F', 'adult-v1', 'test') on conflict do nothing;
-- Another member's account and post (not a run account): the seed and the removal never touch them.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$O', 'ux13-other@example.test', now(), '{}');
update public.profiles p set username = 'ux13_other', display_name = 'Other member' where p.id = '$O';
insert into social.posts (author_id, body) values ('$O', 'Another member''s post.');
update ops.feature_switches set enabled = true where feature in ('sharing', 'progression');
update sim.reward_settings set paused = false where id;
SQL
for f in supabase/migrations/*.sql; do q "insert into supabase_migrations.schema_migrations values ('$(basename "$f" | cut -d_ -f1)') on conflict do nothing" >/dev/null; done
psql "$URL" -X -q -f scripts/db/staging-loyalty-activate.sql >/dev/null 2>&1 || fail "the loyalty activation"
node scripts/taxonomy/load.mjs --sql --reason "ux13 acceptance test" docs/sp-ux-002/v1.3/taxonomy 2>/dev/null >"$WORK/tx03.sql" || fail "the tx-0.3 seed did not load"
"${P[@]}" -f "$WORK/tx03.sql" >/dev/null
"${P[@]}" -f scripts/db/taxonomy-tx03-activation-copy.sql >/dev/null 2>&1 || fail "the tx-0.3 activation copy"
q "select taxonomy.activate_version((select max(id) from taxonomy.versions where release = 'tx-0.3'), 'test', 'ux13 acceptance test')" >/dev/null
[ "$(q "select release from taxonomy.versions where id = taxonomy.active_version()")" = tx-0.3 ] || fail "tx-0.3 is not active"
SWITCHES="'ux13_navigation','ux13_post_layout','ux13_layout','ux13_three_topics','ux13_my_interests','ux13_discover','ux13_feedback','ux13_home_suggestions','feedback_recognition','community_champions','creator_profiles'"

# Every table's row count, and the controls in force (switches, launch gate, reward settings).
state() {
  q "select string_agg(format('%s.%s=%s', n.nspname, c.relname,
            (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text),
          E'\n' order by n.nspname, c.relname)
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_'"
  q "select md5(string_agg(t, '|' order by t)) from (
       select (to_jsonb(s) - 'updated_at' - 'updated_by')::text t from ops.member_launch_settings s union all select row(f.*)::text from ops.feature_switches f
       union all select row(r.*)::text from sim.reward_settings r union all select row(x.*)::text from ops.ux13_settings x) z"
}
PW="ux13-test-$(openssl rand -hex 12)"
ux() { STAGING_FOUNDER_ACCOUNT_ID="${3:-$F}" STAGING_ACCEPTANCE_PASSWORD="$2" psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" \
       -f scripts/db/staging-acceptance-ux13-accounts.sql 2>&1; }
acc() { STAGING_FOUNDER_ACCOUNT_ID="$F" psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=remove -f scripts/db/staging-acceptance-accounts.sql 2>&1; }

# 1. Not ready: every switch off, measurement never run. check and seed refuse, naming all of it, changing nothing.
before=$(state)
out=$(ux check "" || true)
grep -q "refused: not ready for the SP-UX-002 v1.3 hosted acceptance: switches off: ux13_navigation, ux13_post_layout, ux13_layout, ux13_three_topics, ux13_my_interests, ux13_discover, ux13_feedback, ux13_home_suggestions, feedback_recognition, community_champions, creator_profiles; Home measurement is not healthy" <<<"$out" \
  || fail "check did not name every switch off and the measurement: $out"
out=$(ux seed "$PW" || true)
grep -q "refused: not ready for the SP-UX-002 v1.3 hosted acceptance" <<<"$out" || fail "seed did not refuse while not ready"
! grep -qF "$PW" <<<"$out" || fail "a refused seed printed the password"
[ "$(state)" = "$before" ] || fail "a refusal changed something"
# Ready, but the taxonomy is not tx-0.3.
q "update ops.feature_switches set enabled = true where feature in ($SWITCHES)" >/dev/null
q "update ops.ux13_settings set measure_home = true where id; insert into analytics.home_measure_runs (through_day, posts, ok) values (current_date - 1, 0, true)" >/dev/null
TX03=$(q "select taxonomy.active_version()")
q "update taxonomy.versions set status = 'retired' where id = $TX03" >/dev/null 2>&1 || true
if [ "$(q "select taxonomy.active_version() is distinct from $TX03")" = t ]; then
  out=$(ux check "" || true)
  grep -q "the active taxonomy is .*, not tx-0.3" <<<"$out" || fail "check did not refuse another taxonomy: $out"
  q "update taxonomy.versions set status = 'active' where id = $TX03" >/dev/null
fi
[ "$(q "select taxonomy.active_version()")" = "$TX03" ] || fail "tx-0.3 is not active again"
q "update ops.feature_switches set enabled = false where feature = 'community_champions'" >/dev/null
out=$(ux check "" || true)
grep -q "switches off: community_champions$\|switches off: community_champions;" <<<"$out" || grep -q "switches off: community_champions" <<<"$out" || fail "check did not name the one switch off: $out"
q "update ops.feature_switches set enabled = true where feature = 'community_champions'" >/dev/null
out=$(ux check "" 00000000-0000-4000-8000-0000000000aa || true)
grep -q "refused: this database's launch founder is not the staging founder account" <<<"$out" || fail "check did not refuse another founder"
out=$(ux check "") || fail "check refused a ready database: $out"
grep -q "STAGING ACCEPTANCE UX13: READY" <<<"$out" || fail "check did not report ready: $out"
echo "PASS: check refuses, naming every switch off, another taxonomy and unhealthy Home measurement, and another founder; changes nothing"

# 1b. Package A (-v purpose=pkga): its own readiness. Refuses while its switches are off, naming them; ready once they
# are on, whatever the v1.3-only switches and Home measurement; an unknown purpose is refused. Changes nothing.
uxp() { STAGING_FOUNDER_ACCOUNT_ID="$F" STAGING_ACCEPTANCE_PASSWORD="" psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v purpose="$1" \
        -f scripts/db/staging-acceptance-ux13-accounts.sql 2>&1; }
before=$(state)
out=$(uxp pkga || true)
grep -q "refused: not ready for the SP-PRODUCT-003 Package A hosted checks: switches off: my_split_tabs, membership_interest, repost_mutes" <<<"$out" \
  || fail "pkga check did not name the Package A switches off: $out"
out=$(uxp other || true)
grep -q "refused: -v purpose must be ux13 (the default), pkga, pkgbf or sp005" <<<"$out" || fail "an unknown purpose was not refused: $out"
[ "$(state)" = "$before" ] || fail "a pkga refusal changed something"
q "update ops.feature_switches set enabled = true where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes')" >/dev/null
q "update ops.feature_switches set enabled = false where feature = 'community_champions'" >/dev/null
out=$(uxp pkga) || fail "pkga check refused while Package A is ready: $out"
grep -q "STAGING ACCEPTANCE PACKAGE A: READY" <<<"$out" || fail "pkga check did not report ready: $out"
q "update ops.feature_switches set enabled = true where feature = 'community_champions'" >/dev/null
q "update ops.feature_switches set enabled = false where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes')" >/dev/null
echo "PASS: purpose pkga checks Package A's own readiness (its switches named while off; ready without the v1.3-only switches); an unknown purpose is refused; changes nothing"

# 1c. Packages B to F (-v purpose=pkgbf): refuses while the four member switches are off, naming them; ready once they
# are on, whatever the v1.3-only switches and the shadow engine; changes nothing.
before=$(state)
out=$(uxp pkgbf || true)
grep -q "refused: not ready for the SP-PRODUCT-003 Package B to F hosted checks: switches off: reactions, conversations, activity_centre, pilot_split" <<<"$out" \
  || fail "pkgbf check did not name the switches off: $out"
[ "$(state)" = "$before" ] || fail "a pkgbf refusal changed something"
q "update ops.feature_switches set enabled = true where feature in ('reactions', 'conversations', 'activity_centre', 'pilot_split')" >/dev/null
q "update ops.feature_switches set enabled = false where feature in ('community_champions', 'shadow_engine')" >/dev/null
out=$(uxp pkgbf) || fail "pkgbf check refused while ready: $out"
grep -q "STAGING ACCEPTANCE PACKAGES B TO F: READY" <<<"$out" || fail "pkgbf check did not report ready: $out"
q "update ops.feature_switches set enabled = true where feature = 'community_champions'" >/dev/null
q "update ops.feature_switches set enabled = false where feature in ('reactions', 'conversations', 'activity_centre', 'pilot_split')" >/dev/null
echo "PASS: purpose pkgbf checks the B to F readiness (the member switches named while off; ready without the v1.3-only switches or the shadow engine); changes nothing"

# 2. Seed.
before=$(state)
out=$(ux seed short) && fail "seed accepted a short password"
grep -q "refused: give the run's password" <<<"$out" || fail "seed did not refuse a short password"
out=$(ux seed "$PW") || fail "seed: $(tail -5 <<<"$out")"
! grep -qF "$PW" <<<"$out" || fail "seed printed the password"
grep -q "STAGING ACCEPTANCE UX13 ACCOUNTS: SEEDED 12 accounts" <<<"$out" || fail "seed did not report its accounts: $out"
! grep -q "RECOGNITION" <<<"$out" || fail "seed reports a recognition: $(grep RECOGNITION <<<"$out")"
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "the gate is not closed after seed"
[ "$(q "select count(*) from auth.users u where u.email like 'acceptance-ux13-%@staging-acceptance.invalid'
          and u.raw_user_meta_data ->> 'staging_acceptance' = 'true' and u.encrypted_password = extensions.crypt('$PW', u.encrypted_password)
          and u.banned_until is null and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email')")" = 4 ] \
  || fail "the four members who sign in cannot all sign in with the run's password"
[ "$(q "select count(*) from auth.users u join ops.member_access a on a.user_id = u.id where u.email like 'acceptance-ux13-%'
        and a.cohort = 'tester' and a.updated_by = 'staging-acceptance'")" = 12 ] || fail "not every run account is a tester member"
[ "$(q "select count(*) from auth.users where email like 'acceptance-ux13-%' and banned_until is not null")" = 8 ] || fail "the creators are not banned in Auth"
id() { q "select id from auth.users where email = 'acceptance-ux13-$1@staging-acceptance.invalid'"; }
as() { q "select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', false); set role authenticated; select $2" | tail -1; }
for vp in mobile desktop; do
  M=$(id established-$vp)
  # Home: the established page mixes, every suggestion labelled, none in the unseen Clique block, at most 1 in 5.
  home=$(as "$M" "coalesce(jsonb_agg(jsonb_build_object('a', h.author_username, 's', coalesce(h.is_suggestion, false), 'l', h.suggestion_label) order by h.ordinality), '[]')
                 from public.app_home_page('all', null, null, 20) with ordinality h")
  [ "$(jq '[.[] | select(.s)] | length' <<<"$home")" -ge 1 ] || fail "$vp established Home has no suggestion: $home"
  [ "$(jq '[.[] | select(.s and (.l | test("^Suggested for you")))] | length == ([.[] | select(.s)] | length)' <<<"$home")" = true ] || fail "$vp an unlabelled suggestion"
  [ "$(jq '[.[] | select(.s)] | map(.a) | all(test("^acceptance_ux13_(grace|maya|followed_)") | not)' <<<"$home")" = true ] \
    || fail "$vp a suggestion from someone followed: $home"
  [ "$(as "$M" "count(*) from public.app_home_priority(10)")" = 2 ] || fail "$vp the Clique block is not the two unseen Clique posts"
  [ "$(as "$M" "(public.app_my_interests() -> 'nodes')::text ~ 'top.football'")" = t ] || fail "$vp My Interests has no Football (Soccer)"
  [ "$(as "$M" "(public.app_champions('week') ->> 'show_in_champions')")" = true ] || fail "$vp Champions opt-in is off"
  [ "$(as "$M" "string_agg(status, ',' order by status) from public.app_my_feedback(50)")" = "accepted,linked,verified" ] || fail "$vp feedback statuses"
  [ "$(q "select count(*) from sim.points_ledger where member_id = '$M'")" = 0 ] || fail "$vp the seed wrote points"
  [ "$(as "$M" "count(*) from public.app_topic_posts('top.football')")" -ge 6 ] || fail "$vp the Football (Soccer) topic page has no posts"
  [ "$(as "$M" "(public.app_search_all('foot') -> 'creators')::text ~ 'acceptance_ux13_kofi_foot'")" = t ] || fail "$vp search \"foot\" does not find Kofi"
  N=$(id new-$vp)
  cold=$(as "$N" "coalesce(jsonb_agg(jsonb_build_object('s', coalesce(h.is_suggestion, false), 'd', h.divider) order by h.ordinality), '[]')
                 from public.app_home_page('all', null, null, 20) with ordinality h")
  [ "$(jq 'length > 0 and all(.s) and .[0].d == "Picked for you"' <<<"$cold")" = true ] || fail "$vp the new member's Home is not the cold start: $cold"
done
# No recognition award and no approval of any kind: nothing records the founder as having approved anything.
[ "$(q "select (select count(*) from sim.recognition_awards) + (select count(*) from ops.feedback where status = 'recognised')
              + (select count(*) from ops.feedback_actions where to_status = 'recognised')")" = 0 ] || fail "the seed awarded a recognition"
# Nothing on another member's account: their post and profile as they were.
[ "$(q "select count(*) from social.follows where follower_id = '$O' or creator_id = '$O'")" = 0 ] || fail "the seed touched another member"
echo "PASS: seed makes 12 marked tester accounts (4 sign in with the run's password, never printed), a mixed Home with labelled suggestions outside the Clique block, the cold start, topics, feedback (no recognition award) and the Champions opt-in"

out=$(ux seed "$PW" || true)
grep -q "refused: acceptance accounts are already here" <<<"$out" || fail "a second seed did not refuse"

# 3. Removal, as the workflow does it (the existing remove), leaves every count as it was apart from what an account
# deletion always keeps, by design: the deletion register (one row per account, 12), the membership audit trail
# (granted, then removed, 24), the gate's recorded open and close pair (2), the feedback status history under the
# acceptance's own label (6: linked, accepted and verified for each established member; no foreign key), and the
# product events (test data, actor cleared). No points are written, so no ledger row or balance closure is kept.
out=$(acc) || fail "remove: $(tail -3 <<<"$out")"
grep -q "STAGING ACCEPTANCE ACCOUNTS: REMOVED; acceptance accounts left: 0" <<<"$out" || fail "remove did not report: $out"
after=$(state)
[ "$(tail -1 <<<"$after")" = "$(tail -1 <<<"$before")" ] || fail "seed then remove changed a control in force"
[ -z "${UX13_TEST_VERBOSE:-}" ] || { echo "kept after removal:"; diff <(sed '$d' <<<"$before") <(sed '$d' <<<"$after") || true; }
events=$(( $(grep '^analytics.events=' <<<"$after" | cut -d= -f2) - $(grep '^analytics.events=' <<<"$before" | cut -d= -f2) ))
expected=$(sed '$d' <<<"$before" | awk -F= -v OFS== -v ev="$events" '
  $1 == "ops.deletion_register" { $2 += 12 } $1 == "ops.member_access_events" { $2 += 24 }
  $1 == "ops.member_launch_events" { $2 += 2 } $1 == "ops.feedback_actions" { $2 += 6 }
  $1 == "analytics.events" { $2 += ev } { print }')
[ "$(sed '$d' <<<"$after")" = "$expected" ] || { diff <(echo "$expected") <(sed '$d' <<<"$after") >&2 || true; fail "seed then remove left something behind"; }
[ "$(q "select count(*) from (select * from analytics.events order by id desc limit $events) e where e.actor_id is not null or e.data_class <> 'test'")" = 0 ] \
  || fail "the kept product events are not test data with their actor cleared"
[ "$(q "select (select count(*) from social.posts where body like '%(Staging acceptance test data, removed after each run.)')
              + (select count(*) from ops.feedback where body like '%(Staging acceptance test data.)')
              + (select count(*) from sim.recognition_awards) + (select count(*) from social.champion_preferences)
              + (select count(*) from social.member_interest_nodes n join auth.users u on u.id = n.member_id where u.email like '%staging-acceptance%')")" = 0 ] \
  || fail "run content is still there after remove"
[ "$(q "select count(*) from social.posts where author_id = '$O'")" = 1 ] || fail "remove touched another member's post"
[ "$(q "select count(*) from ops.feedback_actions where actor_label = 'staging-acceptance' and actor_id is null")" = 6 ] \
  || fail "the kept feedback history is not the run's 6 status changes under its own label"
echo "PASS: the existing removal removes the ux13 accounts and their content; only the records an account deletion keeps remain"

# 3b. The pkgbf seed: the same accounts, and one comment by Grace on each established member's latest post (none
# otherwise, as section 2 showed); the existing removal takes them with the accounts.
[ "$(q "select count(*) from social.comments c join auth.users u on u.id = c.author_id where u.email like 'acceptance-ux13-%'")" = 0 ] || fail "comments are left before the pkgbf seed"
q "update ops.feature_switches set enabled = true where feature in ('reactions', 'conversations', 'activity_centre', 'pilot_split')" >/dev/null
out=$(STAGING_FOUNDER_ACCOUNT_ID="$F" STAGING_ACCEPTANCE_PASSWORD="$PW" psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=seed -v purpose=pkgbf \
        -f scripts/db/staging-acceptance-ux13-accounts.sql 2>&1) || fail "pkgbf seed: $(tail -5 <<<"$out")"
! grep -qF "$PW" <<<"$out" || fail "the pkgbf seed printed the password"
[ "$(q "select count(*) from social.comments c join public.profiles g on g.id = c.author_id and g.username = 'acceptance_ux13_grace'
        join social.posts p on p.id = c.post_id join public.profiles a on a.id = p.author_id and a.username like 'acceptance_ux13_ama_%'
        where p.body like 'Ama: Saturday''s match%' and c.body like '%(Staging acceptance test data.)'")" = 2 ] || fail "Grace did not comment once on each member's post"
for vp in mobile desktop; do
  M=$(q "select id from public.profiles where username = 'acceptance_ux13_ama_$vp'")
  [ "$(as "$M" "(public.app_activity_summary() ->> 'new')::int >= 1")" = t ] || fail "$vp the member's bell counts nothing"
  [ "$(as "$M" "public.app_my_pilot_split() ->> 'config_version' is not null")" = t ] || fail "$vp the member cannot open the pilot view"
done
out=$(acc) || fail "remove after the pkgbf seed: $(tail -3 <<<"$out")"
grep -q "STAGING ACCEPTANCE ACCOUNTS: REMOVED; acceptance accounts left: 0" <<<"$out" || fail "remove after the pkgbf seed did not report: $out"
[ "$(q "select count(*) from social.comments where body like '%(Staging acceptance test data.)'")" = 0 ] || fail "Grace's comments are left after remove"
q "update ops.feature_switches set enabled = false where feature in ('reactions', 'conversations', 'activity_centre', 'pilot_split')" >/dev/null
echo "PASS: the pkgbf seed adds one comment by Grace on each member's post (a new notification; the pilot view opens); the existing removal takes them with the accounts"

# 3c. The sp005 seed (SP-PRODUCT-005 screenshots): ready with every SP-PRODUCT-005 switch off (the before set), refused
# only for what the seed itself needs; it changes no switch. Maya's reaction and Grace's comments only while reactions
# and conversations are on; the Champions opt-in only while community_champions is on; all removed with the accounts.
SP005="'reaction_identity','profile_reactions','activity_feed','split_journey','guide_v2','champions_periods','live_points','reaction_permanence','founder_intelligence','sequenced_mentions'"
q "update ops.feature_switches set enabled = false where feature in ($SP005)" >/dev/null
sp() { STAGING_FOUNDER_ACCOUNT_ID="$F" STAGING_ACCEPTANCE_PASSWORD="$PW" psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v purpose=sp005 \
       -f scripts/db/staging-acceptance-ux13-accounts.sql 2>&1; }
switches() { q "select md5(string_agg(row(f.*)::text, '|' order by f.feature)) from ops.feature_switches f"; }
sw0=$(switches)
out=$(sp check) || fail "sp005 check refused with every SP-PRODUCT-005 switch off: $out"
grep -q "STAGING ACCEPTANCE SP-PRODUCT-005: READY" <<<"$out" || fail "sp005 check did not report ready: $out"
# The leaderboard's notice state for the hosted run, read only: awaiting until the founder records a version, then recorded.
[ "$(q "select count(*) from ops.champions_privacy_versions")" = 0 ] || fail "a leaderboard notice version is recorded before the test records one"
grep -qx "SP005 CHAMPIONS NOTICE: awaiting" <<<"$out" || fail "sp005 check did not report the notice as awaiting the founder: $out"
q "select ops.set_champions_privacy_versions('staging-acceptance-ux13-test', array['1.6-interim'], 'test')" >/dev/null
cpv=$(q "select md5(string_agg(row(v.*)::text, '|' order by v.version)) from ops.champions_privacy_versions v")
out=$(sp check) || fail "sp005 check refused with a notice version recorded: $out"
grep -qx "SP005 CHAMPIONS NOTICE: recorded" <<<"$out" || fail "sp005 check did not report the notice as recorded: $out"
! grep -q "1.6-interim" <<<"$out" || fail "sp005 check printed the recorded notice version"
[ "$(q "select md5(string_agg(row(v.*)::text, '|' order by v.version)) from ops.champions_privacy_versions v")" = "$cpv" ] || fail "sp005 check changed the notice versions"
q "select ops.set_champions_privacy_versions('staging-acceptance-ux13-test', array[]::text[], 'test')" >/dev/null
q "update ops.feature_switches set enabled = false where feature = 'ux13_feedback'" >/dev/null
out=$(sp check || true)
grep -q "refused: not ready for the SP-PRODUCT-005 hosted screenshots: switches the seed needs are off: ux13_feedback" <<<"$out" || fail "sp005 check did not name the seed's switch: $out"
q "update ops.feature_switches set enabled = true where feature = 'ux13_feedback'" >/dev/null
sw0=$(switches)
# reactions, conversations and community_champions off: no reaction, no comment, no opt-in.
q "update ops.feature_switches set enabled = false where feature in ('reactions', 'conversations', 'community_champions')" >/dev/null
sw1=$(switches)
out=$(sp seed) || fail "sp005 seed (reactions off): $(tail -5 <<<"$out")"
! grep -qF "$PW" <<<"$out" || fail "the sp005 seed printed the password"
[ "$(switches)" = "$sw1" ] || fail "the sp005 seed changed a switch"
[ "$(q "select (select count(*) from social.reactions r join auth.users u on u.id = r.reactor_id where u.email like 'acceptance-ux13-%')
              + (select count(*) from social.comments c join auth.users u on u.id = c.author_id where u.email like 'acceptance-ux13-%')
              + (select count(*) from social.champion_preferences)")" = 0 ] || fail "the sp005 seed made a reaction, comment or opt-in while their switches were off"
out=$(acc) || fail "remove after the sp005 seed: $(tail -3 <<<"$out")"
# reactions, conversations and community_champions on: Maya reacts to Grace's latest post, Grace comments on each member's.
q "update ops.feature_switches set enabled = true where feature in ('reactions', 'conversations', 'community_champions')" >/dev/null
sw1=$(switches)
out=$(sp seed) || fail "sp005 seed: $(tail -5 <<<"$out")"
[ "$(switches)" = "$sw1" ] || fail "the sp005 seed changed a switch"
[ "$(q "select count(*) from social.reactions r join public.profiles m on m.id = r.reactor_id and m.username = 'acceptance_ux13_maya'
        join public.profiles g on g.id = r.original_creator_id and g.username = 'acceptance_ux13_grace'
        join social.posts o on o.id = r.original_post_id and o.body like 'Grace: rehearsal notes%'
        join social.posts t on t.id = r.post_id and t.body like '%(Staging acceptance test data, removed after each run.)'")" = 1 ] || fail "Maya did not react once to Grace's latest post"
[ "$(q "select count(*) from social.comments c join public.profiles g on g.id = c.author_id and g.username = 'acceptance_ux13_grace'
        where c.body like '%(Staging acceptance test data.)'")" = 2 ] || fail "Grace did not comment once on each member's post (sp005)"
M=$(q "select id from public.profiles where username = 'acceptance_ux13_ama_mobile'")
[ "$(as "$M" "exists (select 1 from public.app_home_feed_page('all', null, null, 5) h where h.author_username = 'acceptance_ux13_maya' and h.body like 'Maya: this is exactly%')")" = t ] \
  || fail "Maya's reaction is not on the first page of the member's Home (sp005)"
[ "$(q "select count(*) from social.champion_preferences")" = 2 ] || fail "the Champions opt-in is missing (sp005)"
out=$(acc) || fail "remove after the sp005 seed: $(tail -3 <<<"$out")"
grep -q "STAGING ACCEPTANCE ACCOUNTS: REMOVED; acceptance accounts left: 0" <<<"$out" || fail "remove after the sp005 seed did not report: $out"
[ "$(q "select (select count(*) from social.posts where body like '%(Staging acceptance test data, removed after each run.)')
              + (select count(*) from social.comments where body like '%(Staging acceptance test data.)')
              + (select count(*) from social.reactions r join social.posts t on t.id = r.post_id where t.body like '%(Staging acceptance test data%')")" = 0 ] \
  || fail "the sp005 reaction or comments are left after remove"
q "update ops.feature_switches set enabled = false where feature in ('reactions', 'conversations')" >/dev/null
[ "$(switches)" = "$sw0" ] || fail "the switches are not as the sp005 section found them"
echo "PASS: the sp005 seed is ready with every SP-PRODUCT-005 switch off and changes no switch; its check reports the leaderboard notice as awaiting the founder, then recorded, never printing or changing a version; Maya's reaction and Grace's comments only while reactions and conversations are on; the existing removal takes them"

# 4. Never on member Production.
q "create schema if not exists env_identity; create table if not exists env_identity.marker (id boolean primary key)" >/dev/null
before=$(state)
out=$(ux check "" || true)
grep -q "refused: this is the member Production database" <<<"$out" || fail "check did not refuse member Production"
out=$(ux seed "$PW" || true)
grep -q "refused: this is the member Production database" <<<"$out" || fail "seed did not refuse member Production"
[ "$(state)" = "$before" ] || fail "a Production refusal changed something"
echo "PASS: check and seed refuse member Production, changing nothing"
echo "Staging acceptance ux13 checks passed"
