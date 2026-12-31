-- Staging-safe, read-only: member feedback and the founder's inbox (20261126000000).
-- Catalog reads only: no member data.
-- Before the migration is applied this file only confirms that nothing of it
-- exists yet; once it is recorded, every check below must pass.

\set ON_ERROR_STOP on
select to_regclass('ops.feedback') is not null
       or case when to_regclass('supabase_migrations.schema_migrations') is null then false
               else (xpath('/row/n/text()', query_to_xml(
                       'select count(*) as n from supabase_migrations.schema_migrations where version = ''20261126000000''',
                       false, true, '')))[1]::text::int > 0
          end as feedback_applied \gset
\if :feedback_applied

-- 1. Feedback, notes and the audit trail are private.
do $$
declare
  t text;
begin
  foreach t in array array['ops.feedback', 'ops.feedback_notes', 'ops.feedback_actions'] loop
    if to_regclass(t) is null then
      raise exception 'FAIL: % is missing', t;
    end if;
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      raise exception 'FAIL: row level security is off on %', t;
    end if;
    if has_table_privilege('anon', t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
       or has_table_privilege('authenticated', t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') then
      raise exception 'FAIL: members or visitors have privileges on %', t;
    end if;
    if exists (select 1 from pg_policy where polrelid = t::regclass) then
      raise exception 'FAIL: % has a row level security policy', t;
    end if;
  end loop;
  raise notice 'PASS: feedback, private notes and their audit trail are private';
end $$;

-- 2. Every founder function requires membership AND the founder cohort; the
--    member functions require membership; nothing else is exposed.
do $$
declare
  r record;
  bad text[] := '{}';
begin
  if (select array_agg(p.proname::text order by p.proname collate "C")
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'app\_founder\_%'
        -- Foundation v2 (20261130000000) adds the founder's registration functions; checked in 016.
        and p.proname not in ('app_founder_create_invitation_link', 'app_founder_registration', 'app_founder_set_registration',
                              -- 20261204000000 adds the founder's search counts; checked in 020.
                              'app_founder_search_metrics',
                              -- 20261205000000 adds the founder's rewards functions; checked in 021.
                              'app_founder_close_month', 'app_founder_record_sim_revenue', 'app_founder_referral_queue',
                              'app_founder_review_referral', 'app_founder_rewards_overview', 'app_founder_set_rewards',
                              -- 20261208000000 adds the founder's advertising functions; checked in 024.
                              'app_founder_ad_demand', 'app_founder_ads', 'app_founder_attribute_campaign_revenue', 'app_founder_campaign_report',
                              'app_founder_record_advertiser_feedback', 'app_founder_record_conversions', 'app_founder_review_advertiser',
                              'app_founder_save_advertiser', 'app_founder_save_campaign', 'app_founder_set_campaign_status',
                              -- 20261210000000 adds the founder's overview; checked in 026.
                              'app_founder_overview',
                              -- 20261211000000 adds the founder's invitation tools; checked in 027.
                              'app_founder_create_creator_invitation', 'app_founder_invitation_links', 'app_founder_revoke_invitation_link',
                              -- 20261212000000 adds privacy requests and switches; checked in 028.
                              'app_founder_delete_member', 'app_founder_member_requests', 'app_founder_resolve_member_request',
                              'app_founder_set_switch', 'app_founder_switches',
                              -- 20261213000000 adds video device tests, the video cap and status; checked in 029.
                              'app_founder_record_device_test', 'app_founder_set_video_cap', 'app_founder_video_emergency_stop', 'app_founder_video_status',
                              -- 20261217000000 adds goals and simulated settlement; checked in 033.
                              'app_founder_goals', 'app_founder_set_goals', 'app_founder_settle_eligible',
                              -- 20261218000000 adds review, holds, corrections and the scorecard; checked in 034.
                              'app_founder_correct_allocation', 'app_founder_correct_revenue', 'app_founder_decide_qualification', 'app_founder_place_hold', 'app_founder_progression_queue', 'app_founder_progression_report', 'app_founder_release_hold',
                              -- 20270117000000 adds the simulated settlement view (cutoff and closed_at); checked in 083.
                              'app_founder_settlements',
                              -- 20261219000000 adds activation by the SP-PRG-001 definitions; checked in 035.
                              'app_founder_activation',
                              -- 20261224000000 adds waitlist review and invitations; checked in 040.
                              'app_founder_waitlist_decide', 'app_founder_waitlist_forget', 'app_founder_waitlist_overview',
                              -- 20261225000000 adds publishing as the official account; checked in 041.
                              'app_founder_official_audience_count', 'app_founder_official_edit', 'app_founder_official_publish',
                              'app_founder_official_status', 'app_founder_official_withdraw',
                              -- 20261228000000 adds the early access and pilot split; checked in 044.
                              'app_founder_program',
                              'app_founder_home_measurement',  -- SP-UX-002 v1.3 coverage measurement (20270126100000)
                              'app_founder_home_recommendations',  -- SP-UX-002 v1.3 S5 Home recommendations status (20270126600000; checked in 820)
                              -- 20261230000000 adds the Connection progression overview; checked in 046.
                              'app_founder_connection_overview', 'app_founder_decide_connection_qualification', 'app_founder_hold_award', 'app_founder_integrity_flags',
                              'app_founder_integrity_scan', 'app_founder_points_reconciliation', 'app_founder_release_award',
                              -- 20261231800000 adds the pilot economy observation (read only); checked in 055.
                              'app_founder_pilot_caps', 'app_founder_creator_cap', 'app_founder_pilot_concentration', 'app_founder_time_to_qualify',
                              'app_founder_engagement_vs_issuance', 'app_founder_cohort_trends', 'app_founder_pilot_patterns',
                              'app_founder_pilot_operations',
                              -- 20261231920000 adds the campaign delivery and status history; checked in 057.
                              'app_founder_ads_lifecycle',
                              -- 20270104000000 adds the taxonomy versions, loading, activation and edits; checked in 059.
                              'app_founder_taxonomy_activate', 'app_founder_taxonomy_changes', 'app_founder_taxonomy_edit', 'app_founder_taxonomy_load',
                              'app_founder_taxonomy_version', 'app_founder_taxonomy_versions',
                              -- 20270105000000 adds content classification (status, review, settings); checked in 062.
                              'app_founder_classification_decide', 'app_founder_classification_retry', 'app_founder_classification_review',
                              'app_founder_classification_status', 'app_founder_set_classification_settings',
                              -- 20270106000000 adds the reading session telemetry (aggregates); checked in 064.
                              'app_founder_reading_telemetry',
                              -- 20270106500000 adds the controlled classification backfill; checked in 066.
                              'app_founder_classification_backfill',
                              -- 20270108000000 adds the taxonomy mapping list and the mapping review; checked in 067.
                              'app_founder_taxonomy_mappings', 'app_founder_taxonomy_review_mapping',
                              -- 20270109000000 adds proposal review, the outcome comparison and the classifier rules; checked in 069 and 070.
                              'app_founder_label_proposals', 'app_founder_label_proposal_decide', 'app_founder_outcome_comparison',
                              'app_founder_set_classifier_rules',
                              -- 20270110000000 adds the loyalty hold resolution, reversal, signal, overview and reconciliation functions; checked in 071.
                              'app_founder_loyalty_resolve_hold', 'app_founder_loyalty_reverse', 'app_founder_loyalty_signal',
                              'app_founder_loyalty_resolve_signal', 'app_founder_loyalty_overview', 'app_founder_loyalty_reconciliation',
                              -- 20270111000000 adds the Discover ranking versions (read, propose, activate); checked in 073.
                              'app_founder_discover_ranking_config', 'app_founder_discover_ranking_propose', 'app_founder_discover_ranking_activate',
                              -- 20270112000000 adds the taxonomy review delegates and the review records; checked in 077.
                              'app_founder_taxonomy_set_delegate', 'app_founder_taxonomy_delegates', 'app_founder_taxonomy_review_records',
                              -- 20270119000000 adds the registration funnel counts; checked in 087.
                              'app_founder_registration_funnel',
                              -- 20270122000000 adds the reporting classes, sample creators and activation measures; checked in 090.
                              'app_founder_reporting_classes', 'app_founder_sample_creators', 'app_founder_activation_measures',
                              -- 20270126000000 (SP-UX-002 v1.3, held from member Production) adds the founder's duplicate link,
                              -- behind ux13_feedback; checked in 790.
                              'app_founder_feedback_link',
                              -- 20270126400000 (SP-UX-002 v1.3 S6, held from member Production) adds the founder's feedback
                              -- recognition award and its reversal, behind feedback_recognition; checked in 810.
                              'app_founder_feedback_recognise', 'app_founder_feedback_recognition_reverse',
                              -- 20270126900000 (SP-PRODUCT-003 v3.1 Package A, held from member Production) adds the founder's
                              -- membership interest counts; checked in 103.
                              'app_founder_membership_interest',
                              -- 20270127000000 (SP-PRODUCT-003 v3.1 Package B, held from member Production) adds the founder's
                              -- shadow engine; checked in 104.
                              'app_founder_shadow_run', 'app_founder_shadow_report', 'app_founder_shadow_redeem',
                              'app_founder_shadow_config_propose', 'app_founder_shadow_config_activate',
                              -- 20270129600000 (SP-PRODUCT-005H, held from member Production) adds the founder dashboard,
                              -- behind founder_intelligence; checked in 132.
                              'app_founder_intelligence',
                              -- 20270130300000 (SP-PRODUCT-005H dashboard glance, held from member Production) adds the
                              -- founder dashboard's verdicts, behind founder_intelligence; checked in 138.
                              'app_founder_glance',
                              -- 20270129700000 (SP-PRODUCT-005A, held from member Production) adds the founder's invitation
                              -- waves; checked in 133.
                              'app_founder_waitlist_waves', 'app_founder_waitlist_wave',
                              -- 20270201000000 (test ads in the feed) adds the founder's totals and settings; checked in 159.
                              'app_founder_ad_test', 'app_founder_ad_test_save',
                              -- 20270202000000 (video measurement) adds the Monetization Lab's totals and assumptions; checked in 160.
                              'app_founder_video_lab', 'app_founder_video_lab_save',
                              -- 20270203000000 (longer videos pilot) adds the founder's list; checked in 161.
                              'app_founder_long_video_member', 'app_founder_long_videos',
                              -- 20270204000000 (ad campaigns) adds the founder's side; checked in 162.
                              'app_founder_ad_advertiser_save', 'app_founder_ad_campaign_save', 'app_founder_ad_campaigns', 'app_founder_ad_discover',
                              -- 20270205000000 (video ads) adds the founder's totals and settings; checked in 163.
                              'app_founder_ad_video', 'app_founder_ad_video_save'))
     is distinct from array['app_founder_feedback', 'app_founder_feedback_add_note', 'app_founder_feedback_list', 'app_founder_feedback_set_status'] then
    bad := bad || 'the set of app_founder_* functions'::text;
  end if;
  for r in select p.proname, p.prosrc, p.prosecdef, p.proconfig, p.oid
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'app\_founder\_%' or p.proname in ('app_feedback_submit', 'app_is_founder')) loop
    if not r.prosecdef or r.proconfig is null or not ('search_path=""' = any (r.proconfig) or 'search_path=' = any (r.proconfig)) then
      bad := bad || (r.proname || ': not security definer with an empty search path');
    end if;
    if has_function_privilege('anon', r.oid, 'EXECUTE') then
      bad := bad || (r.proname || ': callable by visitors');
    end if;
    if r.proname like 'app\_founder\_%' and position('social.current_founder()' in r.prosrc) = 0 then
      bad := bad || (r.proname || ': does not check social.current_founder()');
    end if;
    if r.proname in ('app_feedback_submit', 'app_is_founder') and position('social.current_member()' in r.prosrc) = 0 then
      bad := bad || (r.proname || ': does not check social.current_member()');
    end if;
  end loop;
  if to_regprocedure('social.current_founder()') is null
     or position('social.current_member()' in (select prosrc from pg_proc where oid = to_regprocedure('social.current_founder()'))) = 0
     or position('a.cohort = ''founder''' in (select prosrc from pg_proc where oid = to_regprocedure('social.current_founder()'))) = 0 then
    bad := bad || 'social.current_founder: does not require membership and the founder cohort'::text;
  end if;
  if has_function_privilege('authenticated', 'social.current_founder()', 'EXECUTE')
     or has_function_privilege('authenticated', 'ops.purge_feedback(integer, text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'ops.purge_feedback(integer, text, text)', 'EXECUTE') then
    bad := bad || 'the founder check or the retention purge is callable by members or visitors'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: feedback functions without the expected safeguards: %', bad;
  end if;
  raise notice 'PASS: founder functions require the founder cohort, member functions require membership, and the purge is server only';
end $$;

-- 3. Only the feedback functions read feedback: no other member function can
--    return it, and members can't read even their own after sending.
do $$
declare
  found text[];
begin
  select coalesce(array_agg(p.proname::text order by p.proname), '{}') into found
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname = 'public' or n.nspname = 'social')
    and p.prosrc ~ '\mops\.feedback(_notes|_actions)?\M'
    and p.proname not in ('app_feedback_submit', 'app_founder_feedback', 'app_founder_feedback_add_note',
                          'app_founder_feedback_list', 'app_founder_feedback_set_status',
                          -- SP-UX-002 v1.3 (20270126000000): the founder's duplicate link, and the member's own items only.
                          'app_founder_feedback_link', 'app_my_feedback')
    -- SP-UX-002 v1.3 S6 (20270126400000): the founder's recognition award and its reversal (status and history only).
    and not (p.proname in ('app_founder_feedback_recognise', 'app_founder_feedback_recognition_reverse')
             and to_regprocedure('sim.feedback_recognition_points(uuid)') is not null);
  if cardinality(found) > 0 then
    raise exception 'FAIL: other functions read feedback: %', found;
  end if;
  if position('ops.feedback' in (select prosrc from pg_proc where oid = 'public.app_feedback_submit(text, text, text, uuid)'::regprocedure)) = 0
     or (select prorettype from pg_proc where oid = 'public.app_feedback_submit(text, text, text, uuid)'::regprocedure) <> 'uuid'::regtype then
    raise exception 'FAIL: sending feedback returns more than the new entry''s id';
  end if;
  raise notice 'PASS: only the founder functions read feedback; sending returns only an id';
end $$;

-- 4. Server-side rules: allowlisted categories, features and statuses; the
--    length limit; one entry per request id; the audit trail is append-only.
do $$
declare
  defs text;
begin
  select string_agg(pg_get_constraintdef(c.oid), ' ') into defs from pg_constraint c where c.conrelid = 'ops.feedback'::regclass;
  if position('''problem''' in defs) = 0 or position('''praise''' in defs) = 0
     or position('''catch_up''' in defs) = 0 or position('''other''' in defs) = 0
     or position('''closed''' in defs) = 0 or position('char_length(body) >= 10' in defs) = 0
     or position('char_length(body) <= 1000' in defs) = 0 then
    raise exception 'FAIL: the feedback table no longer enforces its categories, features, statuses or length';
  end if;
  if not exists (select 1 from pg_index i where i.indrelid = 'ops.feedback'::regclass and i.indisunique
                   and pg_get_indexdef(i.indexrelid) like '%(submitter_id, client_request_id)%') then
    raise exception 'FAIL: feedback is not unique per member and request id';
  end if;
  if (select count(*) from pg_trigger t where t.tgrelid = 'ops.feedback_actions'::regclass and not t.tgisinternal
        and t.tgfoid = 'ops.history_append_only()'::regprocedure) < 2 then
    raise exception 'FAIL: the feedback audit trail can be edited, deleted or truncated';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'ops.feedback_notes'::regclass and not t.tgisinternal
                   and t.tgfoid = 'ops.history_append_only()'::regprocedure) then
    raise exception 'FAIL: private notes can be edited';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'feedback'
               and column_name ~ '(email|url|path|ip|user_agent|screenshot|attachment)') then
    raise exception 'FAIL: feedback stores an email, address, URL or attachment';
  end if;
  raise notice 'PASS: categories, features, statuses and length are enforced; one entry per request; the audit trail is append-only';
end $$;

\else
do $$
begin
  if to_regclass('ops.feedback_notes') is not null or to_regclass('ops.feedback_actions') is not null
     or to_regprocedure('social.current_founder()') is not null
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and (p.proname like 'app\_founder\_%' or p.proname in ('app_feedback_submit', 'app_is_founder'))) then
    raise exception 'FAIL: part of the feedback migration exists although it is not recorded';
  end if;
  raise notice 'PASS: feedback (20261126000000) is not applied yet, and none of it exists';
end $$;
\endif
