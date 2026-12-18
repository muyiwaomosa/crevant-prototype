-- SP-PRODUCT-005A: the explicit shortlist and controlled invitation waves (20270129700000). Read-only. Runs on staging
-- and member Production (the member side: where the BL-009 review copies exist).
\set ON_ERROR_STOP on
-- Skipped only while 20270129700000 is neither recorded nor present. Once it is recorded in the migration history,
-- the check always runs, so a recorded migration whose objects are missing or changed fails instead of skipping.
select to_regclass('supabase_migrations.schema_migrations') is not null as has_history \gset
\if :has_history
select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129700000') as recorded \gset
\else
select false as recorded \gset
\endif
select :'recorded'::boolean or to_regclass('ops.waitlist_waves') is not null as sp005_waves_applied \gset
\if :sp005_waves_applied

do $$
declare
  r text;
  f text;
  t text;
  bad text[] := '{}';
  reads constant text := 'public.app_founder_waitlist_waves()';
  acts constant text := 'public.app_founder_waitlist_wave(text,uuid,uuid[],integer)';
begin
  if to_regclass('ops.waitlist_waves') is null or to_regclass('ops.waitlist_wave_members') is null or to_regclass('ops.waitlist_wave_events') is null
     or to_regprocedure(reads) is null or to_regprocedure(acts) is null
     or to_regprocedure('ops.waitlist_wave_act(uuid,text,uuid,uuid[],integer)') is null or to_regprocedure('ops.waitlist_waves_report()') is null then
    raise exception 'FAIL: SP-PRODUCT-005A waves: 20270129700000 is recorded but its objects are missing';
  end if;

  -- The founder's two calls: signed-in accounts may call them (the founder check is inside), visitors may not.
  foreach f in array array[reads, acts] loop
    if has_function_privilege('anon', f, 'EXECUTE') then bad := bad || (f || ': callable by visitors'); end if;
    if not has_function_privilege('authenticated', f, 'EXECUTE') then bad := bad || (f || ': not callable by the founder'); end if;
    if position('social.current_founder()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ': does not check the founder');
    end if;
    if not (select prosecdef from pg_proc where oid = f::regprocedure)
       or not exists (select 1 from pg_proc where oid = f::regprocedure and ('search_path=""' = any (proconfig) or 'search_path=' = any (proconfig))) then
      bad := bad || (f || ': not security definer with an empty search path');
    end if;
  end loop;
  -- The ops steps: nobody but the database owner; only the founder's two calls use them.
  foreach f in array array['ops.waitlist_wave_act(uuid,text,uuid,uuid[],integer)', 'ops.waitlist_waves_report()', 'ops.waitlist_creator_tier(text,text)',
                           'ops.waitlist_wave_follow_review()', 'ops.waitlist_wave_follow_invitation()', 'ops.waitlist_wave_guard()'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then bad := bad || (f || ': callable by ' || r); end if;
    end loop;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema')
               and p.oid not in (reads::regprocedure, acts::regprocedure)
               and p.prosrc ~ '\mops\.(waitlist_wave_act|waitlist_waves_report)\M') then
    bad := bad || 'another function reaches the wave steps'::text;
  end if;

  -- The tables: server code only, row level security on.
  foreach t in array array['ops.waitlist_waves', 'ops.waitlist_wave_members', 'ops.waitlist_wave_events'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then bad := bad || (t || ': row level security off'); end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT') or has_table_privilege(r, t, 'INSERT') or has_table_privilege(r, t, 'UPDATE') or has_table_privilege(r, t, 'DELETE') then
        bad := bad || (t || ': reachable by ' || r);
      end if;
    end loop;
  end loop;

  -- The size limit and its hard maximum, one draft at a time, one wave per applicant.
  if (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.waitlist_waves'::regclass and conname = 'waitlist_waves_size_limit')
     is distinct from 'CHECK (((size_limit >= 1) AND (size_limit <= 50)))' then
    bad := bad || 'the wave size limit is not 1 to 50'::text;
  end if;
  if not exists (select 1 from pg_index i where i.indexrelid = 'ops.waitlist_waves_one_draft'::regclass and i.indisunique)
     or (select array_agg(a.attname::text) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
         where i.indrelid = 'ops.waitlist_wave_members'::regclass and i.indisprimary) is distinct from array['waitlist_id'] then
    bad := bad || 'more than one draft, or an applicant in more than one wave, is possible'::text;
  end if;

  -- History append-only, waves never deleted, membership following the copy and the invitation.
  foreach t in array array['waitlist_wave_events_no_update', 'waitlist_wave_events_no_truncate', 'waitlist_waves_guard', 'waitlist_waves_no_truncate',
                           'waitlist_review_wave_follow', 'invitations_wave_follow'] loop
    if not exists (select 1 from pg_trigger where tgname = t and tgenabled <> 'D') then bad := bad || ('missing or disabled trigger ' || t); end if;
  end loop;

  -- The bridge's send invites confirmed waves only (service_role only, as before).
  if (select prosrc from pg_proc where oid = 'public.svc_waitlist_bridge_pending()'::regprocedure) !~ 'waitlist_wave_members'
     or (select prosrc from pg_proc where oid = 'public.svc_waitlist_bridge_pending()'::regprocedure) !~ 'v\.status = ''confirmed''' then
    bad := bad || 'the bridge is offered applicants outside confirmed waves'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.svc_waitlist_bridge_pending()', 'EXECUTE') then bad := bad || ('the bridge steps are callable by ' || r); end if;
  end loop;

  -- What is stored: no member beyond its wave's limit, nobody kept without a copy or an invitation, nobody in a
  -- cancelled wave, every confirmation and cancellation with who and when, a history of counts only.
  if exists (select 1 from ops.waitlist_waves v where (select count(*) from ops.waitlist_wave_members m where m.wave_id = v.id) > v.size_limit) then
    bad := bad || 'a wave holds more members than its limit'::text;
  end if;
  if exists (select 1 from ops.waitlist_wave_members m
             where not exists (select 1 from ops.waitlist_review w where w.waitlist_id = m.waitlist_id)
               and not exists (select 1 from ops.invitations i where i.waitlist_id = m.waitlist_id)) then
    bad := bad || 'a wave keeps an applicant with neither a review copy nor an invitation'::text;
  end if;
  if exists (select 1 from ops.waitlist_wave_members m join ops.waitlist_waves v on v.id = m.wave_id where v.status = 'cancelled') then
    bad := bad || 'a cancelled wave still holds members'::text;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'waitlist_wave_events'
             and column_name not in ('id', 'wave_id', 'action', 'actor', 'occurred_at', 'changed', 'members', 'size_limit'))
     or exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'waitlist_wave_members'
                and column_name not in ('waitlist_id', 'wave_id', 'cohort', 'creator_tier', 'added_at')) then
    bad := bad || 'the waves hold more than ids, cohorts, size bands and counts'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005A waves: %', bad;
  end if;
  raise notice 'PASS: SP-PRODUCT-005A waves: founder only, 1 to 50 per wave, one wave per applicant, append-only history of counts, the bridge invites confirmed waves only';
end $$;

\else
\echo 'Skipped 129_sp005_waitlist_waves.sql: 20270129700000 is not applied here.'
\endif
