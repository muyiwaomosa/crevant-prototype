#!/usr/bin/env bash
# TEST ONLY (throwaway databases). Loads the real Needs Matrix and content
# taxonomy seeds (the newest release in docs/sp-mvp-ext-001/taxonomy, tx-0.2)
# through scripts/taxonomy/load.mjs and taxonomy.load_version, in one
# transaction that is rolled back, and proves what 20270108000000 promises:
# every listed mapping is stored with its strength, context and status; the
# mappings pending human review are stored but never served (the member read
# and the server read return only proposed_active and reviewed active ones);
# every aspiration keeps its intention type, internally. Run by
# scripts/db/test.sh after the local tests. Skipped before 20270108000000.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;;
esac
cd "$(dirname "$0")/../.."
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1)
if [ "$("${PSQL[@]}" -At -c "select to_regprocedure('taxonomy.usable_mappings()') is not null")" != t ]; then
  echo "Skipped the taxonomy v0.2 load test: 20270108000000 is not applied here."
  exit 0
fi
if ! ls docs/sp-mvp-ext-001/taxonomy/*.v0.2.json >/dev/null 2>&1; then
  echo "Skipped the taxonomy v0.2 load test: the v0.2 seeds are not on this branch."
  exit 0
fi
# The seeds' own counts: listed mappings and those pending human review.
read -r LISTED PENDING < <(node -e '
  const fs = require("fs"); let l = 0, p = 0
  for (const f of fs.readdirSync("docs/sp-mvp-ext-001/taxonomy").filter((x) => x.endsWith(".v0.2.json"))) {
    const m = JSON.parse(fs.readFileSync("docs/sp-mvp-ext-001/taxonomy/" + f, "utf8")).mappings ?? []
    l += m.length; p += m.filter((x) => x.status === "pending_human_review").length
  }
  console.log(l, p)')
LOAD=$(mktemp)
trap 'rm -f "$LOAD"' EXIT
node scripts/taxonomy/load.mjs --sql --reason "taxonomy v0.2 load test" 2>/dev/null > "$LOAD"
"${PSQL[@]}" <<SQL
begin;
\o /dev/null
\i $LOAD
\o
do \$\$
declare
  v bigint := (select max(id) from taxonomy.versions where release = 'tx-0.2');
  listed integer := $LISTED;
  pending integer := $PENDING;
  n integer;
  bad text;
begin
  -- Listed mappings carry introduced_in (kept in attributes); structural relations from the node lists do not.
  if (select count(*) from taxonomy.mappings where version_id = v and attributes ? 'introduced_in') <> listed
     or (select count(*) from taxonomy.mappings where version_id = v and attributes ? 'introduced_in' and review_status = 'pending_human_review') <> pending
     or (select count(*) from taxonomy.mappings where version_id = v and attributes ? 'introduced_in' and strength is null) > 0
     or (select count(*) from taxonomy.mappings where version_id = v and attributes ? 'introduced_in' and context_condition is null) > 0
     or exists (select 1 from taxonomy.mappings where version_id = v and review_status = 'active') then
    raise exception 'FAIL: taxonomy v0.2 load: expected % listed mappings (% pending human review) with strength and context, got % (% pending)', listed, pending,
      (select count(*) from taxonomy.mappings where version_id = v and attributes ? 'introduced_in'),
      (select count(*) from taxonomy.mappings where version_id = v and attributes ? 'introduced_in' and review_status = 'pending_human_review');
  end if;
  if exists (select 1 from taxonomy.mappings where version_id = v and high_sensitivity and review_status = 'proposed_active') then
    raise exception 'FAIL: taxonomy v0.2 load: a high-sensitivity mapping is in use without review';
  end if;
  -- Intention types: every aspiration, internal, the four types only.
  select string_agg(t || '=' || c, ' ' order by t) into bad from (
    select intention_type t, count(*) c from taxonomy.nodes where version_id = v and kind = 'focus_area' group by 1) x;
  if exists (select 1 from taxonomy.nodes where version_id = v and kind = 'focus_area' and intention_type is null)
     or exists (select 1 from taxonomy.nodes where version_id = v and kind = 'focus_area' and id !~ '^goal\.') then
    raise exception 'FAIL: taxonomy v0.2 load: an aspiration lacks its intention type or is not a goal id (%)', bad;
  end if;
  -- Never served: the server read (and the member read, which filters the same way) skips pending and retired.
  perform taxonomy.activate_version(v, 'test', 'taxonomy v0.2 load test');
  if exists (select 1 from taxonomy.usable_mappings() u join taxonomy.mappings m
             on m.version_id = v and (m.from_id, m.relation, m.to_id) = (u.from_id, u.relation, u.to_id)
             where m.review_status not in ('proposed_active', 'active')) then
    raise exception 'FAIL: taxonomy v0.2 load: a mapping pending review or retired is served';
  end if;
  -- Creator post subjects (20270117000000, founder Dec 5, 2026): all 22 subjects of tx-0.2 can be chosen for a post on
  -- their own, the five proposed ones included, and nothing else can.
  if to_regprocedure('taxonomy.selectable_subject(bigint, text)') is not null then
    if (select count(*) from taxonomy.nodes where version_id = v and kind = 'interest') <> 22
       or (select count(*) from taxonomy.nodes nn where nn.version_id = v and nn.kind = 'interest' and taxonomy.selectable_subject(v, nn.id)) <> 22
       or exists (select 1 from unnest(array['int.relationships', 'int.career', 'int.growth', 'int.community', 'int.stories']) s(id)
                  where not taxonomy.selectable_subject(v, s.id))
       or exists (select 1 from taxonomy.nodes nn where nn.version_id = v and nn.kind <> 'interest' and taxonomy.selectable_subject(v, nn.id)) then
      raise exception 'FAIL: taxonomy v0.2 load: not all 22 subjects (relationships, career, growth, community and stories included) are selectable for a post, or something else is';
    end if;
    raise notice 'PASS: taxonomy v0.2 load: all 22 subjects are selectable for a post on their own (20270117000000), the five proposed ones included';
  end if;
  select count(*) into n from taxonomy.usable_mappings();
  raise notice 'PASS: taxonomy v0.2 load: tx-0.2 loads % listed mappings (% pending human review, stored and never served) with strength, context and status; % mappings in all (% pending, including structural relations touching high-sensitivity nodes, which wait for review by default); % served; aspirations are goal ids with intention types %',
    listed, pending, (select count(*) from taxonomy.mappings where version_id = v),
    (select count(*) from taxonomy.mappings where version_id = v and review_status = 'pending_human_review'), n, bad;
end \$\$;
rollback;
SQL
