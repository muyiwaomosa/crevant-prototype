-- Staging-safe, read-only: the legacy handover (20270116000000). Catalog,
-- configuration and ledger reads only; skipped until applied. The behaviour
-- in every state (never switched, on, off after on, global pause, loyalty
-- emergency, restored) is proven with test members in tests-local 620.
--
-- Proves:
--   * the handover record is one function-only row, guarded, with its audit
--     setting in sim.economy_events, and the clique_loyalty switch trigger
--     that records it is in place;
--   * sim.award and sim.award_core stop right after the pause check while
--     the handover is in effect, and capture, app_latest_award and
--     app_video_session_report are gated the same way;
--   * referral actions are never stopped; every content and engagement
--     action is stopped exactly while the switch is on or the handover is
--     recorded;
--   * the state is consistent: the switch on means the handover is recorded,
--     and the latest audit record agrees with it;
--   * in the data: since the handover, no legacy award or refusal for a
--     content or engagement action (a feedback recognition entry, written only
--     by sim.feedback_recognition_award in its exact shape, is not one;
--     tests-local 810 section 8), and no member with both a legacy and a
--     loyalty award for the same post;
--   * the restore is owner only (no member, visitor, service or founder app
--     path) and app_features names the retired state;
--   * the integrity scan's engagement signals (reciprocal_engagement,
--     pair_concentration, repetitive_content) read the engagement itself, not
--     the legacy ledger or sim.unrewarded, which stop growing after the
--     handover; the ledger is read only for referral awards; the helpers are
--     server only (tests-local 625 proves equality with the earlier
--     implementation before the handover and the flags after it);
--   * app_set_profile_details and app_set_creator_topics refuse a list over
--     the limit only when it adds an item not already stored (O2).
--   * app_set_focus_intents is superseded: it always refuses and writes
--     nothing.

\set ON_ERROR_STOP on
select to_regclass('sim.legacy_handover') is not null as legacy_handover_applied \gset
\if :legacy_handover_applied

do $$
declare
  bad text[] := '{}';
  h sim.legacy_handover%rowtype;
  src text;
  f text;
  last_event sim.economy_events%rowtype;
  referral text[] := array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'];
  content text[] := array['like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post', 'post_open', 'follow', 'clique', 'ad_view'];
  stopped boolean;
begin
  -- The record and its guard.
  if (select count(*) from sim.legacy_handover) <> 1 then
    bad := bad || 'sim.legacy_handover does not hold exactly one row'::text;
  end if;
  select * into h from sim.legacy_handover where id;
  if not (select relrowsecurity from pg_class where oid = 'sim.legacy_handover'::regclass)
     or has_table_privilege('anon', 'sim.legacy_handover', 'select') or has_table_privilege('authenticated', 'sim.legacy_handover', 'select')
     or has_table_privilege('authenticated', 'sim.legacy_handover', 'update') then
    bad := bad || 'sim.legacy_handover is not function-only'::text;
  end if;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'sim.legacy_handover'::regclass and g.tgname = 'legacy_handover_guard' and g.tgenabled = 'O')
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'ops.feature_switches'::regclass and g.tgname = 'feature_switches_legacy_handover'
                    and g.tgenabled = 'O' and g.tgfoid = 'sim.legacy_handover_on_switch()'::regprocedure) then
    bad := bad || 'the handover guard or the clique_loyalty switch trigger is missing or disabled'::text;
  end if;
  if position('legacy_content_retired' in (select pg_get_constraintdef(c.oid) from pg_constraint c
                                            where c.conrelid = 'sim.economy_events'::regclass and c.conname = 'economy_events_setting_check')) = 0 then
    bad := bad || 'sim.economy_events cannot record the handover'::text;
  end if;

  -- The award paths.
  src := (select prosrc from pg_proc where oid = 'sim.award(uuid, text, text, uuid, uuid)'::regprocedure);
  if position(E'  if coalesce((select s.paused from sim.reward_settings s where s.id), false) then\n    return;\n  end if;\n' in src) = 0
     or position(E'  if sim.legacy_content_stopped(p_action) then\n    return;\n  end if;\n  if ops.policies_outstanding(p_member) then' in src) = 0 then
    bad := bad || 'sim.award does not stop a stopped action right after the pause check'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure);
  if position(E'  if v_set.paused or p_member is null then\n    return;\n  end if;\n' in src) = 0
     or position(E'  if sim.legacy_content_stopped(p_action) then\n    return;\n  end if;\n  select * into v_conn' in src) = 0 then
    bad := bad || 'sim.award_core does not stop a stopped action right after the pause check'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'sim.capture_connection()'::regprocedure);
  if position('if sim.legacy_content_stopped(''original_post'') then' in src) = 0 or position('if not sim.legacy_content_stopped(''meaningful_comment'')' in src) = 0 then
    bad := bad || 'sim.capture_connection may still record a repetitive post or duplicate comment after the handover'::text;
  end if;
  if position('if sim.legacy_content_stopped(p_action) then' in (select prosrc from pg_proc where oid = 'public.app_latest_award(uuid, text)'::regprocedure)) = 0
     or (select count(*) from regexp_matches((select prosrc from pg_proc where oid = 'public.app_video_session_report(uuid, jsonb, boolean)'::regprocedure),
                                             'sim\.legacy_content_stopped\(''video_completion''\)', 'g')) <> 2 then
    bad := bad || 'app_latest_award or app_video_session_report may still report a legacy award or limit after the handover'::text;
  end if;
  if position('''legacy_content_retired'', sim.legacy_content_retired()' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features does not name legacy_content_retired'::text;
  end if;

  -- What is stopped, now.
  stopped := ops.feature_on('clique_loyalty') or h.retired_at is not null;
  foreach f in array referral loop
    if sim.legacy_content_stopped(f) then
      bad := bad || (f || ' is stopped (referral awards must stay)');
    end if;
  end loop;
  foreach f in array content loop
    if sim.legacy_content_stopped(f) is distinct from stopped then
      bad := bad || (f || ' is not stopped exactly while the switch is on or the handover is recorded');
    end if;
  end loop;

  -- The state is consistent with its record.
  if ops.feature_on('clique_loyalty') and h.retired_at is null then
    bad := bad || 'clique_loyalty is on but no handover is recorded'::text;
  end if;
  select * into last_event from sim.economy_events where setting = 'legacy_content_retired' order by id desc limit 1;
  if (h.retired_at is not null) is distinct from coalesce(last_event.value, false) then
    bad := bad || 'the handover record and its latest audit record disagree'::text;
  end if;

  -- In the data, since the handover: nothing issued or refused for content, no post in both engines.
  if h.retired_at is not null then
    -- A feedback recognition entry (SP-UX-002 v1.3, 20270126400000) is not a legacy content award: only
    -- sim.feedback_recognition_award writes it, through the founder's approval, and sim.award refuses the action once
    -- legacy content is stopped. It is left out only in exactly the shape that function writes (its key, no post, not
    -- redeemable, outside the economy); anything else under that action still counts.
    if exists (select 1 from sim.points_ledger l
               where l.created_at >= h.retired_at and l.reverses is null and l.source_key not like 'restored:%' and l.action <> all (referral)
                 and not (l.action = 'feedback_recognition' and l.source_key ~ '^feedback-recognition:[0-9]+$'
                          and l.post_id is null and not l.redeemable and not l.economy))
       or exists (select 1 from sim.unrewarded u where u.created_at >= h.retired_at and u.action <> all (referral)) then
      bad := bad || 'a legacy content award or refusal was recorded after the handover'::text;
    end if;
    if to_regclass('sim.loyalty_awards') is not null
       and exists (select 1 from sim.points_ledger l join social.posts s on s.id = l.post_id
                   join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                   where l.reverses is null and s.created_at >= h.retired_at) then
      bad := bad || 'a member has a legacy and a loyalty award for the same post created after the handover'::text;
    end if;
  end if;

  -- The engagement signals keep working after the handover.
  src := regexp_replace((select prosrc from pg_proc where oid = 'sim.integrity_scan()'::regprocedure), '--[^\n]*', '', 'g');
  if src ~ '\msim\.(points_ledger|unrewarded)\M'
     or (select count(*) from regexp_matches(src, 'sim\.legacy_notional_interactions\(v_from\)', 'g')) <> 2
     or position('sim.legacy_comment_repeated(c.id)' in src) = 0 or position('sim.legacy_post_repeated(p.id)' in src) = 0
     or position('a.n >= 5 and b.n >= 5' in src) = 0 or position('x.p >= 50 and x.p * 2 >= x.total' in src) = 0
     or position('having count(*) >= 3' in src) = 0 or position('interval ''7 days''' in src) = 0 then
    bad := bad || 'sim.integrity_scan does not read the engagement itself with the same window and thresholds'::text;
  end if;
  src := regexp_replace((select prosrc from pg_proc where oid = 'sim.legacy_notional_interactions(timestamptz)'::regprocedure), '--[^\n]*', '', 'g');
  if position('from sim.points_ledger l' in src) = 0 or (select count(*) from regexp_matches(src, '\msim\.points_ledger\M', 'g')) <> 1
     or position('l.action in (''qualified_referral'', ''qualified_referral_recognition'', ''own_audience_referral'')' in src) = 0
     or src ~ '\msim\.unrewarded\M' then
    bad := bad || 'the engagement signals read the legacy ledger for anything but referral awards'::text;
  end if;
  foreach f in array array['sim.legacy_notional_interactions(timestamptz)', 'sim.legacy_comment_repeated(uuid)', 'sim.legacy_post_repeated(uuid)', 'sim.integrity_scan()'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      bad := bad || (f || ' is callable by members or visitors');
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_set_focus_intents(text[])'::regprocedure);
  if position('raise exception ''superseded''' in src) = 0 or src ~* '(insert|delete|update)\s'
     or position('social.current_member()' in src) = 0 or position('social.current_member()' in src) > position('raise exception ''superseded''' in src) then
    bad := bad || 'app_set_focus_intents is not superseded (members only, then it must refuse and write nothing)'::text;
  end if;
  -- O2: a list over the limit is refused only when it adds an item not already stored (off after on).
  if position('not exists (select 1 from social.member_topics m where m.user_id = v_uid and m.topic = x)' in
              (select prosrc from pg_proc where oid = 'public.app_set_profile_details(text, text, text, text[])'::regprocedure)) = 0
     or position('not exists (select 1 from social.creator_topics c where c.user_id = v_uid and c.topic = t)' in
              (select prosrc from pg_proc where oid = 'public.app_set_creator_topics(text[])'::regprocedure)) = 0
     or has_function_privilege('anon', 'public.app_set_profile_details(text, text, text, text[])', 'execute')
     or not has_function_privilege('authenticated', 'public.app_set_creator_topics(text[])', 'execute') then
    bad := bad || 'app_set_profile_details or app_set_creator_topics still refuses a stored list over the limit (O2), or lost its grants'::text;
  end if;

  -- Only the owner can undo it; the internal functions are not callable by anyone else.
  foreach f in array array['ops.restore_legacy_content_awards(text, text, text)', 'sim.retire_legacy_content(text, text)',
                           'sim.legacy_content_stopped(text)', 'sim.legacy_content_retired()', 'sim.legacy_handover_on_switch()'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')
       or not (select p.prosecdef from pg_proc p where p.oid = f::regprocedure) then
      bad := bad || (f || ' is callable by members or visitors, or is not security definer');
    end if;
  end loop;
  if has_function_privilege('service_role', 'ops.restore_legacy_content_awards(text, text, text)', 'execute') then
    bad := bad || 'the service role can undo the handover'::text;
  end if;
  if position('''RESTORE LEGACY CONTENT AWARDS''' in (select prosrc from pg_proc where oid = 'ops.restore_legacy_content_awards(text, text, text)'::regprocedure)) = 0
     or position('''clique_loyalty_on''' in (select prosrc from pg_proc where oid = 'ops.restore_legacy_content_awards(text, text, text)'::regprocedure)) = 0 then
    bad := bad || 'the restore does not require its phrase or refuse while clique_loyalty is on'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: legacy handover: %', bad;
  end if;
  raise notice 'PASS: legacy handover (%): legacy content and engagement issuance stops right after the pause check while clique_loyalty is on or once retired, referral awards never stop; capture, app_latest_award and app_video_session_report are gated; the record is guarded and audited; nothing legacy was issued or refused for content since the handover and no post is in both engines; only the owner can undo it; the integrity scan''s engagement signals read the engagement itself (referral awards alone from the ledger), same window and thresholds; app_set_focus_intents is superseded; a stored list over the limit can still be saved (O2)',
    case when h.retired_at is null then 'not retired' else 'retired since ' || h.retired_at::text end;
end $$;

\else
\echo 'Skipped 082_loyalty_legacy_handover.sql: 20270116000000 is not applied here.'
\endif
