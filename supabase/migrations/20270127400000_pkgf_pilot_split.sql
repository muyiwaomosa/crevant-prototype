-- SP-PRODUCT-003 v3.1 Package F (Staging): gamification and My Split, the pilot view. Founder authorization of Dec 12,
-- 2026 (standing execution authorization for the approved development scope). Held from member Production
-- (supabase/members-held-migrations.txt) until a separate release approval.
--
-- Prepares the replacement pilot experience for a member: what Package B's shadow (proposed v3.1) economy holds for
-- them, in points only. It reads; it writes nothing.
--
--   1. The switch, pilot_split, created off. Off: public.app_my_pilot_split answers not_available.
--   2. sim.shadow_pending: a member's pending points (owner only, the one reader of live awards here).
--   3. public.app_my_pilot_split(): for the signed in member,
--        * points: lifetime, available, pending (live awards still held for review, valued as the shadow engine
--          would value them today) and simulated redeemed (founder simulations only; there is no member redemption);
--        * progress toward the minimum redemption of the active shadow configuration (2,500 CP);
--        * the qualification checklist (the shadow engine's own checks, each separately, with its thresholds);
--        * relationship progression: the member's level with each creator they read (visible creators only), the
--          weeks to the next level and the points a qualified read earns at each, plus how many readers they have at
--          each level as a creator (counts only, no names);
--        * points earned per post: the member's own posts, their creator and reaction share (most recent 20);
--        * achievement milestones (100, 250, 500, 1,000, 1,500, 2,000, 2,500) reached on lifetime points.
--
-- Milestones are recognition only: they are computed when read, are never recorded and never add, hold or promise a
-- point. No money value is returned: the research valuation (sim.shadow_configs.cents_per_1000) stays in the founder
-- report. Nothing here changes an earning rule, a balance, a live or shadow ledger row, an award or a payment.
--
-- Rollback: scripts/db/staging-rollback-pkgf-pilot-split.sql (tested by scripts/db/rollback-pkgf-pilot-split-test.sh).

-- ---------------------------------------------------------------------------
-- 1. The switch.

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('pilot_split' = any (v_list)) then
    v_list := v_list || 'pilot_split'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('pilot_split', false) on conflict (feature) do nothing;

create or replace function public.app_features()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'member_preferences', ops.feature_on('member_preferences'),
    'observed_summary_consent', ops.feature_on('observed_summary_consent'),
    'label_proposals', ops.feature_on('label_proposals'),
    'classification_outcomes', ops.feature_on('classification_outcomes'),
    'classification_real_provider', ops.feature_on('classification_real_provider'),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'goal_discover', ops.feature_on('goal_discover'),
    'taxonomy_delegated_review', ops.feature_on('taxonomy_delegated_review'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    -- 20270116000000: legacy content awards retired (the app then shows no legacy award text, schedule or daily limit).
    'legacy_content_retired', sim.legacy_content_retired(),
    -- 20270117000000: the rewards consolidation acts (it is applied and the handover is recorded).
    'rewards_consolidated', sim.legacy_content_retired(),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false))
    -- 20270126000000: SP-UX-002 v1.3 switches (all off until each release is approved).
    || pg_catalog.jsonb_build_object(
    'ux13_navigation', ops.feature_on('ux13_navigation'),
    'ux13_post_layout', ops.feature_on('ux13_post_layout'),
    'ux13_three_topics', ops.feature_on('ux13_three_topics'),
    'ux13_my_interests', ops.feature_on('ux13_my_interests'),
    'ux13_discover', ops.feature_on('ux13_discover'),
    'ux13_home_suggestions', ops.feature_on('ux13_home_suggestions'),
    'ux13_layout', ops.feature_on('ux13_layout'),
    'ux13_feedback', ops.feature_on('ux13_feedback'),
    'feedback_recognition', ops.feature_on('feedback_recognition'),
    'community_champions', ops.feature_on('community_champions'))
    -- 20270126900000: SP-PRODUCT-003 v3.1 Package A switches (all off until the founder turns each on).
    || pg_catalog.jsonb_build_object(
    'my_split_tabs', ops.feature_on('my_split_tabs'),
    'membership_interest', ops.feature_on('membership_interest'),
    'repost_mutes', ops.feature_on('repost_mutes'))
    -- 20270127100000: SP-PRODUCT-003 v3.1 Package C (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'reactions', ops.feature_on('reactions'))
    -- 20270127200000: SP-PRODUCT-003 v3.1 Package D (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'conversations', ops.feature_on('conversations'))
    -- 20270127300000: SP-PRODUCT-003 v3.1 Package E (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'activity_centre', ops.feature_on('activity_centre'))
    -- 20270127400000: SP-PRODUCT-003 v3.1 Package F (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'pilot_split', ops.feature_on('pilot_split'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Pending points (owner only, like the rest of the shadow engine: the loyalty separation rule, check 072, lets only
--    sim.shadow_* helpers that members cannot call read the live engine's decisions, and none may write them).
--    Live awards for the member's reads, and of their posts, still held for review with no decision and not yet in the
--    shadow ledger, valued at today's level for that reader and creator. A rejected award never counts. Nothing is
--    recorded.

create function sim.shadow_pending(p_member uuid, c sim.shadow_configs)
returns numeric
language sql
stable
set search_path = ''
as $$
  select pg_catalog.round(coalesce(sum(case when a.member_id = p_member then x.pts else x.pts * c.creator_share end), 0), 1)
  from sim.loyalty_awards a
  cross join lateral (
    select c.level_points[coalesce((select p.level from sim.shadow_pairs p
                                    where p.member_id = a.member_id and p.creator_id = a.creator_id), 1)] as pts) x
  where (a.member_id = p_member or a.creator_id = p_member)
    and a.creator_id is not null
    and a.outcome = 'pending_review'
    and not exists (select 1 from sim.loyalty_ledger l
                    where l.award_id = a.id and l.status in ('approved', 'rejected', 'reversal'))
    and not exists (select 1 from sim.shadow_ledger s where s.award_id = a.id);
$$;
comment on function sim.shadow_pending(uuid, sim.shadow_configs) is 'Package F (20270127400000): a member''s pending pilot points (live awards held for review, undecided, valued at today''s level). Owner only; reads, never writes.';
revoke all on function sim.shadow_pending(uuid, sim.shadow_configs) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The member's pilot view.

create function public.app_my_pilot_split()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  c sim.shadow_configs;
  v_balance jsonb;
  v_elig jsonb;
  v_lifetime numeric;
  v_available numeric;
  v_pending numeric;
begin
  if not ops.feature_on('pilot_split') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  c := sim.shadow_config_active();
  if c.version is null then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_balance := sim.shadow_balance(v_uid);
  v_lifetime := (v_balance ->> 'lifetime')::numeric;
  v_available := (v_balance ->> 'available')::numeric;
  v_elig := sim.shadow_eligibility(v_uid);

  v_pending := sim.shadow_pending(v_uid, c);

  return pg_catalog.jsonb_build_object(
    'config_version', c.version,
    'points', pg_catalog.jsonb_build_object(
      'lifetime', v_lifetime,
      'available', v_available,
      'pending', v_pending,
      'simulated_redeemed', (v_balance ->> 'redeemed')::numeric),
    'progress', pg_catalog.jsonb_build_object(
      'target', c.min_redemption,
      'available', v_available,
      'remaining', greatest(c.min_redemption - v_available, 0)),
    'qualification', pg_catalog.jsonb_build_object(
      'checks', v_elig -> 'checks',
      'eligible', v_elig -> 'eligible',
      'qualified', v_elig -> 'qualified',
      'active_days', v_elig -> 'active_days',
      'required_active_days', c.qualify_active_days,
      'window_days', c.qualify_window_days,
      'account_age_days', c.qualify_account_age_days,
      'min_points', c.min_redemption),
    'levels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'level', i, 'name', c.level_names[i], 'from_week', c.level_start_weeks[i], 'points', c.level_points[i]) order by i)
               from pg_catalog.generate_subscripts(c.level_names, 1) i),
    'relationships', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'creator', pg_catalog.jsonb_build_object('id', m.id, 'username', m.username, 'display_name', m.display_name),
               'level', p.level,
               'level_name', c.level_names[p.level],
               'points_per_read', c.level_points[p.level],
               'weeks', p.eff_weeks,
               'next_level_name', c.level_names[p.level + 1],
               'next_points_per_read', c.level_points[p.level + 1],
               'weeks_to_next', case when p.level < pg_catalog.cardinality(c.level_names)
                                     then greatest(c.level_start_weeks[p.level + 1] - p.eff_weeks, 0) end)
             order by p.level desc, p.eff_weeks desc, m.username)
      from (select * from sim.shadow_pairs q where q.member_id = v_uid
            order by q.level desc, q.eff_weeks desc, q.creator_id limit 50) p
      join social.visible_members m on m.id = p.creator_id), '[]'::jsonb),
    'readers_by_level', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', r.level, 'name', c.level_names[r.level], 'readers', r.n) order by r.level)
      from (select q.level, pg_catalog.count(*) as n from sim.shadow_pairs q where q.creator_id = v_uid group by q.level) r), '[]'::jsonb),
    'posts', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'post_id', t.id, 'excerpt', pg_catalog.left(t.body, 140), 'created_at', t.created_at,
               'points', t.points, 'reads', t.reads, 'reaction_points', t.reaction_points)
             order by t.created_at desc, t.id)
      from (select s.id, s.body, s.created_at, e.points, e.reads, e.reaction_points
            from (select x.post_id,
                         sum(x.points) as points,
                         pg_catalog.count(*) filter (where x.kind = 'creator') as reads,
                         coalesce(sum(x.points) filter (where x.kind = 'reaction_original'), 0) as reaction_points
                  from (select l.kind, l.points,
                               case when l.kind = 'reaction_original' then (l.detail ->> 'original_post')::uuid else l.post_id end as post_id
                        from sim.shadow_ledger l
                        where l.member_id = v_uid and l.kind in ('creator', 'reaction_original')) x
                  where x.post_id is not null
                  group by x.post_id) e
            join social.posts s on s.id = e.post_id and s.author_id = v_uid and s.deleted_at is null
            order by s.created_at desc, s.id
            limit 20) t), '[]'::jsonb),
    -- Recognition only: worked out on lifetime points each time, never recorded, never worth a point.
    'milestones', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('points', ms.points, 'name', ms.name, 'reached', v_lifetime >= ms.points) order by ms.points)
                   from (values (100, 'Getting Started'), (250, 'Building Connections'), (500, 'Gaining Momentum'),
                                (1000, 'Active Contributor'), (1500, 'Consistent Contributor'), (2000, 'Almost There'),
                                (2500, 'Unlock Your Split')) ms(points, name)));
end;
$$;
comment on function public.app_my_pilot_split() is 'Package F (20270127400000): the signed in member''s view of the shadow (proposed v3.1 pilot) economy, in points only: lifetime, available, pending and simulated redeemed points, progress to the minimum redemption, the qualification checklist, relationship levels, points per post and recognition milestones (computed, never recorded, never worth a point). No money value. Reads only. Only while pilot_split is on.';
revoke all on function public.app_my_pilot_split() from public, anon;
grant execute on function public.app_my_pilot_split() to authenticated;
