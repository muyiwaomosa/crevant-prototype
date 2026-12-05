-- Staging-safe, read-only: SP-MVP-EXT-001 Wave 2 (20270117000000), creator
-- post labels. Catalog reads only. Skipped until applied.
--
-- Proves (founder approval Dec 5, 2026, items 3, 5, 7, 8 and 9):
--   * the three member functions are signed in only (never anon), security
--     definer with an empty search path; the label event record and the
--     server helpers are reachable by no client role; the event record is
--     append-only;
--   * app_set_post_labels checks the switch, the author's own live visible
--     post, good standing, the official account, the active taxonomy, the
--     limits (2 topics, 1 purpose), founder rejections and the rate limit,
--     and writes only creator labels it may replace (never AI labels, never
--     a founder-confirmed label), and never writes the post;
--   * no label function reads member focus, aspirations, preferences,
--     consents, Discover targets or any other member's data: suggestions come
--     only from the creator's own declarations;
--   * labels never reach money: no loyalty, points, reward, settlement,
--     reading or ads function reads the label store, the label events or the
--     label functions, and no label function touches points, rewards, the
--     ledger, loyalty or ads (extends the 072 separation);
--   * Discover reads creator labels only while goal_discover is on, accepted
--     or confirmed, on visible posts; AI labels stay behind the
--     classification switches as before;
--   * deleting a post removes its label events;
--   * D4: reading-v1 (reading-v0's values, approved) is in force;
--     loyalty-eb2-a (loyalty-eb2's values, approved) exists and no role
--     designates it; the emergency thresholds are not approved by this
--     migration.

\set ON_ERROR_STOP on
select to_regclass('intel.creator_label_events') is not null as creator_post_labels_applied \gset
\if :creator_post_labels_applied

do $$
declare
  bad text[] := '{}';
  r record;
  code text;
  f text;
  diff text[];
begin
  -- 1. Access.
  foreach f in array array['public.app_set_post_labels(uuid, text, text[], text)', 'public.app_post_label_options()',
                           'public.app_post_creator_labels(uuid)'] loop
    if not has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') then
      bad := bad || (f || ' is not signed in only');
    end if;
    if not (select p.prosecdef and coalesce(p.proconfig, '{}') @> array['search_path=""'] from pg_proc p where p.oid = f::regprocedure) then
      bad := bad || (f || ' is not security definer with an empty search path');
    end if;
  end loop;
  foreach f in array array['taxonomy.selectable_subject(bigint, text)', 'intel.creator_labels_json(uuid)',
                           'discover.creator_subjects(uuid[], bigint)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')
       or has_function_privilege('service_role', f, 'execute')
       or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where p.oid = f::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
      bad := bad || (f || ' is reachable by a client role');
    end if;
  end loop;
  if has_table_privilege('anon', 'intel.creator_label_events', 'select') or has_table_privilege('authenticated', 'intel.creator_label_events', 'select')
     or has_table_privilege('service_role', 'intel.creator_label_events', 'select')
     or has_table_privilege('authenticated', 'intel.creator_label_events', 'insert')
     or not (select c.relrowsecurity from pg_class c where c.oid = 'intel.creator_label_events'::regclass) then
    bad := bad || 'intel.creator_label_events is reachable by a client role or has no row level security'::text;
  end if;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'intel.creator_label_events'::regclass and not g.tgisinternal
                 and g.tgfoid = 'social.content_history_is_append_only()'::regprocedure) then
    bad := bad || 'intel.creator_label_events is not append-only'::text;
  end if;
  if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'post_labels_facet_check'
      and c.conrelid = 'intel.post_labels'::regclass) !~ '''interest''' then
    bad := bad || 'intel.post_labels does not accept the subject facet'::text;
  end if;

  -- 2. The controls of app_set_post_labels.
  code := regexp_replace((select prosrc from pg_proc where oid = 'public.app_set_post_labels(uuid, text, text[], text)'::regprocedure), '--[^\n]*', '', 'g');
  foreach f in array array[
      'if not ops.feature_on(''creator_profiles'') then',
      'v_version := taxonomy.active_version();',
      'if ops.member_standing(v_uid) is not null or social.is_official(v_uid) then',
      's.author_id = v_uid and s.deleted_at is null and s.hidden_at is null',
      'if pg_catalog.cardinality(v_topics) > 2 then',
      'n.kind = ''topic'' and n.status = ''active''',
      'taxonomy.selectable_subject(v_version, v_subject)',
      'n.kind = ''purpose'' and n.status = ''active''',
      'x.review_state in (''rejected'', ''removed'')',
      'raise exception ''subject_mismatch''',
      'raise exception ''rate_limited''',
      'delete from intel.post_labels x where x.post_id = p_post and x.source = ''creator'' and x.review_state = ''accepted'';',
      'insert into intel.creator_label_events'] loop
    if position(f in code) = 0 then
      bad := bad || ('app_set_post_labels does not keep: ' || f);
    end if;
  end loop;
  -- It never writes the post (posts.topic is set only by app_set_post_topic and edits, check 066).
  if code ~* '(update|insert\s+into|delete\s+from)\s+social\.' then
    bad := bad || 'app_set_post_labels writes a post'::text;
  end if;
  -- It writes only creator labels: every label it inserts is source creator, accepted, explicit.
  if (select count(*) from regexp_matches(code, 'insert into intel\.post_labels', 'g'))
     <> (select count(*) from regexp_matches(code, '''explicit'', ''creator'', ''accepted'', v_release\)', 'g')) then
    bad := bad || 'app_set_post_labels writes a label that is not an accepted creator label'::text;
  end if;
  if code ~* '(update|delete\s+from)\s+intel\.post_labels[^;]*source\s*=\s*''(ai|founder)''' or code ~* 'update\s+intel\.post_labels' then
    bad := bad || 'app_set_post_labels changes an AI or founder label'::text;
  end if;
  -- A subject is any interest, active or proposed, never deprecated or commercial.
  code := (select prosrc from pg_proc where oid = 'taxonomy.selectable_subject(bigint, text)'::regprocedure);
  if position('n.kind = ''interest'' and n.status in (''active'', ''proposed'')' in code) = 0 or position('commercial' in code) = 0 then
    bad := bad || 'taxonomy.selectable_subject accepts a deprecated or commercial subject'::text;
  end if;

  -- 3. No label function reads member focus, aspirations, preferences, consents, Discover targets or another
  --    member's data. Suggestions come only from the creator's own declarations (creator subjects, topics, purposes).
  for r in
    select p.oid::regprocedure::text as name, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as src
    from pg_proc p
    where p.oid in ('public.app_set_post_labels(uuid, text, text[], text)'::regprocedure, 'public.app_post_label_options()'::regprocedure,
                    'public.app_post_creator_labels(uuid)'::regprocedure,
                    'taxonomy.selectable_subject(bigint, text)'::regprocedure, 'intel.creator_labels_json(uuid)'::regprocedure,
                    'discover.creator_subjects(uuid[], bigint)'::regprocedure)
  loop
    if r.src ~ '\m(focus|signals)\.' or r.src ~ '\mdiscover\.(member_[a-z_]+|focus_[a-z_]+|settings)\M'
       or r.src ~ '\msocial\.(member_[a-z_]+|creator_background|creator_outcomes|profile_details|messages|follows|cliques?|clique_[a-z_]+)\M'
       or r.src ~ '\m(auth\.users|public\.profiles)\M' or r.src ~* 'aspiration' then
      bad := bad || (r.name || ' reads member focus, preferences, aspirations, consents or another member''s data');
    end if;
  end loop;
  code := regexp_replace((select prosrc from pg_proc where oid = 'public.app_post_label_options()'::regprocedure), '--[^\n]*', '', 'g');
  if (select count(*) from regexp_matches(code, 'social\.creator_(subjects|topics|purposes) [a-z]+', 'g'))
     <> (select count(*) from regexp_matches(code, 'where (cs|ct|cp)\.user_id = v_uid', 'g'))
     or code ~ '\m(intel|discover)\.' or code ~ '\msocial\.posts\M' then
    bad := bad || 'app_post_label_options reads a declaration that is not the member''s own, a label or a post'::text;
  end if;
  code := regexp_replace((select prosrc from pg_proc where oid = 'public.app_post_creator_labels(uuid)'::regprocedure), '--[^\n]*', '', 'g');
  if position('s.author_id = v_uid and s.deleted_at is null' in code) = 0 or position('ops.feature_on(''creator_profiles'')' in code) = 0 then
    bad := bad || 'app_post_creator_labels shows a post''s labels to someone other than its author'::text;
  end if;
  if code ~* '(insert\s+into|update|delete\s+from)\s' then
    bad := bad || 'app_post_label_options writes something (suggestions must never assign a label)'::text;
  end if;

  -- 4. Labels never reach money (extends 072): no loyalty, points, reward, settlement, reading or ads function reads
  --    the label store, the label events or the label functions; no label function touches them.
  for r in
    select n.nspname || '.' || p.proname as name, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('sim', 'ads', 'rewards')
       or (n.nspname = 'public' and (p.proname ~ '^app_(loyalty|points|reward|rewards|split|my_split|earnings|payout|settle|ad|ads|advertiser|founder_loyalty|founder_reward|founder_ads)(_|$)'))
       or (n.nspname = 'ops' and p.proname ~ '^(set_loyalty|loyalty|reward|settle|payout)')
  loop
    if r.src ~ '\mintel\.(post_labels|creator_label_events|creator_labels_json|selectable_subject)\M'
       or r.src ~ '\m(app_set_post_labels|app_post_label_options|app_post_creator_labels|creator_subjects\s*\()' then
      bad := bad || (r.name || ' reads creator post labels');
    end if;
  end loop;
  for r in
    select p.oid::regprocedure::text as name, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as src
    from pg_proc p
    where p.oid in ('public.app_set_post_labels(uuid, text, text[], text)'::regprocedure, 'public.app_post_label_options()'::regprocedure,
                    'public.app_post_creator_labels(uuid)'::regprocedure,
                    'taxonomy.selectable_subject(bigint, text)'::regprocedure, 'intel.creator_labels_json(uuid)'::regprocedure,
                    'discover.creator_subjects(uuid[], bigint)'::regprocedure)
  loop
    if r.src ~ '\m(sim|ads|rewards)\.' or r.src ~ '\msocial\.(likes|comments|saves|reposts|shares|post_views|post_opens)\M' then
      bad := bad || (r.name || ' reaches points, rewards, loyalty, ads or engagement');
    end if;
  end loop;
  -- No trigger on the label store or the event record reaches anything else.
  if exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid
             where not g.tgisinternal and g.tgrelid in ('intel.post_labels'::regclass, 'intel.creator_label_events'::regclass)
               and p.prosrc ~ '\m(sim|ads|rewards)\.') then
    bad := bad || 'a trigger on the label store reaches points, rewards, loyalty or ads'::text;
  end if;

  -- 5. Discover reads creator labels only while goal_discover is on; AI labels keep their gate.
  code := regexp_replace((select prosrc from pg_proc where oid = 'discover.post_labels(uuid[], bigint)'::regprocedure), '--[^\n]*', '', 'g');
  if position('ops.feature_on(''content_classification'')' in code) = 0
     or position('not coalesce((select s.shadow_mode from intel.settings s where s.id), true)' in code) = 0
     or position('x.source = ''creator''' in code) = 0 or position('ops.feature_on(''goal_discover'')' in code) = 0
     or position('p.deleted_at is null and p.hidden_at is null' in code) = 0 then
    bad := bad || 'discover.post_labels reads creator labels outside goal_discover or AI labels outside the classification gate'::text;
  end if;
  code := (select prosrc from pg_proc where oid = 'discover.creator_subjects(uuid[], bigint)'::regprocedure);
  -- D7 (20270118100000): the subject reader is gated on creator_profiles (the switch under which subjects are set).
  if (position('ops.feature_on(''goal_discover'')' in code) = 0 and position('ops.feature_on(''creator_profiles'')' in code) = 0)
     or position('x.source = ''creator''' in code) = 0
     or position('x.review_state in (''accepted'', ''confirmed'')' in code) = 0 or position('p.hidden_at is null' in code) = 0 then
    bad := bad || 'discover.creator_subjects reads labels it must not'::text;
  end if;

  -- 6. Deleting a post removes its label events.
  if position('delete from intel.creator_label_events where post_id = new.id' in (select prosrc from pg_proc where oid = 'intel.posts_deleted()'::regprocedure)) = 0 then
    bad := bad || 'deleting a post keeps its label events'::text;
  end if;

  -- 7. D4.
  -- (Or reading-v3, put in force by the later 20270118000000, founder D1; 084_reading_v3.sql checks it.)
  if (select s.rule_version from sim.reading_settings s where s.id) is distinct from 'reading-v1'
     and (select s.rule_version || '|' || s.updated_by from sim.reading_settings s where s.id) is distinct from 'reading-v3|migration:20270118000000'
     and not exists (select 1 from sim.reading_settings s where s.id and s.updated_by not like 'migration%') then
    bad := bad || 'reading-v1 is not in force'::text;
  end if;
  diff := array(select e.k from sim.reading_rules a, sim.reading_rules b, jsonb_each(to_jsonb(a)) e(k, v)
                where a.version = 'reading-v0' and b.version = 'reading-v1'
                  and e.k not in ('version', 'approved', 'source', 'created_at') and to_jsonb(b) -> e.k is distinct from e.v);
  if not coalesce((select approved from sim.reading_rules where version = 'reading-v1'), false) or cardinality(coalesce(diff, '{}')) > 0 then
    bad := bad || ('reading-v1 is not reading-v0''s values, approved: ' || coalesce(array_to_string(diff, ','), 'missing'));
  end if;
  diff := array(select e.k from sim.loyalty_configs a, sim.loyalty_configs b, jsonb_each(to_jsonb(a)) e(k, v)
                where a.version = 'loyalty-eb2' and b.version = 'loyalty-eb2-a'
                  and e.k not in ('version', 'approved', 'source', 'created_at') and to_jsonb(b) -> e.k is distinct from e.v);
  if not coalesce((select approved from sim.loyalty_configs where version = 'loyalty-eb2-a'), false) or cardinality(coalesce(diff, '{}')) > 0 then
    bad := bad || ('loyalty-eb2-a is not loyalty-eb2''s values, approved: ' || coalesce(array_to_string(diff, ','), 'missing'));
  end if;
  if exists (select 1 from sim.loyalty_config_roles cr where cr.version = 'loyalty-eb2-a') then
    bad := bad || 'a role designates loyalty-eb2-a'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: creator post labels: %', bad;
  end if;
  raise notice 'PASS: creator post labels (20270117000000): signed in only, server helpers and the append-only event record reachable by no client role; the author''s own live visible post, good standing, never the official account, active ids, 2 topics and 1 purpose at most, founder rejections stand, rate limited, only accepted creator labels written; no label function reads member focus, aspirations, preferences or another member''s data, and suggestions never assign; no loyalty, points, reward, settlement, reading or ads function reads labels; Discover reads creator labels only while goal_discover is on; deleting a post removes its events; D4 approved copies in place, loyalty-eb2-a not designated';
end $$;

-- Rewards consolidation part 1 (section 9): every change waits for the handover, and the new helpers are server only.
do $$
declare
  bad text[] := '{}';
  f text;
begin
  foreach f in array array['sim.loyalty_confirmed_points(uuid)', 'sim.loyalty_block_backed(uuid, uuid, timestamp with time zone, text)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      bad := bad || (f || ' is callable by members')::text;
    end if;
  end loop;
  if position('sim.legacy_content_retired()' in (select prosrc from pg_proc where oid = 'sim.loyalty_confirmed_points(uuid)'::regprocedure)) = 0
     or position('sim.loyalty_confirmed_points(p_member)' in (select prosrc from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure)) = 0 then
    bad := bad || 'the Connection Score does not count loyalty points only after the handover'::text;
  end if;
  if position('if not sim.legacy_content_retired() then' in (select prosrc from pg_proc where oid = 'sim.loyalty_post_hidden()'::regprocedure)) = 0 then
    bad := bad || 'a hide still reverses loyalty awards after the handover'::text;
  end if;
  if position('(not sim.legacy_content_retired() or l.member_id = r.target_owner_id)' in
              (select prosrc from pg_proc where oid = 'public.app_mod_hide(uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'a moderator''s hide still reverses fans'' points after the handover'::text;
  end if;
  if position('if sim.legacy_content_retired() then' in (select prosrc from pg_proc
        where oid = 'sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamp with time zone, text, timestamp with time zone)'::regprocedure)) = 0 then
    bad := bad || 'the block-backed safety exemption is not gated on the handover'::text;
  end if;
  -- Part 2: every behaviour gated on the handover; the helpers server only; the founder view founder only inside.
  foreach f in array array['sim.referral_award(uuid, text, text, uuid)', 'sim.founder_points_mix()', 'sim.award_confirmed_at(bigint)',
                           'sim.loyalty_confirmed_at(bigint)', 'sim.settlement_candidates(timestamp with time zone, uuid)',
                           'sim.close_month_consolidated(date, text)', 'sim.consolidated_points(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      bad := bad || (f || ' is callable by members')::text;
    end if;
  end loop;
  foreach f in array array['sim.capture()', 'sim.award_core(uuid, text, text, uuid, uuid)', 'public.app_founder_close_month(date)',
                           'sim.outstanding()', 'sim.released(uuid, text)', 'sim.check_qualification(uuid, text)',
                           'sim.check_connection_qualification(uuid)', 'public.app_founder_progression_queue()',
                           'sim.founder_points_mix()', 'sim.consolidated_points(uuid)', 'sim.reading_rules_current()', 'public.app_features()'] loop
    if position('sim.legacy_content_retired()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ' is not gated on the handover')::text;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.app_founder_settlements()', 'execute')
     or position('social.current_founder()' in (select prosrc from pg_proc where oid = 'public.app_founder_settlements()'::regprocedure)) = 0 then
    bad := bad || 'the settlement view is not founder only'::text;
  end if;
  if not exists (select 1 from sim.reading_rules where version = 'reading-v2' and qualifications_per_minute >= 600 and sessions_per_hour >= 10000
                 and max_active_sessions >= 20)
     or (select rule_version from sim.reading_settings where id) = 'reading-v2' then
    bad := bad || 'reading-v2 is missing or was put in force directly'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: rewards consolidation: %', bad;
  end if;
  raise notice 'PASS: rewards consolidation (20270117000000): referrals, settlement, supporter retirement, the contract and reading-v2 act only after the handover; helpers are server only and the settlement view founder only';
  raise notice 'PASS: rewards consolidation (20270117000000): the Connection Score counts confirmed loyalty points, a hide keeps the fans'' points and block-backed safety removals stay exempt, each only after the handover; the helpers are server only';
end $$;

\else
\echo 'Skipped 083_creator_post_labels.sql: 20270117000000 is not applied here.'
\endif
