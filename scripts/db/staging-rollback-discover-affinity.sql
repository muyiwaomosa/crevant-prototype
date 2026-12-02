-- Staging only: undoes 20261231900000 (SP-UX-002 migration M6, Discover
-- affinity rules and member controls, built inactive behind the
-- discover_affinity switch). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-discover-affinity-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discover-affinity.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING DISCOVER AFFINITY' -f ...
--
-- Restores public.app_discover_feed exactly as 20261231500000 wrote it (with
-- its comment and privileges), drops the three member functions and the two
-- helpers, drops the two social.profile_details columns, restores the content
-- action names, removes the discover_affinity switch and only that name from
-- the switch list (whatever else the list holds), and removes the migration
-- record. Every member, post, save, comment, repost and other switch is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the discover_affinity switch is on or was ever
-- changed (its history is kept), a member's Discover choice or settings change
-- is recorded (personalisation off, a reset, or a 'discover_setting' action:
-- the action log is append-only), or another function uses an object of
-- 20261231900000.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING DISCOVER AFFINITY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING DISCOVER AFFINITY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231900000')
     or to_regclass('ops.feature_switches') is null
     or not exists (select 1 from ops.feature_switches where feature = 'discover_affinity')
     or to_regprocedure('public.app_discover_settings()') is null
     or to_regprocedure('public.app_set_discover_personalised(boolean)') is null
     or to_regprocedure('public.app_reset_discover_learning()') is null
     or to_regprocedure('social.discover_inferable_topics()') is null
     or to_regprocedure('social.discover_learned_topics(uuid)') is null
     or to_regprocedure('social.discover_repost_lift(uuid[])') is null
     or position('ops.feature_on(''discover_affinity'')' in (select prosrc from pg_proc where oid = to_regprocedure('public.app_discover_feed(text, integer)'))) = 0
     or (select count(*) from pg_attribute where attrelid = 'social.profile_details'::regclass and not attisdropped
         and attname in ('discover_personalised', 'discover_learning_reset_at')) <> 2 then
    raise exception 'refused: expected objects are missing (20261231900000 Discover affinity), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231900000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'discover_affinity'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'discover_affinity') then
    raise exception 'refused, nothing changed: the discover_affinity switch was changed (its history is kept)';
  end if;
  if exists (select 1 from social.profile_details where not discover_personalised or discover_learning_reset_at is not null)
     or exists (select 1 from social.content_actions where action = 'discover_setting') then
    raise exception 'refused, nothing changed: members'' Discover choices or settings changes are recorded (they are kept)';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(array[
                 'public.app_discover_feed(text, integer)', 'public.app_discover_settings()', 'public.app_set_discover_personalised(boolean)',
                 'public.app_reset_discover_learning()', 'social.discover_inferable_topics()', 'social.discover_learned_topics(uuid)']) x)
               and (p.prosrc ~ 'social\.discover_(inferable|learned)_topics\M' or p.prosrc ~ '\mdiscover_(personalised|learning_reset_at)\M'
                    or p.prosrc ~ 'public\.app_(discover_settings|set_discover_personalised|reset_discover_learning)\M'
                    or p.prosrc ~ '''discover_(affinity|setting)''')) then
    raise exception 'refused, nothing changed: another function uses an object of 20261231900000';
  end if;
end $$;

lock table ops.feature_switches, social.profile_details, social.content_actions in share row exclusive mode;

-- For you exactly as 20261231500000 wrote it.
create or replace function public.app_discover_feed(p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text, tier integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_has_interests boolean;
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
begin
  if p_topic is not null and not exists (select 1 from social.topics t where t.slug = p_topic and t.active) then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  return query
  -- The eligibility of app_discover_content (20261204000000): live posts with a
  -- topic, under 30 days old, from visible members (no block either way, not
  -- suspended) the member doesn't follow or mute, never their own.
  with candidates as (
    select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
           case when p_topic is not null or not v_has_interests
                  or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = s.topic)
                then 1 else 2 end as t
    from social.posts s
    where s.deleted_at is null
      and s.topic is not null
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and (p_topic is null or s.topic = p_topic)
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  ranked as (
    select c.post_id, c.creator_id, c.t,
           pg_catalog.row_number() over (partition by c.creator_id, c.t order by c.posted_at desc, c.post_id desc) as nth_in_tier
    from candidates c
  ),
  tier_one as (
    select r.post_id, r.creator_id, r.t, r.nth_in_tier as nth from ranked r where r.t = 1 and r.nth_in_tier <= 2
  ),
  -- Tier 2 only while tier 1 has fewer than 6 posts. At most two per creator
  -- across both tiers: a creator's tier 2 posts come after their tier 1 posts.
  tier_two as (
    select r.post_id, r.creator_id, r.t,
           r.nth_in_tier + (select count(*) from tier_one o where o.creator_id = r.creator_id) as nth
    from ranked r
    where r.t = 2 and (select count(*) from tier_one) < 6
  ),
  chosen as (
    select o.post_id, o.creator_id, o.t, o.nth from tier_one o
    union all
    select w.post_id, w.creator_id, w.t, w.nth from tier_two w where w.nth <= 2
  ),
  -- M's order inside each band (tier, round): the daily rotation, then recency.
  placed as (
    select e.post_id, e.t, e.nth,
           pg_catalog.row_number() over (partition by e.t, e.nth
                                         order by pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id) as band_pos,
           s.created_at > pg_catalog.now() - interval '7 days' as recent
    from chosen e
    join social.posts s on s.id = e.post_id
    join social.visible_members p on p.id = s.author_id
    join social.topics tp on tp.slug = s.topic
  ),
  -- The bounded repost nudge: at most 2 places, inside the band only.
  nudged as (
    select x.post_id, x.t, x.nth, x.band_pos,
           case when x.recent then coalesce(l.places, 0) else 0 end as lift
    from placed x
    left join social.discover_repost_lift((select pg_catalog.array_agg(y.post_id) from placed y)) l on l.post_id = x.post_id
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, tp.label,
         case
           when e.t = 2 then 'New on Splitpost, outside your interests: ' || tp.label
           when p_topic is not null then 'In ' || tp.label || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || tp.label
           else 'New in ' || tp.label || '. Choose interests to tailor this'
         end,
         e.t
  from nudged e
  join social.posts s on s.id = e.post_id
  join social.visible_members p on p.id = s.author_id
  join social.topics tp on tp.slug = s.topic
  -- Tier first, then the round (every creator's newest post before anyone's
  -- second); within that band, M's position less the repost lift (a tie goes
  -- to the lifted post, then to M's position). Never likes, views, followers,
  -- a score, points or rewards.
  order by e.t, e.nth, e.band_pos - e.lift, e.lift desc, e.band_pos
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_feed(text, integer) is 'Progressive For you (UX-11, 20261231400000; UX-26, 20261231500000): tier 1 in the member''s interests (or the chosen topic), then, while tier 1 has fewer than 6 posts and no topic is chosen, tier 2 outside their interests, labelled. Eligibility, exclusions and the daily fair rotation of app_discover_content; at most two per creator. Within its tier and round, a post under 7 days old moves at most 2 places for recent legitimate reposts (social.discover_repost_lift); no popularity signal.';
revoke all on function public.app_discover_feed(text, integer) from public, anon;
grant execute on function public.app_discover_feed(text, integer) to authenticated;

-- The member controls and the helpers.
drop function public.app_reset_discover_learning();
drop function public.app_set_discover_personalised(boolean);
drop function public.app_discover_settings();
drop function social.discover_learned_topics(uuid);
drop function social.discover_inferable_topics();

-- The two columns (every value is the default: refused above otherwise).
alter table social.profile_details drop column discover_learning_reset_at, drop column discover_personalised;

-- The content action names as 20261202000000 wrote them.
alter table social.content_actions drop constraint content_actions_action_check;
alter table social.content_actions add constraint content_actions_action_check
  check (action in ('save', 'unsave', 'repost', 'unrepost', 'edit'));

-- The switch, and only its name from the switch list.
delete from ops.feature_switches where feature = 'discover_affinity';
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  v_list := pg_catalog.array_remove(v_list, 'discover_affinity');
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20261231900000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: Discover affinity is removed and app_discover_feed is 20261231500000''s again; every member, post and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
