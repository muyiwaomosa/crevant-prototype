-- Staging only: undoes 20270112000000 (SP-MVP-EXT-001 round 3, stream T:
-- taxonomy review, the focus consent trigger, Discover settings on the
-- deletion register and in the member's access copy). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-taxonomy-review-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-taxonomy-review.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING TAXONOMY REVIEW' -f ...
--
-- Drops the five member and founder functions, Discover's consent reader
-- (discover.focus_consents, integration 3), the two review tables, the
-- standard check, the focus consent trigger, the Discover settings register
-- trigger and its recovery function; removes the taxonomy_delegated_review
-- switch and only that name from the switch list, and only discover_settings
-- from the register kinds; restores public.app_features exactly as
-- 20270110000000 wrote it and discover.member_targets exactly as
-- 20270111000000 wrote it (integration 3 replaced both in 20270112000000);
-- removes the migration record. The taxonomy, every
-- mapping and its review status, the focus and creator profile stores, P18
-- and the Discover ranking are untouched.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed, a
-- delegate or a delegated decision is recorded, the register holds a
-- discover_settings row, or another function uses an object of 20270112000000.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own text[] := array[
    'public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text)',
    'public.app_founder_taxonomy_set_delegate(uuid, boolean, text)', 'public.app_founder_taxonomy_delegates()',
    'public.app_founder_taxonomy_review_records(bigint)', 'public.app_my_personalisation_copy()',
    'taxonomy.mapping_is_standard(bigint, text, text, text)', 'focus.require_high_consent()',
    'discover.register_behavioural_off()', 'ops.reapply_discover_settings_withdrawals(jsonb, timestamptz)',
    'discover.focus_consents(uuid)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING TAXONOMY REVIEW' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING TAXONOMY REVIEW';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270112000000')
     or not exists (select 1 from ops.feature_switches where feature = 'taxonomy_delegated_review')
     or to_regclass('taxonomy.review_delegates') is null or to_regclass('taxonomy.mapping_review_records') is null
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     or not exists (select 1 from pg_trigger where tgname = 'member_selections_high_consent' and tgrelid = 'focus.member_selections'::regclass)
     or not exists (select 1 from pg_trigger where tgname = 'member_settings_behavioural_register' and tgrelid = 'discover.member_settings'::regclass) then
    raise exception 'refused: expected objects are missing (20270112000000 taxonomy review), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270112000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'taxonomy_delegated_review'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'taxonomy_delegated_review') then
    raise exception 'refused, nothing changed: the taxonomy_delegated_review switch was changed (its history is kept)';
  end if;
  if exists (select 1 from taxonomy.review_delegates) or exists (select 1 from taxonomy.mapping_review_records) then
    raise exception 'refused, nothing changed: a review delegate or a delegated decision is recorded (they are kept)';
  end if;
  if exists (select 1 from ops.deletion_register where kind = 'discover_settings') then
    raise exception 'refused, nothing changed: the deletion register holds a discover_settings row (it is kept)';
  end if;
  -- app_features and discover.member_targets are replaced below by their earlier definitions.
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.oid not in ('public.app_features()'::regprocedure, 'discover.member_targets(uuid)'::regprocedure)
               and p.prosrc ~ '(review_delegates|mapping_review_records|mapping_is_standard|app_taxonomy_delegate_review_mapping|app_founder_taxonomy_set_delegate|app_founder_taxonomy_delegates|app_founder_taxonomy_review_records|app_my_personalisation_copy|require_high_consent|register_behavioural_off|reapply_discover_settings_withdrawals|focus_consents|''taxonomy_delegated_review''|''discover_settings'')') then
    raise exception 'refused, nothing changed: another function uses an object of 20270112000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table ops.deletion_register in share row exclusive mode;

drop function public.app_my_personalisation_copy();
drop function public.app_founder_taxonomy_review_records(bigint);
drop function public.app_founder_taxonomy_delegates();
drop function public.app_founder_taxonomy_set_delegate(uuid, boolean, text);
drop function public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text);
drop function taxonomy.mapping_is_standard(bigint, text, text, text);
drop table taxonomy.mapping_review_records;
drop table taxonomy.review_delegates;
drop trigger member_selections_high_consent on focus.member_selections;
drop function focus.require_high_consent();
drop trigger member_settings_behavioural_register on discover.member_settings;
drop function discover.register_behavioural_off();
drop function ops.reapply_discover_settings_withdrawals(jsonb, timestamptz);

-- Removes one name from a check list (col in ('a', 'b', ...)), keeping the rest in order.
create function pg_temp.narrow(p_table regclass, p_constraint text, p_column text, p_name text) returns void language plpgsql as $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c where c.conrelid = p_table and c.conname = p_constraint),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not (p_name = any (v_list)) then
    raise exception 'the list of % could not be read', p_constraint;
  end if;
  v_list := pg_catalog.array_remove(v_list, p_name);
  execute pg_catalog.format('alter table %s drop constraint %I', p_table, p_constraint);
  execute pg_catalog.format('alter table %s add constraint %I check (%I in (%s))', p_table, p_constraint, p_column,
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end;
$$;
-- The two functions 20270112000000 replaced, exactly as 20270110000000 and 20270111000000 wrote them.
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
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;
create or replace function discover.member_targets(p_member uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  c jsonb := discover.active_params();
  v_ver bigint := taxonomy.active_version();
  v_prio numeric := (c ->> 'priority_multiplier')::numeric;
begin
  return coalesce((
    with
    declared as (
      select discover.interest_key(mt.topic, v_ver) as key, mt.topic as slug, t.label
      from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
      where mt.user_id = p_member
    ),
    sel as (
      select s.node_id, s.kind, s.dimension_id, s.is_priority,
             case when s.is_priority then v_prio else 1 end as m
      from discover.focus_selections(p_member) s
      where v_ver is not null
        and exists (select 1 from taxonomy.nodes d where d.version_id = v_ver and d.id = s.dimension_id and d.kind = 'dimension' and d.status = 'active')
    ),
    -- The focus areas (goals) each selection stands for.
    goals as (
      select sel.node_id as sel_id, sel.dimension_id as dim, sel.m, g.id as goal_id
      from sel
      join taxonomy.nodes g on g.version_id = v_ver and g.kind = 'focus_area' and g.status = 'active'
      left join taxonomy.nodes dom on dom.version_id = v_ver and dom.id = g.parent_id
      where g.id = sel.node_id or g.parent_id = sel.node_id or dom.parent_id = sel.node_id
    ),
    -- Integration 2: only mappings in use (20270108000000: proposed_active or human reviewed active); a mapping
    -- pending human review is stored but never served, here as in taxonomy.usable_mappings().
    explores as (
      select distinct sel.dimension_id as dim, max(sel.m) over (partition by sel.dimension_id) as m, mp.to_id as topic
      from sel join taxonomy.mappings mp on mp.version_id = v_ver and mp.from_id = sel.dimension_id and mp.relation = 'explores'
        and mp.review_status in ('proposed_active', 'active')
    ),
    ctx_interest as (
      select distinct e.dim, e.m, par.id as interest_id, par.id as key, coalesce(par.member_label, par.label) as label, par.sensitivity
      from explores e
      join taxonomy.nodes t on t.version_id = v_ver and t.id = e.topic and t.kind = 'topic'
      join taxonomy.nodes par on par.version_id = v_ver and par.id = t.parent_id and par.kind = 'interest' and par.status = 'active'
    ),
    ctx_topic as (
      select distinct ci.dim, t.id as topic
      from ctx_interest ci join taxonomy.nodes t on t.version_id = v_ver and t.parent_id = ci.interest_id and t.kind = 'topic' and t.status = 'active'
    ),
    cap_topic as (
      select g.dim, max(g.m) as m, m3.to_id as topic
      from goals g
      join taxonomy.mappings m1 on m1.version_id = v_ver and m1.from_id = g.goal_id and m1.relation = 'leads_to' and m1.review_status in ('proposed_active', 'active')
      join taxonomy.mappings m2 on m2.version_id = v_ver and m2.from_id = m1.to_id and m2.relation = 'needs' and m2.review_status in ('proposed_active', 'active')
      join taxonomy.mappings m3 on m3.version_id = v_ver and m3.from_id = m2.to_id and m3.relation = 'maps_to' and m3.review_status in ('proposed_active', 'active')
      join taxonomy.nodes t on t.version_id = v_ver and t.id = m3.to_id and t.kind = 'topic' and t.status = 'active'
      group by g.dim, m3.to_id
    ),
    learned as (
      select discover.interest_key(x.slug, v_ver) as key, t.label
      from unnest(discover.learned_interests(p_member, c)) x(slug) join social.topics t on t.slug = x.slug
    ),
    targets as (
      select d.key, 'interest' as kind, 'declared_interest' as route, (c ->> 'w_declared_interest')::numeric as w, null::text as dim,
             coalesce(n.sensitivity, 'standard') as sens, coalesce(n.member_label, d.label) as label
      from declared d left join taxonomy.nodes n on n.version_id = v_ver and n.id = d.key
      union all
      select ct.topic, 'topic', 'aspiration', (c ->> 'w_aspiration')::numeric * ct.m, ct.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from cap_topic ct join taxonomy.nodes n on n.version_id = v_ver and n.id = ct.topic
      where exists (select 1 from ctx_topic x where x.dim = ct.dim and x.topic = ct.topic)
      union all
      select ct.topic, 'topic', 'capability', (c ->> 'w_capability_anchored')::numeric * ct.m, ct.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from cap_topic ct join taxonomy.nodes n on n.version_id = v_ver and n.id = ct.topic
      where not exists (select 1 from ctx_topic x where x.dim = ct.dim and x.topic = ct.topic)
      union all
      select e.topic, 'topic', 'dimension', (c ->> 'w_dimension')::numeric * e.m, e.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from explores e join taxonomy.nodes n on n.version_id = v_ver and n.id = e.topic and n.status = 'active'
      union all
      select ci.key, 'interest', 'dimension_interest', (c ->> 'w_dimension_interest')::numeric * ci.m, ci.dim, ci.sensitivity, ci.label
      from ctx_interest ci
      union all
      select l.key, 'interest', 'behavioural', (c ->> 'w_behavioural')::numeric, null, 'standard', l.label
      from learned l
      union all
      select x.topic, 'topic', 'context', 0, x.dim, null, null from ctx_topic x
      union all
      select ci.key, 'interest', 'context', 0, ci.dim, null, null from ctx_interest ci
    )
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', t.key, 'kind', t.kind, 'route', t.route, 'w', t.w, 'dim', t.dim,
                                                              'sens', t.sens, 'label', t.label)
                                order by t.route, t.key, t.dim)
    from targets t), '[]'::jsonb);
end;
$$;
comment on function discover.member_targets(uuid) is 'The member''s Discover targets (declared interests, aspirations through outcomes, capabilities and topics with the context rule, the dimension''s topics and interests, behavioural interests when turned on, and the context anchors), weighted by the active parameters; priorities multiply, never exclude. Computed on read; nothing stored. Server use only.';
revoke all on function discover.member_targets(uuid) from public, anon, authenticated, service_role;
-- End of the restored functions.
drop function discover.focus_consents(uuid);

delete from ops.feature_switches where feature = 'taxonomy_delegated_review';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'taxonomy_delegated_review');
select pg_temp.narrow('ops.deletion_register', 'deletion_register_kind_check', 'kind', 'discover_settings');

delete from supabase_migrations.schema_migrations where version = '20270112000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the taxonomy review foundations, the focus consent trigger and the Discover settings register are removed; the taxonomy and every mapping, member, store and other switch were kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
