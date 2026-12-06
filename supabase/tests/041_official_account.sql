-- The official Splitpost account and official distribution (20261225000000).
-- Read-only. Runs on staging (held from member Production).
\set ON_ERROR_STOP on
-- Skipped only while 20261225000000 is neither recorded nor present. Once it is
-- recorded in the migration history, the check always runs, so a recorded
-- migration whose objects are missing or changed fails instead of skipping.
select to_regclass('supabase_migrations.schema_migrations') is not null as has_history \gset
\if :has_history
select exists (select 1 from supabase_migrations.schema_migrations where version = '20261225000000') as recorded \gset
\else
select false as recorded \gset
\endif
select :'recorded'::boolean or to_regclass('social.official_account') is not null as official_applied \gset
\if :official_applied

do $$
declare
  t text;
  r text;
  f text;
  bad text[] := '{}';
begin
  -- Private tables: reached only through the functions.
  foreach t in array array['social.official_account', 'social.official_posts', 'social.official_deliveries', 'social.official_auto_follows', 'ops.official_actions'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || (t || ': row level security off');
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        bad := bad || (t || ': ' || r || ' has privileges');
      end if;
    end loop;
  end loop;
  -- One official account at most, with the reserved name.
  if not exists (select 1 from pg_constraint where conrelid = 'social.official_account'::regclass and contype = 'p'
                 and pg_get_constraintdef(oid) = 'PRIMARY KEY (id)')
     or not exists (select 1 from pg_constraint where conrelid = 'social.official_account'::regclass and contype = 'c'
                    and pg_get_constraintdef(oid) ~ 'username = ''splitpost''') then
    bad := bad || 'more than one official account, or another name, is possible'::text;
  end if;
  -- The setup is owner only: no role can call it.
  foreach r in array array['public', 'anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(r, 'ops.setup_official_account(uuid,text)', 'EXECUTE') then
      bad := bad || ('the official account setup is callable by ' || r);
    end if;
  end loop;
  -- Only the setup writes the official record (no member or founder function can grant the designation).
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'social', 'ops', 'sim') and p.oid <> 'ops.setup_official_account(uuid,text)'::regprocedure
               and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+social\.official_account\M') then
    bad := bad || 'a function other than the owner-only setup writes the official record'::text;
  end if;
  -- The official account is never a pilot member.
  if exists (select 1 from social.official_account o join ops.member_access a on a.user_id = o.user_id) then
    bad := bad || 'the official account holds a pilot membership'::text;
  end if;
  if exists (select 1 from social.official_account o join public.profiles p on p.id = o.user_id where p.username is distinct from 'splitpost') then
    bad := bad || 'the official account is not @splitpost'::text;
  end if;
  -- Members see the official account through one separate branch of the member views, nothing else added
  -- (SP-ACT-001, 20270121000000, adds one more separate branch for active sample creators, check 089).
  foreach t in array array['social.visible_members', 'social.listed_members'] loop
    if (select count(*) from regexp_matches(pg_get_viewdef(t::regclass), 'UNION ALL', 'g')) <> (case when to_regclass('ops.managed_accounts') is null then 1 else 2 end)
       or position('social.official_account o ON' in pg_get_viewdef(t::regclass)) = 0
       or (to_regclass('ops.managed_accounts') is not null and position('ops.managed_accounts m ON' in pg_get_viewdef(t::regclass)) = 0) then
      bad := bad || (t || ': not the member branch plus one official account branch (and the sample creator branch once 20270121000000 is applied)');
    end if;
  end loop;
  -- The guards are in place and enabled.
  foreach t in array array['public.profiles:profiles_official_names', 'ops.member_access:member_access_not_official',
                           'social.clique_members:clique_members_not_official', 'intent.support_intents:support_intents_not_official',
'sim.points_ledger:points_ledger_not_official',
                           'ops.official_actions:official_actions_no_update', 'ops.official_actions:official_actions_no_truncate'] loop
    if not exists (select 1 from pg_trigger where tgrelid = split_part(t, ':', 1)::regclass and tgname = split_part(t, ':', 2) and tgenabled = 'O') then
      bad := bad || (t || ': trigger missing or disabled');
    end if;
  end loop;
  -- First-time setup follows the official account and delivers the welcome post (no trigger on the details).
  if position('social.official_onboarding_follow(v_uid)' in (select prosrc from pg_proc where oid = 'public.app_set_profile_details(text,text,text,text[])'::regprocedure)) = 0 then
    bad := bad || 'first-time setup does not follow the official account'::text;
  end if;
  -- Names that read as splitpost are reserved; ordinary ones are not.
  if not social.impersonates_official('splitpost_official') or not social.impersonates_official('Spl1t P0st') or not social.impersonates_official('the.splitpost.team')
     or social.impersonates_official('jane_doe') or social.impersonates_official('Post Split') then
    bad := bad || 'the reserved-name rule is wrong'::text;
  end if;
  -- Audiences: the approved, non-sensitive criteria only.
  if not social.official_audience_valid('{}') or not social.official_audience_valid('{"cohorts": ["creator"], "min_member_days": 7, "max_member_days": 30, "onboarding": "complete"}')
     or social.official_audience_valid('{"interests": ["food"]}') or social.official_audience_valid('{"topics": ["money"]}')
     or social.official_audience_valid('{"identity": "creator"}') or social.official_audience_valid('{"cohorts": ["vip"]}')
     or social.official_audience_valid('{"engagement": "high"}') then
    bad := bad || 'an audience can use criteria other than cohort, membership age and onboarding'::text;
  end if;
  -- Home stays organic, and the official account is outside the North Star.
  if position('not social.is_official(s.author_id)' in (select prosrc from pg_proc where oid = 'public.app_feed_items_page(timestamptz,uuid,integer,text)'::regprocedure)) = 0 then
    bad := bad || 'Home can carry official posts'::text;
  end if;
  if position('not social.is_official(a.consumer) and not social.is_official(a.creator)' in (select prosrc from pg_proc where oid = 'ops.connections(timestamptz,timestamptz)'::regprocedure)) = 0 then
    bad := bad || 'the North Star can count the official account'::text;
  end if;
  if position('social.is_official' in (select prosrc from pg_proc where oid = 'public.app_founder_overview()'::regprocedure)) = 0
     or position('social.is_official' in (select prosrc from pg_proc where oid = 'public.app_founder_activation()'::regprocedure)) = 0 then
    bad := bad || 'the founder overview or activation counts the official account'::text;
  end if;
  -- Member functions: members only; founder functions: the founder only.
  foreach f in array array['public.app_official_account()', 'public.app_official_feed()', 'public.app_official_dismiss(uuid)',
                           'public.app_founder_official_status()', 'public.app_founder_official_audience_count(jsonb)',
                           'public.app_founder_official_publish(text,uuid,jsonb,uuid,text,boolean)', 'public.app_founder_official_edit(uuid,text)',
                           'public.app_founder_official_withdraw(uuid,text)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || (f || ': wrong privileges');
    end if;
    if not (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = f::regprocedure) then
      bad := bad || (f || ': not security definer with an empty search path');
    end if;
    if f like 'public.app\_founder\_%' and position('social.current_founder()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ': does not check the founder');
    end if;
    if f like 'public.app\_official\_%' and position('social.current_member()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ': does not check the member');
    end if;
  end loop;
  -- Every publishing step is recorded.
  foreach f in array array['public.app_founder_official_publish(text,uuid,jsonb,uuid,text,boolean)', 'public.app_founder_official_edit(uuid,text)',
                           'public.app_founder_official_withdraw(uuid,text)', 'ops.setup_official_account(uuid,text)'] loop
    if position('insert into ops.official_actions' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ': not recorded');
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: official account: %', bad;
  end if;
  raise notice 'PASS: official account: private records; one account, set up by the owner only and never a member; reserved names; approved audiences only; Home and the North Star organic; founder-only, recorded publishing';
end $$;

\else
\echo 'Skipped 041_official_account.sql: 20261225000000 is not applied here.'
\endif
