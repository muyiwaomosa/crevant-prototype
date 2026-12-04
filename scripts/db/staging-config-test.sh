#!/usr/bin/env bash
# TEST ONLY (a throwaway database of its own): scripts/db/staging-config.sql,
# the platform-neutral SP-MVP-EXT-001 staging configuration, exactly as the
# founder runs it (payload file from scripts/taxonomy/write-payload-sql.mjs,
# then psql -X -f), on a database shaped like staging. Run by scripts/db/test.sh.
#
# Proves, each refusal changing nothing:
#   * it refuses member Production (env_identity.marker);
#   * it refuses with no payload file, and with a payload that does not match
#     the md5 and length its file names;
#   * on staging it loads and activates tx-0.2 with the FULL payload (well past
#     64 KiB: the same bytes and md5 as the loader's file output, and every
#     node and mapping of the payload stored), sets the stand-in classifier's
#     one-cent caps, and leaves all twelve switches off;
#   * run again, it refuses because tx-0.2 is already loaded.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database server}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run: throwaway databases only." >&2; exit 1 ;;
esac
DB=staging_config_test
ADMIN="${DATABASE_URL%/*}/postgres"
URL="${DATABASE_URL%/*}/$DB"
fail() { echo "FAIL: staging config: $1" >&2; exit 1; }
WORK="$(mktemp -d)"
psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null
if [ -z "${KEEP_DB:-}" ]; then
  trap 'rm -rf "$WORK"; psql "$ADMIN" -q -X -c "drop database if exists '"$DB"' with (force)" >/dev/null 2>&1 || true' EXIT
else
  trap 'rm -rf "$WORK"' EXIT
fi
P=(psql "$URL" -v ON_ERROR_STOP=1 -q -X)
q() { "${P[@]}" -At -c "$1"; }

# A database shaped like staging: every migration recorded, exactly one founder, every switch off.
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"; done
F=00000000-0000-4000-8000-00000000c0f1
"${P[@]}" >/dev/null <<SQL
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key);
create schema if not exists cron;
create table if not exists cron.job (jobname text, schedule text, active boolean);
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$F', 'sc-founder@example.test', now(), '{}');
update public.profiles p set username = 'sc_founder', display_name = 'Test founder' where p.id = '$F';
update ops.member_launch_settings set founder_user_id = '$F' where id;
select ops.grant_member_access('$F', 'founder', 'staging-config-test');
insert into ops.age_attestations (user_id, wording_version, source) values ('$F', 'adult-v1', 'test') on conflict do nothing;
SQL
for f in supabase/migrations/*.sql; do q "insert into supabase_migrations.schema_migrations values ('$(basename "$f" | cut -d_ -f1)') on conflict do nothing" >/dev/null; done

SWITCHES="'focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences','observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider','clique_loyalty','goal_discover','taxonomy_delegated_review'"
[ "$(q "select count(*) from ops.feature_switches where not enabled and feature in ($SWITCHES)")" = 12 ] || fail "the staging-shaped database does not start with the twelve switches present and off"
state() { q "select (select count(*) from taxonomy.versions), (select count(*) from taxonomy.nodes), (select count(*) from taxonomy.mappings),
                    (select string_agg(release || ':' || status, ',' order by id) from taxonomy.versions),
                    (select row(s.*)::text from intel.settings s where s.id),
                    (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches),
                    (select count(*) from ops.feature_switch_events)"; }

# The script, in its own folder with the payload file next to it, as the founder's checkout has it.
cp scripts/db/staging-config.sql "$WORK/staging-config.sql"
run() { psql "$URL" -X -f "$WORK/staging-config.sql" 2>&1; }

# The loader's own file output, the reference: the payload must arrive whole.
node scripts/taxonomy/load.mjs > "$WORK/reference.json" 2>/dev/null
REF_MD5="$(tr -d '\n' < "$WORK/reference.json" | md5sum | cut -d' ' -f1)"
REF_BYTES="$(tr -d '\n' < "$WORK/reference.json" | wc -c | tr -d ' ')"
[ "$REF_BYTES" -gt 65536 ] || fail "the reference payload is only $REF_BYTES bytes"

# Refused with no payload file.
before=$(state)
out=$(run || true)
grep -q "staging-config-payload.sql: No such file or directory" <<<"$out" || fail "it did not stop without a payload file: $(tail -3 <<<"$out")"
[ "$(state)" = "$before" ] || fail "running without a payload file changed something"
echo "PASS: without the payload file it stops and changes nothing"

# The payload file, as the founder writes it.
writer=$(node scripts/taxonomy/write-payload-sql.mjs --out "$WORK/staging-config-payload.sql")
W_MD5=$(sed -n 's/^payload md5: *//p' <<<"$writer")
W_BYTES=$(sed -n 's/^payload bytes: *//p' <<<"$writer")
W_SHA=$(sed -n 's/^file sha256: *//p' <<<"$writer")
[ "$W_MD5" = "$REF_MD5" ] && [ "$W_BYTES" = "$REF_BYTES" ] || fail "the writer's payload ($W_BYTES bytes, $W_MD5) is not the loader's file output ($REF_BYTES bytes, $REF_MD5)"
[ "$W_SHA" = "$(sha256sum "$WORK/staging-config-payload.sql" | cut -d' ' -f1)" ] || fail "the writer printed the wrong file sha256"
LC_ALL=C grep -q '[^[:print:][:space:]]' "$WORK/staging-config-payload.sql" && fail "the payload file is not plain ASCII"
echo "PASS: the payload writer matches the loader's file output ($W_BYTES bytes, md5 $W_MD5) and prints the file's sha256"

# Refused on member Production.
q "create schema env_identity; create table env_identity.marker (label text primary key)" >/dev/null
before=$(state)
out=$(run || true)
grep -q "refused, nothing changed: this is the member Production database" <<<"$out" || fail "it did not refuse member Production: $(grep -m1 -E 'ERROR|refused' <<<"$out")"
[ "$(state)" = "$before" ] || fail "the Production refusal changed something"
q "drop schema env_identity cascade" >/dev/null
echo "PASS: it refuses member Production (env_identity.marker) and changes nothing"

# Refused with a payload that is not the one its file names (cut short, as a pipe once cut it).
cp "$WORK/staging-config-payload.sql" "$WORK/good-payload.sql"
node -e '
  const fs = require("fs"), f = process.argv[1]
  const t = fs.readFileSync(f, "ascii").replace(/(values \(\$(payload_[0-9a-f]+)\$)(.*?)(\$\2\$\);)/, (m, a, tag, body, z) => a + body.slice(0, 65536) + z)
  fs.writeFileSync(f, t, "ascii")' "$WORK/staging-config-payload.sql"
before=$(state)
out=$(run || true)
grep -q "refused, nothing changed: the payload (65536 bytes" <<<"$out" || fail "it did not refuse a payload cut short: $(grep -m1 -E 'ERROR|refused' <<<"$out")"
[ "$(state)" = "$before" ] || fail "the cut payload refusal changed something"
cp "$WORK/good-payload.sql" "$WORK/staging-config-payload.sql"
echo "PASS: it refuses a payload cut at 64 KiB and changes nothing"

# The configuration itself, from a copy with Windows line endings (CRLF), as a
# Windows checkout may have it; the refusals above ran the LF original.
sed 's/$/\r/' scripts/db/staging-config.sql > "$WORK/staging-config.sql"
grep -q $'\r$' "$WORK/staging-config.sql" || fail "the CRLF copy has no CRLF"
out=$(run) || fail "the configuration did not run: $(grep -m1 -E 'ERROR|refused' <<<"$out")"
grep -qE "^ *$REF_BYTES \| $REF_MD5 *$" <<<"$out" || fail "the script did not print the full payload's bytes and md5: $(grep -m1 -A2 payload_bytes <<<"$out")"
V=$(q "select id from taxonomy.versions where release = 'tx-0.2'")
[ -n "$V" ] || fail "tx-0.2 is not loaded"
[ "$(q "select status = 'active' and activated_at is not null from taxonomy.versions where id = $V")" = t ] || fail "tx-0.2 is not active"
read -r PN PM < <(node -e 'const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log(p.nodes.length, (p.mappings ?? []).length)' "$WORK/reference.json")
[ "$(q "select count(*) from taxonomy.nodes where version_id = $V")" = "$PN" ] || fail "tx-0.2 has $(q "select count(*) from taxonomy.nodes where version_id = $V") nodes, the payload $PN"
[ "$(q "select count(*) from taxonomy.mappings where version_id = $V and attributes ? 'introduced_in'")" -ge 1 ] || fail "tx-0.2 has no listed mappings"
[ "$(q "select count(*) from taxonomy.mappings where version_id = $V")" -ge "$PM" ] || fail "tx-0.2 has fewer mappings than the payload's $PM"
[ "$(q "select provider = 'stub' and shadow_mode and daily_cap_usd = 0.01 and monthly_cap_usd = 0.01 and price_input_per_mtok_usd = 0 and price_output_per_mtok_usd = 0 from intel.settings where id")" = t ] \
  || fail "the classifier is not the stand-in configuration"
[ "$(q "select count(*) from ops.feature_switches where not enabled and feature in ($SWITCHES)")" = 12 ] || fail "the twelve switches are not all off"
[ "$(q "select count(*) from ops.feature_switches where enabled and feature in ($SWITCHES)")" = 0 ] || fail "a switch is on"
[ "$(q "select to_regclass('pg_temp.staging_config_payload') is null")" = t ] || fail "the payload table outlived the transaction"
echo "PASS: it loads and activates tx-0.2 with the full payload ($REF_BYTES bytes, $PN nodes, at least $PM mappings), the stand-in caps, all twelve switches off"

# Run again: refused, tx-0.2 is already loaded.
before=$(state)
out=$(run || true)
grep -q "refused, nothing changed: tx-0.2 is already loaded here" <<<"$out" || fail "it did not refuse a second load: $(grep -m1 -E 'ERROR|refused' <<<"$out")"
[ "$(state)" = "$before" ] || fail "the second run changed something"
echo "PASS: run again, it refuses because tx-0.2 is already loaded, and changes nothing"
echo "Staging config checks passed"
