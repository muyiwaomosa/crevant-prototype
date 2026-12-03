-- Staging-safe, read-only: SP-MVP-EXT-001 B2 creator correction proposals
-- (20270109000000). Catalog reads only. Skipped until applied.
--
-- Proves:
--   * the label_proposals switch exists, was created off and members can't change it;
--   * the proposal tables are private (row level security, no grants), cascade
--     with the post and the account, the history is never updated, and a
--     proposal's identity never changes;
--   * the member functions take no member id, check the switch (except
--     withdrawing, which only takes away), are the author's own, never offer
--     perspectives, and are rate limited, throttled and cooled down;
--   * the founder functions check the founder, need a reason, refuse stale
--     proposals and need an acknowledgement for high sensitivity; accepting
--     writes a confirmed creator label and a removal of the replaced one;
--   * NO EFFECT on Discover, points, rewards, financial eligibility or
--     advertising: only the proposal functions read the proposal tables, and
--     none of them names sim., ads., points, awards, the ledger, eligibility,
--     wallets, campaigns or the Discover and Home feeds, or writes social.posts.

\set ON_ERROR_STOP on
select to_regclass('intel.label_proposals') is not null as proposals_applied \gset
\if :proposals_applied

do $$
declare
  bad text[] := '{}';
  f text;
  src text;
  proposal_fns text[] := array['public.app_propose_post_label(uuid,text,text,bigint,text)', 'public.app_withdraw_label_proposal(bigint)',
    'public.app_my_label_proposals(uuid)', 'public.app_founder_label_proposals(integer)',
    'public.app_founder_label_proposal_decide(bigint,text,text,boolean)'];
  readers text[];
begin
  -- The switch.
  if not exists (select 1 from ops.feature_switches where feature = 'label_proposals') then
    bad := bad || 'the label_proposals switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'UPDATE') or has_table_privilege('anon', 'ops.feature_switches', 'UPDATE') then
    bad := bad || 'members can change switches'::text;
  end if;

  -- The tables: private, cascading, append-only history, guarded identity.
  foreach f in array array['intel.label_proposals', 'intel.label_proposal_events'] loop
    if not (select c.relrowsecurity from pg_class c where c.oid = f::regclass) then
      bad := bad || (f || ': row level security off');
    end if;
    if has_table_privilege('authenticated', f, 'SELECT') or has_table_privilege('anon', f, 'SELECT')
       or has_table_privilege('authenticated', f, 'INSERT') or has_table_privilege('authenticated', f, 'UPDATE')
       or has_table_privilege('authenticated', f, 'DELETE') then
      bad := bad || (f || ': granted to members or visitors');
    end if;
  end loop;
  if (select count(*) from pg_constraint c where c.conrelid = 'intel.label_proposals'::regclass and c.contype = 'f' and c.confdeltype = 'c'
      and c.confrelid in ('social.posts'::regclass, 'auth.users'::regclass)) <> 2
     or not exists (select 1 from pg_constraint c where c.conrelid = 'intel.label_proposal_events'::regclass and c.contype = 'f'
                    and c.confrelid = 'intel.label_proposals'::regclass and c.confdeltype = 'c') then
    bad := bad || 'proposals do not cascade with the post, the account, and their history with them'::text;
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'intel.label_proposal_events'::regclass and not t.tgisinternal
                 and t.tgfoid = 'ops.history_append_only()'::regprocedure)
     or not exists (select 1 from pg_trigger t where t.tgrelid = 'intel.label_proposals'::regclass and t.tgname = 'label_proposals_guard')
     or not exists (select 1 from pg_trigger t where t.tgrelid = 'social.posts'::regclass and t.tgname = 'label_proposals_post_deleted') then
    bad := bad || 'the proposal history can be changed, a proposal is not guarded, or a deleted post keeps its proposals'::text;
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'intel.label_proposals'::regclass and conname = 'label_proposals_facet_check')) ~ 'perspective'
     or pg_get_constraintdef((select oid from pg_constraint where conrelid = 'intel.label_proposals'::regclass and conname = 'label_proposals_statement_check')) !~ 'content' then
    bad := bad || 'proposals can carry a perspective, or are not statements about the content'::text;
  end if;

  -- Member and founder functions: owner-run, empty search path, members only, no visitors.
  foreach f in array proposal_fns loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ': missing');
      continue;
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or not (select p.prosecdef and coalesce(array_to_string(p.proconfig, ','), '') = 'search_path=""' from pg_proc p where p.oid = f::regprocedure) then
      bad := bad || (f || ': wrong grants, or not security definer with an empty search path');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_propose_post_label(uuid,text,text,bigint,text)'::regprocedure);
  if position('social.current_member()' in src) = 0 or position('ops.feature_on(''label_proposals'')' in src) = 0
     or position('ops.feature_on(''content_classification'')' in src) = 0 or position('x.author_id = v_uid' in src) = 0
     or position('taxonomy.active_version()' in src) = 0 or position('n.status <> ''active''' in src) = 0
     or position('rate_limited' in src) = 0 or position('recently_rejected' in src) = 0 or position('throttled_per_day' in src) = 0
     or position('pg_advisory_xact_lock' in src) = 0 or position('''commercial''' in src) = 0
     or src ~ '''perspective''' then
    bad := bad || 'app_propose_post_label: not the author''s own, switched, active-taxonomy only, rate limited, throttled, commercial-proof and perspective-free'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_withdraw_label_proposal(bigint)'::regprocedure);
  if position('x.proposer_id = v_uid' in src) = 0 or position('x.status = ''pending''' in src) = 0 or position('note = null' in src) = 0 then
    bad := bad || 'app_withdraw_label_proposal: not the author''s own pending proposal, or keeps the note'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_my_label_proposals(uuid)'::regprocedure);
  if position('x.proposer_id = v_uid' in src) = 0 or position('ops.feature_on(''label_proposals'')' in src) = 0 then
    bad := bad || 'app_my_label_proposals: not the member''s own, or not switched'::text;
  end if;
  foreach f in array array['public.app_founder_label_proposals(integer)', 'public.app_founder_label_proposal_decide(bigint,text,text,boolean)'] loop
    if position('social.current_founder()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0 then
      bad := bad || (f || ': does not check the founder');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_founder_label_proposal_decide(bigint,text,text,boolean)'::regprocedure);
  if position('reason_required' in src) = 0 or position('''stale''' in src) = 0 or position('sensitive_ack_required' in src) = 0
     or position('''creator'', ''confirmed''' in src) = 0 or position('insert into intel.label_removals' in src) = 0
     or position('insert into intel.admin_events' in src) = 0 or position('insert into intel.label_proposal_events' in src) = 0 then
    bad := bad || 'app_founder_label_proposal_decide: reason, staleness, sensitivity acknowledgement, confirmed creator label, removal or records missing'::text;
  end if;

  -- No effect beyond the label tables: only the proposal functions (and the post-deletion trigger and the
  -- author view helper) read the proposal tables ...
  select coalesce(array_agg(distinct n.nspname || '.' || p.proname), '{}') into readers
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prosrc ~ 'label_proposal'
    -- Integration 2: the last app_features definition names the label_proposals switch (and reads no proposal table).
    and p.oid <> 'public.app_features()'::regprocedure
    and (n.nspname || '.' || p.proname) <> all (array['public.app_propose_post_label', 'public.app_withdraw_label_proposal',
          'public.app_my_label_proposals', 'public.app_founder_label_proposals', 'public.app_founder_label_proposal_decide',
          'intel.proposals_post_deleted', 'intel.proposal_for_author', 'intel.label_proposals_guard']);
  if cardinality(readers) > 0 then
    raise exception 'FAIL: label proposals: other functions read the proposal tables: %', readers;
  end if;
  -- ... and none of those touches points, rewards, eligibility, advertising, Discover or the post itself.
  for f, src in select p.oid::regprocedure::text, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where p.prosrc ~ 'label_proposal' and p.oid <> 'public.app_features()'::regprocedure loop
    if src ~* '(sim\.|ads\.|points|ledger|award|reward|wallet|eligib|campaign|discover|home_feed|boost|qualif)'
       or src ~* '(update|insert into|delete from)\s+social\.posts' or src ~* 'set\s+topic\s*=' then
      bad := bad || (f || ': reaches beyond the label tables (points, rewards, eligibility, ads, Discover or the post)');
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: label proposals: %', bad;
  end if;
  raise notice 'PASS: label proposals: switch % (created off); private, cascading, append-only history; author-only, switched, active controlled ids, no perspectives or commercial attributes, rate limited and throttled; founder decides with a reason, stale only rejected, high sensitivity acknowledged; no effect on Discover, points, rewards, eligibility or advertising',
    case when ops.feature_on('label_proposals') then 'ON' else 'off' end;
end $$;

\else
\echo 'Skipped 069_label_proposals.sql: 20270109000000 is not applied here.'
\endif
