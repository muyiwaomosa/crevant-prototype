-- Staging-safe, read-only: Discover corrections (20261231000000, SP-GAM-002 section 10).
-- Catalog reads only. Skipped until applied (people search reads what members post about).

\set ON_ERROR_STOP on
select coalesce((select position('social.creator_topics' in prosrc) > 0 from pg_proc
                 where oid = to_regprocedure('public.app_discover_people(text, text, integer)')), false) as discovery_corrections_applied \gset
\if :discovery_corrections_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_discover_people(text, text, integer)'::regprocedure;
  src text := (select prosrc from pg_proc where oid = 'public.app_discover_people(text, text, integer)'::regprocedure);
begin
  -- Members only, as before: security definer, empty search path, the signed-in member.
  if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
    bad := bad || 'people search is not members only'::text;
  end if;
  if not (select prosecdef from pg_proc where oid = f) or (select proconfig from pg_proc where oid = f) is distinct from array['search_path=""'] then
    bad := bad || 'people search is not security definer with an empty search path'::text;
  end if;
  if position('social.current_member()' in src) = 0 or position('social.visible_members' in src) = 0 then
    bad := bad || 'people search does not start from the signed-in member and visible members'::text;
  end if;
  -- It searches what members made public: bio and why follow, posting topics, the topics of live posts.
  if position('d.bio' in src) = 0 or position('d.follow_reason' in src) = 0
     or position('social.creator_topics' in src) = 0 or src !~ 's\.deleted_at is null and s\.topic = any \(v_topics\)' then
    bad := bad || 'people search does not search public profile words, posting topics and live posts'::text;
  end if;
  -- Hidden details stay hidden from the search.
  if src !~ 'd\.hidden_at is null and pg_catalog\.char_length\(v_norm\)' or src !~ 'd\.hidden_at is null and exists \(select 1 from social\.creator_topics' then
    bad := bad || 'hidden profile details are searchable'::text;
  end if;
  -- Never interests: no search term is compared with social.member_topics.
  if src ~ 'member_topics[^()]*any \(v_topics' or src ~ 'member_topics[^()]*v_norm' then
    bad := bad || 'a search matches interests (social.member_topics)'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Discover corrections: %', bad;
  end if;
  raise notice 'PASS: Discover corrections: people search is members only and finds what members made public (bio, why follow, posting topics, live posts), never interests, never hidden details';
end $$;

\else
\echo 'Skipped 047_discovery_corrections.sql: 20261231000000 is not applied here.'
\endif
