#!/usr/bin/env bash
# NOTES (UNFINISHED, stopped on request; not a release gate):
#   * Draft runner only. No workflow file and no node guard test exist yet.
#   * Partly proven on a clean local Supabase stack (hosted role model): the
#     transform ran 470_home_feed_reposts (21 PASS) and 480_follow_lists
#     (9 PASS) inside one rolled-back transaction; the rest of the set was not
#     run, the fingerprint before/after comparison was never completed, and no
#     run against seeded (used-looking) data was done.
#   * Known clean-database assumption not yet addressed: 490_discover_affinity
#     ends with a global profile_details check; its pilot-scale section
#     updates every recent post (row locks for the file's duration).
#   * No supabase/tests-local file was changed.
# Hosted staging scenario verification: runs selected behaviour tests from
# supabase/tests-local against a REAL database that already holds data, and
# leaves nothing behind.
#
# Each selected file is transformed (never edited on disk) and run as ONE
# transaction that always ends in ROLLBACK:
#   * the file's own transaction control becomes savepoints:
#       begin / start transaction  -> savepoint
#       commit / end               -> release savepoint
#       rollback / abort           -> rollback to savepoint (then release)
#     and what a real COMMIT would have ended is ended there too: the member
#     impersonation (role and request.jwt.claims set for the transaction) is
#     undone, temporary tables created "on commit drop" are dropped, and a
#     SET LOCAL outside any transaction (a no-op in the original) is left out.
#     Savepoints, ROLLBACK TO and RELEASE written by the test are kept.
#     ANALYZE is left out: it only refreshes planner statistics (never a
#     result), and PostgreSQL writes some of those in place, so a rollback
#     would not undo them.
#     Anything a file does that cannot run inside one transaction (prepared
#     transactions, isolation settings, VACUUM, CONCURRENTLY, \c, \i, shell
#     escapes) makes the transform refuse the file.
#   * where the login cannot become supabase_auth_admin (hosted Supabase: the
#     postgres login writes auth.users directly, as the staging review fixture
#     does), "set role supabase_auth_admin" becomes "reset role". Locally the
#     role exists and the file runs exactly as written.
#   * a preamble, inside the same transaction, does what the throwaway test
#     database does once (supabase/tests-local/005 and 006): opens the member
#     launch gate through its recorded switch and gives fixture accounts a test
#     adult confirmation. Rewards, switches and cap settings a scenario needs
#     are set by the scenario itself. All of it is rolled back.
#   * conservative limits so staging users are never blocked: lock_timeout,
#     statement_timeout, idle_in_transaction_session_timeout and (PostgreSQL
#     17) transaction_timeout. One file per transaction, so locks are held
#     only for that file.
#
# Before the run, and after every scenario, a fingerprint of the database is
# recorded: the applied migrations, every row of the settings tables
# (feature switches, economy and reward settings, connection rules, launch
# gate, registration, media and preview settings, pilot baseline), a digest
# of the schema objects (tables, functions, triggers, policies, schemas), and
# the row count of every table in the app schemas and of auth.users and
# auth.identities. Any difference stops the run and fails it. Only counts and
# digests are printed, never member data.
#
# Refuses: a database carrying the member Production identity marker
# (env_identity.marker), a database that is not Splitpost (no
# supabase_migrations or ops.member_launch_settings), and one missing any
# migration in supabase/migrations (the tests describe main's schema).
# Sequences advanced by rolled-back inserts are not restored (PostgreSQL never
# rolls them back); no data, setting or schema object is left.
#
# Usage: STAGING_DATABASE_URL=... scripts/db/staging-scenarios.sh [scenario ...]
#   With no arguments, runs the staging scenario set below.
#   SCENARIO_LOG_DIR (optional): where per-scenario logs go (default: a temp dir).
#   The workflow verifies the target (scripts/db/verify-staging-target.sh) and
#   sets full TLS verification (PGSSLMODE=verify-full) before calling this.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${STAGING_DATABASE_URL:?Set STAGING_DATABASE_URL}"

# The staging scenario set: file, then what it covers.
SET=(
  "470_home_feed_reposts|Home feed: own posts never shown (UX-43), relationship distribution, one card per original post for reposts"
  "480_follow_lists|Followers and Following lists, the privacy switch, blocks and paging"
  "490_discover_affinity|Discover affinity: exploration floor, safeguards, switch off restores the previous order"
  "470_pilot_caps|Pilot cap settings (enforced and observed), shadow measurement, Connection Points awards with rewards on"
  "490_post_connection_score|Post Connection Score: calculation, privacy switch off means nobody gets a score"
  "475_ads_lifecycle|Ads lifecycle: draft, live, paused, ended, delivery limit, status log, measurement"
  "460_viewer_counts_switch|Regression: viewer counts switch"
  "450_ux_refinement|Regression: UX refinement (covers, insights detail, points schedule, reposts)"
  "455_ux_refinement_amend|Regression: UX refinement amendment (discovery lift, counts)"
  "440_ux_baseline|Regression: UX baseline (insights, discovery, shares)"
)

LOCK_TIMEOUT="${SCENARIO_LOCK_TIMEOUT:-2s}"
STATEMENT_TIMEOUT="${SCENARIO_STATEMENT_TIMEOUT:-60s}"
TRANSACTION_TIMEOUT="${SCENARIO_TRANSACTION_TIMEOUT:-300s}"

declare -A ABOUT=()
DEFAULT=()
for entry in "${SET[@]}"; do
  DEFAULT+=("${entry%%|*}")
  ABOUT["${entry%%|*}"]="${entry#*|}"
done
if [ "$#" -gt 0 ]; then SELECTED=("$@"); else SELECTED=("${DEFAULT[@]}"); fi
for s in "${SELECTED[@]}"; do
  [[ "$s" =~ ^[0-9]{3}_[a-z0-9_]+$ ]] && [ -f "supabase/tests-local/$s.sql" ] || { echo "::error::Unknown scenario: $s"; exit 1; }
done

LOG_DIR="${SCENARIO_LOG_DIR:-$(mktemp -d)}"
mkdir -p "$LOG_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PSQL=(psql "$STAGING_DATABASE_URL" -X -q -v ON_ERROR_STOP=1)

# --- Preflight: never member Production, must be a Splitpost database at main's migrations.
"${PSQL[@]}" -At -c "
do \$\$
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); scenario verification runs on staging only';
  end if;
  if pg_catalog.to_regclass('supabase_migrations.schema_migrations') is null or pg_catalog.to_regclass('ops.member_launch_settings') is null then
    raise exception 'refused: this is not a Splitpost database with recorded migrations';
  end if;
end \$\$;" >/dev/null
applied="$("${PSQL[@]}" -At -c "select version from supabase_migrations.schema_migrations order by 1")"
missing="$(comm -23 <(ls supabase/migrations/*.sql | xargs -n1 basename | cut -d_ -f1 | sort) <(sort <<<"$applied"))"
if [ -n "$missing" ]; then
  echo "::error::The database is missing migrations that main's tests describe:"; sed 's/^/  /' <<<"$missing"; exit 1
fi
echo "Target: not member Production; all $(ls supabase/migrations/*.sql | wc -l) migrations on main are applied."

# --- Fingerprint (counts and digests only).
FINGERPRINT_SQL="$WORK/fingerprint.sql"
cat >"$FINGERPRINT_SQL" <<'SQL'
\set ON_ERROR_STOP on
begin transaction read only;
set local statement_timeout = '30s';
set local lock_timeout = '2s';
with settings(rel) as (
  values ('supabase_migrations.schema_migrations'), ('ops.feature_switches'), ('ops.settings'), ('sim.reward_settings'),
         ('sim.connection_rules'), ('sim.connection_levels'), ('sim.point_rules'), ('sim.goal_versions'),
         ('ops.member_launch_settings'), ('ops.registration_settings'), ('ops.media_settings'),
         ('ops.public_preview_settings'), ('ops.pilot_baseline'), ('ads.categories')
)
select 'settings ' || rel || ': ' || (xpath('/row/v/text()', query_to_xml(format('select count(*) || '' rows, md5 '' || coalesce(md5(string_agg(t::text, ''|'' order by t::text)), ''-'') as v from %s t', rel), false, true, '')))[1]::text
from settings where pg_catalog.to_regclass(rel) is not null
union all
select 'schema digest: ' || md5(string_agg(o, '|' order by o)) from (
  select 'n:' || nspname from pg_namespace where nspname not like 'pg_toast%' and nspname not like 'pg_temp%'
  union all select 'r:' || c.oid::regclass::text || ':' || c.relkind::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname not like 'pg_%' and n.nspname <> 'information_schema' and c.relkind in ('r', 'v', 'm', 'p', 'f')
  union all select 'f:' || p.oid::regprocedure::text || ':' || md5(coalesce(p.prosrc, '')) || ':' || coalesce(array_to_string(p.proconfig, ','), '') || ':' || p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname not like 'pg_%' and n.nspname <> 'information_schema'
  union all select 't:' || tgrelid::regclass::text || ':' || tgname || ':' || tgenabled::text from pg_trigger where not tgisinternal
  union all select 'p:' || polrelid::regclass::text || ':' || polname from pg_policy
) objects(o)
union all
select 'rows ' || rel || ': ' || (xpath('/row/v/text()', query_to_xml(format('select count(*) as v from %s', rel), false, true, '')))[1]::text from (
  select c.oid::regclass::text as rel from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and (n.nspname in ('public', 'ops', 'social', 'sim', 'ads', 'analytics', 'intent')
     or c.oid in (select pg_catalog.to_regclass(x) from unnest(array['auth.users', 'auth.identities']) x))
) tables
order by 1;
rollback;
SQL
fingerprint() { "${PSQL[@]}" -At -f "$FINGERPRINT_SQL"; }

# --- Transform one tests-local file into a single rolled-back transaction.
transform() { # src dest preamble
  python3 - "$1" "$2" "$3" "$LOCK_TIMEOUT" "$STATEMENT_TIMEOUT" "$TRANSACTION_TIMEOUT" <<'PY'
import re, sys

src, dest, preamble, lock_t, stmt_t, tx_t = sys.argv[1:7]
text = open(src, encoding='utf-8').read()

def fail(msg):
    print(f"::error::{src}: {msg}")
    sys.exit(2)

# Split into top-level units: ('sql', text) ending with ';' or a backslash
# command, and ('meta', line) for psql meta-command lines. Quotes, comments
# and dollar quoting are respected, so a "begin" inside a function body is
# never mistaken for transaction control.
units, buf, i, n = [], [], 0, len(text)
ident = re.compile(r'[A-Za-z0-9_]')
def flush(kind='sql'):
    s = ''.join(buf)
    buf.clear()
    if s.strip():
        units.append((kind, s))
    elif s:
        units.append(('ws', s))
def at_statement_start():
    s = re.sub(r'--[^\n]*', '', ''.join(buf))
    s = re.sub(r'/\*.*?\*/', '', s, flags=re.S)
    return s.strip() == ''
while i < n:
    c = text[i]
    if c == '-' and text.startswith('--', i):
        j = text.find('\n', i)
        j = n if j < 0 else j
        buf.append(text[i:j]); i = j; continue
    if c == '/' and text.startswith('/*', i):
        depth, j = 1, i + 2
        while j < n and depth:
            if text.startswith('/*', j): depth += 1; j += 2
            elif text.startswith('*/', j): depth -= 1; j += 2
            else: j += 1
        buf.append(text[i:j]); i = j; continue
    if c == "'":
        escape = i > 0 and text[i-1] in 'eE' and (i < 2 or not ident.match(text[i-2]))
        j = i + 1
        while j < n:
            if escape and text[j] == '\\': j += 2; continue
            if text[j] == "'":
                if j + 1 < n and text[j+1] == "'": j += 2; continue
                break
            j += 1
        buf.append(text[i:j+1]); i = j + 1; continue
    if c == '"':
        j = text.find('"', i + 1)
        while j >= 0 and j + 1 < n and text[j+1] == '"':
            j = text.find('"', j + 2)
        j = n - 1 if j < 0 else j
        buf.append(text[i:j+1]); i = j + 1; continue
    if c == '$' and (i == 0 or not ident.match(text[i-1])):
        m = re.match(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', text[i:])
        if m:
            tag = m.group(0)
            j = text.find(tag, i + len(tag))
            if j < 0: fail('unterminated dollar quote')
            buf.append(text[i:j+len(tag)]); i = j + len(tag); continue
    if c == '\\':
        j = text.find('\n', i)
        j = n if j < 0 else j
        line = text[i:j]
        if at_statement_start():
            flush()
            units.append(('meta', line))
        else:
            buf.append(line)
            flush()
        i = j; continue
    if c == ';':
        buf.append(c); flush(); i += 1; continue
    buf.append(c); i += 1
flush()

def words(stmt):
    s = re.sub(r'--[^\n]*', ' ', stmt)
    s = re.sub(r'/\*.*?\*/', ' ', s, flags=re.S)
    return ' '.join(s.replace(';', ' ').lower().split())

ALLOWED_META = {'set', 'unset', 'echo', 'qecho', 'if', 'elif', 'else', 'endif', 'o', 'pset', 'gset'}
RESTORE = ("select pg_catalog.set_config('role', pg_catalog.current_setting('ssv.role'), false), "
           "case when pg_catalog.current_setting('request.jwt.claims', true) is not null "
           "then pg_catalog.set_config('request.jwt.claims', '', false) end;")
TRACK_ROLE = "select pg_catalog.set_config('ssv.role', pg_catalog.current_setting('role'), false);"
out = []
emit = out.append
emit('\\set ON_ERROR_STOP on')
emit('\\set QUIET on')
emit("select pg_catalog.pg_has_role('supabase_auth_admin', 'MEMBER') as ssv_auth_admin \\gset")
emit('begin;')
emit(f"set local lock_timeout = '{lock_t}';")
emit(f"set local statement_timeout = '{stmt_t}';")
emit(f"set local idle_in_transaction_session_timeout = '{stmt_t}';")
emit(f"select pg_catalog.set_config('transaction_timeout', '{tx_t}', true) where pg_catalog.current_setting('server_version_num')::int >= 170000;")
emit("""do $ssv$ begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker)';
  end if;
end $ssv$;""")
emit(TRACK_ROLE)
emit('\\i ' + preamble)
emit('-- ---- ' + src + ' (transformed) ----')

in_block = False
drop_on_commit = []
for kind, s in units:
    if kind == 'ws':
        emit(s.rstrip('\n') if s.strip('\n') else ''); continue
    if kind == 'meta':
        cmd = re.match(r'\\([a-z]+)', s)
        if not cmd or cmd.group(1) not in ALLOWED_META:
            fail(f'psql command not allowed inside one transaction: {s.strip()[:40]}')
        if cmd.group(1) == 'set' and '`' in s and not re.search(r"`sed -n '[^`']*' supabase/migrations/[0-9A-Za-z_]+\.sql( \| sed '[^`']*')?`", s):
            fail('shell escapes are not allowed')
        emit(s); continue
    w = words(s)
    if not w:
        emit(s.rstrip()); continue
    ends_with_meta = not s.rstrip().endswith(';')
    if ends_with_meta and not re.search(r'\\gset\s*$', s.rstrip()):
        fail('only \\gset may end a statement: ' + s.strip()[-40:])
    if re.match(r'(begin|start transaction)\b', w):
        if not re.fullmatch(r'(begin|start transaction)( work| transaction)?', w):
            fail(f'transaction options are not supported: {w[:60]}')
        if in_block: fail('nested begin')
        in_block, drop_on_commit = True, []
        emit(s.replace(s.strip(), '') + 'savepoint ssv_tx; -- was: ' + w); continue
    if re.fullmatch(r'(commit|end)( work| transaction)?', w):
        if not in_block: fail('commit outside a transaction')
        in_block = False
        emit('-- was: ' + w)
        for t in drop_on_commit:
            emit(f'drop table if exists pg_temp.{t};')
        emit('release savepoint ssv_tx;')
        emit(RESTORE); continue
    if re.fullmatch(r'(rollback|abort)( work| transaction)?', w):
        if not in_block: fail('rollback outside a transaction')
        in_block = False
        emit('-- was: ' + w)
        emit('rollback to savepoint ssv_tx;')
        emit('release savepoint ssv_tx;')
        emit(RESTORE); continue
    if re.fullmatch(r'analyze( verbose)?( [a-z_][a-z0-9_.]*)?', w):
        # Planner statistics only (never a result); ANALYZE writes some of
        # them in place, which a rollback would not undo, so it is left out.
        emit('-- left out (planner statistics are not rolled back): ' + w); continue
    if re.match(r'(prepare transaction|commit prepared|rollback prepared|commit and chain|rollback and chain|end and chain|set transaction|set session characteristics|set session authorization|vacuum|analyze|cluster|reindex|checkpoint|create database|drop database|alter system|listen|notify|copy .* (from|to) program)\b', w) or ' concurrently ' in f' {w} ':
        fail(f'cannot run inside one rolled-back transaction: {w[:60]}')
    if re.match(r'set (local )?session_replication_role\b', w):
        fail('session_replication_role is not allowed on staging')
    m = re.fullmatch(r'set (local )?role supabase_auth_admin', w)
    if m:
        local = bool(m.group(1))
        if local and not in_block:
            emit('-- left out (no effect outside a transaction): ' + w); continue
        emit('\\if :ssv_auth_admin')
        emit(s.strip())
        emit('\\else')
        emit('set local role none;' if local else 'reset role;')
        emit('\\endif')
        if not local: emit(TRACK_ROLE)
        continue
    if re.match(r'set local\b', w) and not in_block:
        emit('-- left out (no effect outside a transaction): ' + w); continue
    if re.fullmatch(r'(reset role|set role [a-z_]+|set role none|reset all)', w):
        emit(s.rstrip()); emit(TRACK_ROLE); continue
    m = re.match(r'create (?:temp|temporary) table (?:if not exists )?([a-z_][a-z0-9_]*)\b.*\bon commit drop\b', w)
    if m:
        if in_block:
            drop_on_commit.append(m.group(1))
            emit(s.rstrip()); continue
        emit(s.rstrip()); emit(f'drop table if exists pg_temp.{m.group(1)};'); continue
    if in_block or ends_with_meta:
        emit(s.rstrip()); continue
    # A statement outside any transaction ran as its own transaction in the
    # original: what it set for the transaction (role, claims) ends with it.
    body = s.rstrip()
    emit(body[:-1] + ' \\;')
    emit(RESTORE)
if in_block:
    fail('the file ends inside a transaction')
emit('-- ---- end of scenario ----')
emit('rollback;')
open(dest, 'w', encoding='utf-8').write('\n'.join(out) + '\n')
PY
}

# The one-time setup a throwaway test database gets (005 and 006), as a
# preamble run inside each scenario's transaction.
{
  echo "-- Inside the scenario transaction, rolled back with it."
  cat supabase/tests-local/005_launch_gate_open_for_tests.sql
  echo
  grep -v '^\\set ON_ERROR_STOP' supabase/tests-local/006_adult_attestation_for_tests.sql
} >"$WORK/preamble.sql"

echo "Recording the fingerprint before the run"
fingerprint >"$WORK/fp-before.txt"

declare -A RESULT=() SECS=()
leaked=""
for s in "${SELECTED[@]}"; do
  t="$WORK/$s.sql"
  if ! transform "supabase/tests-local/$s.sql" "$t" "$WORK/preamble.sql"; then
    RESULT[$s]="FAIL (transform refused)"; SECS[$s]=0; continue
  fi
  start=$SECONDS
  if "${PSQL[@]}" -f "$t" >"$LOG_DIR/$s.log" 2>&1; then
    passes=$(grep -c 'NOTICE:  PASS' "$LOG_DIR/$s.log" || true)
    RESULT[$s]="PASS ($passes checks)"
  else
    RESULT[$s]="FAIL"
    echo "::group::$s failed (last lines)"
    grep -v 'NOTICE:  PASS' "$LOG_DIR/$s.log" | tail -n 15
    echo "::endgroup::"
  fi
  SECS[$s]=$((SECONDS - start))
  fingerprint >"$WORK/fp-after.txt"
  if ! cmp -s "$WORK/fp-before.txt" "$WORK/fp-after.txt"; then
    leaked="$s"
    RESULT[$s]="${RESULT[$s]}, LEFT CHANGES"
    break
  fi
done

echo
echo "Scenario results"
printf '%-28s %-22s %5s  %s\n' "SCENARIO" "RESULT" "SECS" "COVERS"
printf '%-28s %-22s %5s  %s\n' "--------" "------" "----" "------"
failed=0
for s in "${SELECTED[@]}"; do
  r="${RESULT[$s]:-NOT RUN}"
  [[ "$r" == PASS* ]] || failed=1
  printf '%-28s %-22s %5s  %s\n' "$s" "$r" "${SECS[$s]:--}" "${ABOUT[$s]:-selected by name}"
done

echo
echo "Fingerprint comparison (before the run / after the run)"
fingerprint >"$WORK/fp-final.txt"
if cmp -s "$WORK/fp-before.txt" "$WORK/fp-final.txt"; then
  echo "UNCHANGED: $(wc -l <"$WORK/fp-before.txt") items identical (migrations, settings rows, schema digest, row counts)"
  sed 's/^/  /' "$WORK/fp-before.txt" | grep -E '^  (settings|schema)' || true
  echo "  row counts: $(grep -c '^rows ' "$WORK/fp-before.txt") tables, $(awk -F': ' '/^rows /{s+=$2} END{print s}' "$WORK/fp-before.txt") rows in all"
else
  echo "::error::The database differs after the run${leaked:+ (first seen after $leaked)}. A concurrent staging user can cause this too; compare below."
  diff "$WORK/fp-before.txt" "$WORK/fp-final.txt" | sed 's/^/  /' || true
  failed=1
fi
echo
if [ "$failed" = 0 ]; then echo "RESULT: PASS (every scenario passed and the database is unchanged)"; else echo "RESULT: FAIL"; exit 1; fi
