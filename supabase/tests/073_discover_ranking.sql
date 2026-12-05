-- Staging-safe, read-only: SP-MVP-EXT-001 stream D (20270111000000), the
-- intentional Discover ranking framework behind the goal_discover switch.
-- Catalog reads only (the switch's state and the active version's approval
-- are reported, not required). Skipped until applied.
--
-- Proves: the switch exists and only the founder changes it; the discover
-- schema and its tables are reachable by no role but the owner, row security
-- on, member settings deleted with the account and behavioural
-- personalisation off by default; exactly one active, valid parameter
-- version, never changed in place; the member functions are members only,
-- own data only, owner-run with an empty search path, and answer nothing (or
-- refuse to turn anything on) while off; the founder functions are founder
-- only; every server helper is server only; each private source is read
-- through one guarded reader (focus areas: switch, pause, consent; labels:
-- accepted or confirmed, switch on, shadow mode off, topics and perspectives
-- only; observed creator topics: the P18 opt-in boundary, never high
-- sensitivity); and nothing outside the discover functions reads the schema.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_discover_for_you(integer)') is not null as discover_ranking_applied \gset
\if :discover_ranking_applied

do $$
declare
  bad text[] := '{}';
  f text;
  t text;
  src text;
  readers text[];
  members text[] := array['public.app_discover_for_you(integer)', 'public.app_discover_ranking_settings()',
                          'public.app_set_discover_ranking_settings(boolean, text[])', 'public.app_clear_discover_ranking_settings()'];
  founders text[] := array['public.app_founder_discover_ranking_config()', 'public.app_founder_discover_ranking_propose(text, jsonb, text)',
                           'public.app_founder_discover_ranking_activate(text, boolean, text)'];
begin
  if not exists (select 1 from ops.feature_switches where feature = 'goal_discover') then
    bad := bad || 'the goal_discover switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE') then
    bad := bad || 'members can read or change switches directly'::text;
  end if;

  -- The private schema and its tables.
  foreach t in array array['anon', 'authenticated', 'service_role'] loop
    if has_schema_privilege(t, 'discover', 'USAGE') or has_schema_privilege(t, 'discover', 'CREATE') then
      bad := bad || (t || ' can use the discover schema');
    end if;
  end loop;
  for t in select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'discover' and c.relkind in ('r', 'v', 'm', 'p') loop
    if has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('service_role', t, 'SELECT,INSERT,UPDATE,DELETE') or not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || (t || ': reachable directly, or row security off');
    end if;
  end loop;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'discover.member_settings'::regclass and c.contype = 'f'
                 and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'c') then
    bad := bad || 'discover.member_settings is not deleted with the account'::text;
  end if;
  if (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      where d.adrelid = 'discover.member_settings'::regclass and a.attname = 'behavioural') is distinct from 'false' then
    bad := bad || 'behavioural personalisation is not off by default (P9)'::text;
  end if;

  -- One active, valid version; parameters never change in place.
  if (select count(*) from discover.ranking_config where status = 'active') <> 1
     or cardinality(discover.param_problems((select params from discover.ranking_config where status = 'active'))) > 0 then
    bad := bad || 'there is not exactly one active, valid Discover ranking version'::text;
  end if;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'discover.ranking_config'::regclass and not g.tgisinternal
                 and g.tgfoid = 'discover.config_guard()'::regprocedure)
     or position('propose a new version' in (select prosrc from pg_proc where oid = 'discover.config_guard()'::regprocedure)) = 0 then
    bad := bad || 'a Discover ranking version can change in place'::text;
  end if;

  -- Member functions: members only, own data only, owner-run, empty search path, switched.
  foreach f in array members || founders loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    src := (select prosrc from pg_proc where oid = f::regprocedure);
    if not (select prosecdef from pg_proc where oid = f::regprocedure)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or pg_get_function_identity_arguments(f::regprocedure) ~ 'uuid' then
      bad := bad || (f || ': not members only, takes a member id, or not owner-run with an empty search path');
    end if;
    if (f = any (members) and position('social.current_member()' in src) = 0)
       or (f = any (founders) and position('social.current_founder()' in src) = 0) then
      bad := bad || (f || ': not own data only (or not founder only)');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_discover_for_you(integer)'::regprocedure);
  if position('if not ops.feature_on(''goal_discover'') then' in src) = 0
     or position('''available'', false, ''mode'', null, ''items'', ''[]''::jsonb' in src) = 0
     or position('from public.app_discover_feed(null, v_limit)' in src) = 0
     or position('discover.rank(v_uid, v_limit, v_targets)' in src) = 0 then
    bad := bad || 'app_discover_for_you: not empty while off, no fallback to today''s Discover, or not the ranking'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_set_discover_ranking_settings(boolean, text[])'::regprocedure);
  if position('discover_ranking_unavailable' in src) = 0 or position('social.content_rate_check(v_uid, array[''discover_setting''], 30)' in src) = 0
     or position('n.kind = ''perspective''' in src) = 0 then
    bad := bad || 'app_set_discover_ranking_settings: turns things on while off, is not rate limited, or takes any perspective'::text;
  end if;

  -- Every server helper is server only (the owner and the functions above).
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'discover' loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || (f || ' is callable by members, visitors or the service key');
    end if;
  end loop;

  -- The guarded readers.
  src := (select prosrc from pg_proc where oid = 'discover.focus_selections(uuid)'::regprocedure);
  if position('ops.feature_on(''focus_areas'')' in src) = 0 or position('personalisation_paused' in src) = 0
     or position('focus.needs_consent(s.dimension_id)' in src) = 0 or position('c.ended_at is null' in src) = 0 then
    bad := bad || 'discover.focus_selections: focus areas used while off, paused or without consent'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'discover.post_labels(uuid[], bigint)'::regprocedure);
  if position('x.review_state in (''accepted'', ''confirmed'')' in src) = 0 or position('ops.feature_on(''content_classification'')' in src) = 0
     or position('not coalesce((select s.shadow_mode from intel.settings s where s.id), true)' in src) = 0
     or position('x.facet in (''topic'', ''perspective'')' in src) = 0 or position('n.status = ''active''' in src) = 0 then
    bad := bad || 'discover.post_labels: labels used in shadow mode, unaccepted, while off, or beyond topics and perspectives'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'discover.creator_observed_topics(uuid[], bigint, integer)'::regprocedure);
  if position('discover.creator_observed_opt_in(p_creators)' in src) = 0 or position('n.sensitivity <> ''high''' in src) = 0
     or position('not coalesce((select s.shadow_mode from intel.settings s where s.id), true)' in src) = 0 then
    bad := bad || 'discover.creator_observed_topics: used without the P18 opt-in, in shadow mode, or with high-sensitivity topics'::text;
  end if;
  if position('signals.observed_summary_allowed(c)' in
              (select prosrc from pg_proc where oid = 'discover.creator_observed_opt_in(uuid[])'::regprocedure)) = 0 then
    bad := bad || 'discover.creator_observed_opt_in: not the single P18 boundary'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'discover.learned_interests(uuid, jsonb)'::regprocedure);
  if position('not coalesce(v_on, false)' in src) = 0 or position('coalesce(v_personal, true)' in src) = 0
     or position('coalesce(v_since, ''infinity''::timestamptz)' in src) = 0
     or position('p.topic = any (social.discover_inferable_topics())' in src) = 0 then
    bad := bad || 'discover.learned_interests: behavioural use is not opt in, uses earlier activity, or infers sensitive topics'::text;
  end if;
  -- The context rule: a capability target counts only on an anchored post; problems are never read.
  src := (select prosrc from pg_proc where oid = 'discover.rank(uuid, integer, jsonb)'::regprocedure);
  if position('where t.route <> ''capability''' in src) = 0
     or position('exists (select 1 from anchored a where a.post_id = k.post_id and a.dim = t.dim)' in src) = 0 then
    bad := bad || 'discover.rank: a shared capability alone can make content relevant'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'discover' and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '''problem''') then
    bad := bad || 'a Discover ranking function reads problem labels'::text;
  end if;
  if position('when p_generic and p_sensitivity = ''high'' then ''Picked for what matters to you''' in
              (select prosrc from pg_proc where oid = 'discover.explain(text, boolean, text, text, boolean)'::regprocedure)) = 0 then
    bad := bad || 'discover.explain: a high-sensitivity match can be named'::text;
  end if;

  -- Nothing outside the discover functions reads the schema (functions, views, policies).
  readers := array(
    select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema', 'discover')
      and p.prolang not in (select l.oid from pg_language l where l.lanname in ('internal', 'c'))
      and not (p.oid = any (array(select to_regprocedure(m)::oid from unnest(members || founders) m)))
      -- 20270112000000 (stream T): the member's own access copy and the restore step for behavioural opt-outs (checked in 077).
      and not (p.oid = any (array(select to_regprocedure(m)::oid from unnest(array['public.app_my_personalisation_copy()',
                                                                                     'ops.reapply_discover_settings_withdrawals(jsonb, timestamptz)']) m
                                  where to_regprocedure(m) is not null)))
      -- D7 (20270118100000): today's Discover reads a post's creator subject through discover.post_subjects, and
      -- nothing else of the schema (these four functions only).
      and (case when p.oid = any (array(select to_regprocedure(m)::oid from unnest(array['public.app_discover_feed(text, integer)',
                                         'public.app_discover_content(text, integer)', 'public.app_discover_empty_reason()',
                                         'public.app_discover_topic_posts(text, integer)']) m where to_regprocedure(m) is not null))
                then replace(regexp_replace(regexp_replace(coalesce(p.prosrc, ''), '--[^\n]*', '', 'g'), '/\*.*?\*/', '', 'g'), 'discover.post_subjects(', '')
                else regexp_replace(regexp_replace(coalesce(p.prosrc, ''), '--[^\n]*', '', 'g'), '/\*.*?\*/', '', 'g') end) ~ '\m"?discover"?\.'
    union all
    select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('v', 'm') and n.nspname not in ('pg_catalog', 'information_schema', 'discover')
      and pg_get_viewdef(c.oid) ~ '\m"?discover"?\.'
    union all
    select pol.polname || ' on ' || pol.polrelid::regclass::text from pg_policy pol
    where pg_get_expr(pol.polqual, pol.polrelid) ~ '\m"?discover"?\.' or pg_get_expr(pol.polwithcheck, pol.polrelid) ~ '\m"?discover"?\.');
  if cardinality(readers) > 0 then
    bad := bad || ('the discover schema is read outside its own functions by: ' || array_to_string(readers, ', '));
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: discover ranking: %', bad;
  end if;
  raise notice 'PASS: discover ranking: switch goal_discover is %; active version % (approved: %); the schema and tables are owner only, settings go with the account, behavioural personalisation is off by default; members and the founder reach it only through their own functions, empty while off; focus areas, labels and observed creator topics each pass one guarded reader (consent and pause; accepted, unshadowed topics and perspectives; P18 opt-in, never high sensitivity); a shared capability alone never makes content relevant; nothing else reads the schema',
    case when (select enabled from ops.feature_switches where feature = 'goal_discover') then 'ON' else 'off' end,
    (select version from discover.ranking_config where status = 'active'), (select approved from discover.ranking_config where status = 'active');
end $$;

\else
\echo 'Skipped 073_discover_ranking.sql: 20270111000000 is not applied here.'
\endif
