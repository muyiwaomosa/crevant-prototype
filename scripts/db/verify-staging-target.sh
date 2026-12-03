#!/usr/bin/env bash
# Refuses to continue unless every signal points at the one approved staging
# project. Run before anything connects to a remote database.
#
# Inputs (environment variables):
#   EXPECTED_PROJECT_REF   hard-coded in the workflow file (changing it needs a reviewed PR)
#   SUPABASE_PROJECT_REF   GitHub "staging" environment variable
#   CONFIRM_PROJECT_REF    typed by the person running the workflow
#   STAGING_DATABASE_URL   GitHub "staging" environment secret (never printed)
#   EXPECTED_DB_USER       optional: the login the URL must use (default:
#                          postgres). The waitlist admin workflow sets
#                          waitlist_admin, so only the restricted login passes.
#
# The connection string must:
#   - be a postgres:// or postgresql:// URL with a password
#   - point at Supabase (host ending .supabase.com or .supabase.co)
#   - name the expected project, either as the pooler user "<login>.<ref>"
#     or as the direct host "db.<ref>.supabase.co" with the user "<login>"
#     (<login> is EXPECTED_DB_USER, default postgres)
#   - use port 5432 (session pooler or direct), not the 6543 transaction pooler
#   - not disable or weaken TLS
#   - with REQUIRE_VERIFY_FULL=1 (the rollback workflow): carry no connection
#     settings at all except sslmode=verify-full, so full certificate and
#     hostname verification can't be overridden from the URL
#
# Hard Production refusal (docs/sp-mvp-ext-001/20-STAGING-RELEASE-STRUCTURE.md):
# the expected reference, and the project inside the connection string, must
# be the staging reference in config/supabase-projects.json and never either
# Production project recorded there (the waitlist project or member
# Production). This holds even if a workflow's own EXPECTED_PROJECT_REF were
# edited on the staging branch.
set -euo pipefail

fail() { echo "::error::$1"; exit 1; }

: "${EXPECTED_PROJECT_REF:?}" 
[ -n "${SUPABASE_PROJECT_REF:-}" ] || fail "SUPABASE_PROJECT_REF is not set in the staging environment."
[ -n "${CONFIRM_PROJECT_REF:-}" ] || fail "No project reference was typed to confirm the run."
[ -n "${STAGING_DATABASE_URL:-}" ] || fail "STAGING_DATABASE_URL is not set in the staging environment."

[[ "$EXPECTED_PROJECT_REF" =~ ^[a-z0-9]{20}$ ]] || fail "The expected project reference in the workflow is malformed."
[ "$SUPABASE_PROJECT_REF" = "$EXPECTED_PROJECT_REF" ] || fail "SUPABASE_PROJECT_REF does not match the approved staging project."
[ "$CONFIRM_PROJECT_REF" = "$EXPECTED_PROJECT_REF" ] || fail "The typed confirmation does not match the approved staging project."

# Parse the URL without ever printing it. On GitHub Actions, mask the password
# first, in case any later tool echoes part of the URL.
CONFIG_FILE="$(cd "$(dirname "$0")/../.." && pwd)/config/supabase-projects.json" python3 - <<'PY'
import json, os, sys
from urllib.parse import urlsplit, parse_qs, unquote

def fail(msg):
    print(f"::error::{msg}")
    sys.exit(1)

raw = os.environ["STAGING_DATABASE_URL"]
expected = os.environ["EXPECTED_PROJECT_REF"]
try:
    with open(os.environ["CONFIG_FILE"], encoding="utf-8") as fh:
        projects = json.load(fh)
except (OSError, ValueError):
    fail("config/supabase-projects.json could not be read, so the Production projects can't be refused. Nothing was done.")
production_refs = {r for r in ((projects.get("production") or {}).get("ref"), (projects.get("memberProduction") or {}).get("ref")) if r}
if expected in production_refs:
    fail("The expected project is a Production project. A staging run never touches Production. Nothing was done.")
if (projects.get("staging") or {}).get("ref") != expected:
    fail("The expected project is not the staging project in config/supabase-projects.json. Nothing was done.")
try:
    u = urlsplit(raw)
    port = u.port
except ValueError:
    fail("STAGING_DATABASE_URL is not a valid URL (check that special characters in the password are URL-encoded).")

if u.password and os.environ.get("GITHUB_ACTIONS") == "true":
    for secret in {u.password, unquote(u.password)}:
        print(f"::add-mask::{secret}")

if u.scheme not in ("postgres", "postgresql"):
    fail("STAGING_DATABASE_URL must start with postgresql://")
if not u.password:
    fail("STAGING_DATABASE_URL has no password.")
host = (u.hostname or "").lower()
if not (host.endswith(".supabase.com") or host.endswith(".supabase.co")):
    fail("STAGING_DATABASE_URL does not point at a Supabase host.")

user = unquote(u.username or "")
login = os.environ.get("EXPECTED_DB_USER") or "postgres"
if user.startswith(login + "."):
    ref = user.split(".", 1)[1]
    kind = "session pooler"
elif host.startswith("db.") and host.endswith(".supabase.co"):
    ref = host[len("db."):-len(".supabase.co")]
    kind = "direct connection"
    if login != "postgres" and user != login:
        fail(f"STAGING_DATABASE_URL must log in as {login}.")
else:
    fail(f"STAGING_DATABASE_URL must log in as {login} on the approved project (pooler user {login}.<project ref>).")

if ref in production_refs:
    fail("STAGING_DATABASE_URL belongs to a Production project. A staging run never touches Production.")
if ref != expected:
    fail("STAGING_DATABASE_URL belongs to a different Supabase project than the approved staging project.")
if port != 5432:
    fail("STAGING_DATABASE_URL must use port 5432 (session pooler or direct), not the transaction pooler.")
sslmode = parse_qs(u.query).get("sslmode", [""])[0].lower()
if sslmode in ("disable", "allow", "prefer"):
    fail("STAGING_DATABASE_URL must not disable or weaken TLS (remove the sslmode setting).")
if os.environ.get("REQUIRE_VERIFY_FULL") == "1":
    params = parse_qs(u.query, keep_blank_values=True)
    if any(k != "sslmode" for k in params) or params.get("sslmode", ["verify-full"]) != ["verify-full"]:
        fail("STAGING_DATABASE_URL must not carry connection settings here, except sslmode=verify-full (full certificate verification).")

print(f"Target verified: Supabase project {ref} via {kind} on port 5432.")
PY
