-- Staging-safe, read-only: SP-ACT-001 R2.2 to R2.4, Splitpost-managed sample
-- creators (20270120000000).
--   * the registry, the record, the queue, its switch, its log and the status
--     view have row level security (tables) and no client privileges;
--   * every sample function is owner only (no client role, not even the
--     service role), runs as its owner with an empty search path;
--   * public.app_sample_creators is for signed-in members only and checks
--     membership;
--   * the guards are in place: every actor table refuses a sample account
--     before insert, both ledgers skip awards to one, and the member views
--     add active sample creators as their own branch;
--   * the publishing switch row exists, and the record and log are
--     append-only.
-- Catalog reads only. Skipped until 20270120000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.managed_accounts') is not null as sample_creators_applied \gset
\if :sample_creators_applied

do $$
declare
  bad text[] := '{}';
  t text;
  fn text;
  guarded constant text[] := array['social.follows', 'social.follow_events', 'social.clique_members', 'intent.support_intents',
    'social.post_views', 'social.post_opens', 'sim.reading_sessions', 'sim.reading_qualifications', 'sim.video_sessions',
    'social.likes', 'social.comments', 'social.reposts', 'social.saves', 'social.shares', 'ops.registration_links',
    'ops.registrations', 'ops.creator_links', 'ops.invitations', 'sim.share_links', 'sim.share_opens', 'ops.member_access',
    'social.official_account'];
  owner_only constant text[] := array['ops.is_sample(uuid)', 'ops.sample_check_actor(text, text)', 'ops.sample_topic_valid(text)',
    'ops.sample_purpose_valid(text)', 'ops.sample_actor_guard()', 'social.sample_creator_details(uuid, text)', 'sim.sample_award_guard()',
    'ops.provision_sample_creator(text, uuid, text, text, text, text, text)', 'ops.retire_sample_creator(text, uuid, text)',
    'ops.sample_publish_one(ops.sample_post_queue)', 'ops.publish_due_sample_posts(integer)', 'ops.sample_queue_add(text, text, text, jsonb, text)',
    'ops.sample_queue_pause(text, text)', 'ops.sample_queue_resume(text, text)', 'ops.sample_creator_pause(text, uuid, boolean, text)',
    'ops.sample_post_cancel(text, bigint, text)', 'ops.sample_post_replace(text, bigint, text, text)', 'ops.sample_post_requeue(text, bigint, text)',
    'ops.sample_daily_shortfall(date)'];
begin
  -- 1. Tables and the view: no client access.
  foreach t in array array['ops.managed_accounts', 'ops.sample_actions', 'ops.sample_publishing', 'ops.sample_post_queue', 'ops.sample_publish_log'] loop
    if not (select c.relrowsecurity from pg_class c where c.oid = t::regclass) then
      bad := bad || (t || ' has no row level security');
    end if;
  end loop;
  foreach t in array array['ops.managed_accounts', 'ops.sample_actions', 'ops.sample_publishing', 'ops.sample_post_queue', 'ops.sample_publish_log', 'ops.sample_queue_status'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select') or has_table_privilege('service_role', t, 'select')
       or has_table_privilege('authenticated', t, 'insert') or has_table_privilege('authenticated', t, 'update') or has_table_privilege('authenticated', t, 'delete') then
      bad := bad || (t || ' is reachable by a client role');
    end if;
  end loop;
  if not exists (select 1 from ops.sample_publishing where id) then
    bad := bad || 'the publishing switch row is missing'::text;
  end if;

  -- 2. Functions.
  foreach fn in array owner_only loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute')
       or has_function_privilege('service_role', fn, 'execute') then
      bad := bad || (fn || ' is callable by a client role');
    end if;
    if not coalesce((select array_to_string(p.proconfig, ',') like '%search_path=""%' from pg_proc p where p.oid = fn::regprocedure), false) then
      bad := bad || (fn || ' does not pin an empty search path');
    end if;
  end loop;
  fn := 'public.app_sample_creators()';
  if not (select p.prosecdef from pg_proc p where p.oid = fn::regprocedure)
     or has_function_privilege('anon', fn, 'execute') or not has_function_privilege('authenticated', fn, 'execute')
     or position('social.current_member()' in (select p.prosrc from pg_proc p where p.oid = fn::regprocedure)) = 0
     or position('m.retired_at is null' in (select p.prosrc from pg_proc p where p.oid = fn::regprocedure)) = 0 then
    bad := bad || 'app_sample_creators is not an owner-run read for signed-in members that checks membership'::text;
  end if;

  -- The worker writes creator labels only as app_set_post_labels does: behind creator_profiles, for its own new post.
  if position('ops.feature_on(''creator_profiles'')' in (select p.prosrc from pg_proc p where p.oid = 'ops.sample_publish_one(ops.sample_post_queue)'::regprocedure)) = 0
     or position('''creator'', ''accepted''' in (select p.prosrc from pg_proc p where p.oid = 'ops.sample_publish_one(ops.sample_post_queue)'::regprocedure)) = 0 then
    bad := bad || 'ops.sample_publish_one writes labels outside the creator label path'::text;
  end if;

  -- 3. Guards.
  foreach t in array guarded loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal and g.tgenabled <> 'D'
                   and g.tgfoid = 'ops.sample_actor_guard()'::regprocedure and (g.tgtype & 2) = 2 and (g.tgtype & 4) = 4) then
      bad := bad || (t || ' lacks the sample actor guard');
    end if;
  end loop;
  foreach t in array array['sim.points_ledger', 'sim.loyalty_ledger'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal and g.tgenabled <> 'D'
                   and g.tgfoid = 'sim.sample_award_guard()'::regprocedure) then
      bad := bad || (t || ' lacks the sample award guard');
    end if;
  end loop;
  foreach t in array array['social.visible_members', 'social.listed_members'] loop
    if position('ops.managed_accounts' in pg_get_viewdef(t::regclass)) = 0 or position('retired_at IS NULL' in pg_get_viewdef(t::regclass)) = 0 then
      bad := bad || (t || ' does not limit sample creators to active ones');
    end if;
  end loop;
  foreach t in array array['ops.sample_actions', 'ops.sample_publish_log'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal
                   and g.tgfoid = 'ops.history_append_only()'::regprocedure and (g.tgtype & 16) = 16) then
      bad := bad || (t || ' is not append-only');
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: sample creators: %', bad;
  end if;
  raise notice 'PASS: sample creators (20270120000000): registry, record, queue and log owner only with row level security; every function owner only with an empty search path; app_sample_creators for signed-in members; actor guards on every follow, Clique, view, reading, engagement, referral, registration and membership table; no awards in either ledger; member views limited to active sample creators; records append-only';
end $$;

\else
\echo 'Skipped 087_sample_creators.sql: 20270120000000 is not applied here.'
\endif
