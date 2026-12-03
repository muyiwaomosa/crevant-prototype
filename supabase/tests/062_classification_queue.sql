-- Staging-safe, read-only: SP-MVP-EXT-001 stream B (20270105000000), the
-- content classification queue, built inactive behind the
-- content_classification switch. Catalog reads only (the switch's state is
-- reported, not required). Skipped until applied.
--
-- Proves: the switch exists and members cannot change it; the intel schema
-- is closed to members and visitors (no usage, no table grants, row level
-- security everywhere); every post-linked table cascades on post deletion;
-- the trigger is deferred, guarded by the switch and swallows errors; the
-- worker functions are for the service role only, the claim uses skip locked
-- behind the gate; member functions check the switch and the caller; the
-- founder functions check the founder.

\set ON_ERROR_STOP on
select to_regnamespace('intel') is not null as classification_applied \gset
\if :classification_applied

do $$
declare
  bad text[] := '{}';
  t text;
  f text;
  src text;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'content_classification') then
    bad := bad || 'the content_classification switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE') then
    bad := bad || 'members can read or change switches directly'::text;
  end if;

  -- The schema is private.
  if has_schema_privilege('anon', 'intel', 'USAGE') or has_schema_privilege('authenticated', 'intel', 'USAGE') then
    bad := bad || 'members or visitors can use the intel schema'::text;
  end if;
  for t in select c.oid::regclass::text from pg_class c where c.relnamespace = 'intel'::regnamespace and c.relkind in ('r', 'p') loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || (t || ': row level security off');
    end if;
    if has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (t || ': members or visitors have table rights');
    end if;
  end loop;

  -- Rows tied to a post go with it.
  foreach t in array array['intel.classification_jobs', 'intel.post_labels', 'intel.label_removals'] loop
    if not exists (select 1 from pg_constraint k where k.conrelid = t::regclass and k.contype = 'f'
                   and k.confrelid = 'social.posts'::regclass and k.confdeltype = 'c') then
      bad := bad || (t || ': not deleted with its post');
    end if;
  end loop;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'social.posts'::regclass and g.tgname = 'classification_deleted' and g.tgenabled <> 'D') then
    bad := bad || 'a post marked deleted keeps its labels (trigger classification_deleted missing)'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'intel.posts_deleted()'::regprocedure);
  if position('delete from intel.post_labels where post_id = new.id' in src) = 0 or position('delete from intel.classification_jobs where post_id = new.id' in src) = 0
     or position('delete from intel.label_removals where post_id = new.id' in src) = 0 then
    bad := bad || 'intel.posts_deleted: does not remove jobs, labels and removals'::text;
  end if;

  -- The trigger: deferred, only while the switch is on, material edits only, never failing a publish.
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'social.posts'::regclass and g.tgname = 'classification_enqueue'
                 and g.tgdeferrable and g.tginitdeferred and g.tgenabled <> 'D') then
    bad := bad || 'the classification trigger is missing or not deferred'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'intel.posts_enqueue()'::regprocedure);
  if position('ops.feature_on(''content_classification'')' in src) = 0 or position('exception when others' in src) = 0
     or position('intel.is_material_edit(' in src) = 0 then
    bad := bad || 'intel.posts_enqueue: not guarded by the switch, the material rule and an error handler'::text;
  end if;
  if position('ops.feature_on(''content_classification'')' in (select prosrc from pg_proc where oid = 'intel.enqueue(uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'intel.enqueue: queues while the switch is off'::text;
  end if;

  -- Nothing here writes posts (never posts.topic).
  for f, src in select p.oid::regprocedure::text, p.prosrc from pg_proc p
                where p.pronamespace = 'intel'::regnamespace
                   or (p.pronamespace = 'public'::regnamespace and (p.proname like 'svc\_classify\_%' or p.proname like '%classification%'
                       or p.proname in ('app_my_post_labels', 'app_remove_post_label'))) loop
    if src ~* '(update|insert into|delete from)\s+social\.posts' or src ~* 'set\s+topic\s*=' then
      bad := bad || (f || ': writes social.posts');
    end if;
  end loop;

  -- Worker functions: the service role only; the claim behind the gate, with skip locked.
  foreach f in array array['public.svc_classify_gate(bigint)', 'public.svc_classify_taxonomy()', 'public.svc_classify_claim(integer)',
                           'public.svc_classify_release(bigint, uuid)', 'public.svc_classify_complete(bigint, uuid, jsonb)',
                           'public.svc_classify_run_done(text, integer, integer, integer, integer, integer, text)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ': missing');
    elsif has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
          or not has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || (f || ': not for the service role only');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.svc_classify_claim(integer)'::regprocedure);
  if position('intel.gate(0)' in src) = 0 or position('for update of j skip locked' in src) = 0 then
    bad := bad || 'svc_classify_claim: not behind the gate, or without skip locked'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'intel.gate(bigint)'::regprocedure);
  if position('ops.feature_on(''content_classification'')' in src) = 0 or position('daily_cap_usd' in src) = 0 or position('monthly_cap_usd' in src) = 0 then
    bad := bad || 'intel.gate: does not check the switch and both caps'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.svc_classify_complete(bigint, uuid, jsonb)'::regprocedure);
  if position('j.lease_token is distinct from p_lease' in src) = 0 or position('intel.taxonomy_snapshot()' in src) = 0
     or position('intel.label_removals' in src) = 0 or position('insert into intel.spend_ledger' in src) = 0 then
    bad := bad || 'svc_classify_complete: lease, id re-check, removals or spend missing'::text;
  end if;
  -- The classifier input: the post's own words only.
  src := (select prosrc from pg_proc where oid = 'intel.classifier_input(uuid)'::regprocedure);
  if src ~* '(profiles|profile_details|member_topics|creator_topics|focus\.|messages|comments|auth\.|follows|clique|author_id)'
     or position('s.body' in src) = 0 or position('m.description' in src) = 0 then
    bad := bad || 'intel.classifier_input: reads more than the post''s own words'::text;
  end if;

  -- Member functions: the switch and the caller; founder functions: the founder.
  foreach f in array array['public.app_my_post_labels(uuid)', 'public.app_remove_post_label(bigint)'] loop
    src := (select prosrc from pg_proc where oid = to_regprocedure(f));
    if src is null or position('social.current_member()' in src) = 0 or position('ops.feature_on(''content_classification'')' in src) = 0
       or position('p.author_id = v_uid' in src) = 0 then
      bad := bad || (f || ': not limited to the author''s own post while the switch is on');
    end if;
  end loop;
  for f, src in select p.oid::regprocedure::text, p.prosrc from pg_proc p
                where p.pronamespace = 'public'::regnamespace and p.proname like 'app\_founder\_%classification%' loop
    if position('social.current_founder()' in src) = 0 then
      bad := bad || (f || ': does not check the founder');
    end if;
  end loop;
  -- Five from 20270105000000, plus the backfill from 20270106500000 (SP-MVP-EXT-001 integration) where applied.
  if (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'app\_founder\_%classification%')
     <> 5 + (to_regprocedure('public.app_founder_classification_backfill(integer, text)') is not null)::integer then
    bad := bad || 'the founder classification functions are not exactly the five expected (six with the integration backfill)'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: classification queue: %', bad;
  end if;
  raise notice 'PASS: classification queue: switch % (created off); intel private with row level security; cascades on post deletion; deferred, switch-guarded trigger; service-role worker with gate and skip locked; author-only and founder-only functions; nothing writes posts',
    case when ops.feature_on('content_classification') then 'ON' else 'off' end;
end $$;

\else
\echo 'Skipped 062_classification_queue.sql: 20270105000000 is not applied here.'
\endif
