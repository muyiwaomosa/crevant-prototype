#!/usr/bin/env bash
# TEST ONLY (throwaway databases). SP-MVP-EXT-001 round 3, stream T
# (20270112000000): the real taxonomy seeds (the newest release in
# docs/sp-mvp-ext-001/taxonomy) loaded through scripts/taxonomy/load.mjs and
# taxonomy.load_version, in one transaction that is rolled back. Proves:
#   * the committed review batch file is current with the seeds, and names
#     exactly the mappings the database holds as pending_human_review (each
#     once, in one batch);
#   * none of them may be decided under delegated authority (none is standard
#     by every measure), and loading approves nothing;
#   * the Ask purpose is active with its member wording, never goal eligible,
#     and offered to the classifier; Trust & intimacy and cultural community
#     keep their tiers;
#   * with the release active, nothing pending is served (check 078 run on
#     the real release).
# Run by scripts/db/test.sh after the local tests. Skipped before 20270112000000.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;;
esac
cd "$(dirname "$0")/../.."
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1)
if [ "$("${PSQL[@]}" -At -c "select to_regprocedure('taxonomy.mapping_is_standard(bigint, text, text, text)') is not null")" != t ]; then
  echo "Skipped the taxonomy review test: 20270112000000 is not applied here."
  exit 0
fi
node scripts/taxonomy/review-batches.mjs --check
RELEASE=$(node -e 'import("./scripts/taxonomy/review-batches.mjs").then((m) => console.log(m.fromSeeds().release))')
BATCHES="docs/sp-mvp-ext-001/taxonomy-review/review-batches.$RELEASE.json"
LOAD=$(mktemp)
EXPECTED=$(mktemp)
trap 'rm -f "$LOAD" "$EXPECTED"' EXIT
node scripts/taxonomy/load.mjs --sql --reason "taxonomy review test" 2>/dev/null > "$LOAD"
# The batch file's mappings, one "from relation to batch" per line.
node -e '
  const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
  for (const b of d.batches) for (const m of b.mappings) console.log([m.from, m.relation, m.to, b.id].join("\t"))' "$BATCHES" > "$EXPECTED"
"${PSQL[@]}" <<SQL
begin;
\o /dev/null
\i $LOAD
\o
create temp table expected (from_id text, relation text, to_id text, batch text);
\copy expected from '$EXPECTED'
do \$\$
declare
  v bigint := (select max(id) from taxonomy.versions where release = '$RELEASE');
  n_pending integer;
  n_expected integer := (select count(*) from expected);
  missing text;
  extra text;
begin
  select count(*) into n_pending from taxonomy.mappings where version_id = v and review_status = 'pending_human_review';
  select string_agg(e.from_id || ' ' || e.relation || ' ' || e.to_id, ', ') into missing from expected e
  where not exists (select 1 from taxonomy.mappings m where m.version_id = v and (m.from_id, m.relation, m.to_id) = (e.from_id, e.relation, e.to_id)
                    and m.review_status = 'pending_human_review');
  select string_agg(m.from_id || ' ' || m.relation || ' ' || m.to_id, ', ') into extra from taxonomy.mappings m
  where m.version_id = v and m.review_status = 'pending_human_review'
    and not exists (select 1 from expected e where (m.from_id, m.relation, m.to_id) = (e.from_id, e.relation, e.to_id));
  if n_pending <> n_expected or missing is not null or extra is not null
     or (select count(*) from (select distinct from_id, relation, to_id from expected) x) <> n_expected then
    raise exception 'FAIL: taxonomy review: the batch file (% mappings) and the database (% pending) differ; missing: %; extra: %', n_expected, n_pending, missing, extra;
  end if;
  if exists (select 1 from expected e where taxonomy.mapping_is_standard(v, e.from_id, e.relation, e.to_id)) then
    raise exception 'FAIL: taxonomy review: a pending mapping could be decided under delegated authority';
  end if;
  if exists (select 1 from taxonomy.mappings where version_id = v and (review_status = 'active' or reviewed_by is not null)) then
    raise exception 'FAIL: taxonomy review: loading recorded a review';
  end if;
  -- Ask, and the sensitive nodes.
  if not exists (select 1 from taxonomy.nodes where version_id = v and id = 'pur.ask' and kind = 'purpose' and status = 'active'
                 and member_label = 'Asking for ideas or help' and (attributes ->> 'goal_eligible')::boolean is false) then
    raise exception 'FAIL: taxonomy review: the Ask purpose is not active with its member wording and never goal eligible';
  end if;
  if (select sensitivity from taxonomy.nodes where version_id = v and id = 'top.intimacy') <> 'high'
     or (select sensitivity from taxonomy.nodes where version_id = v and id = 'goal.community.belonging.culture') <> 'high'
     or (select sensitivity from taxonomy.nodes where version_id = v and id = 'top.cultural_communities') <> 'elevated'
     or (select status from taxonomy.nodes where version_id = v and id = 'top.intimacy') <> 'active'
     or (select status from taxonomy.nodes where version_id = v and id = 'top.cultural_communities') <> 'active' then
    raise exception 'FAIL: taxonomy review: Trust & intimacy or cultural community lost its place or tier';
  end if;
  perform taxonomy.activate_version(v, 'test', 'taxonomy review test');
  if not (taxonomy.classifier_snapshot() -> 'facets' -> 'purpose' ? 'pur.ask') then
    raise exception 'FAIL: taxonomy review: the classifier is not offered the Ask purpose';
  end if;
  if exists (select 1 from taxonomy.usable_mappings() u join expected e on (e.from_id, e.relation, e.to_id) = (u.from_id, u.relation, u.to_id)) then
    raise exception 'FAIL: taxonomy review: a mapping in a review batch is served';
  end if;
  raise notice 'PASS: taxonomy review: % (% pending human review) matches the batch file exactly (% batches, each mapping once); none is standard, so none can be decided under delegated authority, and loading recorded no review; Ask is active as "Asking for ideas or help", never goal eligible and offered to the classifier; Trust & intimacy (high) and cultural community (topic elevated, aspiration high) keep their place; with the release active none of them is served',
    '$RELEASE', n_pending, (select count(distinct batch) from expected);
end \$\$;
\i supabase/tests/078_taxonomy_sensitive_nodes.sql
rollback;
SQL
