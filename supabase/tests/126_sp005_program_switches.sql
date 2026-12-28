-- Staging-safe, read-only: SP-PRODUCT-005 program switches (20270129200000).
--   * live_points, reaction_permanence, split_journey, champions_periods, guide_v2 and founder_intelligence exist and
--     are off (until a founder decision turns one on in Operational switches, which records the change; a switch on
--     here with no recorded founder change fails);
--   * app_features names them, keeping every switch it named before (every earlier switch in the switch list);
--   * app_features is still owner-run with an empty search path, for members, and stable;
--   * no other function reads them yet (each package that does ships its own gated change and its own check; since
--     20270129300000 the live engine's award path, legacy ledger guard and report read live_points, pinned by check 127;
--     since 20270129400000 the Champions periods, the refresh, the points by source and the achievements read
--     champions_periods or split_journey, pinned by check 128; since 20270129580000 the reaction cards, post media
--     links, the opt-in, the acceptance and the permanence offer read reaction_permanence, and the reaction cards also
--     live_points, pinned by check 131; since 20270129600000 the founder dashboard reads founder_intelligence, pinned
--     by check 132; since 20270130000000 whether the revised engine is in force reads live_points and the member's own
--     connections and qualification read split_journey, pinned by check 135; since 20270130100000 the category board
--     reads champions_periods, pinned by check 130).
-- Catalog reads only. Skipped until 20270129200000 is applied.

\set ON_ERROR_STOP on
-- The switch table itself may be absent (a database before the membership activation, as the activation test runs
-- every staging-safe check): probe it first, so this check skips there instead of failing.
select to_regclass('ops.feature_switches') is not null as has_feature_switches \gset
\if :has_feature_switches
select exists (select 1 from ops.feature_switches where feature = 'founder_intelligence') as sp005_program_switches_applied \gset
\else
select false as sp005_program_switches_applied \gset
\endif
\if :sp005_program_switches_applied

do $$
declare
  bad text[] := '{}';
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  sw text[] := array['live_points', 'reaction_permanence', 'split_journey', 'champions_periods', 'guide_v2', 'founder_intelligence'];
  w text;
  earlier text[];
begin
  foreach w in array sw loop
    if not exists (select 1 from ops.feature_switches where feature = w) then
      bad := bad || format('the %s switch is missing', w);
    elsif (select enabled from ops.feature_switches where feature = w)
          and not exists (select 1 from ops.feature_switch_events e where e.feature = w and e.enabled and e.changed_by like 'founder:%') then
      bad := bad || format('the %s switch is on with no recorded founder change', w);
    end if;
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  -- Every earlier switch in the switch list that app_features named through 20270129000000 is still named.
  earlier := array['ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_reposts', 'follow_lists_public',
                   'focus_areas', 'creator_profiles', 'content_classification', 'reading_sessions', 'member_preferences',
                   'observed_summary_consent', 'label_proposals', 'classification_outcomes', 'classification_real_provider',
                   'clique_loyalty', 'goal_discover', 'taxonomy_delegated_review',
                   'ux13_navigation', 'ux13_post_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
                   'ux13_home_suggestions', 'ux13_layout', 'ux13_feedback', 'feedback_recognition', 'community_champions',
                   'my_split_tabs', 'membership_interest', 'repost_mutes', 'reactions', 'conversations', 'activity_centre',
                   'pilot_split', 'home_own_posts', 'profile_grid', 'composer_v2', 'mentions', 'design_v2', 'take_v2',
                   'take_capture', 'creator_styling', 'take_sequencing', 'live_camera', 'video_autoplay',
                   'reaction_identity', 'profile_reactions', 'activity_feed'];
  foreach w in array earlier loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features no longer names %s', w);
    end if;
  end loop;
  foreach w in array array['photos', 'legacy_content_retired', 'rewards_consolidated', 'rewards'] loop
    if position(format('''%s'',', w) in d) = 0 then
      bad := bad || format('app_features no longer names %s', w);
    end if;
  end loop;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
          where oid = 'public.app_features()'::regprocedure)
     or not has_function_privilege('authenticated', 'public.app_features()', 'EXECUTE') then
    bad := bad || 'app_features is not a stable owner-run read with an empty search path for members'::text;
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid <> 'public.app_features()'::regprocedure
      and p.prosrc ~ '''(live_points|reaction_permanence|split_journey|champions_periods|guide_v2|founder_intelligence)'''
      -- SP-PRODUCT-005I (20270129300000, check 127): the award path, the legacy ledger guard and the founder's report
      -- read live_points, and only that switch.
      and not (p.oid = any (array[to_regprocedure('sim.loyalty_award(uuid, uuid)'), to_regprocedure('sim.loyalty_live_legacy_guard()'),
                                  to_regprocedure('sim.loyalty_live_report(integer)')])
               and to_regclass('sim.loyalty_live_shares') is not null
               and p.prosrc !~ '''(reaction_permanence|split_journey|champions_periods|guide_v2|founder_intelligence)''')
      -- SP-PRODUCT-005D (20270129400000, check 128): the Champions periods and the refresh read champions_periods, the
      -- points by source and achievements split_journey, and nothing else of the program.
      and not (p.oid = any (array[to_regprocedure('public.app_champions_period(text)'), to_regprocedure('sim.champions_refresh()'),
                                  to_regprocedure('public.app_my_points_by_source()'), to_regprocedure('public.app_my_achievements()')])
               and to_regclass('sim.champions_previous_totals') is not null
               and p.prosrc !~ '''(live_points|reaction_permanence|guide_v2|founder_intelligence)'''
               and (p.prosrc !~ '''split_journey''' or p.prosrc !~ '''champions_periods'''))
      -- SP-PRODUCT-005C (20270129580000, check 131): the reaction cards (also live_points, for the original's state), post
      -- media links, the opt-in, the acceptance and the permanence offer read reaction_permanence, and nothing else of
      -- the program.
      and not (p.oid = any (array[to_regprocedure('public.app_post_reactions(uuid[])'), to_regprocedure('public.app_post_photos(uuid[])'),
                                  to_regprocedure('public.app_post_videos(uuid[])'), to_regprocedure('public.app_reaction_persistence()'),
                                  to_regprocedure('public.app_set_reaction_persistence(boolean)'),
                                  to_regprocedure('public.app_accept_reaction_permanence(uuid, uuid)'),
                                  to_regprocedure('social.reaction_permanence_offered(uuid)'), to_regprocedure('social.retained_original_visible(uuid)')])
               and to_regclass('social.retained_originals') is not null
               and p.prosrc ~ '''reaction_permanence'''
               and p.prosrc !~ '''(split_journey|champions_periods|guide_v2|founder_intelligence)'''
               and (p.prosrc !~ '''live_points''' or p.oid = to_regprocedure('public.app_post_reactions(uuid[])')))
      -- SP-PRODUCT-005H (20270129600000, check 132): the founder dashboard reads founder_intelligence, and nothing else
      -- of the program.
      and not (p.oid = coalesce(to_regprocedure('public.app_founder_intelligence(integer)')::oid, 0::oid)
               and p.prosrc !~ '''(live_points|reaction_permanence|split_journey|champions_periods|guide_v2)''')
      -- SP-PRODUCT-005H dashboard glance (20270130300000, check 137): the founder's glance reads founder_intelligence,
      -- and nothing else of the program.
      and not (p.oid = coalesce(to_regprocedure('public.app_founder_glance(integer)')::oid, 0::oid)
               and p.prosrc !~ '''(live_points|reaction_permanence|split_journey|champions_periods|guide_v2)''')
      -- SP-PRODUCT-005I revised (20270130000000, check 135): whether the revised engine is in force reads live_points
      -- (sim.loyalty_cp_in_force, nothing else of the program), and the member's own connections and qualification read
      -- split_journey (and nothing else of the program).
      and not (p.oid = any (array[to_regprocedure('sim.loyalty_cp_in_force()'), to_regprocedure('public.app_my_connections()'),
                                  to_regprocedure('public.app_my_qualification()')])
               and to_regclass('sim.loyalty_cp_awards') is not null
               and p.prosrc !~ '''(reaction_permanence|champions_periods|guide_v2|founder_intelligence)'''
               and (p.prosrc !~ '''live_points''' or p.prosrc !~ '''split_journey'''))
      -- SP-PRODUCT-005D leaderboard categories (20270130100000, check 130): the category board reads champions_periods
      -- (with community_champions), and nothing else of the program.
      and not (p.oid = to_regprocedure('public.app_champions_category(text, text)')
               and p.prosrc !~ '''(live_points|reaction_permanence|split_journey|guide_v2|founder_intelligence)''')) then
    bad := bad || 'another function reads an SP-PRODUCT-005 program switch'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005 program switches: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005 program switches: %; named by app_features with every earlier switch; read by no other function',
    (select string_agg(feature || ' ' || case when enabled then 'on' else 'off' end, ', ' order by array_position(sw, feature))
     from ops.feature_switches where feature = any (sw));
end $$;

\else
\echo 'SKIP: 126_sp005_program_switches.sql (20270129200000 not applied)'
\endif
