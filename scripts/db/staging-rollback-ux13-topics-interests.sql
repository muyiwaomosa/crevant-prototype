-- Staging only: undoes 20270126300000 (SP-UX-002 v1.3 — Engagement & Experience
-- Update, S4 topics, My Interests and Discover). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-ux13-topics-interests-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux13-topics-interests.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 TOPICS INTERESTS' -f scripts/db/staging-rollback-ux13-topics-interests.sql
--
-- Removes public.app_my_interests, public.app_set_my_interests,
-- public.app_topic_catalog, public.app_topic_posts, public.app_popular_posts,
-- public.app_search_all, public.app_discover_creators, social.is_new_creator,
-- ops.topic_page_record (the topic_page_viewed events it wrote are kept),
-- social.member_interest_settings, the My Interests
-- switch-on copy (its trigger and ops.my_interests_on_switch), the creator label
-- index by node and the interests_setting limit name; restores
-- public.app_set_post_labels (with its comment and grants) and the 2-topic limit
-- of intel.creator_label_events exactly as before 20270126300000; removes the
-- migration record. Every member, post, label, legacy and member interest and
-- switch is kept (the three switches belong to 20270126000000).
--
-- Refuses, changing nothing, if the record or an object is missing, a later
-- migration is recorded, another function uses an object of the migration, or
-- the migration has acted: ux13_three_topics, ux13_my_interests or
-- ux13_discover is on or was ever changed, a post carries a third topic, a
-- member saved an interest or a preference of their own, or an interests change
-- is in the limit log (those records are kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array['public.app_my_interests()', 'public.app_set_my_interests(text[], boolean, boolean)',
    'public.app_topic_catalog()', 'public.app_topic_posts(text, timestamptz, uuid, integer, text)',
    'public.app_popular_posts(text, integer)', 'public.app_search_all(text)', 'ops.my_interests_on_switch()',
    'public.app_discover_creators(text, integer)', 'social.is_new_creator(uuid)',
    'ops.topic_page_record(uuid, text, text, boolean, text)'];
  sw constant text[] := array['ux13_three_topics', 'ux13_my_interests', 'ux13_discover'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX13 TOPICS INTERESTS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX13 TOPICS INTERESTS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126300000')
     or to_regclass('social.member_interest_settings') is null or to_regclass('intel.post_labels_creator_node') is null
     or not exists (select 1 from pg_trigger where tgrelid = 'ops.feature_switches'::regclass and tgname = 'feature_switches_my_interests_copy')
     or (select count(*) from ops.feature_switches where feature = any (sw)) <> 3
     or position('ux13_three_topics' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.app_set_post_labels(uuid, text, text[], text)')), '')) = 0
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null) then
    raise exception 'refused: expected objects are missing (20270126300000 ux13 topics and interests), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126300000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = any (sw) and enabled)
     or exists (select 1 from ops.feature_switch_events where feature = any (sw)) then
    raise exception 'refused, nothing changed: ux13_three_topics, ux13_my_interests or ux13_discover was changed (its history is kept)';
  end if;
  if exists (select 1 from intel.creator_label_events where pg_catalog.cardinality(topics) > 2)
     or exists (select 1 from intel.post_labels where source = 'creator' and facet = 'topic' group by post_id, content_hash having count(*) > 2)
     or exists (select 1 from social.member_interest_settings)
     or exists (select 1 from social.member_interest_nodes where source <> 'legacy_copy')
     or exists (select 1 from social.content_actions where action = 'interests_setting') then
    raise exception 'refused, nothing changed: a post carries a third topic, or a member saved their own interests or preference, and those records are kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '(app_my_interests|app_set_my_interests|app_topic_catalog|app_topic_posts|app_popular_posts|app_search_all|app_discover_creators|is_new_creator|topic_page_record|member_interest_settings|interests_setting|my_interests_on_switch|post_labels_creator_node)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270126300000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table intel.creator_label_events in share row exclusive mode;
lock table social.content_actions in share row exclusive mode;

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

drop trigger feature_switches_my_interests_copy on ops.feature_switches;
drop function ops.my_interests_on_switch();
drop function public.app_my_interests();
drop function public.app_set_my_interests(text[], boolean, boolean);
drop function public.app_topic_catalog();
drop function public.app_topic_posts(text, timestamptz, uuid, integer, text);
drop function ops.topic_page_record(uuid, text, text, boolean, text);
drop function public.app_popular_posts(text, integer);
drop function public.app_search_all(text);
drop function public.app_discover_creators(text, integer);
drop function social.is_new_creator(uuid);
drop table social.member_interest_settings;
drop index intel.post_labels_creator_node;
select pg_temp.narrow('social.content_actions', 'content_actions_action_check', 'action', 'interests_setting');
alter table intel.creator_label_events drop constraint creator_label_events_topics_check;
alter table intel.creator_label_events add constraint creator_label_events_topics_check
  check (pg_catalog.cardinality(topics) <= 2 and pg_catalog.array_position(topics, null) is null);

-- The label function exactly as before 20270126300000, with its comment (grants are unchanged by create or replace).
CREATE OR REPLACE FUNCTION public.app_set_post_labels(p_post uuid, p_subject text, p_topics text[], p_purpose text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := social.current_member();
  v_version bigint;
  v_release text;
  v_post social.posts%rowtype;
  v_subject text := nullif(pg_catalog.btrim(coalesce(p_subject, '')), '');
  v_purpose text := nullif(pg_catalog.btrim(coalesce(p_purpose, '')), '');
  v_topics text[];
  v_slug text;
  v_hash text;
  v_new jsonb;
  t text;
  i integer := 0;
begin
  if not ops.feature_on('creator_profiles') then
    raise exception 'post_labels_unavailable' using errcode = 'P0001';
  end if;
  v_version := taxonomy.active_version();
  if v_version is null then
    raise exception 'post_labels_unavailable' using errcode = 'P0001';
  end if;
  select x.release into v_release from taxonomy.versions x where x.id = v_version;
  -- The author in good standing, never the official account (its posts are the founder's announcements).
  if ops.member_standing(v_uid) is not null or social.is_official(v_uid) then
    raise exception 'post_labels_not_allowed' using errcode = 'P0001';
  end if;
  select * into v_post from social.posts s
  where s.id = p_post and s.author_id = v_uid and s.deleted_at is null and s.hidden_at is null
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  -- In the order chosen (the first is the primary topic), each once.
  v_topics := array(select d.t from (select distinct on (pg_catalog.btrim(u.x)) pg_catalog.btrim(u.x) as t, u.o
                                     from unnest(coalesce(p_topics, '{}'::text[])) with ordinality as u (x, o)
                                     where pg_catalog.btrim(coalesce(u.x, '')) <> '' order by pg_catalog.btrim(u.x), u.o) d
                    order by d.o);
  if pg_catalog.cardinality(v_topics) > 2 then
    raise exception 'too_many_post_topics' using errcode = 'P0001';
  end if;
  -- Topics: active, never commercial, beneath one selectable subject (the one given, or the first topic's).
  foreach t in array v_topics loop
    if not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = t and n.kind = 'topic' and n.status = 'active'
                   and taxonomy.selectable_subject(v_version, n.parent_id) and coalesce(n.attributes ->> 'commercial', 'false') = 'false') then
      raise exception 'invalid_label' using errcode = 'P0001';
    end if;
    if v_subject is null then
      v_subject := (select n.parent_id from taxonomy.nodes n where n.version_id = v_version and n.id = t);
    end if;
    if (select n.parent_id from taxonomy.nodes n where n.version_id = v_version and n.id = t) is distinct from v_subject then
      raise exception 'topic_not_in_subject' using errcode = 'P0001';
    end if;
  end loop;
  if v_subject is not null and not taxonomy.selectable_subject(v_version, v_subject) then
    raise exception 'invalid_label' using errcode = 'P0001';
  end if;
  if v_purpose is not null and not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = v_purpose
                                           and n.kind = 'purpose' and n.status = 'active') then
    raise exception 'invalid_label' using errcode = 'P0001';
  end if;
  -- The founder's correction stands: a creator label the founder rejected or removed is never added again.
  if exists (select 1 from intel.post_labels x
             where x.post_id = p_post and x.source = 'creator' and x.review_state in ('rejected', 'removed')
               and ((x.facet = 'interest' and x.node_id = v_subject) or (x.facet = 'topic' and x.node_id = any (v_topics))
                    or (x.facet = 'purpose' and x.node_id = v_purpose))) then
    raise exception 'label_rejected' using errcode = 'P0001';
  end if;
  -- One subject per post: a subject must agree with the post's legacy topic, if it has one. posts.topic is never
  -- written here (only app_set_post_topic and an edit, which keeps its history, set it).
  if v_subject is not null then
    v_slug := (select n.legacy_slug from taxonomy.nodes n where n.version_id = v_version and n.id = v_subject);
    if v_post.topic is not null and v_post.topic is distinct from v_slug then
      raise exception 'subject_mismatch' using errcode = 'P0001', detail = 'Change the post''s topic by editing it first.';
    end if;
  end if;

  v_new := pg_catalog.jsonb_build_object('subject', v_subject, 'topics', pg_catalog.to_jsonb(v_topics), 'purpose', v_purpose);
  if v_new = intel.creator_labels_json(p_post) then
    return v_new;  -- nothing changed: nothing is recorded
  end if;

  -- One author at a time; at most 30 changes an hour, and 10 a day on one post.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('intel.creator_labels:' || v_uid::text, 0));
  if (select count(*) from intel.creator_label_events e where e.author_id = v_uid and e.occurred_at > pg_catalog.now() - interval '1 hour') >= 30
     or (select count(*) from intel.creator_label_events e where e.post_id = p_post and e.occurred_at > pg_catalog.now() - interval '1 day') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  -- Only the labels the author set directly are replaced; a founder-confirmed label stays as it is.
  delete from intel.post_labels x where x.post_id = p_post and x.source = 'creator' and x.review_state = 'accepted';
  v_hash := intel.content_hash(intel.classifier_input(p_post));
  if v_subject is not null then
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (p_post, v_hash, 'interest', v_subject, 'primary', 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
  end if;
  foreach t in array v_topics loop
    i := i + 1;
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (p_post, v_hash, 'topic', t, case when i = 1 then 'primary' else 'secondary' end, 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
  end loop;
  if v_purpose is not null then
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (p_post, v_hash, 'purpose', v_purpose, 'primary', 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
  end if;
  insert into intel.creator_label_events (post_id, author_id, subject, topics, purpose, taxonomy_version)
  values (p_post, v_uid, v_subject, v_topics, v_purpose, v_release);
  return intel.creator_labels_json(p_post);
end;
$function$
;
comment on function public.app_set_post_labels(uuid, text, text[], text) is 'SP-MVP-EXT-001 Wave 2 (20270117000000): the author describes their own live, visible post with the active taxonomy: a subject (any of the 22), up to 2 specific topics beneath it and 1 purpose, all optional (none clears them). Accepted directly as creator labels (no founder review, no AI); a label the founder rejected is never added back; a subject must agree with the post''s legacy topic, which this never writes (app_set_post_topic and edits do). Good standing only, never the official account; rate limited; every change recorded (ids only). Refused while creator_profiles is off or no taxonomy is active. Never read by loyalty, points, rewards or ads.';

delete from supabase_migrations.schema_migrations where version = '20270126300000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-UX-002 v1.3 topics and interests (My Interests, topic catalog, topic pages, Popular Posts, search, three topics) are removed; app_set_post_labels and the 2-topic record are as before; every member, post, label, interest and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
