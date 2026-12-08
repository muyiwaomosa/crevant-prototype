-- SP-ACT-001 visual content (founder decisions, Dec 8, 2026): sample creator profile pictures, covers and
-- photo posts on the EXISTING media infrastructure (the avatars, profile-covers and post-photos buckets,
-- social.avatars, social.profile_covers, social.media_uploads, social.post_media, the deletion queue).
-- No new bucket, no new media system, no change to member publishing.
--
--   1. Each queued sample post has a format: text or photo. A photo post publishes only with its image:
--      an upload stored by the server for that row's creator and approved by the founder. Until then the
--      worker leaves it waiting (never published as text, never failed). Video is impossible here: the
--      format is text or photo and the upload must be a photo.
--   2. Files arrive only through the post-media Edge Function's sample operation (service role), which
--      decodes and re-encodes every image with the same code as member uploads. The database chooses
--      every path. Staged files change nothing visible.
--   3. ops.sample_media_apply (owner only) applies a reviewed batch in one transaction: every file must
--      match the manifest's sha256. It sets profile pictures and covers, approves queued photos, and
--      adds photos to already-published sample posts in place (same post, request id, author, time,
--      interactions and points; no trigger fires; creator labels move to the new content hash).
--   4. The cleanup leaves staged and queued sample images alone; everything else is cleaned as before.
--   5. Every action is recorded in ops.sample_actions.

-- ---------------------------------------------------------------------------
-- 1. Formats and images on the queue.

alter table ops.sample_post_queue
  add column format            text not null default 'text' check (format in ('text', 'photo')),
  add column upload_id         uuid unique references social.media_uploads (id) on delete set null,
  add column media_sha256      text check (media_sha256 is null or media_sha256 ~ '^[0-9a-f]{64}$'),
  add column media_description text check (media_description is null or (char_length(media_description) between 1 and 250
                                           and media_description ~ '\S' and media_description !~ '[\u0001-\u0009\u000A-\u001F\u007F]')),
  add column media_approved_at timestamptz,
  add constraint sample_post_queue_text_has_no_media check (format = 'photo' or (upload_id is null and media_approved_at is null)),
  add constraint sample_post_queue_approved_has_image check (media_approved_at is null or (upload_id is not null and media_sha256 is not null and media_description is not null));
comment on column ops.sample_post_queue.format is 'text or photo (20270125000000). A photo row publishes only once its image is stored and approved (media_approved_at).';

create table ops.sample_identity_media (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references ops.managed_accounts (user_id) on delete cascade,
  kind        text not null check (kind in ('avatar', 'cover')),
  path        text not null unique,
  status      text not null default 'pending' check (status in ('pending', 'stored', 'applied', 'replaced', 'failed')),
  bytes       integer check (bytes is null or bytes between 1 and 307200),
  sha256      text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default pg_catalog.now(),
  stored_at   timestamptz,
  applied_at  timestamptz,
  constraint sample_identity_media_path check (
    path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    and pg_catalog.split_part(path, '/', 1) = user_id::text),
  constraint sample_identity_media_stored check (status in ('pending', 'failed') or (bytes is not null and sha256 is not null and stored_at is not null))
);
comment on table ops.sample_identity_media is 'Profile pictures (avatars bucket) and covers (profile-covers bucket) staged for sample creators by the post-media Edge Function, applied only by ops.sample_media_apply (20270125000000).';
alter table ops.sample_identity_media enable row level security;
revoke all on table ops.sample_identity_media from public, anon, authenticated, service_role;

alter table ops.sample_actions drop constraint sample_actions_action_check;
alter table ops.sample_actions add constraint sample_actions_action_check check (action in (
  'provisioned', 'refreshed', 'retired', 'queue_paused', 'queue_resumed', 'creator_paused', 'creator_resumed', 'batch_loaded',
  'post_cancelled', 'post_replaced', 'post_requeued', 'formats_set', 'media_applied', 'schedule_moved'));

-- ---------------------------------------------------------------------------
-- 2. Formats (owner only). Only unpublished rows without an image may change; a published row may be
--    marked photo (its image is then added in place by ops.sample_media_apply), never back to text once
--    an image is attached.

create function ops.sample_set_formats(p_actor text, p_formats jsonb, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if p_formats is null or pg_catalog.jsonb_typeof(p_formats) <> 'object' then
    raise exception 'refused: give an object of content key to format';
  end if;
  if exists (select 1 from pg_catalog.jsonb_each_text(p_formats) f where f.value not in ('text', 'photo')) then
    raise exception 'refused: every format must be text or photo';
  end if;
  if exists (select 1 from pg_catalog.jsonb_each_text(p_formats) f
             where not exists (select 1 from ops.sample_post_queue q where q.content_key = f.key)) then
    raise exception 'refused: % keys are not in the queue', (select count(*) from pg_catalog.jsonb_each_text(p_formats) f
                                                              where not exists (select 1 from ops.sample_post_queue q where q.content_key = f.key));
  end if;
  if exists (select 1 from pg_catalog.jsonb_each_text(p_formats) f join ops.sample_post_queue q on q.content_key = f.key
             where q.format <> f.value and (q.upload_id is not null or q.status = 'cancelled' or (q.status = 'published' and f.value = 'text'))) then
    raise exception 'refused: a row with an image, a cancelled row, or a published photo cannot change format';
  end if;
  update ops.sample_post_queue q set format = f.value, updated_at = pg_catalog.now()
  from pg_catalog.jsonb_each_text(p_formats) f
  where q.content_key = f.key and q.format <> f.value;
  get diagnostics v_n = row_count;
  insert into ops.sample_actions (action, actor, reason, detail)
  values ('formats_set', p_actor, pg_catalog.btrim(p_reason), pg_catalog.jsonb_build_object('changed', v_n,
          'photo', (select count(*) from ops.sample_post_queue q where q.format = 'photo' and q.status <> 'cancelled'),
          'text', (select count(*) from ops.sample_post_queue q where q.format = 'text' and q.status <> 'cancelled')));
  return v_n;
end;
$$;
comment on function ops.sample_set_formats(text, jsonb, text) is 'Owner only: sets text or photo per content key (20270125000000). Recorded.';
revoke all on function ops.sample_set_formats(text, jsonb, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The Edge Function's sample steps (service role). Each names a sample row or creator; the database
--    chooses the path. Nothing here makes anything visible.

-- A photo for one photo row (queued, or published without media yet). An earlier image not yet approved
-- is replaced (its files queued for deletion); an approved or published one is never replaced.
create function public.svc_sample_photo_begin(p_key text)
returns table (upload_id uuid, user_id uuid, full_path text, feed_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  q ops.sample_post_queue%rowtype;
  v_id uuid := gen_random_uuid();
  o record;
begin
  select * into q from ops.sample_post_queue x where x.content_key = p_key for update;
  if q.id is null or q.format <> 'photo' or q.status = 'cancelled' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from ops.managed_accounts m where m.user_id = q.user_id and m.kind = 'sample_creator' and m.retired_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if q.media_approved_at is not null
     or (q.status = 'published' and exists (select 1 from social.post_media m where m.post_id = q.post_id)) then
    raise exception 'already_approved' using errcode = 'P0001';
  end if;
  -- Sample photos share the members' photo cap (the whole bucket counts): they stop 256 MB short of it, so
  -- genuine members always keep room. No cap set: refused.
  if ops.photo_storage_used() + 819200 > coalesce((select s.photo_storage_cap_bytes from ops.media_settings s where s.id), 0) - 268435456 then
    raise exception 'storage_full' using errcode = 'P0001';
  end if;
  if q.upload_id is not null then
    update social.media_uploads x set status = 'expired', finished_at = pg_catalog.now()
    where x.id = q.upload_id and x.status in ('pending', 'stored')
    returning x.full_path, x.feed_path into o;
    if o.full_path is not null then
      perform ops.queue_media_deletion('post-photos', o.full_path, 'sample image replaced');
      perform ops.queue_media_deletion('post-photos', o.feed_path, 'sample image replaced');
    end if;
  end if;
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path)
  values (v_id, q.user_id, 'photo', q.user_id::text || '/' || v_id::text || '.jpg', q.user_id::text || '/' || v_id::text || '-feed.jpg');
  update ops.sample_post_queue x set upload_id = v_id, media_sha256 = null, updated_at = pg_catalog.now() where x.id = q.id;
  return query select v_id, q.user_id, q.user_id::text || '/' || v_id::text || '.jpg', q.user_id::text || '/' || v_id::text || '-feed.jpg';
end;
$$;

create function public.svc_sample_photo_stored(p_upload uuid, p_width integer, p_height integer, p_full_bytes integer, p_feed_bytes integer, p_sha256 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update social.media_uploads x
  set status = 'stored', width = p_width, height = p_height, full_bytes = p_full_bytes, feed_bytes = p_feed_bytes, stored_at = pg_catalog.now()
  where x.id = p_upload and x.status = 'pending' and x.kind = 'photo'
    and exists (select 1 from ops.sample_post_queue q where q.upload_id = x.id);
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update ops.sample_post_queue q set media_sha256 = p_sha256, updated_at = pg_catalog.now() where q.upload_id = p_upload;
end;
$$;

create function public.svc_sample_identity_begin(p_username text, p_kind text)
returns table (id uuid, user_id uuid, bucket text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_id uuid := gen_random_uuid();
  v_path text;
begin
  if p_kind is null or p_kind not in ('avatar', 'cover') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select m.user_id into v_user from ops.managed_accounts m join public.profiles p on p.id = m.user_id
  where m.kind = 'sample_creator' and m.retired_at is null and p.username = p_username;
  if v_user is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_path := v_user::text || '/' || gen_random_uuid()::text || '.jpg';
  insert into ops.sample_identity_media (id, user_id, kind, path) values (v_id, v_user, p_kind, v_path);
  return query select v_id, v_user, case when p_kind = 'avatar' then 'avatars' else 'profile-covers' end, v_path;
end;
$$;

create function public.svc_sample_identity_stored(p_id uuid, p_bytes integer, p_sha256 text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update ops.sample_identity_media x set status = 'stored', bytes = p_bytes, sha256 = p_sha256, stored_at = pg_catalog.now()
  where x.id = p_id and x.status = 'pending';
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

-- A step that failed after its row was created: the row is closed; a photo's files are queued.
create function public.svc_sample_media_failed(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o record;
begin
  update ops.sample_identity_media x set status = 'failed' where x.id = p_id and x.status = 'pending';
  update social.media_uploads x set status = 'failed', finished_at = pg_catalog.now()
  where x.id = p_id and x.status = 'pending' and exists (select 1 from ops.sample_post_queue q where q.upload_id = x.id)
  returning x.full_path, x.feed_path into o;
  if o.full_path is not null then
    update ops.sample_post_queue q set upload_id = null, media_sha256 = null, updated_at = pg_catalog.now() where q.upload_id = p_id;
    perform ops.queue_media_deletion('post-photos', o.full_path, 'sample image failed');
    perform ops.queue_media_deletion('post-photos', o.feed_path, 'sample image failed');
  end if;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array['public.svc_sample_photo_begin(text)', 'public.svc_sample_photo_stored(uuid, integer, integer, integer, integer, text)',
                           'public.svc_sample_identity_begin(text, text)', 'public.svc_sample_identity_stored(uuid, integer, text)',
                           'public.svc_sample_media_failed(uuid)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
    execute pg_catalog.format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Applying a reviewed batch (owner only, one transaction, all or nothing).
--    p_manifest: the prepare step's manifest.json: {"files": [{"kind": "avatar"|"cover"|"photo"|"photo-feed",
--    "owner": username, "key": content key (photos), "sha256", "description" (photos)}, ...]}.
--    Feed copies are skipped (the server made them from the full photo).

-- Creator labels follow a post's content hash: when a description changes the classifier input, the
-- creator's labels move to the new hash (no classification job, no provider call). Kept in these two
-- helpers so that the function writing social.posts never reads classification (checks 063 and 066).
create function ops.sample_label_hash(p_post uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select intel.content_hash(intel.classifier_input(p_post));
$$;
revoke all on function ops.sample_label_hash(uuid) from public, anon, authenticated, service_role;

create function ops.sample_rehash_labels(p_post uuid, p_old_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new text := ops.sample_label_hash(p_post);
begin
  if v_new is distinct from p_old_hash then
    update intel.post_labels l set content_hash = v_new
    where l.post_id = p_post and l.content_hash = p_old_hash and l.source = 'creator';
  end if;
end;
$$;
revoke all on function ops.sample_rehash_labels(uuid, text) from public, anon, authenticated, service_role;

create function ops.sample_media_apply(p_actor text, p_manifest jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e jsonb;
  v_user uuid;
  s ops.sample_identity_media%rowtype;
  q ops.sample_post_queue%rowtype;
  v_old_path text;
  v_hash text;
  v_avatars integer := 0;
  v_covers integer := 0;
  v_queued integer := 0;
  v_published integer := 0;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if p_manifest is null or pg_catalog.jsonb_typeof(p_manifest -> 'files') <> 'array' then
    raise exception 'refused: give the batch manifest ({"files": [...]})';
  end if;
  for e in select x from pg_catalog.jsonb_array_elements(p_manifest -> 'files') x where x ->> 'kind' <> 'photo-feed' loop
    if (e ->> 'kind') in ('avatar', 'cover') then
      select m.user_id into v_user from ops.managed_accounts m join public.profiles p on p.id = m.user_id
      where m.kind = 'sample_creator' and m.retired_at is null and p.username = e ->> 'owner';
      select * into s from ops.sample_identity_media x
      where x.user_id = v_user and x.kind = e ->> 'kind' and x.sha256 = e ->> 'sha256' and x.status in ('stored', 'applied')
      order by x.stored_at desc limit 1 for update;
      if s.id is null then
        raise exception 'refused: no stored % for % matches the manifest', e ->> 'kind', coalesce(e ->> 'owner', 'null');
      end if;
      if s.status = 'applied' then
        continue;
      end if;
      if s.kind = 'avatar' then
        select a.path into v_old_path from social.avatars a where a.user_id = s.user_id;
        insert into social.avatars (user_id, path) values (s.user_id, s.path)
        on conflict (user_id) do update set path = excluded.path, updated_at = pg_catalog.now();
        v_avatars := v_avatars + 1;
      else
        select c.path into v_old_path from social.profile_covers c where c.user_id = s.user_id;
        perform social.cover_lock(s.user_id);
        insert into social.profile_covers (user_id, path) values (s.user_id, s.path)
        on conflict (user_id) do update set path = excluded.path, focal_x = 0.5, focal_y = 0.5, updated_at = pg_catalog.now();
        insert into social.cover_events (user_id, action) values (s.user_id, 'committed');
        if v_old_path is not null then
          perform ops.queue_media_deletion('profile-covers', v_old_path, 'sample cover replaced');
        end if;
        v_covers := v_covers + 1;
      end if;
      update ops.sample_identity_media x set status = 'replaced' where x.user_id = s.user_id and x.kind = s.kind and x.status = 'applied';
      update ops.sample_identity_media x set status = 'applied', applied_at = pg_catalog.now() where x.id = s.id;
    elsif (e ->> 'kind') = 'photo' then
      select * into q from ops.sample_post_queue x where x.content_key = e ->> 'key' for update;
      if q.id is null or q.format <> 'photo' or q.status = 'cancelled' then
        raise exception 'refused: % is not a photo post in the queue', coalesce(e ->> 'key', 'null');
      end if;
      if q.media_sha256 is distinct from (e ->> 'sha256')
         or not exists (select 1 from social.media_uploads u where u.id = q.upload_id and u.status in ('stored', 'published') and u.user_id = q.user_id) then
        raise exception 'refused: the stored image for % does not match the manifest', q.content_key;
      end if;
      if q.media_approved_at is not null then
        continue;
      end if;
      update ops.sample_post_queue x set media_description = pg_catalog.btrim(e ->> 'description'), media_approved_at = pg_catalog.now(), updated_at = pg_catalog.now()
      where x.id = q.id;
      if q.status = 'published' then
        -- Added in place to the live post: same post, request id, author and time. No trigger reacts to
        -- post_media or media_kind; readings, points and interactions already recorded stay as they are.
        if not exists (select 1 from social.posts p where p.id = q.post_id and p.author_id = q.user_id and p.deleted_at is null)
           or exists (select 1 from social.post_media m where m.post_id = q.post_id) then
          raise exception 'refused: % is not a live text post', q.content_key;
        end if;
        v_hash := ops.sample_label_hash(q.post_id);
        update social.posts p set media_kind = 'photo' where p.id = q.post_id;
        insert into social.post_media (post_id, upload_id, kind, description) values (q.post_id, q.upload_id, 'photo', pg_catalog.btrim(e ->> 'description'));
        update social.media_uploads u set status = 'published', finished_at = pg_catalog.now() where u.id = q.upload_id;
        perform ops.sample_rehash_labels(q.post_id, v_hash);
        v_published := v_published + 1;
      else
        v_queued := v_queued + 1;
      end if;
    else
      raise exception 'refused: unknown file kind %', coalesce(e ->> 'kind', 'null');
    end if;
  end loop;
  insert into ops.sample_actions (action, actor, reason, detail)
  values ('media_applied', p_actor, pg_catalog.btrim(p_reason), pg_catalog.jsonb_build_object('batch', p_manifest ->> 'batch', 'avatars', v_avatars,
          'covers', v_covers, 'queued_photos', v_queued, 'published_photos', v_published));
  return pg_catalog.jsonb_build_object('avatars', v_avatars, 'covers', v_covers, 'queued_photos', v_queued, 'published_photos', v_published);
end;
$$;
comment on function ops.sample_media_apply(text, jsonb, text) is 'Owner only: applies a reviewed batch of sample images whose sha256 match the manifest: pictures, covers, approved queued photos, photos added in place to published sample posts (20270125000000). All or nothing; recorded.';
revoke all on function ops.sample_media_apply(text, jsonb, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Publishing a photo row (the publisher, as in 20270121000000, with the photo attached before the
--    labels are written, so the labels carry the hash that includes the description).

create or replace function ops.sample_publish_one(p_row ops.sample_post_queue)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := p_row.user_id;
  v_body text := pg_catalog.btrim(coalesce(p_row.body, ''), e' \t\r\n');
  v_id uuid;
  v_existing_body text;
  v_version bigint := taxonomy.active_version();
  v_release text;
  v_slug text;
  v_hash text;
  v_photo boolean := p_row.format = 'photo';
begin
  -- A repeat of a request already stored: same text, same post (never a second post).
  select s.id, s.body into v_id, v_existing_body
  from social.posts s where s.author_id = v_uid and s.client_request_id = p_row.request_id;
  if v_id is not null then
    if v_existing_body is distinct from v_body then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
    return v_id;
  end if;

  if v_body = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  -- A photo post never publishes without its approved, stored image (and never as video).
  if v_photo and (p_row.media_approved_at is null or p_row.media_description is null
                  or not exists (select 1 from social.media_uploads u where u.id = p_row.upload_id and u.user_id = v_uid
                                 and u.kind = 'photo' and u.status = 'stored')) then
    raise exception 'image_missing' using errcode = 'P0001';
  end if;
  perform social.rate_check('post', v_uid);

  if p_row.topic is not null then
    if v_version is not null then
      v_slug := (select n.legacy_slug from taxonomy.nodes n where n.version_id = v_version and n.id = p_row.topic and n.kind = 'interest');
    else
      v_slug := pg_catalog.substr(p_row.topic, 5);
    end if;
    if not exists (select 1 from social.topics t where t.slug = v_slug and t.active) then
      v_slug := null;
    end if;
  end if;

  insert into social.posts (author_id, body, client_request_id, topic, media_kind)
  values (v_uid, v_body, p_row.request_id, v_slug, case when v_photo then 'photo' end)
  on conflict (author_id, client_request_id) where client_request_id is not null do nothing
  returning social.posts.id into v_id;
  if v_id is null then
    select s.id, s.body into v_id, v_existing_body
    from social.posts s where s.author_id = v_uid and s.client_request_id = p_row.request_id;
    if v_existing_body is distinct from v_body then
      raise exception 'request_reused' using errcode = 'P0001';
    end if;
    return v_id;
  end if;

  if v_photo then
    insert into social.post_media (post_id, upload_id, kind, description) values (v_id, p_row.upload_id, 'photo', p_row.media_description);
    update social.media_uploads u set status = 'published', finished_at = pg_catalog.now() where u.id = p_row.upload_id;
  end if;

  if p_row.topic is not null and v_version is not null and ops.feature_on('creator_profiles')
     and taxonomy.selectable_subject(v_version, p_row.topic) then
    select x.release into v_release from taxonomy.versions x where x.id = v_version;
    v_hash := intel.content_hash(intel.classifier_input(v_id));
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (v_id, v_hash, 'interest', p_row.topic, 'primary', 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
    if p_row.purpose is not null and ops.sample_purpose_valid(p_row.purpose) then
      insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
      values (v_id, v_hash, 'purpose', p_row.purpose, 'primary', 'explicit', 'creator', 'accepted', v_release)
      on conflict (post_id, content_hash, facet, node_id, source) do nothing;
    end if;
    insert into intel.creator_label_events (post_id, author_id, subject, topics, purpose, taxonomy_version)
    values (v_id, v_uid, p_row.topic, '{}', case when ops.sample_purpose_valid(p_row.purpose) then p_row.purpose end, v_release);
  end if;
  return v_id;
end;
$$;
comment on function ops.sample_publish_one(ops.sample_post_queue) is 'Publishes one sample queue row as its sample creator with the member composer''s rules and the request id idempotency; a photo row only with its approved, stored image (20270121000000, 20270125000000). Server use only (the worker).';
revoke all on function ops.sample_publish_one(ops.sample_post_queue) from public, anon, authenticated, service_role;

-- The worker: as in 20270121000000, except that a photo row is due only once its image is approved and
-- stored. Until then it waits (not failed, not published as text); ops.sample_media_status() shows it.
create or replace function ops.publish_due_sample_posts(p_limit integer default 50)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r ops.sample_post_queue%rowtype;
  v_post uuid;
  v_n integer := 0;
  v_state text;
  v_msg text;
  v_code text;
  v_attempt integer;
  v_retry_at timestamptz;
  c_max_attempts constant integer := 3;
  c_backoff constant integer[] := array[2, 10, 30];
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'refused: p_limit must be between 1 and 500';
  end if;
  if coalesce((select s.paused from ops.sample_publishing s where s.id), true) then
    return 0;
  end if;
  for r in
    select q.* from ops.sample_post_queue q
    join ops.managed_accounts m on m.user_id = q.user_id
    where m.kind = 'sample_creator' and m.retired_at is null and not m.publishing_paused
      and q.scheduled_at <= pg_catalog.now()
      and (q.status = 'approved'
           or (q.status = 'failed' and q.attempts < c_max_attempts and q.next_attempt_at is not null and q.next_attempt_at <= pg_catalog.now()))
      and (q.format = 'text'
           or (q.media_approved_at is not null
               and exists (select 1 from social.media_uploads u where u.id = q.upload_id and u.user_id = q.user_id and u.status = 'stored')))
    order by q.scheduled_at, q.id
    limit p_limit
    for update of q skip locked
  loop
    v_attempt := r.attempts + 1;
    begin
      v_post := ops.sample_publish_one(r);
      update ops.sample_post_queue
      set status = 'published', post_id = v_post, attempts = v_attempt, last_error = null, next_attempt_at = null, updated_at = pg_catalog.now()
      where id = r.id;
      insert into ops.sample_publish_log (queue_id, user_id, attempt, outcome, post_id) values (r.id, r.user_id, v_attempt, 'published', v_post);
      v_n := v_n + 1;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      v_code := case when v_state = 'P0001' and v_msg ~ '^[a-z_]{1,40}$' then v_msg else 'sqlstate_' || v_state end;
      v_retry_at := case when v_code in ('empty', 'too_long', 'request_reused', 'suspended', 'restricted', 'image_missing') or v_attempt >= c_max_attempts then null
                         else pg_catalog.now() + pg_catalog.make_interval(mins => c_backoff[v_attempt]) end;
      update ops.sample_post_queue
      set status = 'failed', attempts = v_attempt, last_error = v_code, next_attempt_at = v_retry_at, updated_at = pg_catalog.now()
      where id = r.id;
      insert into ops.sample_publish_log (queue_id, user_id, attempt, outcome, error) values (r.id, r.user_id, v_attempt, 'failed', v_code);
    end;
  end loop;
  return v_n;
end;
$$;
comment on function ops.publish_due_sample_posts(integer) is 'The sample publishing worker (20270121000000, 20270125000000): publishes due, approved rows of active, unpaused sample creators while the queue is resumed, each once (request id); a photo row only once its image is approved and stored. Retries (2 and 10 minutes, 3 attempts), a log row per attempt. Owner only (pg_cron as the owner).';
revoke all on function ops.publish_due_sample_posts(integer) from public, anon, authenticated, service_role;

-- Per creator: formats, images ready and missing, and the next photo post still waiting for its image.
create function ops.sample_media_status()
returns table (topic text, display_label text, photo_posts bigint, text_posts bigint, images_approved bigint, images_missing bigint,
               next_missing_at timestamptz, published_awaiting_image bigint, has_picture boolean, has_cover boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.topic, m.display_label,
         count(q.id) filter (where q.format = 'photo' and q.status <> 'cancelled') as photo_posts,
         count(q.id) filter (where q.format = 'text' and q.status <> 'cancelled') as text_posts,
         count(q.id) filter (where q.format = 'photo' and q.media_approved_at is not null) as images_approved,
         count(q.id) filter (where q.format = 'photo' and q.status = 'approved' and q.media_approved_at is null) as images_missing,
         min(q.scheduled_at) filter (where q.format = 'photo' and q.status = 'approved' and q.media_approved_at is null) as next_missing_at,
         count(q.id) filter (where q.format = 'photo' and q.status = 'published'
                                   and not exists (select 1 from social.post_media pm where pm.post_id = q.post_id)) as published_awaiting_image,
         exists (select 1 from social.avatars a where a.user_id = m.user_id) as has_picture,
         exists (select 1 from social.profile_covers c where c.user_id = m.user_id) as has_cover
  from ops.managed_accounts m
  left join ops.sample_post_queue q on q.user_id = m.user_id
  where m.kind = 'sample_creator' and m.retired_at is null
  group by m.user_id, m.topic, m.display_label;
$$;
comment on function ops.sample_media_status() is 'Per active sample creator: photo and text posts, images approved and missing, the next photo post waiting for its image, published photo posts still awaiting their image, and whether the picture and cover are set (20270125000000). Owner only.';
revoke all on function ops.sample_media_status() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Cleanup: as in 20261231500000, except that it leaves alone sample images still in use: a photo
--    upload belonging to an unpublished, uncancelled sample row, and staged or applied sample pictures
--    and covers. Cancelling a row, replacing an image or a failure releases them as before.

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
                      where r.snapshot is not null and (r.snapshot->>'media_full_path' = q.path or r.snapshot->>'media_feed_path' = q.path))
      and not exists (select 1 from social.media_uploads x join social.post_media m on m.upload_id = x.id join social.posts s on s.id = m.post_id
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

-- The moderators' monthly picture cleanup: as in 20261125000000, never a staged or applied sample picture.
create or replace function ops.storage_cleanup_candidates()
returns table (path text, bytes bigint)
language plpgsql
stable
set search_path = ''
as $$
begin
  return query
  select o.name::text, coalesce((o.metadata->>'size')::bigint, 0)
  from storage.objects o
  where o.bucket_id = 'avatars'
    and o.created_at < pg_catalog.now() - interval '24 hours'
    and not exists (select 1 from social.avatars a where a.path = o.name)
    and not exists (select 1 from social.avatar_uploads u
                    where u.path = o.name and (u.status = 'committed' or u.created_at > pg_catalog.now() - interval '1 hour'))
    and not exists (select 1 from ops.sample_identity_media s where s.path = o.name and s.status in ('pending', 'stored', 'applied'));
end;
$$;
revoke all on function ops.storage_cleanup_candidates() from public, anon, authenticated;
