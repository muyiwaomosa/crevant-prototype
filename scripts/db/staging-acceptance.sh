#!/usr/bin/env bash
# The staging SQL acceptance runner (.github/workflows/staging-acceptance.yml, suite sql).
#
#   STAGING_DATABASE_URL=... scripts/db/staging-acceptance.sh            run every script in the manifest
#   scripts/db/staging-acceptance.sh --check FILE...                      the static persistence guard only
#
# The manifest (scripts/db/staging-acceptance/MANIFEST, or STAGING_ACCEPTANCE_MANIFEST) lists one script per line,
# relative to the repository root; blank lines and lines starting with # are ignored.
#
# Before anything connects, EVERY listed script must pass a static guard (all or nothing): a script that could
# persist anything is refused. Each script must be one transaction that is always rolled back:
#   * its first SQL statement is BEGIN (or START TRANSACTION) and its last is ROLLBACK, with nothing after it but
#     psql output commands; no other BEGIN, and no COMMIT, END, ABORT or PREPARE TRANSACTION / COMMIT PREPARED;
#     a plain ROLLBACK only at the end (ROLLBACK TO SAVEPOINT is fine);
#   * no psql command that leaves the transaction or the session: \connect (\c), \! (shell), \gexec, \i or \include,
#     \copy, \lo_*, \w, a pipe from \o or \g, or \set AUTOCOMMIT;
#   * nothing that writes through another connection or to a file: dblink, pg_background, postgres_fdw,
#     COPY ... PROGRAM or COPY ... TO, lo_export, pg_file_write (checked inside function bodies too);
#   * \ir (include relative) only of a file under scripts/db, after \set embedded, and that file is checked the same
#     way with no transaction control at all, except inside the \else of an \if :{?embedded} block (the pattern of
#     scripts/db/staging-sample-economics-acceptance.sql, which then neither begins nor ends a transaction).
# Inside a transaction block PostgreSQL itself refuses COMMIT from a DO block or procedure, and anything left open
# when psql exits is rolled back by the server.
#
# Then each script runs with psql (ON_ERROR_STOP). It passes only if psql succeeds, no output line says
# "ACCEPTANCE: FAIL", and its last "ACCEPTANCE: PASS|FAIL" line is a PASS. A short summary per script follows, and
# with STAGING_ACCEPTANCE_SUMMARY set, the same summary as Markdown is appended to that file (the run summary).
# Tested by scripts/db/staging-acceptance-test.sh and scripts/staging-acceptance.test.mjs.
set -euo pipefail
cd "$(dirname "$0")/../.."

guard() {
  python3 - "$@" <<'PY'
import os, re, sys

ROOT = os.getcwd()
DB_DIR = os.path.join(ROOT, 'scripts', 'db')
REFUSED_META = {
    'c': 'connects elsewhere (\\c)', 'connect': 'connects elsewhere (\\connect)', '!': 'runs a shell command (\\!)',
    'gexec': 'executes generated statements (\\gexec)', 'i': 'includes a file (\\i; use \\ir under scripts/db)',
    'include': 'includes a file (\\include)', 'copy': 'copies to or from a file (\\copy)', 'w': 'writes a file (\\w)',
    'write': 'writes a file (\\write)',
}
REFUSED_SQL = [
    (r'\bdblink\w*', 'uses dblink (another connection)'),
    (r'\bpg_background\w*', 'uses pg_background (another transaction)'),
    (r'\bpostgres_fdw\b', 'uses postgres_fdw (another connection)'),
    (r'\bcopy\b[^;]*\bprogram\b', 'uses COPY ... PROGRAM'),
    (r'\bcopy\b[^;]*\bto\s+(\'|stdout\b|program\b)', 'uses COPY ... TO'),
    (r'\blo_export\b', 'uses lo_export'),
    (r'\bpg_file_write\b', 'uses pg_file_write'),
]

def tokens(text):
    """Top-level SQL statements and psql meta-commands, in order: ('sql', text, line) or ('meta', name, args, line).
    Strings, quoted identifiers, dollar-quoted bodies and comments are honoured; comments are dropped."""
    out, buf, i, n, line, start = [], [], 0, len(text), 1, None
    def flush(at):
        s = ''.join(buf).strip()
        if s:
            out.append(('sql', s, start or at))
        buf.clear()
    while i < n:
        ch = text[i]
        if ch == '\n':
            line += 1
        if ch == '-' and text.startswith('--', i):
            j = text.find('\n', i)
            i = n if j < 0 else j
            continue
        if ch == '/' and text.startswith('/*', i):
            depth, i = 1, i + 2
            while i < n and depth:
                if text.startswith('/*', i): depth, i = depth + 1, i + 2
                elif text.startswith('*/', i): depth, i = depth - 1, i + 2
                else:
                    line += text[i] == '\n'
                    i += 1
            buf.append(' ')
            continue
        if ch in "'\"":
            j = i + 1
            while j < n:
                if text[j] == ch:
                    if j + 1 < n and text[j + 1] == ch: j += 2; continue
                    break
                j += 1
            seg = text[i:j + 1]
            line += seg.count('\n') - (1 if ch == '\n' else 0)
            if start is None and not ''.join(buf).strip(): start = line
            buf.append(seg)
            i = j + 1
            continue
        m = re.match(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', text[i:])
        if ch == '$' and m:
            tag = m.group(0)
            j = text.find(tag, i + len(tag))
            j = n if j < 0 else j + len(tag)
            seg = text[i:j]
            line += seg.count('\n')
            buf.append(seg)
            i = j
            continue
        if ch == '\\':
            j = text.find('\n', i)
            j = n if j < 0 else j
            cmd = text[i + 1:j].strip()
            mm = re.match(r'([A-Za-z_][A-Za-z0-9_]*|!|\?|\\)?(.*)', cmd, re.S)
            name, args = (mm.group(1) or ''), mm.group(2)
            flush(line)
            start = None
            out.append(('meta', name, args.strip(), line))
            i = j
            continue
        if ch == ';':
            buf.append(';')
            flush(line)
            start = None
            i += 1
            continue
        if start is None and not ch.isspace():
            start = line
        buf.append(ch)
        i += 1
    flush(line)
    return out

def words(stmt):
    return re.sub(r'\s+', ' ', stmt.lower()).strip().rstrip(';').strip().split(' ')

def kind(stmt):
    w = words(stmt)
    if w[0] in ('begin', 'start'): return 'begin'
    if w[0] == 'rollback' and len(w) > 1 and w[1] in ('to', 'prepared'):
        return 'ok' if w[1] == 'to' else 'end'
    if w[0] in ('rollback', 'abort'): return 'rollback' if w[0] == 'rollback' else 'end'
    if w[0] in ('commit', 'end'): return 'end'
    if w[0] == 'prepare' and len(w) > 1 and w[1] == 'transaction': return 'end'
    return 'ok'

def check(path, embedded, seen):
    problems = []
    rel = os.path.relpath(path, ROOT)
    real = os.path.realpath(path)
    if real in seen:
        return [f'{rel}: includes itself']
    seen = seen | {real}
    try:
        text = open(path, encoding='utf-8').read()
    except OSError as e:
        return [f'{rel}: cannot be read ({e.strerror})']
    items = tokens(text)
    stack = []  # per \if: [is_embedded_if, in_else]
    skipping = lambda: any(e and inside for e, inside in stack)
    sql = []
    embedded_set = False
    for it in items:
        if it[0] == 'meta':
            _, name, args, ln = it
            low = name.lower()
            if low == 'if':
                stack.append([args.replace(' ', '') == ':{?embedded}', False]); continue
            if low == 'elif':
                if stack: stack[-1][0] = False
                continue
            if low == 'else':
                if stack: stack[-1][1] = True
                continue
            if low == 'endif':
                if stack: stack.pop()
                continue
            if embedded and skipping():
                continue
            if low in REFUSED_META:
                problems.append(f'{rel}:{ln}: {REFUSED_META[low]}')
            elif low.startswith('lo_'):
                problems.append(f'{rel}:{ln}: uses large objects (\\{name})')
            elif low in ('o', 'out', 'g') and '|' in args:
                problems.append(f'{rel}:{ln}: pipes output to a program (\\{name} |)')
            elif low == 'set' and re.match(r'(?i)autocommit\b', args):
                problems.append(f'{rel}:{ln}: changes AUTOCOMMIT')
            elif low == 'set' and re.match(r'embedded\b', args):
                embedded_set = True
            elif low in ('ir', 'include_relative'):
                target = os.path.normpath(os.path.join(os.path.dirname(path), args.strip().strip("'\"")))
                if not os.path.realpath(target).startswith(DB_DIR + os.sep):
                    problems.append(f'{rel}:{ln}: includes a file outside scripts/db')
                elif not embedded_set:
                    problems.append(f'{rel}:{ln}: includes a file without \\set embedded first')
                else:
                    problems.extend(check(target, True, seen))
            continue
        _, stmt, ln = it
        if embedded and skipping():
            continue
        for pattern, why in REFUSED_SQL:
            if re.search(pattern, stmt, re.I | re.S):
                problems.append(f'{rel}:{ln}: {why}')
        sql.append((kind(stmt), ln, stmt))
    if embedded:
        for k, ln, stmt in sql:
            if k in ('begin', 'rollback', 'end'):
                problems.append(f'{rel}:{ln}: an included file controls the transaction ({words(stmt)[0].upper()})')
        return problems
    if not sql or sql[0][0] != 'begin':
        problems.append(f'{rel}: the first SQL statement is not BEGIN (one transaction, always rolled back)')
    for k, ln, stmt in sql[1:]:
        if k == 'begin':
            problems.append(f'{rel}:{ln}: a second BEGIN')
    for k, ln, stmt in sql:
        if k == 'end':
            problems.append(f'{rel}:{ln}: {" ".join(words(stmt)[:2]).upper()} could persist')
    rollbacks = [(ln, idx) for idx, (k, ln, _) in enumerate(sql) if k == 'rollback']
    if not sql or sql[-1][0] != 'rollback':
        problems.append(f'{rel}: the last SQL statement is not ROLLBACK (statements after it would run outside the transaction)')
    for ln, idx in rollbacks:
        if idx != len(sql) - 1:
            problems.append(f'{rel}:{ln}: ROLLBACK before the end (what follows would run outside the transaction)')
    return problems

bad = []
for f in sys.argv[1:]:
    p = os.path.join(ROOT, f) if not os.path.isabs(f) else f
    found = check(p, False, frozenset())
    bad.extend(found)
    print(('REFUSED  ' if found else 'GUARD OK ') + os.path.relpath(p, ROOT))
for b in bad:
    print(f'::error::Persistence guard: {b}')
sys.exit(1 if bad else 0)
PY
}

if [ "${1:-}" = "--check" ]; then
  shift
  [ $# -gt 0 ] || { echo "Usage: $0 --check FILE..." >&2; exit 2; }
  guard "$@"
  exit
fi

MANIFEST="${STAGING_ACCEPTANCE_MANIFEST:-scripts/db/staging-acceptance/MANIFEST}"
[ -n "${STAGING_DATABASE_URL:-}" ] || { echo "::error::STAGING_DATABASE_URL is not set. Nothing was run."; exit 1; }
[ -f "$MANIFEST" ] || { echo "::error::No manifest at $MANIFEST. Nothing was run."; exit 1; }

scripts=()
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%%#*}"
  line="$(echo "$line" | xargs)"
  [ -n "$line" ] || continue
  case "$line" in
    /*|*..*) echo "::error::Manifest entry $line must be a path under the repository, without '..'. Nothing was run."; exit 1 ;;
  esac
  [ -f "$line" ] || { echo "::error::Manifest entry $line does not exist. Nothing was run."; exit 1; }
  scripts+=("$line")
done < "$MANIFEST"
[ ${#scripts[@]} -gt 0 ] || { echo "::error::The manifest lists no script. Nothing was run."; exit 1; }

echo "Persistence guard (every script, before anything connects):"
guard "${scripts[@]}" || { echo "::error::A listed script could persist. Nothing was run."; exit 1; }

failed=0
summary=("| Script | Result | Evidence |" "|---|---|---|")
out="$(mktemp)"
trap 'rm -f "$out"' EXIT
for f in "${scripts[@]}"; do
  echo
  echo "=== $f ==="
  start=$SECONDS
  rc=0
  psql "$STAGING_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" >"$out" 2>&1 || rc=$?
  cat "$out"
  verdict="$(grep -oE '[A-Z0-9][A-Z0-9 -]* ACCEPTANCE: (PASS|FAIL).*' "$out" | tail -n 1 || true)"
  if [ "$rc" -eq 0 ] && ! grep -q 'ACCEPTANCE: FAIL' "$out" && [[ "$verdict" == *"ACCEPTANCE: PASS"* ]]; then
    result=PASS
  else
    result=FAIL
    failed=$((failed + 1))
    if [ -z "$verdict" ]; then
      verdict="$(grep -m1 -E 'ERROR|refused:' "$out" | sed 's/^psql:[^ ]* //' | cut -c1-300 || true)"
      verdict="${verdict:-no ACCEPTANCE: PASS line (psql exit $rc)}"
    fi
  fi
  line="$result  $f  ($((SECONDS - start)) s)  ${verdict}"
  echo "$line"
  summary+=("| \`$f\` | $result | ${verdict//|/\\|} |")
  printf '%s\n' "$line" >>"$out.summary"
done
echo
echo "=== Summary ==="
cat "$out.summary"
rm -f "$out.summary"
if [ -n "${STAGING_ACCEPTANCE_SUMMARY:-}" ]; then
  { echo "### SQL acceptance"; echo; printf '%s\n' "${summary[@]}"; echo; } >>"$STAGING_ACCEPTANCE_SUMMARY"
fi
if [ "$failed" -ne 0 ]; then
  echo "::error::$failed acceptance script(s) failed."
  exit 1
fi
echo "Every acceptance script passed; each was rolled back."
