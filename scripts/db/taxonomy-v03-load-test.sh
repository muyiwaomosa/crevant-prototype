#!/usr/bin/env bash
# TEST ONLY (throwaway databases). SP-UX-002 v1.3 content taxonomy tx-0.3 (07-TRACEABILITY AC-5-1 to AC-5-4), in one
# transaction that is rolled back. With tx-0.2 loaded through scripts/taxonomy/load.mjs and active, members' post
# labels and interests set on it, then tx-0.3 loaded the same way, made into its activation copy
# (scripts/db/taxonomy-tx03-activation-copy.sql) and activated by the founder (public.app_founder_taxonomy_activate),
# it proves:
#   * AC-5-1: tx-0.3 loads through the existing loader with 22 interests, 257 topic records, 254 selectable once
#     active (3 deprecated), every parent, merge and mapping resolving inside the version;
#   * AC-5-2: every tx-0.2 node id is kept; no post, post label, member interest or legacy member topic row is
#     rewritten; the 3 deprecated topics keep their labelled posts (their topic pages still list them) and are
#     refused for a new label, while their replacements are accepted; a member who already holds one keeps it
#     (founder decision, 10 December 2026): it reads back marked retired with its replacements, a save of an
#     unrelated change keeps it, a deprecated topic they do not hold is refused, and leaving it out of a save removes it;
#   * AC-5-3: search finds topics by synonym: "soccer" finds Football (Soccer), "motivation" finds Mindset & resilience;
#   * AC-5-4: the founder rollback (scripts/db/taxonomy-rollback-to-tx02.sql) re-activates the stored tx-0.2 and
#     retires tx-0.3 without touching a label, interest or post; members' tx-0.2 interests read back; the stored tx-0.3
#     is re-activated afterwards (scripts/db/taxonomy-roll-forward-to-tx03.sql), and the tx-0.3-only interests show again;
#     a save while tx-0.2 is active keeps a tx-0.3-only interest, and the held deprecated topic is still held after both.
# Run by scripts/db/test.sh after the tx-0.2 tests. Skipped before 20270126300000 or when the seeds are absent.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run against a Supabase project." >&2; exit 1 ;;
esac
cd "$(dirname "$0")/../.."
PSQL=(psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1)
if [ "$("${PSQL[@]}" -At -c "select to_regprocedure('public.app_search_all(text)') is not null")" != t ]; then
  echo "Skipped the taxonomy tx-0.3 load test: 20270126300000 is not applied here."
  exit 0
fi
if ! ls docs/sp-mvp-ext-001/taxonomy/*.v0.2.json docs/sp-ux-002/v1.3/taxonomy/*.v0.3.json >/dev/null 2>&1; then
  echo "Skipped the taxonomy tx-0.3 load test: the tx-0.2 or tx-0.3 seeds are not on this branch."
  exit 0
fi
if [ "$("${PSQL[@]}" -At -c "select taxonomy.active_version() is null")" != t ]; then
  echo "FAIL: the taxonomy tx-0.3 load test needs a database without an active taxonomy version." >&2
  exit 1
fi
LOAD02=$(mktemp)
LOAD03=$(mktemp)
trap 'rm -f "$LOAD02" "$LOAD03"' EXIT
node scripts/taxonomy/load.mjs --sql --release tx-0.2 --reason "taxonomy tx-0.3 load test: tx-0.2 first" docs/sp-mvp-ext-001/taxonomy 2>/dev/null > "$LOAD02"
node scripts/taxonomy/load.mjs --sql --reason "taxonomy tx-0.3 load test" docs/sp-ux-002/v1.3/taxonomy 2>/dev/null > "$LOAD03"
"${PSQL[@]}" -v load02="$LOAD02" -v load03="$LOAD03" <<'SQL'
begin;
\o /dev/null
create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d15000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: taxonomy tx-0.3: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.labels(m text, post text, topics text[]) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_set_post_labels(%L::uuid, null, %L::text[], null)', pg_temp.u(post), topics));
$$;
create function pg_temp.interests(m text, nodes text[]) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_set_my_interests(%L::text[], true, null)', nodes));
$$;
create function pg_temp.activate(release text) returns jsonb language sql as $$
  select pg_temp.q('01', format('select to_jsonb(true) from (select public.app_founder_taxonomy_activate(%s, %L)) x',
                                (select max(v.id) from taxonomy.versions v where v.release = release and v.status = 'draft'),
                                'taxonomy tx-0.3 load test: activate ' || release));
$$;
create function pg_temp.search_ids(m text, query text) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'id'), '{}')
  from jsonb_array_elements(pg_temp.q(m, format('select public.app_search_all(%L)', query)) -> 'topics') x;
$$;
create function pg_temp.page_ids(m text, node text) returns uuid[] language sql as $$
  select coalesce(array_agg((x ->> 'id')::uuid), '{}')
  from jsonb_array_elements(pg_temp.q(m, format('select coalesce(jsonb_agg(to_jsonb(r)), ''[]''::jsonb) from public.app_topic_posts(%L) r', node))) x;
$$;
create function pg_temp.my_interests(m text) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'id' order by x ->> 'id'), '{}')
  from jsonb_array_elements(pg_temp.q(m, 'select public.app_my_interests()') -> 'nodes') x;
$$;
-- Every row a member or post owns that a taxonomy change must never rewrite.
create function pg_temp.snapshot(name text) returns void language plpgsql as $$
begin
  execute format('create temp table %I_labels as select * from intel.post_labels', name);
  execute format('create temp table %I_interests as select * from social.member_interest_nodes', name);
  execute format('create temp table %I_topics as select * from social.member_topics', name);
  execute format('create temp table %I_posts as select * from social.posts', name);
end $$;
create function pg_temp.unchanged(name text) returns boolean language plpgsql as $$
declare n bigint := 0; d bigint;
begin
  execute format('select count(*) from ((select * from intel.post_labels except all select * from %1$I_labels) union all (select * from %1$I_labels except all select * from intel.post_labels)) z', name) into d; n := n + d;
  execute format('select count(*) from ((select * from social.member_interest_nodes except all select * from %1$I_interests) union all (select * from %1$I_interests except all select * from social.member_interest_nodes)) z', name) into d; n := n + d;
  execute format('select count(*) from ((select * from social.member_topics except all select * from %1$I_topics) union all (select * from %1$I_topics except all select * from social.member_topics)) z', name) into d; n := n + d;
  execute format('select count(*) from ((select * from social.posts except all select * from %1$I_posts) union all (select * from %1$I_posts except all select * from social.posts)) z', name) into d; n := n + d;
  return n = 0;
end $$;

-- F 01 founder, C 02 creator, M 03 member.
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'tx03-' || n || '@example.test', now() - interval '10 days', '{}' from unnest(array['01', '02', '03']) n;
reset role;
update public.profiles set username = 'tx03_' || right(id::text, 2), display_name = 'Taxonomy Tester ' || right(id::text, 2)
where id in (select pg_temp.u(n) from unnest(array['01', '02', '03']) n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
-- The member launch gate starts closed; open it the way every local test does (throwaway databases only).
\i supabase/tests-local/005_launch_gate_open_for_tests.sql
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'tx03-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'tx03-test') from unnest(array['02', '03']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'tx03 test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'tx03 test: none required');
update ops.feature_switches set enabled = true where feature in ('creator_profiles', 'ux13_my_interests', 'ux13_discover');
delete from social.member_interest_nodes where member_id in (select pg_temp.u(n) from unnest(array['01', '02', '03']) n);
insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.u('a1'), pg_temp.u('02'), 'Selling to my first customers.', null, now() - interval '1 day'),
  (pg_temp.u('a2'), pg_temp.u('02'), 'Knitting and photos.', null, now() - interval '2 days'),
  (pg_temp.u('a3'), pg_temp.u('02'), 'Morning prayer.', null, now() - interval '3 days'),
  (pg_temp.u('a4'), pg_temp.u('02'), 'Grit on a hard week.', null, now() - interval '4 days'),
  (pg_temp.u('a5'), pg_temp.u('02'), 'Marketing on a budget.', null, now() - interval '5 days');

-- tx-0.2, through the loader, activated by the founder; labels and interests set on it.
\i :load02
\o
do $$
begin
  perform pg_temp.ok(pg_temp.err(pg_temp.activate('tx-0.2')) is null, 'the founder activates tx-0.2');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a1', array['top.sales_marketing'])) is null, 'tx-0.2: a post labelled Sales & marketing');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a2', array['top.photography_crafts'])) is null, 'tx-0.2: a post labelled Photography & crafts');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a3', array['top.spiritual_practices'])) is null, 'tx-0.2: a post labelled Prayer, study & reflection');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a4', array['top.mindset_resilience'])) is null, 'tx-0.2: a post labelled Mindset & resilience');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['top.sales_marketing', 'top.spiritual_practices', 'int.food'])) is null,
                     'tx-0.2: member interests including two topics tx-0.3 deprecates');
  perform pg_temp.ok(pg_temp.my_interests('03') = array['int.food', 'top.sales_marketing', 'top.spiritual_practices'], 'tx-0.2: the member reads their interests');
end $$;
\o /dev/null
select pg_temp.snapshot('before03');

-- tx-0.3: the loader's one statement (a draft), its activation copy, the founder's activation.
\i :load03
\o
do $$
declare
  v2 bigint := (select max(id) from taxonomy.versions where release = 'tx-0.2');
  v3 bigint := (select max(id) from taxonomy.versions where release = 'tx-0.3');
  bad text;
begin
  -- AC-5-1
  perform pg_temp.ok((select status from taxonomy.versions where id = v3) = 'draft', 'tx-0.3 loads as a draft');
  perform pg_temp.ok((select count(*) from taxonomy.nodes where version_id = v3 and kind = 'interest') = 22, '22 interests');
  perform pg_temp.ok((select count(*) from taxonomy.nodes where version_id = v3 and kind = 'topic') = 257, '257 topic records');
  perform pg_temp.ok((select count(*) from taxonomy.nodes where version_id = v3 and kind = 'topic' and status <> 'deprecated') = 254, '254 topics not deprecated');
  perform pg_temp.ok((select array_agg(id order by id) from taxonomy.nodes where version_id = v3 and status = 'deprecated')
                     = array['top.photography_crafts', 'top.sales_marketing', 'top.spiritual_practices'], 'exactly the 3 approved deprecations');
  select string_agg(n.id, ', ') into bad from taxonomy.nodes n where n.version_id = v3
    and ((n.parent_id is not null and not exists (select 1 from taxonomy.nodes p where p.version_id = v3 and p.id = n.parent_id))
         or (n.merged_into is not null and not exists (select 1 from taxonomy.nodes p where p.version_id = v3 and p.id = n.merged_into)));
  perform pg_temp.ok(bad is null, 'every parent and merge resolves: ' || coalesce(bad, ''));
  select string_agg(m.from_id || ' ' || m.relation || ' ' || m.to_id, ', ') into bad from taxonomy.mappings m where m.version_id = v3
    and (not exists (select 1 from taxonomy.nodes a where a.version_id = v3 and a.id = m.from_id)
         or not exists (select 1 from taxonomy.nodes b where b.version_id = v3 and b.id = m.to_id));
  perform pg_temp.ok(bad is null, 'every mapping resolves: ' || coalesce(bad, ''));
  perform pg_temp.ok((select count(*) from taxonomy.mappings where version_id = v3) > 0, 'tx-0.3 has mappings');
  -- AC-5-2: every tx-0.2 id kept, with its kind and parent.
  select string_agg(o.id, ', ') into bad from taxonomy.nodes o where o.version_id = v2
    and not exists (select 1 from taxonomy.nodes n where n.version_id = v3 and n.id = o.id and n.kind = o.kind and n.parent_id is not distinct from o.parent_id);
  perform pg_temp.ok(bad is null, 'every tx-0.2 id is kept with its kind and parent: ' || coalesce(bad, ''));
end $$;
\o /dev/null
\i scripts/db/taxonomy-tx03-activation-copy.sql
\o
do $$
declare
  v3 bigint := (select max(id) from taxonomy.versions where release = 'tx-0.3');
begin
  perform pg_temp.ok((select count(*) from taxonomy.nodes n where n.version_id = v3 and n.kind = 'topic' and n.status = 'active'
                        and taxonomy.selectable_subject(v3, n.parent_id) and coalesce(n.attributes ->> 'commercial', 'false') = 'false') = 254,
                     'the activation copy: 254 selectable topics');
  perform pg_temp.ok((select count(*) from taxonomy.nodes where version_id = v3 and kind = 'interest' and taxonomy.selectable_subject(v3, id)) = 22,
                     'the activation copy: 22 selectable interests');
  perform pg_temp.ok(pg_temp.err(pg_temp.activate('tx-0.3')) is null, 'the founder activates tx-0.3');
  perform pg_temp.ok(taxonomy.active_version() = v3, 'tx-0.3 is active');
  perform pg_temp.ok((select status from taxonomy.versions where id = (select max(id) from taxonomy.versions where release = 'tx-0.2')) = 'retired',
                     'tx-0.2 is retired, still stored');
  -- AC-5-2: nothing rewritten; the deprecated topics keep their posts and cannot be chosen again.
  perform pg_temp.ok(pg_temp.unchanged('before03'), 'activating tx-0.3 rewrites no post, post label, member interest or legacy topic');
  perform pg_temp.ok(pg_temp.u('a1') = any (pg_temp.page_ids('03', 'top.sales_marketing'))
                     and pg_temp.u('a2') = any (pg_temp.page_ids('03', 'top.photography_crafts')),
                     'a deprecated topic keeps its labelled posts');
  perform pg_temp.ok(pg_temp.my_interests('03') = array['int.food', 'top.sales_marketing', 'top.spiritual_practices'],
                     'the member''s interests read back unchanged under tx-0.3');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a5', array['top.sales_marketing'])) ~ 'invalid_label', 'a deprecated topic is refused for a new label');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a5', array['top.photography_crafts'])) ~ 'invalid_label', 'a deprecated topic is refused for a new label (2)');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a5', array['top.spiritual_practices'])) ~ 'invalid_label', 'a deprecated topic is refused for a new label (3)');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['top.photography_crafts'])) ~ 'invalid_interest', 'a deprecated topic is refused as a new interest');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a5', array['top.marketing'])) is null, 'its replacement is accepted for a new label');
  -- Founder decision (10 December 2026): a deprecated topic the member already holds is kept until they remove or
  -- replace it; it reads back marked retired with its replacements; one they do not hold cannot be chosen.
  perform pg_temp.ok((select x -> 'replaced_by' from jsonb_array_elements(pg_temp.q('03', 'select public.app_my_interests()') -> 'nodes') x
                      where x ->> 'id' = 'top.sales_marketing' and (x ->> 'retired')::boolean and x ->> 'label' = 'Sales & marketing')
                     = '["top.marketing", "top.sales"]'::jsonb, 'a held deprecated topic reads back marked retired, with its replacements');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['top.sales_marketing', 'top.spiritual_practices', 'int.food', 'top.football'])) is null
                     and pg_temp.my_interests('03') = array['int.food', 'top.football', 'top.sales_marketing', 'top.spiritual_practices'],
                     'a save of an unrelated change keeps the held deprecated topics');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['top.sales_marketing', 'top.spiritual_practices', 'int.food', 'top.football', 'top.photography_crafts'])) ~ 'invalid_interest'
                     and pg_temp.my_interests('03') = array['int.food', 'top.football', 'top.sales_marketing', 'top.spiritual_practices'],
                     'adding a deprecated topic the member does not hold is refused, nothing changes');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['top.sales_marketing', 'int.food', 'top.football', 'top.prayer'])) is null
                     and pg_temp.my_interests('03') = array['int.food', 'top.football', 'top.prayer', 'top.sales_marketing'],
                     'deliberately replacing a deprecated topic (Prayer for Prayer, study & reflection) removes it');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['top.sales_marketing', 'int.food', 'top.football', 'top.prayer', 'top.spiritual_practices'])) ~ 'invalid_interest',
                     'once removed, a deprecated topic cannot be chosen again');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('02', array['top.football'])) is null, 'a new tx-0.3 topic is accepted as an interest');
  -- AC-5-3: synonyms in search.
  perform pg_temp.ok('top.football' = any (pg_temp.search_ids('03', 'soccer')), '"soccer" finds Football (Soccer)');
  perform pg_temp.ok('top.mindset_resilience' = any (pg_temp.search_ids('03', 'motivation')), '"motivation" finds Mindset & resilience');
  perform pg_temp.ok(not ('top.sales_marketing' = any (pg_temp.search_ids('03', 'selling'))), 'search never offers a deprecated topic');
  raise notice 'PASS: taxonomy tx-0.3 (AC-5-1 to 5-3): loads through the loader as 22 interests, 257 topic records, 254 selectable, every relation resolved; keeps every tx-0.2 id; rewrites no post, label or interest; deprecated topics keep their posts and are refused for new labels and new interests, while a member who already holds one keeps it until they remove or replace it; "soccer" and "motivation" find their topics';
end $$;

-- AC-5-4: the founder rollback, then roll forward.
\o /dev/null
select pg_temp.snapshot('before02');
\i scripts/db/taxonomy-rollback-to-tx02.sql
\o
do $$
declare
  v2 bigint := (select max(id) from taxonomy.versions where release = 'tx-0.2');
  v3 bigint := (select max(id) from taxonomy.versions where release = 'tx-0.3');
  r jsonb;
begin
  perform pg_temp.ok(taxonomy.active_version() = v2, 'rollback: tx-0.2 is active again');
  perform pg_temp.ok((select status from taxonomy.versions where id = v3) = 'retired', 'rollback: tx-0.3 is retired, still stored');
  perform pg_temp.ok((select count(*) from taxonomy.changes where version_id in (v2, v3) and changed_by = 'sql-editor' and action in ('retire', 'activate')
                      and reason like '%rollback%') = 2, 'rollback: recorded with its reason');
  perform pg_temp.ok(pg_temp.unchanged('before02'), 'rollback rewrites no post, post label, member interest or legacy topic');
  perform pg_temp.ok((select count(*) from intel.post_labels where post_id = pg_temp.u('a5') and node_id = 'top.marketing') = 1,
                     'rollback: a label naming a tx-0.3-only topic keeps its id');
  perform pg_temp.ok(pg_temp.my_interests('03') = array['int.food', 'top.sales_marketing'],
                     'rollback: the member''s tx-0.2 interests read back');
  perform pg_temp.ok(pg_temp.my_interests('02') = '{}' and exists (select 1 from social.member_interest_nodes where member_id = pg_temp.u('02') and node_id = 'top.football'),
                     'rollback: an interest in a tx-0.3-only topic is kept, not shown under tx-0.2');
  -- A save under tx-0.2 keeps the tx-0.3-only interests the member cannot see (they cannot remove them deliberately).
  r := pg_temp.interests('03', array['int.food', 'top.sales_marketing', 'int.music']);
  perform pg_temp.ok(pg_temp.err(r) is null
                     and pg_temp.my_interests('03') = array['int.food', 'int.music', 'top.sales_marketing']
                     and (select array_agg(node_id order by node_id) from social.member_interest_nodes where member_id = pg_temp.u('03'))
                         = array['int.food', 'int.music', 'top.football', 'top.prayer', 'top.sales_marketing'],
                     'rollback: a save under tx-0.2 keeps the tx-0.3-only interests: ' || r::text);
  perform pg_temp.ok(pg_temp.u('a1') = any (pg_temp.page_ids('03', 'top.sales_marketing')), 'rollback: tx-0.2 topic pages list their posts');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a5', array['top.sales_marketing'])) is null, 'rollback: tx-0.2 topics can be chosen again');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a5', array['top.marketing'])) ~ 'invalid_label', 'rollback: tx-0.3-only topics cannot be chosen');
end $$;
\o /dev/null
-- The rollback refuses to run twice (tx-0.2 is already active).
\echo 'taxonomy tx-0.3 load test: an expected refusal (the rollback run a second time) follows'
savepoint again;
\set ON_ERROR_STOP off
\i scripts/db/taxonomy-rollback-to-tx02.sql
\set refused :ERROR
\set ON_ERROR_STOP on
rollback to savepoint again;
select pg_temp.ok(:'refused' = 'true', 'rollback: refused when tx-0.3 is not the active version');
-- Roll forward: a release loads only once, so the stored tx-0.3 (with its activation copy) is re-activated.
\echo 'taxonomy tx-0.3 load test: an expected refusal (tx-0.3 loaded a second time) follows'
savepoint again;
\set ON_ERROR_STOP off
\i :load03
\set refused :ERROR
\set ON_ERROR_STOP on
rollback to savepoint again;
select pg_temp.ok(:'refused' = 'true', 'roll forward: a release name loads only once');
\i scripts/db/taxonomy-roll-forward-to-tx03.sql
\o
do $$
begin
  perform pg_temp.ok((select release from taxonomy.versions where id = taxonomy.active_version()) = 'tx-0.3'
                     and taxonomy.active_version() = (select max(id) from taxonomy.versions where release = 'tx-0.3'), 'roll forward: the stored tx-0.3 is active');
  perform pg_temp.ok((select count(*) from taxonomy.versions where release in ('tx-0.2', 'tx-0.3')) = 2, 'roll forward: nothing new loaded');
  perform pg_temp.ok(pg_temp.err(pg_temp.labels('02', 'a5', array['top.marketing'])) is null, 'roll forward: tx-0.3 topics can be chosen again');
  perform pg_temp.ok((select count(*) from intel.post_labels where post_id = pg_temp.u('a1') and node_id = 'top.sales_marketing') = 1,
                     'roll forward: earlier labels are still there');
  perform pg_temp.ok(pg_temp.my_interests('02') = array['top.football'], 'roll forward: the tx-0.3-only interest shows again');
  perform pg_temp.ok(pg_temp.my_interests('03') = array['int.food', 'int.music', 'top.football', 'top.prayer', 'top.sales_marketing'],
                     'roll forward: every interest reads back, the held deprecated topic included');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['int.food', 'top.football', 'top.prayer', 'top.sales_marketing'])) is null
                     and pg_temp.my_interests('03') = array['int.food', 'top.football', 'top.prayer', 'top.sales_marketing'],
                     'roll forward: a save of an unrelated change still keeps the held deprecated topic');
  perform pg_temp.ok(pg_temp.err(pg_temp.interests('03', array['int.food', 'top.football', 'top.prayer'])) is null
                     and pg_temp.my_interests('03') = array['int.food', 'top.football', 'top.prayer'],
                     'roll forward: leaving it out of a save removes it deliberately');
  raise notice 'PASS: taxonomy tx-0.3 rollback (AC-5-4): the founder rollback re-activates the stored tx-0.2 and retires tx-0.3, recorded, refused when tx-0.3 is not active; no post, label, interest or legacy topic is rewritten; members'' tx-0.2 interests and topic pages read back, a save under tx-0.2 keeps tx-0.3-only interests; the stored tx-0.3 is re-activated afterwards with the held deprecated topic still held until the member leaves it out';
end $$;
rollback;
SQL
