-- Staging-safe, read-only: SP-PRODUCT-003 v3.1 Package A (20270126900000).
--   * the switches my_split_tabs, membership_interest and repost_mutes exist (whether each is on is the founder's
--     decision: reported, not required) and app_features names them;
--   * app_earning_rules: owner-run with an empty search path, members only, reading the engine through its own readers
--     (never writing); the referral points it shows are the value sim.referral_award writes (consistency check);
--   * Support Intent: the choice check uses intent.support_amount (1 to 500 whole dollars), no existing row breaks it,
--     the recorder refuses sample and synthetic accounts (the official account by its own trigger), the history is still append-only;
--   * the founder's interest counts are founder only and genuine activity only; the dialog step recorder is members
--     only and switch-gated; the server helpers are closed;
--   * repost mutes: tables closed, history append-only, Home leaves out muted reposters (one condition in the sharers),
--     app_home_page still reads app_home_feed_page for its rows and its coverage check.
-- Catalog and configuration reads only. Skipped until 20270126900000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_earning_rules()') is not null as pkga_applied \gset
\if :pkga_applied

do $$
declare
  bad text[] := '{}';
  r text;
  f regprocedure;
  src text;
  award_src text := pg_get_functiondef('sim.referral_award(uuid, text, text, uuid)'::regprocedure);
begin
  -- Switches.
  if (select count(*) from ops.feature_switches where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes')) <> 3 then
    bad := bad || 'a Package A switch is missing'::text;
  end if;
  src := pg_get_functiondef('public.app_features()'::regprocedure);
  if position('''my_split_tabs''' in src) = 0 or position('''membership_interest''' in src) = 0 or position('''repost_mutes''' in src) = 0 then
    bad := bad || 'app_features does not name the Package A switches'::text;
  end if;
  -- Every new public function: owner-run, empty search path, members only.
  foreach f in array array['public.app_earning_rules()', 'public.app_record_support_interest_step(uuid, text)',
                           'public.app_founder_membership_interest()', 'public.app_mute_reposts(uuid)',
                           'public.app_unmute_reposts(uuid)', 'public.app_reposts_muted(uuid)']::regprocedure[] loop
    if not (select prosecdef from pg_proc where oid = f)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run members-only function with an empty search path', f);
    end if;
  end loop;
  foreach f in array array['ops.support_interest_record(uuid, uuid, text)', 'ops.membership_interest_report()',
                           'ops.repost_mute_record(uuid, uuid, text)', 'sim.referral_points()', 'intent.support_amount(text)']::regprocedure[] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  -- The earning rules: read-only, through the engine's readers.
  src := pg_get_functiondef('public.app_earning_rules()'::regprocedure);
  if position('sim.loyalty_config_current()' in src) = 0 or position('sim.reading_rules_current()' in src) = 0
     or position('sim.video_attention_policy()' in src) = 0 or position('sim.referral_points()' in src) = 0
     or position('sim.split(''content_ad''' in src) = 0 or src ~* '(insert\s+into|update\s+[a-z_.]+\s+set|delete\s+from)'
     or (select provolatile from pg_proc where oid = 'public.app_earning_rules()'::regprocedure) <> 's' then
    bad := bad || 'app_earning_rules is not a read-only view of the engine''s own rules'::text;
  end if;
  -- Consistency: the referral points shown are the points the award writes.
  if position(format('values (p_member, p_action, %s, ', sim.referral_points()) in award_src) = 0 then
    bad := bad || format('the referral points shown (%s) are not what sim.referral_award writes', sim.referral_points());
  end if;
  -- Support Intent.
  if not exists (select 1 from pg_constraint where conrelid = 'intent.support_intents'::regclass
                 and conname = 'support_intents_choice_check' and convalidated
                 and pg_get_constraintdef(oid) ~ 'support_amount') then
    bad := bad || 'the Support Intent choice check is not the validated whole-dollar rule'::text;
  end if;
  if intent.support_amount('usd_3') <> 3 or intent.support_amount('usd_500') <> 500 or intent.support_amount('usd_501') is not null
     or intent.support_amount('usd_0') is not null or intent.support_amount('usd_015') is not null or intent.support_amount('not_sure') is not null then
    bad := bad || 'intent.support_amount is not whole dollars 1 to 500'::text;
  end if;
  src := pg_get_functiondef('public.app_record_support_intent(uuid, text)'::regprocedure);
  if position('ops.is_managed(p_creator)' in src) = 0
     or position('rate_limited' in src) = 0 or position('pg_advisory_xact_lock' in src) = 0
     or (to_regclass('social.official_account') is not null
         and not exists (select 1 from pg_trigger where tgrelid = 'intent.support_intents'::regclass and tgname = 'support_intents_not_official')) then
    bad := bad || 'app_record_support_intent lost a safeguard'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'intent.support_intents'::regclass and tgname = 'support_intents_append_only' and tgenabled <> 'D') then
    bad := bad || 'Support Intent history is editable'::text;
  end if;
  if position('social.current_founder()' in pg_get_functiondef('public.app_founder_membership_interest()'::regprocedure)) = 0
     or position('reporting_class' in pg_get_functiondef('ops.membership_interest_report()'::regprocedure)) = 0
     or position('never a payment, pledge or revenue' in pg_get_functiondef('ops.membership_interest_report()'::regprocedure)) = 0 then
    bad := bad || 'the founder''s interest counts are not founder only, genuine only and labelled interest'::text;
  end if;
  if position('ops.feature_on(''membership_interest'')' in pg_get_functiondef('ops.support_interest_record(uuid, uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'the interest dialog steps are not switch-gated'::text;
  end if;
  -- Repost mutes.
  foreach r in array array['social.repost_mutes', 'social.repost_mute_events'] loop
    if not (select relrowsecurity from pg_class where oid = r::regclass)
       or has_table_privilege('anon', r, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', r, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || format('%s is not closed', r);
    end if;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'social.repost_mute_events'::regclass and tgname = 'repost_mute_events_append_only' and tgenabled <> 'D') then
    bad := bad || 'repost mute history is editable'::text;
  end if;
  if position('ops.feature_on(''repost_mutes'')' in pg_get_functiondef('public.app_mute_reposts(uuid)'::regprocedure)) = 0 then
    bad := bad || 'muting reposts is not switch-gated'::text;
  end if;
  if position('social.repost_mutes rm where rm.member_id = v_uid and rm.reposter_id = f.creator_id'
              in pg_get_functiondef('public.app_home_feed_page(text, timestamp with time zone, uuid, integer)'::regprocedure)) = 0 then
    bad := bad || 'Home does not leave out muted reposters'::text;
  end if;
  src := pg_get_functiondef('public.app_home_page(text, timestamp with time zone, uuid, integer)'::regprocedure);
  if position('public.app_home_feed_page(' in src) = 0 or (position('home_coverage_check' in src) = 0 and to_regprocedure('ops.home_coverage_check(uuid, uuid[], uuid[])') is not null) then
    bad := bad || 'app_home_page no longer reads app_home_feed_page for its rows and coverage'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Package A: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: Package A: switches present (my_split_tabs %, membership_interest %, repost_mutes %); earning rules read-only from the engine with referral points matching the award; Support Intent whole dollars 1 to 500 with every safeguard kept; founder counts genuine only; repost mutes closed, append-only and honoured by Home',
    ops.feature_on('my_split_tabs'), ops.feature_on('membership_interest'), ops.feature_on('repost_mutes');
end $$;

\else
\echo 'SKIP: 103_pkga_my_split_interest.sql (20270126900000 not applied)'
\endif
