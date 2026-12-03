#!/usr/bin/env bash
# Rehearses the out of order release of 20261225000000 (the official Splitpost
# account) on a LOCAL Supabase stack shaped like member Production, with
# representative data. Never a hosted project.
# docs/sp-mvp-ext-001/26-OFFICIAL-ACCOUNT-RELEASE.md section 6 is the evidence.
#
#   1. A new stack with no migrations; the identity marker is provisioned first,
#      as on member Production; then `supabase db push` of member Production's
#      applied set (the member subset through appliedThrough, held ones left
#      out); the waitlist logins locked; the launch gate opened for tests.
#   2. Representative data (scripts/db/members-out-of-order-release-fixture.sql):
#      40 accounts, posts, follows, likes, comments, saves, reposts, shares,
#      Cliques, Connection Points, first-time setup, waitlist rows.
#   3. The pinned CLI refuses to push it (out of order) without --include-all.
#   4. Refusals on the database: a wrong phrase, a missing phrase, another
#      version, a non-member-Production URL, a partial earlier change (an object
#      it creates already exists), drift (a replaced function changed by hand),
#      a missing base migration, a concurrent record; each changes nothing.
#   5. A failure inside the transaction (injected before commit) leaves the
#      schema, the data and the history exactly as before.
#   6. apply: the data is unchanged (checksums, waitlist rows included); a
#      second apply is a no-op; the CLI then has nothing out of order.
#   7. rollback-verify, rollback: the schema is byte for byte the pre-release
#      dump and the data unchanged; then apply again.
#   8. Member checks: in the window before the recording PR the pending list
#      fails closed ("the hold was bypassed"); with the recording PR's lists,
#      scripts/db/members-run-checks.sh --require-all passes (001 and every
#      shared check, 041 included) once the waitlist rows are removed.
#   9. Behaviour with existing data: a name that reads as "splitpost" is kept,
#      a new one refused; the official account set up locally (never on member
#      Production without its own authorization); members who finished setup
#      before are not followed to it; a member finishing setup now is; Home
#      leaves official posts out; no Connection Points for interactions with
#      it. Rollback then refuses (its records exist).
#  10. The round 2 ten on top: released with the recording lists, pushed by
#      the pinned CLI WITHOUT --include-all (only the ten pending), then
#      members-run-checks.sh --require-all (059 to 074 run). Rollback refuses
#      (a dependent migration is recorded).
#  11. The same stack reset and built in version order from the same set: its
#      schema equals the out of order one.
#
# Settings: OOR_PROJECT_ID (splitpost-oor), OOR_PORT_SHIFT (7400), OOR_KEEP=1
# leaves the stack running. Requires Docker, psql, Node 22 and the pinned
# Supabase CLI.
set -uo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"
PROJECT_ID="${OOR_PROJECT_ID:-splitpost-oor}"
SHIFT="${OOR_PORT_SHIFT:-7400}"
case "$PROJECT_ID" in
  crevant-prototype|crevant-m4|crevant-compat|splitpost-prodcompat) echo "Refusing: $PROJECT_ID is another stack's project id" >&2; exit 1 ;;
esac
[[ "$SHIFT" =~ ^[0-9]+$ ]] || { echo "OOR_PORT_SHIFT must be a number" >&2; exit 1; }
expected_cli="${SUPABASE_CLI_VERSION:-2.122.1}"
[ "$(supabase --version | tr -d '[:space:]')" = "$expected_cli" ] || { echo "Expected Supabase CLI $expected_cli" >&2; exit 1; }

V=20261225000000
PHRASE='RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER'
RB_PHRASE='REMOVE 20261225000000 FROM MEMBER PRODUCTION'
TEN="20270104000000 20270104100000 20270104200000 20270105000000 20270106000000 20270106500000 20270108000000 20270109000000 20270110000000 20270111000000"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/oor-rehearsal.XXXXXX")"
SB=(supabase --workdir "$WORK/stack")
pass=0; failed=0
ok()  { echo "PASS  out of order release: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  out of order release: $1"; failed=$((failed + 1)); }
cleanup() {
  if [ "${OOR_KEEP:-}" != 1 ]; then "${SB[@]}" stop --no-backup >/dev/null 2>&1 || true; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

# The member Production lists after the recording PR (20261225000000 released), and after the round 2 release too.
lists_copy() { # lists_copy <dir> <versions to release...>
  local d="$1"; shift
  mkdir -p "$d/supabase"
  ln -s "$ROOT/scripts" "$d/scripts"; ln -s "$ROOT/config" "$d/config"; ln -s "$ROOT/supabase/migrations" "$d/supabase/migrations"
  ln -s "$ROOT/supabase/tests" "$d/supabase/tests"; ln -s "$ROOT/supabase/tests-members" "$d/supabase/tests-members"
  cp "$ROOT/supabase/approved-migrations.sha256" "$ROOT/supabase/config.toml" "$ROOT/supabase/members-checks.txt" "$d/supabase/"
  cp -r "$ROOT/supabase/templates" "$d/supabase/templates"
  cp "$ROOT/supabase/members-held-migrations.txt" "$ROOT/supabase/members-independent-migrations.txt" "$d/supabase/"
  local v; for v in "$@"; do
    sed -i "/^$v /d" "$d/supabase/members-held-migrations.txt"
    echo "$v released (rehearsal)" >> "$d/supabase/members-independent-migrations.txt"
  done
}
lists_copy "$WORK/rec" "$V"
# shellcheck disable=SC2086
lists_copy "$WORK/rec10" "$V" $TEN

echo "== 1. A stack shaped like member Production ($PROJECT_ID, ports +$SHIFT)"
mkdir -p "$WORK/stack/supabase/migrations"
cp supabase/config.toml "$WORK/stack/supabase/config.toml"; cp -r supabase/templates "$WORK/stack/supabase/templates"
node - "$WORK/stack/supabase/config.toml" "$PROJECT_ID" "$SHIFT" <<'NODE'
const fs = require('node:fs')
const [file, id, shift] = process.argv.slice(2)
let t = fs.readFileSync(file, 'utf8')
t = t.replace(/^project_id = ".*"$/m, `project_id = "${id}"`)
t = t.replace(/^(\s*(?:port|shadow_port|inspector_port)\s*=\s*)(\d+)/gm, (_, k, p) => `${k}${Number(p) + Number(shift)}`)
fs.writeFileSync(file, t)
NODE
"${SB[@]}" stop --no-backup >/dev/null 2>&1 || true
"${SB[@]}" start -x realtime,imgproxy,postgres-meta,studio,logflare,vector,supavisor,edge-runtime >/dev/null || { echo "supabase start failed" >&2; exit 1; }
DB_URL="$("${SB[@]}" status -o env 2>/dev/null | sed -n 's/^DB_URL="\(.*\)"$/\1/p')"
case "$DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Refusing: DB_URL is not local" >&2; exit 1 ;; esac
PUSH_URL="$DB_URL?sslmode=disable"
export MEMBERS_PRODUCTION_DATABASE_URL="$DB_URL"
Q=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
q() { "${Q[@]}" -c "$1"; }
CONTAINER="supabase_db_$PROJECT_ID"
schema() { docker exec "$CONTAINER" pg_dump -U postgres --schema-only -d postgres --exclude-schema=env_identity --exclude-schema=test_support | grep -vE '^\\(un)?restrict '; }
datasum() {
  q "select md5(string_agg(x, '|' order by x)) from (
       select 'u' || md5(coalesce(string_agg(u.id || ':' || u.email || ':' || coalesce(u.banned_until::text, ''), ',' order by u.id), '')) x from auth.users u
       union all select 'p' || md5(coalesce(string_agg(p::text, ',' order by p.id), '')) from public.profiles p
       union all select 'a' || md5(coalesce(string_agg(a::text, ',' order by a.user_id), '')) from ops.member_access a
       union all select 's' || md5(coalesce(string_agg(s::text, ',' order by s.id), '')) from social.posts s
       union all select 'f' || md5(coalesce(string_agg(f::text, ',' order by f.follower_id, f.creator_id), '')) from social.follows f
       union all select 'e' || md5(coalesce(string_agg(e::text, ',' order by e::text), '')) from social.follow_events e
       union all select 'l' || md5(coalesce(string_agg(l::text, ',' order by l::text), '')) from social.likes l
       union all select 'c' || md5(coalesce(string_agg(c::text, ',' order by c.id), '')) from social.comments c
       union all select 'v' || md5(coalesce(string_agg(v::text, ',' order by v::text), '')) from social.saves v
       union all select 'r' || md5(coalesce(string_agg(r::text, ',' order by r::text), '')) from social.reposts r
       union all select 'h' || md5(coalesce(string_agg(h::text, ',' order by h::text), '')) from social.shares h
       union all select 'm' || md5(coalesce(string_agg(m::text, ',' order by m::text), '')) from social.clique_members m
       union all select 'd' || md5(coalesce(string_agg(d::text, ',' order by d.user_id), '')) from social.profile_details d
       union all select 'g' || md5(coalesce(string_agg(g::text, ',' order by g.id), '')) from sim.points_ledger g
       union all select 'w' || md5(coalesce(string_agg(w::text, ',' order by w.id), '')) from ops.waitlist w) t"
}
recorded() { q "select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations"; }
present() { q "select (select count(*) from supabase_migrations.schema_migrations where version = '$V') || ':' || (to_regclass('social.official_account') is not null)"; }
S=(node scripts/db/members-out-of-order-release.mjs)
run() { out=$("${S[@]}" "$@" 2>&1); code=$?; }

MARKER_SHA=$(openssl rand -hex 32 | tr -d '\n' | sha256sum | cut -d' ' -f1)
sed "s/PASTE_THE_MARKER_SHA256_HERE/$MARKER_SHA/" scripts/db/members-identity-provision.sql | psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 >/dev/null \
  && ok "the identity marker is provisioned before any migration, as on member Production" || bad "identity marker"
APPLIED_THROUGH="$(node -p 'require("./config/member-production-schema.json").appliedThrough')"
scripts/db/members-subset.sh prepare "$WORK/applied" all >/dev/null
for f in "$WORK"/applied/supabase/migrations/*.sql; do [[ "$(basename "$f" | cut -c1-14)" > "$APPLIED_THROUGH" ]] && rm "$f"; done
want="$(node --input-type=module -e 'import { appliedSet } from "./scripts/check-rpc-compat.mjs"; console.log(appliedSet().join("\n"))')"
[ "$(ls "$WORK/applied/supabase/migrations")" = "$want" ] || { echo "The prepared folder is not member Production's applied set" >&2; exit 1; }
cp "$WORK"/applied/supabase/migrations/*.sql "$WORK/stack/supabase/migrations/"
"${SB[@]}" db push --db-url "$PUSH_URL" --yes >/dev/null 2>&1 && [ "$(q "select string_agg(version || '_' || name || '.sql', E'\n' order by version) from supabase_migrations.schema_migrations")" = "$want" ] \
  && ok "the pinned CLI pushed member Production's applied set ($(wc -l <<<"$want" | tr -d ' ') migrations, through $APPLIED_THROUGH; held ones left out)" || { bad "push of the applied set"; exit 1; }
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f scripts/db/members-lock-waitlist-roles.sql >/dev/null && ok "waitlist logins locked" || bad "waitlist lock"
DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh >/dev/null 2>&1 && ok "launch gate opened (test databases only)" || bad "launch gate"
# 20261212000000 creates the ads switch on; member Production's founder switched it off (adsApproved is false), as members-workflow-test.sh models.
q "update ops.feature_switches set enabled = false, updated_at = now(), updated_by = 'founder:oor-rehearsal' where feature = 'ads'" >/dev/null && ok "advertising switched off, as on member Production" || bad "ads switch"

echo "== 2. Representative data"
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f scripts/db/members-out-of-order-release-fixture.sql >/dev/null 2>"$WORK/fixture.err" \
  && ok "fixture: $(q "select (select count(*) from ops.member_access) || ' members, ' || (select count(*) from social.posts) || ' posts, ' || (select count(*) from social.follows) || ' follows, ' || (select count(*) from social.comments) || ' comments, ' || (select count(*) from sim.points_ledger) || ' ledger rows, ' || (select count(*) from ops.waitlist) || ' waitlist rows'")" \
  || { bad "fixture: $(tail -3 "$WORK/fixture.err")"; exit 1; }
SUM0=$(datasum); schema >"$WORK/pre.sql"; REC0=$(recorded)

echo "== 3. The pinned CLI refuses it out of order"
(cd "$WORK/rec" && scripts/db/members-subset.sh prepare "$WORK/push25" all >/dev/null)
out=$(supabase --workdir "$WORK/push25" db push --db-url "$PUSH_URL" --dry-run 2>&1); code=$?
[ $code -ne 0 ] && grep -q 'include-all' <<<"$out" && grep -q "${V}_official_account.sql" <<<"$out" \
  && ok "supabase db push (no --include-all) refuses $V: newer migrations are recorded" || bad "the CLI did not refuse (exit $code): $out"

echo "== 4. Refusals on the database change nothing"
unchanged() { [ "$(present)" = "0:false" ] && [ "$(datasum)" = "$SUM0" ] && [ "$(recorded)" = "$REC0" ]; }
expect_refused() { # <description> <message> <args...>
  local d="$1" m="$2"; shift 2
  run "$@"
  if [ $code -eq 1 ] && grep -qF -- "$m" <<<"$out" && unchanged; then ok "refused: $d"; else bad "not refused: $d (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
}
expect_refused "apply without the phrase" "apply needs the phrase" apply --version "$V"
expect_refused "apply with a wrong phrase" "apply needs the phrase" apply --version "$V" --confirm "RELEASE IT"
expect_refused "rollback phrase given to apply" "apply needs the phrase" apply --version "$V" --confirm "$RB_PHRASE"
expect_refused "another held version (20261227000000)" "is not a migration this procedure releases out of order" apply --version 20261227000000 --confirm "$PHRASE"
expect_refused "a round 2 version (20270108000000)" "is not a migration this procedure releases out of order" apply --version 20270108000000 --confirm "$PHRASE"
expect_refused "an applied version (20261231920000)" "is not a migration this procedure releases out of order" apply --version 20261231920000 --confirm "$PHRASE"
expect_refused "rollback when it is not applied" "nothing to roll back" rollback --version "$V" --confirm "$RB_PHRASE"
out=$(MEMBERS_PRODUCTION_DATABASE_URL="postgresql://postgres:x@db.kpudeppgokpjhvaqrprn.supabase.co:5432/postgres" "${S[@]}" verify --version "$V" 2>&1); code=$?
[ $code -eq 1 ] && grep -q 'names staging or the waitlist project' <<<"$out" && ok "refused: a staging URL" || bad "staging URL not refused"
# A partial or hand-made change: one object it creates already exists.
q "create table social.official_auto_follows (member_id uuid primary key)" >/dev/null
run apply --version "$V" --confirm "$PHRASE"
[ $code -eq 1 ] && grep -q 'already exist although' <<<"$out" && [ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '$V'")" = 0 ] && ok "refused: an object it creates already exists" || bad "partial state not refused: $(tail -2 <<<"$out" | tr '\n' ' ')"
q "drop table social.official_auto_follows" >/dev/null
# Drift: a replaced function changed by hand (its body differs from 20261210000000's).
orig=$(q "select pg_get_functiondef('public.app_founder_overview()'::regprocedure)")
q "do \$\$ begin execute replace(pg_get_functiondef('public.app_founder_overview()'::regprocedure), 'begin', E'begin\n  -- hotfix by hand'); end \$\$" >/dev/null
run verify --version "$V"
[ $code -eq 1 ] && grep -q 'public.app_founder_overview on the database is not the definition 20261210000000 wrote' <<<"$out" && ok "refused: drift in a function it replaces" || bad "drift not refused: $(tail -2 <<<"$out" | tr '\n' ' ')"
printf '%s;\n' "$orig" | psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 >/dev/null
run verify --version "$V"; [ $code -eq 0 ] && ok "verify passes again once the hand-made change is undone" || bad "verify after undoing drift: $(tail -2 <<<"$out" | tr '\n' ' ')"
# A missing base migration (its history row removed for the test, then restored).
q "update supabase_migrations.schema_migrations set version = '19990101000000' where version = '20261219000000'" >/dev/null
run verify --version "$V"
[ $code -eq 1 ] && grep -q 'lacks 1 earlier migration' <<<"$out" && grep -q '19990101000000 is recorded on the database but is not a migration' <<<"$out" && ok "refused: a missing base migration and an unknown recorded one" || bad "missing base not refused: $(tail -3 <<<"$out" | tr '\n' ' ')"
q "update supabase_migrations.schema_migrations set version = '20261219000000' where version = '19990101000000'" >/dev/null
# Another held migration recorded (the hold was bypassed).
q "insert into supabase_migrations.schema_migrations (version, name) values ('20261226000000', 'ads_multi_category')" >/dev/null
run verify --version "$V"
[ $code -eq 1 ] && grep -q 'the held 20261226000000 is recorded' <<<"$out" && ok "refused: another held migration is recorded" || bad "held recorded not refused"
q "delete from supabase_migrations.schema_migrations where version = '20261226000000'" >/dev/null
[ "$(datasum)" = "$SUM0" ] && [ "$(recorded)" = "$REC0" ] && [ "$(schema | md5sum)" = "$(md5sum <"$WORK/pre.sql")" ] && ok "after the refusal tests the schema, the data and the history are as before" || bad "refusal tests left changes"

echo "== 5. A failure inside the transaction"
OOR_TEST_FAIL_BEFORE_COMMIT=1 run apply --version "$V" --confirm "$PHRASE"
[ $code -eq 1 ] && grep -q 'injected before commit' <<<"$out" && unchanged && [ "$(schema | md5sum)" = "$(md5sum <"$WORK/pre.sql")" ] \
  && ok "a failure after the migration and the history row rolls everything back (schema, data, history unchanged)" || bad "injected failure: $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "== 6. Apply, data unchanged, idempotent"
run verify --version "$V"; [ $code -eq 0 ] && grep -q 'can be applied out of order now' <<<"$out" && ok "verify passes and changes nothing" || bad "verify: $(tail -3 <<<"$out" | tr '\n' ' ')"
run apply --version "$V" --confirm "$PHRASE"
if [ $code -eq 0 ] && grep -q "Applied: $V in one transaction" <<<"$out"; then ok "apply"; else bad "apply (exit $code): $(tail -4 <<<"$out" | tr '\n' ' ')"; fi
[ "$(present)" = "1:true" ] && [ "$(datasum)" = "$SUM0" ] && ok "existing data unchanged by the release (accounts, profiles, membership, posts, follows, likes, comments, saves, reposts, shares, Cliques, setup, Connection Points, waitlist rows)" || bad "data changed"
[ "$(q "select name || ':' || cardinality(statements) || ':' || md5(statements[1]) from supabase_migrations.schema_migrations where version = '$V'")" = "official_account:1:$(md5sum supabase/migrations/${V}_official_account.sql | cut -d' ' -f1)" ] && ok "recorded with its name and the approved file's statements, as db push records" || bad "history row"
run apply --version "$V" --confirm "$PHRASE"
[ $code -eq 0 ] && grep -q 'Already applied' <<<"$out" && grep -q 'Nothing was done' <<<"$out" && ok "a second apply is a no-op with a clear message" || bad "second apply (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(supabase --workdir "$WORK/push25" db push --db-url "$PUSH_URL" --dry-run 2>&1); code=$?
[ $code -eq 0 ] && ! grep -q 'include-all' <<<"$out" && ok "the CLI now finds nothing out of order or pending (recording lists)" || bad "CLI after apply: $out"

echo "== 7. Rollback before anything depends on it"
schema >"$WORK/post.sql"
run rollback-verify --version "$V"; [ $code -eq 0 ] && grep -q 'Rollback check passed' <<<"$out" && [ "$(present)" = "1:true" ] && ok "rollback-verify passes and changes nothing" || bad "rollback-verify: $(tail -2 <<<"$out" | tr '\n' ' ')"
run rollback --version "$V"; [ $code -eq 1 ] && grep -q 'rollback needs the phrase' <<<"$out" && [ "$(present)" = "1:true" ] && ok "refused: rollback without the phrase" || bad "rollback phrase"
run rollback --version "$V" --confirm "$RB_PHRASE"
[ $code -eq 0 ] && grep -q 'Rolled back' <<<"$out" && ok "rollback" || bad "rollback: $(tail -3 <<<"$out" | tr '\n' ' ')"
if diff -q <(schema) "$WORK/pre.sql" >/dev/null && [ "$(datasum)" = "$SUM0" ] && [ "$(recorded)" = "$REC0" ]; then ok "after rollback the schema equals the pre-release dump byte for byte; data and history unchanged"; else bad "rollback did not restore: $(diff <(schema) "$WORK/pre.sql" | head -5 | tr '\n' ' ')"; fi
run apply --version "$V" --confirm "$PHRASE"; [ $code -eq 0 ] && diff -q <(schema) "$WORK/post.sql" >/dev/null && ok "applied again: the same schema as the first apply" || bad "re-apply"

echo "== 8. Member checks"
out=$(scripts/db/members-pending-migrations.sh 2>&1); code=$?
[ $code -ne 0 ] && grep -q 'the hold was bypassed' <<<"$out" && ok "before the recording PR, the member workflow fails closed (pending list: the hold was bypassed); merge the recording PR next" || bad "window: $out"
out=$(cd "$WORK/rec" && scripts/db/members-pending-migrations.sh 2>/dev/null); code=$?
[ $code -eq 0 ] && [ -z "$out" ] && ok "with the recording PR's lists nothing is pending" || bad "pending after recording: '$out'"
q "delete from ops.waitlist" >/dev/null
out=$(scripts/db/members-run-checks.sh 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Running supabase/tests/041_official_account.sql' <<<"$out" && ok "in that window the proposed workflow's last step passes: members-run-checks.sh with today's lists runs 041 ($(tail -1 <<<"$out"))" || bad "window checks: $(grep -E 'FAIL|ERROR|error' <<<"$out" | head -3 | tr '\n' ' ')"
out=$(cd "$WORK/rec" && scripts/db/members-run-checks.sh --require-all 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Running supabase/tests/041_official_account.sql' <<<"$out" && ok "members-run-checks.sh --require-all: $(tail -1 <<<"$out")" || bad "member checks: $(grep -E 'FAIL|ERROR|error' <<<"$out" | head -3 | tr '\n' ' ')"
SUM1=$(datasum)

echo "== 9. Behaviour with existing data"
b() { q "$1" 2>&1; }
r=$(b "update public.profiles set display_name = 'Split Post Fan!' where username = 'spl1t_post_fan'")
grep -q 'display_name_reserved' <<<"$r" && ok "a name that reads as splitpost is refused when changed to another one" || bad "reserved name: $r"
r=$(b "update public.profiles set username = 'member_33b' where username = 'spl1t_post_fan' returning username")
[ "$r" = member_33b ] && ok "the existing member keeps editing their profile (a non-reserved name is accepted)" || bad "edit: $r"
r=$(b "update public.profiles set username = 'splitpost_news' where id = '00000000-0000-4000-8000-000000000020'")
grep -q 'username_reserved' <<<"$r" && ok "another member can't take a splitpost name" || bad "reserved username: $r"
q "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-000000000099', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'official@example.invalid', now(), '{}')" >/dev/null
r=$(b "select ops.setup_official_account('00000000-0000-4000-8000-000000000099', 'founder') is not null")
[ "$r" = t ] && ok "the official account set up locally (never on member Production without its own authorization)" || bad "setup: $r"
r=$(b "select count(*) from social.follows f where f.creator_id = social.official_id()")
[ "$r" = 0 ] && ok "members who finished setup before the release are not made to follow it" || bad "follows of official: $r"
as() { q "select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000000$1', 'role', 'authenticated')::text, false); set role authenticated; $2" 2>&1 | tail -1; }
as 15 "select public.app_set_profile_details('fan', null, null, '{}')" >/dev/null
r=$(b "select (select count(*) from social.official_auto_follows) || ':' || (select count(*) from social.official_deliveries)")
[ "$r" = "1:1" ] && ok "a member finishing setup now follows it (disclosed) and gets the welcome post" || bad "onboarding follow: $r"
OFF=$(q "select social.official_id()")
r=$(as 15 "select (select count(*) from public.app_feed_items_page(null, null, 50, 'all') where author_id = '$OFF') + (select count(*) from public.app_home_feed_page('all', null, null, 50) where author_id = '$OFF')")
[ "$r" = 0 ] && ok "Home leaves official posts out (app_home_feed_page and the older app_feed_items_page)" || bad "home: $r"
r=$(as 15 "select count(*) from public.app_official_feed()")
[ "$r" = 1 ] && ok "the welcome post is in the member's own From Splitpost slot" || bad "official feed: $r"
before=$(q "select count(*) from sim.points_ledger")
as 15 "select public.app_like((select post_id from social.official_posts limit 1))" >/dev/null
as 15 "select public.app_save((select post_id from social.official_posts limit 1))" >/dev/null
[ "$(q "select count(*) from sim.points_ledger")" = "$before" ] && ok "no Connection Points for interactions with the official account" || bad "points awarded"
run rollback-verify --version "$V"
[ $code -eq 1 ] && grep -q 'official account was set up or used' <<<"$out" && ok "rollback refused once the official account is set up (fix forward)" || bad "rollback with data: $(tail -2 <<<"$out" | tr '\n' ' ')"
run apply --version "$V" --confirm "$PHRASE"
[ $code -eq 0 ] && grep -q 'Already applied' <<<"$out" && ok "apply is still a no-op with data present" || bad "no-op with data"

echo "== 10. The round 2 ten on top"
(cd "$WORK/rec10" && scripts/db/members-subset.sh prepare "$WORK/push10" all >/dev/null)
out=$(supabase --workdir "$WORK/push10" db push --db-url "$PUSH_URL" --dry-run 2>&1); code=$?
listed=$(grep -oE '[0-9]{14}_[a-z0-9_]+\.sql' <<<"$out" | cut -c1-14 | sort -u | tr '\n' ' ' | sed 's/ $//')
[ $code -eq 0 ] && [ "$listed" = "$TEN" ] && ok "the pinned CLI, without --include-all, would push exactly the ten" || bad "dry run of the ten (exit $code): $listed $(tail -2 <<<"$out")"
out=$(supabase --workdir "$WORK/push10" db push --db-url "$PUSH_URL" --yes 2>&1); code=$?
[ $code -eq 0 ] && ok "the ten pushed" || bad "push of the ten: $(tail -3 <<<"$out")"
out=$(cd "$WORK/rec10" && scripts/db/members-run-checks.sh --require-all 2>&1); code=$?
ran=$(grep -c '^Running supabase/tests/0\(59\|6[0-9]\|7[0-4]\)_' <<<"$out")
[ $code -eq 0 ] && [ "$ran" = 16 ] && ok "members-run-checks.sh --require-all with the ten: 059 to 074 ran ($(tail -1 <<<"$out"))" || bad "checks with the ten (exit $code, $ran ran): $(grep -E 'FAIL|ERROR' <<<"$out" | head -3 | tr '\n' ' ')"
run rollback-verify --version "$V"
[ $code -eq 1 ] && grep -q 'a migration that may depend on' <<<"$out" && ok "rollback refused once a dependent migration is recorded" || bad "rollback with dependents: $(tail -2 <<<"$out" | tr '\n' ' ')"
schema >"$WORK/ooo.sql"

echo "== 11. The same set built in version order"
rm -f "$WORK"/stack/supabase/migrations/*.sql
cp "$WORK"/push10/supabase/migrations/*.sql "$WORK/stack/supabase/migrations/"
"${SB[@]}" db reset --local --no-seed >/dev/null 2>&1 || "${SB[@]}" db reset --no-seed >/dev/null 2>&1 || bad "db reset"
for _ in $(seq 1 60); do q "select 1" >/dev/null 2>&1 && break; sleep 1; done
DB_URL="$DB_URL" scripts/db/local-open-launch-gate.sh >/dev/null 2>&1
if diff -q <(schema) "$WORK/ooo.sql" >/dev/null; then ok "the out of order database and one built in version order from the same migrations have the same schema"; else bad "schemas differ: $(diff <(schema) "$WORK/ooo.sql" | head -8 | tr '\n' ' ')"; fi

echo "Out of order release rehearsal: $pass passed, $failed failed"
[ $failed -eq 0 ]
