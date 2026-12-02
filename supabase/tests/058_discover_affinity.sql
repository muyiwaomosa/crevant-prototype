-- Staging-safe, read-only: SP-UX-002 migration M6 (20261231900000), the
-- Discover affinity rules and member controls, built inactive behind the
-- discover_affinity switch. Catalog reads only (the switch's state is
-- reported, not required: the founder turns it on only after approving the
-- rules and requiring privacy notice v1.1). Skipped until applied.
--
-- Proves: While the switch is off (and for a chosen topic) For you runs
-- 20261231500000's query (its order, exclusions and repost lift); Discover
-- never reads likes (other than the like count and "liked by me" it has
-- always shown), views, opens, outside shares, video sessions, sim.*,
-- follower counts, scores or points; health, faith and family are never
-- inferable; the controls are members only and own data only; the helpers
-- and the new columns are server only.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_discover_settings()') is not null as discover_affinity_applied \gset
\if :discover_affinity_applied

do $$
declare
  bad text[] := '{}';
  feed regprocedure := to_regprocedure('public.app_discover_feed(text, integer)');
  src text;
  code text;
  f text;
  allow text[];
begin
  -- The switch exists and only the founder function changes it (recorded with a reason).
  if not exists (select 1 from ops.feature_switches where feature = 'discover_affinity') then
    bad := bad || 'the discover_affinity switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('authenticated', 'ops.feature_on(text)', 'EXECUTE') then
    bad := bad || 'members can read or change switches directly'::text;
  end if;

  -- For you: 20261231500000's query while the switch is off or a topic is chosen.
  src := (select prosrc from pg_proc where oid = feed);
  if position('if p_topic is not null or not ops.feature_on(''discover_affinity'') then' in src) = 0
     or src !~ 'partition by e\.t, e\.nth\s+order by pg_catalog\.md5\(s\.author_id::text \|\| v_day\), s\.created_at desc, s\.id\) as band_pos'
     or src !~ 'order by e\.t, e\.nth, e\.band_pos - e\.lift, e\.lift desc, e\.band_pos\s+limit least\(greatest\(coalesce\(p_limit, 30\), 1\), 50\);\s+return;\s+end if;'
     or position('where r.t = 2 and (select count(*) from tier_one) < 6' in src) = 0 then
    bad := bad || 'app_discover_feed: with the switch off it is not 20261231500000''s query'::text;
  end if;
  -- Switch on: the proposal's rules (eligibility, exclusion, classes, caps, floor, third).
  if position('social.discover_learned_topics(v_uid)' in src) = 0
     or position('social.repost_firsts rf where rf.reposter_id = v_uid' in src) = 0
     or position('not (s.id = any (v_engaged))' in src) = 0
     or position('social.visible_members' in src) = 0 or position('social.mutes' in src) = 0 or position('social.follows' in src) = 0
     or position('interval ''30 days''' in src) = 0 or position('x.nth <= 2' in src) = 0
     or position('v_limit / 7' in src) = 0 or position('pg_catalog.floor(0.4 * v_limit)' in src) = 0
     or position('3 * (v_aff_n + 1) > v_t1_n + 1' in src) = 0 or position('v_pos % 7 = 0' in src) = 0
     or position('social.discover_repost_lift(' in src) = 0
     -- The exploration places are reserved from tier 2 before the creator cap is used up.
     or position('order by (k.post_id = any (v_reserved)) desc, k.t, k.src_rank' in src) = 0
     or position('pg_catalog.array_position(v_reserved, q.post_id) nulls last' in src) = 0
     or position('limit v_floor' in src) = 0 then
    bad := bad || 'app_discover_feed: a rule of the switch-on order is missing'::text;
  end if;
  -- Never read: likes outside the two display columns, views, opens, outside shares, video sessions,
  -- sim.*, follower counts, scores, points.
  -- Comments aside (they name what is never read).
  code := replace(replace(regexp_replace(src, '--[^\n]*', '', 'g'), '(select count(*) from social.likes l where l.post_id = s.id)', ''),
                  'exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid)', '');
  if code ~ 'social\.(likes|post_views|post_opens|shares|share_events|video_sessions|video_plays)\M' or code ~ '\msim\.' or code ~ '\mads\.'
     or code ~* 'follower_count|profile_scores|connection_progress|points|level' then
    bad := bad || 'app_discover_feed: reads engagement or economy it must not'::text;
  end if;
  foreach f in array array['public.app_discover_settings()', 'public.app_set_discover_personalised(boolean)', 'public.app_reset_discover_learning()',
                           'social.discover_inferable_topics()', 'social.discover_learned_topics(uuid)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    code := regexp_replace((select prosrc from pg_proc where oid = f::regprocedure), '--[^\n]*', '', 'g');
    if code ~ 'social\.(likes|post_views|post_opens|shares|share_events|video_sessions|video_plays)\M' or code ~ '\msim\.' or code ~ '\mads\.'
       or code ~* 'follower_count|profile_scores|connection_progress|points|level' then
      bad := bad || (f || ' reads engagement or economy it must not');
    end if;
  end loop;
  -- Signals: saves, meaningful comments and current reposts in a 30-day window after the reset; 2 posts; 3 topics; allowlist.
  code := (select prosrc from pg_proc where oid = 'social.discover_learned_topics(uuid)'::regprocedure);
  if position('ops.feature_on(''discover_affinity'')' in code) = 0 or position('coalesce(v_personal, true)' in code) = 0
     or position('discover_learning_reset_at' in code) = 0 or position('interval ''30 days''' in code) = 0
     or position('social.meaningful_comment(c.body)' in code) = 0 or position('having count(distinct s.post_id) >= 2' in code) = 0
     or position('limit 3' in code) = 0 or position('p.topic = any (social.discover_inferable_topics())' in code) = 0
     or position('p.author_id <> p_member' in code) = 0 then
    bad := bad || 'social.discover_learned_topics: a learning rule is missing'::text;
  end if;
  -- Sensitive topics are never inferable (an allowlist; every name a real topic).
  allow := social.discover_inferable_topics();
  if allow && array['wellness', 'faith', 'family'] or cardinality(allow) = 0
     or exists (select 1 from unnest(allow) x where not exists (select 1 from social.topics t where t.slug = x)) then
    bad := bad || 'social.discover_inferable_topics: health, faith or family is inferable, or a name is not a topic'::text;
  end if;
  -- Members only, owner-run with an empty search path, own data only (no member id taken).
  foreach f in array array['public.app_discover_feed(text, integer)', 'public.app_discover_settings()', 'public.app_set_discover_personalised(boolean)',
                           'public.app_reset_discover_learning()'] loop
    if not (select prosecdef from pg_proc where oid = f::regprocedure)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or position('social.current_member()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0
       or pg_get_function_identity_arguments(f::regprocedure) ~ 'uuid' then
      bad := bad || (f || ': not members only, own data only, or not owner-run with an empty search path');
    end if;
  end loop;
  foreach f in array array['social.discover_inferable_topics()', 'social.discover_learned_topics(uuid)'] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || (f || ' is callable by members or visitors');
    end if;
  end loop;
  if has_table_privilege('authenticated', 'social.profile_details', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon', 'social.profile_details', 'SELECT,INSERT,UPDATE,DELETE')
     or (select attnotnull from pg_attribute where attrelid = 'social.profile_details'::regclass and attname = 'discover_personalised') is distinct from true
     or (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
         where d.adrelid = 'social.profile_details'::regclass and a.attname = 'discover_personalised') <> 'true' then
    bad := bad || 'social.profile_details: the new columns are reachable directly, or personalisation is not on by default'::text;
  end if;
  -- The setters share the content rate limit.
  if position('social.content_rate_check(v_uid, array[''discover_setting''], 30)' in (select prosrc from pg_proc where oid = 'public.app_set_discover_personalised(boolean)'::regprocedure)) = 0
     or position('social.content_rate_check(v_uid, array[''discover_setting''], 30)' in (select prosrc from pg_proc where oid = 'public.app_reset_discover_learning()'::regprocedure)) = 0 then
    bad := bad || 'the Discover setters are not rate limited'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: discover affinity rules: %', bad;
  end if;
  raise notice 'PASS: discover affinity rules: switch discover_affinity is %; while off (and for a chosen topic) For you is 20261231500000''s query; it never reads likes (beyond the displayed count), views, opens, shares, video sessions, sim.*, followers, scores or points; health, faith and family are never inferable; the controls are members only and own data only',
    case when (select enabled from ops.feature_switches where feature = 'discover_affinity') then 'ON' else 'off' end;
end $$;

\else
\echo 'Skipped 058_discover_affinity.sql: 20261231900000 is not applied here.'
\endif
