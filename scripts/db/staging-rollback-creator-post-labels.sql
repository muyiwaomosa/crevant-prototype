-- Staging only: undoes 20270117000000 (Wave 2 creator post labels and the
-- D4 flag reconciliation). Never run it against a Production project. Tested
-- locally by scripts/db/rollback-creator-post-labels-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-creator-post-labels.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CREATOR POST LABELS' -f ...
--
-- Restores discover.post_labels, discover.rank and public.app_discover_for_you
-- exactly as 20270111000000 wrote them, intel.posts_deleted exactly as
-- 20270105000000 wrote it and the label facet check as 20270109000000 left
-- it; removes app_set_post_labels, app_post_label_options,
-- app_post_creator_labels, discover.creator_subjects,
-- taxonomy.selectable_subject, intel.creator_labels_json and
-- intel.creator_label_events; puts reading-v0 back in force (updated_by
-- 'migration', as it was seeded) and removes reading-v1 and loyalty-eb2-a;
-- removes the migration record. Nothing else changes: every post, its topic,
-- every label of any other facet, member, switch and loyalty record is kept.
--
-- Refuses, changing nothing, if the record or its objects are missing, a
-- later migration is recorded, a creator set labels through it (a label
-- event or a subject label exists), the reading version in force was changed
-- after the migration or reading-v1 was used, loyalty-eb2-a was put in
-- force, used or designated, or another function uses its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CREATOR POST LABELS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CREATOR POST LABELS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270117000000')
     or to_regclass('intel.creator_label_events') is null
     or to_regprocedure('public.app_set_post_labels(uuid, text, text[], text)') is null
     or to_regprocedure('public.app_post_label_options()') is null
     or to_regprocedure('public.app_post_creator_labels(uuid)') is null
     or to_regprocedure('discover.creator_subjects(uuid[], bigint)') is null
     or to_regprocedure('taxonomy.selectable_subject(bigint, text)') is null
     or to_regprocedure('intel.creator_labels_json(uuid)') is null
     or to_regprocedure('sim.loyalty_confirmed_points(uuid)') is null
     or to_regprocedure('sim.loyalty_block_backed(uuid, uuid, timestamp with time zone, text)') is null
     or not exists (select 1 from sim.reading_rules where version = 'reading-v1')
     or not exists (select 1 from sim.loyalty_configs where version = 'loyalty-eb2-a') then
    raise exception 'refused: expected objects are missing (20270117000000 creator post labels), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270117000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from intel.creator_label_events) or exists (select 1 from intel.post_labels where facet = 'interest') then
    raise exception 'refused, nothing changed: creator post labels are recorded (a label event or a subject label exists)';
  end if;
  if (select rule_version || '|' || updated_by from sim.reading_settings where id) <> 'reading-v1|migration:20270117000000'
     or exists (select 1 from sim.reading_sessions where rule_version = 'reading-v1')
     or exists (select 1 from sim.reading_qualifications where rule_version = 'reading-v1') then
    raise exception 'refused, nothing changed: the reading version in force was changed after the migration, or reading-v1 was used';
  end if;
  if (select config_version from sim.loyalty_settings where id) = 'loyalty-eb2-a'
     or exists (select 1 from sim.loyalty_control_events where value #>> '{}' = 'loyalty-eb2-a')
     or exists (select 1 from sim.loyalty_config_roles where version = 'loyalty-eb2-a') then
    raise exception 'refused, nothing changed: loyalty-eb2-a was put in force, recorded or designated';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_set_post_labels(uuid, text, text[], text)'::regprocedure, 'public.app_post_label_options()'::regprocedure,
                        'public.app_post_creator_labels(uuid)'::regprocedure, 'discover.creator_subjects(uuid[], bigint)'::regprocedure,
                        'taxonomy.selectable_subject(bigint, text)'::regprocedure, 'intel.creator_labels_json(uuid)'::regprocedure,
                        'discover.post_labels(uuid[], bigint)'::regprocedure, 'discover.rank(uuid, integer, jsonb)'::regprocedure,
                        'public.app_discover_for_you(integer)'::regprocedure, 'intel.posts_deleted()'::regprocedure,
                        'sim.loyalty_confirmed_points(uuid)'::regprocedure, 'sim.connection_score(uuid)'::regprocedure,
                        'sim.loyalty_block_backed(uuid, uuid, timestamp with time zone, text)'::regprocedure,
                        'sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamp with time zone, text, timestamp with time zone)'::regprocedure)
      and (p.prosrc ~ 'creator_label_events' or p.prosrc ~ '\m(app_set_post_labels|app_post_label_options|app_post_creator_labels|creator_labels_json|selectable_subject)\M'
           or p.prosrc ~ 'discover\.creator_subjects' or p.prosrc ~ 'reading-v1' or p.prosrc ~ 'loyalty-eb2-a'
           or p.prosrc ~ '\m(loyalty_confirmed_points|loyalty_block_backed)\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270117000000';
  end if;
end $$;

lock table intel.post_labels, intel.creator_label_events, sim.reading_settings in access exclusive mode;

-- Discover first (it uses the creator subjects): exactly as 20270111000000 wrote it.
create or replace function discover.post_labels(p_posts uuid[], p_version bigint)
returns table (post_id uuid, facet text, node_id text, parent_key text, sensitivity text)
language sql
stable
set search_path = ''
as $$
  select x.post_id, x.facet, x.node_id, par.id, n.sensitivity
  from intel.post_labels x
  join taxonomy.nodes n on n.version_id = p_version and n.id = x.node_id and n.status = 'active' and n.kind = x.facet
  left join taxonomy.nodes par on par.version_id = p_version and par.id = n.parent_id and par.kind = 'interest'
  where x.post_id = any (p_posts)
    and x.facet in ('topic', 'perspective')
    and x.review_state in ('accepted', 'confirmed')
    and ops.feature_on('content_classification')
    and not coalesce((select s.shadow_mode from intel.settings s where s.id), true);
$$;
comment on function discover.post_labels(uuid[], bigint) is 'Accepted or confirmed topic and perspective labels of the given posts, only while content_classification is on and shadow mode is off, only active ids of the given taxonomy version. Server use only; reads no member data.';
revoke all on function discover.post_labels(uuid[], bigint) from public, anon, authenticated, service_role;

create or replace function discover.rank(p_member uuid, p_limit integer, p_targets jsonb)
returns table (post_id uuid, ord integer, tier integer, source text, cold_start boolean, label text, sensitivity text,
               signals text[], score double precision)
language plpgsql
stable
set search_path = ''
as $$
declare
  c jsonb := discover.active_params();
  v_ver bigint := taxonomy.active_version();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
  v_engaged uuid[];
  v_persp text[];
  v_subjects_on boolean := ops.feature_on('creator_profiles');
  v_public_only boolean := (c ->> 'creator_subjects_public_only')::boolean;
  v_floor double precision := (c ->> 'freshness_floor')::double precision;
  v_half double precision := (c ->> 'freshness_half_life_hours')::double precision;
  v_max_creator integer := (c ->> 'max_per_creator')::integer;
  v_cf double precision := (c ->> 'creator_repeat_factor')::double precision;
  v_tf double precision := (c ->> 'topic_repeat_factor')::double precision;
  v_topic_cap integer;
  v_explore_every integer := (c ->> 'explore_every')::integer;
  v_cold_every integer := (c ->> 'cold_start_every')::integer;
  a_id uuid[]; a_auth uuid[]; a_slug text[]; a_rel boolean[]; a_cold boolean[]; a_score double precision[];
  a_route text[]; a_label text[]; a_sens text[]; a_sig text[];
  a_used boolean[];
  n integer;
  v_cc jsonb := '{}';
  v_tc jsonb := '{}';
  v_pos integer;
  v_pass integer;
  v_mode text;
  v_modes text[];
  v_best integer;
  v_best_eff double precision;
  v_eff double precision;
  v_ccount integer;
  v_tcount integer;
  i integer;
  o_id uuid[] := '{}'; o_mode text[] := '{}';
begin
  if c is null then
    return;
  end if;
  v_topic_cap := greatest(pg_catalog.floor((c ->> 'topic_cap_share')::numeric * v_limit)::integer, 1);
  v_engaged := array(select sv.post_id from social.saves sv where sv.member_id = p_member
                     union select cm.post_id from social.comments cm where cm.author_id = p_member and cm.deleted_at is null
                     union select rf.post_id from social.repost_firsts rf where rf.reposter_id = p_member
                     union select r.post_id from social.reposts r where r.reposter_id = p_member);
  v_persp := coalesce((select s.perspectives from discover.member_settings s where s.member_id = p_member), '{}');

  with
  t as (
    select x.key, x.kind, x.route, x.w, x.dim, x.sens, x.label
    from pg_catalog.jsonb_to_recordset(coalesce(p_targets, '[]'::jsonb)) as x(key text, kind text, route text, w numeric, dim text, sens text, label text)
  ),
  cand as (
    select s.id, s.author_id, s.created_at, s.topic, tp.label as topic_label
    from social.posts s
    join social.visible_members vm on vm.id = s.author_id
    join social.topics tp on tp.slug = s.topic
    where s.deleted_at is null
      and s.topic is not null
      and s.author_id <> p_member
      and s.created_at > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'max_age_days')::integer)
      and not (s.id = any (v_engaged))
      and not exists (select 1 from social.follows f where f.follower_id = p_member and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = p_member and mu.creator_id = s.author_id)
  ),
  lab as (
    select l.* from discover.post_labels(array(select cand.id from cand), v_ver) l
  ),
  keys as (
    select cand.id as post_id, discover.interest_key(cand.topic, v_ver) as key, 'interest' as kind from cand
    union
    select lab.post_id, lab.node_id, 'topic' from lab where lab.facet = 'topic'
    union
    select lab.post_id, lab.parent_key, 'interest' from lab where lab.facet = 'topic' and lab.parent_key is not null
  ),
  anchored as (
    select distinct k.post_id, t.dim from keys k join t on t.route = 'context' and t.key = k.key and t.kind = k.kind
  ),
  m as (
    select k.post_id, t.route, t.w, t.key, t.kind, t.sens, t.label
    from keys k join t on t.key = k.key and t.kind = k.kind and t.route <> 'context' and t.w > 0
    where t.route <> 'capability'
       or exists (select 1 from anchored a where a.post_id = k.post_id and a.dim = t.dim)
  ),
  per_route as (
    select m.post_id, m.route, max(m.w) as w from m group by m.post_id, m.route
  ),
  rel as (
    select pr.post_id, least(sum(pr.w), (c ->> 'relevance_cap')::numeric) as rel,
           pg_catalog.array_agg(pr.route order by pr.route) as routes
    from per_route pr group by pr.post_id
  ),
  -- The match the explanation names: the highest weight, then route precedence.
  best as (
    select distinct on (m.post_id) m.post_id, m.route, m.label, m.sens
    from m
    order by m.post_id, m.w desc,
             pg_catalog.array_position(array['declared_interest', 'aspiration', 'dimension', 'dimension_interest', 'capability', 'behavioural'], m.route),
             m.key
  ),
  subj as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join social.creator_subjects cs on cs.user_id = cand.author_id and cs.node_id = m.key
    where v_subjects_on
      and (not v_public_only
           or exists (select 1 from social.creator_profile_settings st where st.user_id = cand.author_id and st.subjects_public))
  ),
  obs as (
    select o.* from discover.creator_observed_topics(array(select distinct cand.author_id from cand), v_ver,
                                                     (c ->> 'observed_min_posts')::integer) o
  ),
  obsm as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join obs o on o.creator_id = cand.author_id
              and ((m.kind = 'topic' and o.node_id = m.key) or (m.kind = 'interest' and o.parent_key = m.key))
  ),
  persp as (
    select distinct lab.post_id from lab where lab.facet = 'perspective' and lab.node_id = any (v_persp)
  ),
  cold as (
    select a.author_id,
           (min(p.created_at) > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'cold_start_days')::integer)
            or count(*) filter (where p.created_at > pg_catalog.now() - interval '30 days') <= (c ->> 'cold_start_max_posts')::integer) as is_cold
    from (select distinct cand.author_id from cand) a
    join social.posts p on p.author_id = a.author_id and p.deleted_at is null
    group by a.author_id
  ),
  scored as (
    select cand.id, cand.author_id, cand.topic, cand.created_at, cand.topic_label,
           coalesce(rel.rel, 0) > 0 as is_rel,
           coalesce(cold.is_cold, false) as is_cold,
           rel.routes,
           b.route, b.label, b.sens,
           subj.post_id is not null as has_subj, obsm.post_id is not null as has_obs, persp.post_id is not null as has_persp,
           v_floor + (1 - v_floor) * pg_catalog.power(2::double precision,
             - (extract(epoch from (pg_catalog.now() - cand.created_at)) / 3600.0) / v_half) as fresh,
           coalesce(rel.rel, 0)::double precision as relevance
    from cand
    left join rel on rel.post_id = cand.id
    left join best b on b.post_id = cand.id
    left join subj on subj.post_id = cand.id
    left join obsm on obsm.post_id = cand.id
    left join persp on persp.post_id = cand.id
    left join cold on cold.author_id = cand.author_id
  ),
  final as (
    select s.*,
           case when s.is_rel
                then (s.relevance
                      + case when s.has_subj then (c ->> 'w_creator_subject')::double precision else 0 end
                      + case when s.has_obs then (c ->> 'w_creator_observed')::double precision else 0 end
                      + case when s.has_persp then (c ->> 'w_perspective')::double precision else 0 end) * s.fresh
                else (c ->> 'w_explore')::double precision * s.fresh end as score
    from scored s
  ),
  pool as (
    select f.* from final f
    order by f.is_rel desc, f.score desc, pg_catalog.md5(f.author_id::text || v_day), f.created_at desc, f.id
    limit (c ->> 'candidate_pool')::integer
  )
  select pg_catalog.array_agg(p.id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.author_id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.topic order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_rel order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_cold order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.score order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.route, 'explore') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.label, p.topic_label) order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.sens, 'standard') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(pg_catalog.array_to_string(
           coalesce(p.routes, '{}'::text[])
           || case when p.has_subj then array['creator_subject'] else '{}'::text[] end
           || case when p.has_obs then array['creator_observed'] else '{}'::text[] end
           || case when p.has_persp then array['perspective'] else '{}'::text[] end
           || case when p.is_cold then array['cold_start'] else '{}'::text[] end
           || case when not p.is_rel then array['explore'] else '{}'::text[] end, ',')
           order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id)
    into a_id, a_auth, a_slug, a_rel, a_cold, a_score, a_route, a_label, a_sens, a_sig
  from pool p;

  n := coalesce(pg_catalog.cardinality(a_id), 0);
  if n = 0 then
    return;
  end if;
  a_used := pg_catalog.array_fill(false, array[n]);

  for v_pos in 1 .. v_limit loop
    v_modes := case
      when v_explore_every > 0 and v_pos % v_explore_every = 0 then array['explore', 'relevant']
      when v_cold_every > 0 and v_pos % v_cold_every = 0 then array['cold_relevant', 'cold_explore', 'relevant', 'explore']
      else array['relevant', 'explore'] end;
    v_best := null;
    -- Pass 1 keeps the topic cap; pass 2 (only when nothing fits) defers it, never emptying a page.
    for v_pass in 1 .. 2 loop
      foreach v_mode in array v_modes loop
        v_best_eff := -1;
        for i in 1 .. n loop
          continue when a_used[i];
          continue when (v_mode in ('relevant', 'cold_relevant') and not a_rel[i])
                     or (v_mode in ('explore', 'cold_explore') and a_rel[i])
                     or (v_mode like 'cold%' and not a_cold[i]);
          v_ccount := coalesce((v_cc ->> a_auth[i]::text)::integer, 0);
          continue when v_ccount >= v_max_creator;
          v_tcount := coalesce((v_tc ->> a_slug[i])::integer, 0);
          continue when v_pass = 1 and v_tcount >= v_topic_cap;
          v_eff := a_score[i] * pg_catalog.power(v_cf, v_ccount) * pg_catalog.power(v_tf, v_tcount);
          -- Strictly greater: on a tie the earlier post (rotation, newest, id) keeps its place.
          if v_eff > v_best_eff then
            v_best := i;
            v_best_eff := v_eff;
          end if;
        end loop;
        exit when v_best is not null;
      end loop;
      exit when v_best is not null;
    end loop;
    exit when v_best is null;
    a_used[v_best] := true;
    v_cc := v_cc || pg_catalog.jsonb_build_object(a_auth[v_best]::text, coalesce((v_cc ->> a_auth[v_best]::text)::integer, 0) + 1);
    v_tc := v_tc || pg_catalog.jsonb_build_object(a_slug[v_best], coalesce((v_tc ->> a_slug[v_best])::integer, 0) + 1);
    o_id := o_id || a_id[v_best];
    o_mode := o_mode || v_mode;
  end loop;

  return query
  select x.pid, x.ord::integer,
         case when a_rel[x.idx] then 1 else 2 end,
         case when x.mode like 'cold%' and a_cold[x.idx] then 'cold_start'
              when a_rel[x.idx] then a_route[x.idx] else 'explore' end,
         a_cold[x.idx], a_label[x.idx], a_sens[x.idx],
         pg_catalog.string_to_array(a_sig[x.idx], ','),
         a_score[x.idx]
  from (
    select u.pid, u.ord, u.mode, pg_catalog.array_position(a_id, u.pid) as idx
    from unnest(o_id, o_mode) with ordinality as u(pid, mode, ord)
  ) x
  order by x.ord;
end;
$$;
comment on function discover.rank(uuid, integer, jsonb) is 'The intentional Discover ranking (FR-01 proposal, 16-DISCOVER-RANKING.md): relevance from the member''s targets, creator subject and opted-in observed creator bonuses, chosen perspectives, freshness, exploration, diversity and fair creator exposure with cold start, under the active (unapproved) parameters. Never likes, views, opens, shares, follower counts, points, ledgers, rewards, earnings or ads. Server use only.';
revoke all on function discover.rank(uuid, integer, jsonb) from public, anon, authenticated, service_role;

create or replace function public.app_discover_for_you(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  c jsonb;
  v_targets jsonb;
begin
  if not ops.feature_on('goal_discover') then
    return pg_catalog.jsonb_build_object('available', false, 'mode', null, 'items', '[]'::jsonb);
  end if;
  c := discover.active_params();
  v_targets := discover.member_targets(v_uid);
  if c is null or not discover.has_signals(v_targets) then
    return pg_catalog.jsonb_build_object(
      'available', true, 'mode', 'fallback', 'config_version', c ->> '_version', 'approved', coalesce((c ->> '_approved')::boolean, false),
      'items', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'id', f.id, 'author_id', f.author_id, 'author_username', f.author_username, 'author_display_name', f.author_display_name,
                 'body', f.body, 'created_at', f.created_at, 'like_count', f.like_count, 'comment_count', f.comment_count,
                 'liked_by_me', f.liked_by_me, 'author_in_my_clique', f.author_in_my_clique, 'is_mine', f.is_mine, 'media', f.media,
                 'topic', f.topic, 'topic_label', f.topic_label, 'reason', f.reason, 'tier', f.tier, 'source', 'fallback',
                 'signals', '[]'::jsonb,
                 'explanation', pg_catalog.jsonb_build_object('kind', 'fallback', 'label', f.topic_label, 'text', f.reason))
               order by f.ordinality)
        from public.app_discover_feed(null, v_limit) with ordinality as f), '[]'::jsonb));
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true, 'mode', 'ranked', 'config_version', c ->> '_version', 'approved', coalesce((c ->> '_approved')::boolean, false),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', s.id, 'author_id', s.author_id, 'author_username', p.username, 'author_display_name', p.display_name,
               'body', s.body, 'created_at', s.created_at,
               -- Display only (as today's Discover shows them); the ranking never reads them.
               'like_count', (select count(*) from social.likes l where l.post_id = s.id),
               'comment_count', (select count(*) from social.comments cm where cm.post_id = s.id and cm.deleted_at is null),
               'liked_by_me', exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
               'author_in_my_clique', false, 'is_mine', false, 'media', social.post_media_json(s.id),
               'topic', s.topic, 'topic_label', tp.label,
               'reason', e.x ->> 'text', 'tier', r.tier, 'source', r.source, 'signals', pg_catalog.to_jsonb(r.signals),
               'explanation', e.x)
             order by r.ord)
      from discover.rank(v_uid, v_limit, v_targets) r
      join social.posts s on s.id = r.post_id
      join social.visible_members p on p.id = s.author_id
      join social.topics tp on tp.slug = s.topic
      cross join lateral (select discover.explain(r.source, r.cold_start, r.label, r.sensitivity,
                                                   coalesce((c ->> 'explain_sensitive_generic')::boolean, true)) as x) e), '[]'::jsonb));
end;
$$;
comment on function public.app_discover_for_you(integer) is 'SP-MVP-EXT-001 FR-01: For you, ranked intentionally (16-DISCOVER-RANKING.md) behind the goal_discover switch (off: available false, no items). With no declarations, today''s Discover (app_discover_feed, unchanged), mode fallback. Each item: the post (as Discover shows it), tier, source, signal codes and its explanation. No scores. Own feed only.';
revoke all on function public.app_discover_for_you(integer) from public, anon;
grant execute on function public.app_discover_for_you(integer) to authenticated;

-- The post deletion trigger exactly as 20270105000000 wrote it.
create or replace function intel.posts_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from intel.classification_jobs where post_id = new.id;
    delete from intel.post_labels where post_id = new.id;
    delete from intel.label_removals where post_id = new.id;
  elsif new.deleted_at is null and old.deleted_at is not null then
    begin
      perform intel.enqueue(new.id, 'restore');
    exception when others then
      raise warning 'content classification: the restored post was not queued (%)', sqlstate;
    end;
  end if;
  return null;
end;
$$;

-- Rewards consolidation part 1: the score, the hide paths and the safety exemption exactly as before.
-- Exactly as 20261230000000 wrote it.
create or replace function sim.connection_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.points), 0)::bigint from sim.points_ledger l
  where l.member_id = p_member and l.reverses is null and l.points > 0
    and (not l.redeemable or l.economy)
    and sim.award_state(l.id) in ('recognized', 'approved', 'settled');
$$;

-- Exactly as 20261230000000 wrote it.
create or replace function sim.qualifying_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select sim.connection_score(p_member) - coalesce((
    select sum(l.points) from sim.points_ledger l
    where l.member_id = p_member and l.reverses is null and l.points > 0
      and (not l.redeemable or l.economy)
      and sim.award_state(l.id) in ('recognized', 'approved', 'settled')
      and sim.award_held(l.id)), 0)::bigint;
$$;

-- Exactly as 20270110000000 wrote it.
create or replace function sim.loyalty_post_hidden()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if old.hidden_at is null and new.hidden_at is not null then
    for r in select a.id from sim.loyalty_awards a where a.canonical_post_id = new.id or a.post_id = new.id loop
      perform sim.loyalty_reverse_award(r.id, 'The post was hidden by moderation.', 'loyalty:hidden', 'moderation');
    end loop;
  elsif old.hidden_at is not null and new.hidden_at is null then
    for r in
      select l.* from sim.loyalty_ledger l join sim.loyalty_awards a on a.id = l.award_id
      where (a.canonical_post_id = new.id or a.post_id = new.id) and l.status = 'reversal' and l.source_key like 'loyalty:hidden:%'
        and sim.loyalty_entry_state(l.reverses) = 'reversal'
        and l.id = (select max(x.id) from sim.loyalty_ledger x where x.reverses = l.reverses)
    loop
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason, actor)
      values (r.member_id, r.award_id, r.component, 'recognized', -r.points, r.config_version, 'loyalty:restored:' || r.id,
              r.creator_id, r.post_id, r.reverses, 'The post was restored.', 'moderation')
      on conflict (source_key) do nothing;
    end loop;
  end if;
  return null;
end;
$$;

-- Exactly as 20261207000000 wrote it.
create or replace function public.app_mod_hide(p_report uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_moderator();
  v_note text := ops.clean_note(p_note);
  r record;
  v_action bigint;
  v_key text;
begin
  select * into r from ops.content_reports where id = p_report for update;
  if r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if r.target_type = 'post' then
    update social.posts set hidden_at = pg_catalog.now(), deleted_at = pg_catalog.now()
    where id = r.target_id and deleted_at is null;
    if not found then
      raise exception 'not_live' using errcode = 'P0001', detail = 'This post is already hidden or deleted.';
    end if;
    -- Points earned on the hidden post are reversed (a restore does not re-award).
    for v_key in select l.source_key from sim.points_ledger l
                 where l.post_id = r.target_id and l.reverses is null and l.action <> 'qualified_referral'
    loop
      perform sim.reverse(v_key, 'hidden:' || v_key);
    end loop;
  elsif r.target_type = 'comment' then
    -- Hiding sets deleted_at, so the rewards trigger reverses the comment's points.
    update social.comments set hidden_at = pg_catalog.now(), deleted_at = pg_catalog.now()
    where id = r.target_id and deleted_at is null;
    if not found then
      raise exception 'not_live' using errcode = 'P0001', detail = 'This comment is already hidden or deleted.';
    end if;
    -- Points restored after an earlier hide are taken back again (20261207000000).
    for v_key in select l.source_key from sim.points_ledger l
                 where l.reverses is null and l.points > 0 and l.source_key like 'restored:%'
                   and l.source_key like '%comment-deleted:' || r.target_id::text
    loop
      perform sim.reverse(v_key, 'hidden:' || v_key);
    end loop;
  else
    if not exists (select 1 from public.profiles where id = r.target_id) then
      raise exception 'not_live' using errcode = 'P0001';
    end if;
    -- A member with no details yet gets an empty, hidden row (setup marked
    -- done, so hiding never sends them back through first-time setup).
    insert into social.profile_details as d (user_id, hidden_at, onboarded_at) values (r.target_id, pg_catalog.now(), pg_catalog.now())
    on conflict (user_id) do update set hidden_at = pg_catalog.now() where d.hidden_at is null;
    if not found then
      raise exception 'not_live' using errcode = 'P0001', detail = 'This profile is already hidden.';
    end if;
  end if;
  update ops.content_reports set status = 'hidden', resolved_at = pg_catalog.now()
  where target_type = r.target_type and target_id = r.target_id and status = 'open';
  insert into ops.moderation_actions (actor_id, actor_label, action, target_type, target_id, report_id, note)
  values (v_uid, 'moderator', 'hide', r.target_type, r.target_id, r.id, v_note)
  returning id into v_action;
  perform ops.notify_member(r.target_owner_id, 'content_hidden', r.target_type, r.target_id, r.reason,
                            coalesce(r.snapshot->>'body', r.snapshot->>'bio', r.snapshot->>'display_name'), v_action, null, null);
end;
$$;

-- Exactly as 20270113000000 wrote it.
create or replace function sim.loyalty_safety_exempt(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_removed_at timestamptz,
                                          p_reason text, p_at timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_removed_at is null then
    return false;
  end if;
  if sim.loyalty_creator_side_safety(p_cfg, p_member, p_creator, p_removed_at, p_reason, p_at) then
    return true;
  end if;
  if not sim.loyalty_member_safety_act(p_cfg, p_member, p_creator, p_removed_at, p_reason, p_at) then
    return false;
  end if;
  -- Added back: the relationship resumed, so the removal was not a safety removal after all (it cools from its own time).
  if exists (select 1 from social.clique_members m
             where m.fan_id = p_member and m.creator_id = p_creator and m.added_at > p_removed_at and m.added_at <= p_at) then
    return false;
  end if;
  -- At most safety_exempt_max member-initiated safety removals in the window cost no slot.
  if (select count(*) from social.clique_members m
      where m.fan_id = p_member and m.removed_at <= p_at
        and m.removed_at >= p_removed_at - pg_catalog.make_interval(days => p_cfg.safety_exempt_window_days)
        and (m.removed_at < p_removed_at or (m.removed_at = p_removed_at and m.creator_id < p_creator))
        and not sim.loyalty_creator_side_safety(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)
        and sim.loyalty_member_safety_act(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)) >= p_cfg.safety_exempt_max then
    return false;
  end if;
  return true;
end;
$$;

comment on function sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz) is 'Whether a Clique removal costs no earning slot: the creator blocked the member or was suspended; or the member blocked or reported the creator at the removal (safety_report_window_hours), did not add them back, and has not used more than safety_exempt_max such removals in safety_exempt_window_days. Safety actions are never blocked; this only decides the cooldown.';
drop function sim.loyalty_confirmed_points(uuid);
drop function sim.loyalty_block_backed(uuid, uuid, timestamp with time zone, text);

-- The new objects.
drop function public.app_set_post_labels(uuid, text, text[], text);
drop function public.app_post_label_options();
drop function public.app_post_creator_labels(uuid);
drop function discover.creator_subjects(uuid[], bigint);
drop function intel.creator_labels_json(uuid);
drop function taxonomy.selectable_subject(bigint, text);
drop table intel.creator_label_events;

-- The facet check and its comment as 20270109000000 left them.
alter table intel.post_labels drop constraint post_labels_facet_check;
alter table intel.post_labels add constraint post_labels_facet_check
  check (facet in ('topic', 'purpose', 'problem', 'outcome', 'capability', 'perspective'));
comment on column intel.post_labels.facet is 'topic, purpose, problem, outcome, capability or perspective. An outcome or capability label is a DIRECT statement about the content (the classifier, or an accepted creator proposal); taxonomy-derived candidates are never stored here (intel.derived_candidates).';

-- D4: reading-v0 back in force, the two approved copies removed (only they were added: checked above).
update sim.reading_settings set rule_version = 'reading-v0', updated_at = pg_catalog.now(), updated_by = 'migration' where id;
alter table sim.reading_rules disable trigger reading_rules_append_only;
delete from sim.reading_rules where version = 'reading-v1';
alter table sim.reading_rules enable trigger reading_rules_append_only;
alter table sim.loyalty_configs disable trigger loyalty_configs_append_only;
delete from sim.loyalty_configs where version = 'loyalty-eb2-a';
alter table sim.loyalty_configs enable trigger loyalty_configs_append_only;

delete from supabase_migrations.schema_migrations where version = '20270117000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: Discover, its label reader and the post deletion trigger are restored as they were; the creator post label functions and record are removed; reading-v0 is in force again and reading-v1 and loyalty-eb2-a are removed, with the migration record. Every post, other label, member, switch and loyalty record was kept.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
