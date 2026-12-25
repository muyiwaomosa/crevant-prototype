-- Staging-safe, read-only: Splitpost v8.1, a post's colour skin and long-form story (20270131600000).
--   * social.post_extras and social.post_extra_edits: row level security on, nothing granted to members; the skin
--     check names exactly the eight curated ids (src/app/postSkins.ts); the story at most 20,000 characters; the
--     history append-only;
--   * app_set_post_extras (volatile) and app_post_extras (stable): owner-run, empty search path, members only (never
--     anon); the save is the author's own live original post only and keeps history; the read skips hidden and deleted
--     posts and invisible members;
--   * app_report keeps the story in a post's snapshot;
--   * no new switch, and no points, award, ledger, balance, shadow or view table named.
-- Reads only. Skipped until 20270131600000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_post_extras(uuid[])') is not null as v81pe_applied \gset
\if :v81pe_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  d text;
  w text;
  t regclass;
begin
  foreach t in array array['social.post_extras'::regclass, 'social.post_extra_edits'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t)
       or has_table_privilege('authenticated', t, 'SELECT') or has_table_privilege('anon', t, 'SELECT')
       or has_table_privilege('authenticated', t, 'INSERT') or has_table_privilege('authenticated', t, 'UPDATE') then
      bad := bad || format('%s is open to members', t);
    end if;
  end loop;
  d := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'social.post_extras'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%skin%cobalt%');
  if d is null or (select count(*) from regexp_matches(d, '''(cobalt|seafoam|coral|saffron|violet|forest|berry|midnight)''', 'g')) <> 8
     or (select count(*) from regexp_matches(d, '''[a-z]+''', 'g')) <> 8 then
    bad := bad || format('the skin check is not exactly the eight curated ids: %s', d);
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'social.post_extras'::regclass and pg_get_constraintdef(c.oid) like '%char_length(story)%20000%') then
    bad := bad || 'the story is not limited to 20,000 characters'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'social.post_extra_edits'::regclass and tgname = 'post_extra_edits_append_only') then
    bad := bad || 'the history is not append-only'::text;
  end if;
  foreach f in array array['public.app_set_post_extras(uuid, text, text)'::regprocedure, 'public.app_post_extras(uuid[])'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE')
       or has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('public', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    d := (select prosrc from pg_proc where oid = f);
    if position('social.current_member()' in d) = 0 then
      bad := bad || format('%s does not check the signed-in member', f);
    end if;
    foreach w in array array['points_ledger', 'loyalty_', 'recognition_awards', 'shadow_', 'award_holds', 'post_views', 'balances', 'feature_switches'] loop
      if position(w in d) > 0 then
        bad := bad || format('%s mentions %s (no economics, no switch)', f, w);
      end if;
    end loop;
  end loop;
  if (select provolatile from pg_proc where oid = 'public.app_post_extras(uuid[])'::regprocedure) <> 's' then
    bad := bad || 'app_post_extras is not stable'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_set_post_extras(uuid, text, text)'::regprocedure);
  if position('s.author_id = v_uid' in d) = 0 or position('s.hidden_at is null' in d) = 0 or position('social.reactions' in d) = 0
     or position('social.post_extra_edits' in d) = 0 or position('social.content_rate_check' in d) = 0 then
    bad := bad || 'app_set_post_extras is not limited to the author''s own live original post with history and the edit limit'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_post_extras(uuid[])'::regprocedure);
  if position('social.visible_members' in d) = 0 or position('s.hidden_at is null' in d) = 0 or position('s.deleted_at is null' in d) = 0 then
    bad := bad || 'app_post_extras reads hidden, deleted or invisible posts'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_report(text, uuid, text, text)'::regprocedure);
  if position('social.post_extras' in d) = 0 or position('''story''' in d) = 0 then
    bad := bad || 'app_report does not keep the story in the snapshot'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: v8.1 post extras: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: v8.1 post extras: closed tables with the curated skins and the 20,000 character story, append-only history, owner-run members-only save and read, reports keep the story, nothing economic';
end $$;

\else
\echo 'SKIP: v8.1 post extras (20270131600000 not applied)'
\endif
