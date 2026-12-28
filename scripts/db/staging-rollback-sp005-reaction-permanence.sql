-- Staging only: undoes 20270129580000 (SP-PRODUCT-005C reaction permanence). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-sp005-reaction-permanence-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-reaction-permanence.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 REACTION PERMANENCE' -f ...
--
-- The everyday way back is the switch: reaction_permanence off, and every member function answers as before. This
-- removes the migration: puts back social.reactions_persistent and public.app_post_reactions exactly as
-- 20270127100000 wrote them, public.app_post_videos and public.app_post_photos exactly as 20261213000000 wrote them,
-- public.svc_media_drain_claim exactly as 20270128400000 wrote it and sim.loyalty_live_attribution exactly as
-- 20270129300000 wrote it (with their comments; grants are kept), puts back the original creator's foreign key (on
-- delete cascade, not null), drops the four tables, the triggers and the functions, and removes the migration record.
-- Every member, post, reaction, comment, like, media file record, queued deletion, ledger row, award and switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, reaction_permanence
-- is on, any opt-in, acceptance, permanent reaction or retained original exists, a reaction has no original creator,
-- or another function uses an object of the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 REACTION PERMANENCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 REACTION PERMANENCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270129580000')
     or to_regclass('social.retained_originals') is null or to_regclass('social.reaction_permanence') is null
     or to_regclass('social.reaction_persistence_settings') is null or to_regclass('social.reaction_permanence_acceptances') is null
     or to_regprocedure('social.reaction_original_state(uuid)') is null or to_regprocedure('public.app_reaction_persistence()') is null
     or to_regprocedure('public.app_set_reaction_persistence(boolean)') is null
     or to_regprocedure('public.app_accept_reaction_permanence(uuid, uuid)') is null
     or position('reaction_original_state' in pg_get_functiondef('public.app_post_reactions(uuid[])'::regprocedure)) = 0
     or position('reaction_original_state' in pg_get_functiondef('sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer)'::regprocedure)) = 0
     or position('retained_originals' in pg_get_functiondef('public.svc_media_drain_claim(integer)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270129580000 SP-PRODUCT-005C reaction permanence), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270129580000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('reaction_permanence') then
    raise exception 'refused, nothing changed: reaction_permanence is on (turn it off first)';
  end if;
  if exists (select 1 from social.reaction_persistence_settings) or exists (select 1 from social.reaction_permanence_acceptances)
     or exists (select 1 from social.reaction_permanence) or exists (select 1 from social.retained_originals)
     or exists (select 1 from social.reactions where original_creator_id is null) then
    raise exception 'refused, nothing changed: a creator opted in, or an acceptance, permanent reaction, retained original or reaction without its original creator exists';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_post_reactions(uuid[])'::regprocedure, 'public.app_post_videos(uuid[])'::regprocedure,
                        'public.app_post_photos(uuid[])'::regprocedure, 'public.svc_media_drain_claim(integer)'::regprocedure,
                        'sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer)'::regprocedure,
                        'social.reactions_persistent()'::regprocedure,
                        'social.reaction_original_state(uuid)'::regprocedure, 'social.reaction_permanence_offered(uuid)'::regprocedure,
                        'social.reaction_retention_sweep(uuid, text, text)'::regprocedure, 'social.retained_original_visible(uuid)'::regprocedure,
                        'social.reaction_permanence_on_create()'::regprocedure, 'social.reactions_creator_removed()'::regprocedure,
                        'social.reaction_permanence_post_changed()'::regprocedure, 'social.reaction_permanence_removed()'::regprocedure,
                        'ops.reaction_original_override(text, uuid, text, text)'::regprocedure,
                        'ops.reaction_member_originals_override(text, uuid, text, text)'::regprocedure,
                        'public.app_reaction_persistence()'::regprocedure, 'public.app_set_reaction_persistence(boolean)'::regprocedure,
                        'public.app_accept_reaction_permanence(uuid, uuid)'::regprocedure)
      and p.prosrc ~ '(reaction_persistence_settings|reaction_permanence_acceptances|retained_originals|social\.reaction_permanence\M|reaction_original_state|reaction_permanence_offered|reaction_retention_sweep|retained_original_visible|reaction_original_override|reaction_member_originals_override|app_reaction_persistence|app_set_reaction_persistence|app_accept_reaction_permanence)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270129580000';
  end if;
end $$;

lock table social.reactions in share row exclusive mode;

drop trigger reactions_permanence on social.reactions;
drop trigger reactions_creator_removed on social.reactions;
drop trigger posts_reaction_permanence on social.posts;
drop trigger reaction_permanence_removed on social.reaction_permanence;

-- social.reactions_persistent exactly as 20270127100000 wrote it.
create or replace function social.reactions_persistent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if pg_catalog.pg_trigger_depth() > 1 then
      return old;
    end if;
    raise exception 'reactions are removed only with their post or an account' using errcode = 'P0001';
  end if;
  if pg_catalog.pg_trigger_depth() > 1 and new.post_id = old.post_id and new.reactor_id = old.reactor_id and new.original_creator_id = old.original_creator_id
     and new.created_at = old.created_at and new.original_post_id is null and old.original_post_id is not null then
    return new;
  end if;
  raise exception 'a reaction''s attribution never changes' using errcode = 'P0001';
end;
$$;

-- public.app_post_reactions exactly as 20270127100000 wrote it.
create or replace function public.app_post_reactions(p_posts uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_posts is null or pg_catalog.cardinality(p_posts) > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(s.id::text, pg_catalog.jsonb_build_object(
             'takes', (select count(*) from social.reactions r join social.posts t on t.id = r.post_id and t.deleted_at is null
                       join social.visible_members tm on tm.id = t.author_id
                       where r.original_post_id = s.id),
             'take_allowed', social.reaction_refusal(v_uid, s.id) is null,
             'reaction', (
               select pg_catalog.jsonb_build_object(
                        'state', case when o.id is null then 'removed'
                                      when om.id is null then 'unavailable'
                                      else 'available' end,
                        'original_creator', (select pg_catalog.jsonb_build_object('id', c.id, 'username', c.username, 'display_name', c.display_name)
                                             from social.visible_members c where c.id = r.original_creator_id),
                        'original', case when o.id is not null and om.id is not null then pg_catalog.jsonb_build_object(
                                      'id', o.id, 'author_id', o.author_id, 'author_username', om.username,
                                      'author_display_name', om.display_name, 'body', pg_catalog.left(o.body, 500),
                                      'created_at', o.created_at, 'media', social.post_media_json(o.id)) end)
               from social.reactions r
               left join social.posts o on o.id = r.original_post_id and o.deleted_at is null
               left join social.visible_members om on om.id = o.author_id
               where r.post_id = s.id)))
    from social.posts s
    join social.visible_members p on p.id = s.author_id
    where s.id = any (p_posts) and s.deleted_at is null), '{}'::jsonb);
end;
$$;
comment on function public.app_post_reactions(uuid[]) is 'Package C (20270127100000): for up to 100 live, visible posts: the number of live takes on each, whether the member may add one now, and for a take its original (state available, removed or unavailable; deleted, hidden, blocked or suspended content is never shown) and the original creator.';

-- public.app_post_videos exactly as 20261213000000 wrote it.
create or replace function public.app_post_videos(p_posts uuid[])
returns table (post_id uuid, video_path text, poster_path text, has_poster boolean, video_bytes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  -- Playback has its own switch: pausing new uploads never hides published videos.
  if not ops.feature_on('video_playback') then
    return;
  end if;
  return query
  select s.id, u.full_path, u.feed_path, u.feed_bytes is not null, u.full_bytes
  from social.posts s
  join social.visible_members a on a.id = s.author_id
  join social.post_media m on m.post_id = s.id and m.kind = 'video'
  join social.media_uploads u on u.id = m.upload_id
  where s.id = any (coalesce(p_posts, '{}')) and s.deleted_at is null;
end;
$$;
comment on function public.app_post_videos(uuid[]) is 'Video paths of posts the member can see, for the post-media Edge Function to sign (at most 100). None while video playback is switched off (new uploads have their own switch).';

-- public.app_post_photos exactly as 20261213000000 wrote it.
create or replace function public.app_post_photos(p_posts uuid[])
returns table (post_id uuid, full_path text, feed_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  return query
  select s.id, u.full_path, u.feed_path
  from social.posts s
  join social.visible_members a on a.id = s.author_id
  join social.post_media m on m.post_id = s.id and m.kind = 'photo'
  join social.media_uploads u on u.id = m.upload_id
  where s.id = any (coalesce(p_posts, '{}')) and s.deleted_at is null;
end;
$$;
comment on function public.app_post_photos(uuid[]) is 'Photo paths of posts the member can see, for the post-media Edge Function to sign (at most 100).';

-- public.svc_media_drain_claim exactly as 20270128400000 wrote it.
create or replace function public.svc_media_drain_claim(p_limit integer default 50)
returns table (id bigint, bucket text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  for u in update social.media_uploads x set status = 'expired', finished_at = pg_catalog.now()
           where x.status in ('pending', 'stored', 'failed') and x.created_at < pg_catalog.now() - interval '24 hours'
             and not exists (select 1 from ops.sample_post_queue q where q.upload_id = x.id and q.status in ('approved', 'failed', 'published') and x.status = 'stored')
           returning x.full_path, x.feed_path, x.kind loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'upload never published');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'upload never published');
  end loop;
  for u in update social.cover_uploads x set status = 'failed', finished_at = pg_catalog.now()
           where x.status = 'pending' and x.created_at < pg_catalog.now() - interval '24 hours'
           returning x.path loop
    perform ops.queue_media_deletion('profile-covers', u.path, 'cover upload never committed');
  end loop;
  delete from social.cover_events e
  where ops.cover_event_expired(e.user_id, e.occurred_at) and not ops.cover_events_held(e.user_id);
  if pg_catalog.to_regclass('storage.objects') is not null then
    execute $q$
      insert into ops.media_deletions (bucket, path, reason)
      select o.bucket_id, o.name, 'no record refers to it'
      from storage.objects o
      where o.created_at < pg_catalog.now() - interval '24 hours'
        and ((o.bucket_id = 'post-photos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-feed)?\.jpg$')
             or (o.bucket_id = 'post-videos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(\.mp4|-poster\.jpg)$'))
        and not exists (select 1 from social.media_uploads x where x.full_path = o.name or x.feed_path = o.name)
      on conflict (bucket, path) do nothing$q$;
    execute $q$
      insert into ops.media_deletions (bucket, path, reason)
      select o.bucket_id, o.name, 'no cover refers to it'
      from storage.objects o
      where o.created_at < pg_catalog.now() - interval '24 hours'
        and o.bucket_id = 'profile-covers' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
        and not exists (select 1 from social.profile_covers c where c.path = o.name)
        and not exists (select 1 from social.cover_uploads x where x.path = o.name and x.status = 'pending')
        and not exists (select 1 from ops.sample_identity_media s where s.path = o.name and s.status in ('pending', 'stored', 'applied'))
      on conflict (bucket, path) do nothing$q$;
  end if;
  return query
  with eligible as (
    select q.id from ops.media_deletions q
    where q.deleted_at is null and q.attempts < 8
      and (q.last_attempt_at is null or q.last_attempt_at < pg_catalog.now() - pg_catalog.make_interval(mins => 5 * (2 ^ greatest(q.attempts - 1, 0))::integer))
      and not exists (select 1 from ops.content_reports r
                      where r.snapshot is not null and ops.snapshot_holds_path(r.snapshot, q.path))
      and not exists (select 1 from social.media_uploads x join social.post_media m on m.upload_id = x.id join social.posts s on s.id = m.post_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
      -- Sequenced takes (20270128400000): never a clip of a live take.
      and not exists (select 1 from social.media_uploads x join social.take_segments t on t.upload_id = x.id join social.posts s on s.id = t.take_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
      and not (q.bucket = 'profile-covers' and exists (select 1 from social.profile_covers c where c.path = q.path))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.cover_report_holds h join ops.content_reports r on r.id = h.report_id
                                                       where h.path = q.path and (r.data_purged_at is null or r.legal_hold)))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.sample_identity_media s where s.path = q.path and s.status in ('pending', 'stored', 'applied')))
    order by q.queued_at, q.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update of q skip locked
  )
  update ops.media_deletions d set attempts = d.attempts + 1, last_attempt_at = pg_catalog.now()
  from eligible e where d.id = e.id
  returning d.id, d.bucket, d.path;
end;
$$;

-- sim.loyalty_live_attribution exactly as 20270129300000 wrote it.
create or replace function sim.loyalty_live_attribution(p_ls sim.loyalty_live_settings, p_viewer uuid, p_creator uuid, p_post uuid, p_points integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_side integer := pg_catalog.floor(p_points * p_ls.creator_share)::integer;
  v_half integer;
  r social.reactions%rowtype;
  o social.posts%rowtype;
  v_state text;
begin
  select * into r from social.reactions x where x.post_id = p_post;
  if not found then
    return pg_catalog.jsonb_build_object('attribution', 'post', 'creator_side', v_side, 'creator_points', v_side,
                                         'original_points', 0, 'withheld_points', 0);
  end if;
  v_half := v_side / 2;
  if r.original_post_id is not null then
    select * into o from social.posts p where p.id = r.original_post_id;
  end if;
  v_state := case
    when not exists (select 1 from auth.users u where u.id = r.original_creator_id) then 'original_account_deleted'
    when o.id is null then 'original_deleted'
    when o.hidden_at is not null then 'original_removed_by_moderation'
    when o.deleted_at is not null then 'original_deleted'
    when r.original_creator_id = p_viewer then 'viewer_is_original_creator'
    when exists (select 1 from sim.loyalty_review_signals s join sim.loyalty_signal_resolutions x on x.signal_id = s.id
                 where x.outcome = 'confirmed' and (s.member_id = r.original_creator_id or s.creator_id = r.original_creator_id)) then 'original_integrity_confirmed'
    else 'reaction_active' end;
  return pg_catalog.jsonb_build_object(
    'attribution', v_state, 'creator_side', v_side, 'original_creator', r.original_creator_id, 'original_post', r.original_post_id,
    'creator_points', case when v_state in ('original_deleted', 'original_account_deleted') then v_side else v_side - v_half end,
    'original_points', case when v_state = 'reaction_active' then v_half else 0 end,
    'withheld_points', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed') then v_half else 0 end,
    'withheld_reason', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed') then v_state end);
end;
$$;
comment on function sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer) is 'SP-PRODUCT-005I: how the creator side of one qualified view is attributed, from the state now: an ordinary post (all to its creator); a reaction with its original active (50/50), voluntarily deleted or erased (0/100), its account deleted (0/100), removed by moderation (the original''s 50 withheld), viewed by the original creator or with a confirmed finding about them (the original''s 50 withheld).';

-- The original creator's foreign key as 20270127100000 created it.
alter table social.reactions drop constraint reactions_original_creator_id_fkey;
alter table social.reactions alter column original_creator_id set not null;
alter table social.reactions add constraint reactions_original_creator_id_fkey
  foreign key (original_creator_id) references auth.users (id) on delete cascade;

drop function public.app_accept_reaction_permanence(uuid, uuid);
drop function public.app_set_reaction_persistence(boolean);
drop function public.app_reaction_persistence();
drop function ops.reaction_member_originals_override(text, uuid, text, text);
drop function ops.reaction_original_override(text, uuid, text, text);
drop function social.reaction_permanence_removed();
drop function social.reaction_permanence_post_changed();
drop function social.reactions_creator_removed();
drop function social.reaction_permanence_on_create();
drop function social.retained_original_visible(uuid);
drop function social.reaction_retention_sweep(uuid, text, text);
drop function social.reaction_permanence_offered(uuid);
drop function social.reaction_original_state(uuid);
drop table social.reaction_permanence;
drop table social.retained_originals;
drop table social.reaction_permanence_acceptances;
drop table social.reaction_persistence_settings;

delete from supabase_migrations.schema_migrations where version = '20270129580000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-PRODUCT-005C reaction permanence is removed (the reaction cards, post media links, media drain, live engine attribution and the reaction guard are as before it; the original creator''s link cascades again); every member, post, reaction, comment, like, media record, queued deletion, ledger row, award and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
