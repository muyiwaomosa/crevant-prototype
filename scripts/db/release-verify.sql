-- READ ONLY. SP-GAM-003 Production release, after the apply
-- (docs/SP-GAM-003-RELEASE.md). In every row, value must equal expected.
-- Before the unified economy is turned on, run it as is; after, the
-- "economy" row expects true.
with s as (select * from sim.reward_settings where id),
     c as (select * from sim.connection_rules where version = 'gam2-v1')
select 'migrations: the release is recorded' as check_name,
       (select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations
        where version in ('20261230000000', '20261231000000', '20261231100000', '20261231200000', '20261231300000')) as value,
       '20261230000000 20261231000000 20261231100000 20261231200000 20261231300000' as expected
union all
select 'migrations: the held ones are not applied',
       (select count(*)::text from supabase_migrations.schema_migrations where version between '20261223000000' and '20261227999999'), '0'
union all
select 'points: the active rule version', (select rule_version from s), 'gam2-v1'
union all
select 'points: the gam2-v1 schedule (action points/clique/day)',
       (select string_agg(action || ' ' || points || '/' || coalesce(clique_points::text, '-') || '/' || coalesce(daily_cap::text, '-'), ', ' order by display_order)
        from sim.point_rules where version = 'gam2-v1' and display_order is not null),
       'like 0/-/10, save 2/10/5, meaningful_comment 3/15/5, video_completion 3/15/5, repost 5/25/3, external_share 5/25/3, original_post 0/-/2, qualified_referral_recognition 20/-/2'
union all
select 'points: limits and qualification',
       (select concat_ws(' ', 'clique x' || clique_multiplier, 'after ' || clique_min_age, 'day ' || daily_issuance_cap, 'creator ' || creator_daily_cap,
                         'target ' || qualification_target, 'video ' || video_required_share || '/' || video_min_seconds || 's', 'repeat ' || duplicate_window,
                         'verified shares ' || share_requires_verification) from c),
       'clique x5 after 24:00:00 day 200 creator 100 target 2500 video 0.90/10s repeat 7 days verified shares true'
union all
select 'points: the earlier version d6-v1 is untouched (action points)',
       (select string_agg(action || ' ' || points, ', ' order by action) from sim.point_rules where version = 'd6-v1'),
       'ad_view 0, clique 0, external_share 5, follow 0, like 0, meaningful_comment 2, own_audience_referral 20, qualified_referral 100, repost 5, save 2'
union all
select 'economy: unified economy (false until the economy is turned on, then true)', (select unified_economy::text from s), 'false'
union all
select 'economy: original posts in the pool', (select original_posts_in_pool::text from s), 'false'
union all
select 'economy: rewards not paused', (select paused::text from s), 'false'
union all
select 'switches: profile scores and progression off (progression after the release turns it off)',
       (select string_agg(feature || ' ' || enabled, ', ' order by feature) from ops.feature_switches where feature in ('profile_scores', 'progression')),
       'profile_scores false, progression false'
union all
select 'history: earlier ledger entries are recognition-era (no economy or Clique entries before the economy is turned on)',
       (select count(*)::text from sim.points_ledger where economy or clique), '0 (before the economy is turned on)'
union all
select 'qualification: under the unified economy only the 2,500 CP basis qualifies supporters',
       (select (position('connection_score' in prosrc) > 0)::text from pg_proc where oid = 'sim.qualification_status(uuid, text)'::regprocedure), 'true'
union all
select 'policies: members can accept a later version in the app',
       (to_regprocedure('public.app_accept_current_policies(text, jsonb)') is not null)::text, 'true'
union all
select 'policies: the server waits for acceptance (member access and Connection Points)',
       (to_regprocedure('ops.policies_outstanding(uuid)') is not null and to_regprocedure('sim.award_core(uuid, text, text, uuid, uuid)') is not null)::text, 'true'
;
