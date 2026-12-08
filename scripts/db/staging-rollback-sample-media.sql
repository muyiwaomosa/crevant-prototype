-- Staging only: undoes 20270125000000 (sample creator media). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-sample-media-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sample-media.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SAMPLE MEDIA' -f scripts/db/staging-rollback-sample-media.sql
--
-- Removes the sample media functions, ops.sample_identity_media and the queue's format and image columns;
-- restores ops.sample_publish_one and ops.publish_due_sample_posts exactly as 20270121000000 wrote them,
-- public.svc_media_drain_claim exactly as 20261231500000 wrote it and ops.storage_cleanup_candidates exactly
-- as 20261125000000 wrote it, and the sample action list as 20270121000000 wrote it; removes the migration
-- record. Every member, post, queue row, upload, picture, cover and switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, another
-- function uses an object of the migration, or the migration has acted: a format was set, an image was
-- staged or applied, or a photo post was published from the queue (those are content records and are kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array[
    'ops.sample_set_formats(text, jsonb, text)', 'public.svc_sample_photo_begin(text)',
    'public.svc_sample_photo_stored(uuid, integer, integer, integer, integer, text)', 'public.svc_sample_identity_begin(text, text)',
    'public.svc_sample_identity_stored(uuid, integer, text)', 'public.svc_sample_media_failed(uuid)', 'ops.sample_label_hash(uuid)',
    'ops.sample_rehash_labels(uuid, text)', 'ops.sample_media_apply(text, jsonb, text)', 'ops.sample_media_status()'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SAMPLE MEDIA' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SAMPLE MEDIA';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270125000000')
     or to_regclass('ops.sample_identity_media') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'sample_post_queue' and column_name = 'format')
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null) then
    raise exception 'refused: expected objects are missing (20270125000000 sample media), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270125000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.sample_post_queue where format <> 'text' or upload_id is not null or media_approved_at is not null)
     or exists (select 1 from ops.sample_identity_media)
     or exists (select 1 from ops.sample_actions where action in ('formats_set', 'media_applied', 'schedule_moved')) then
    raise exception 'refused, nothing changed: formats were set or sample images were staged or applied, and those records are kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.oid <> 'ops.sample_publish_one(ops.sample_post_queue)'::regprocedure
               and p.oid <> 'ops.publish_due_sample_posts(integer)'::regprocedure
               and p.oid <> 'public.svc_media_drain_claim(integer)'::regprocedure
               and p.oid <> 'ops.storage_cleanup_candidates()'::regprocedure
               and p.prosrc ~ '(sample_identity_media|sample_set_formats|svc_sample_|sample_label_hash|sample_rehash_labels|sample_media_apply|sample_media_status|media_approved_at|media_sha256)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270125000000';
  end if;
end $$;

lock table ops.sample_post_queue in share row exclusive mode;

drop function ops.sample_media_status();
drop function ops.sample_media_apply(text, jsonb, text);
drop function ops.sample_rehash_labels(uuid, text);
drop function ops.sample_label_hash(uuid);
drop function public.svc_sample_media_failed(uuid);
drop function public.svc_sample_identity_stored(uuid, integer, text);
drop function public.svc_sample_identity_begin(text, text);
drop function public.svc_sample_photo_stored(uuid, integer, integer, integer, integer, text);
drop function public.svc_sample_photo_begin(text);
drop function ops.sample_set_formats(text, jsonb, text);

-- ops.sample_publish_one exactly as 20270121000000 wrote it, with its comment; the grants are unchanged.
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
  perform social.rate_check('post', v_uid);

  -- The legacy topic a member would set with app_set_post_topic: the subject's legacy slug, if it is an active topic.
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

  insert into social.posts (author_id, body, client_request_id, topic)
  values (v_uid, v_body, p_row.request_id, v_slug)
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

  -- The creator labels, as app_set_post_labels writes them (source creator, explicit, accepted), under the same switch.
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
comment on function ops.sample_publish_one(ops.sample_post_queue) is 'Publishes one sample queue row as its sample creator with the member composer''s rules and the request id idempotency (20270121000000). Server use only (the worker).';

-- ops.publish_due_sample_posts exactly as 20270121000000 wrote it, with its comment; the grants are unchanged.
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
  c_backoff constant integer[] := array[2, 10, 30];  -- minutes after attempt 1, 2 (and 3, never used while the maximum is 3)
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
      -- Only our own short codes are kept; anything else is reduced to its SQLSTATE.
      v_code := case when v_state = 'P0001' and v_msg ~ '^[a-z_]{1,40}$' then v_msg else 'sqlstate_' || v_state end;
      v_retry_at := case when v_code in ('empty', 'too_long', 'request_reused', 'suspended', 'restricted') or v_attempt >= c_max_attempts then null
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
comment on function ops.publish_due_sample_posts(integer) is 'The sample publishing worker (20270121000000): publishes due, approved rows of active, unpaused sample creators while the queue is resumed, each once (request id), with retries (2 and 10 minutes, 3 attempts) and a log row per attempt. Owner only (pg_cron as the owner).';

-- public.svc_media_drain_claim exactly as 20261231500000 wrote it; the grants are unchanged.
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
           returning x.full_path, x.feed_path, x.kind loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'upload never published');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'upload never published');
  end loop;
  for u in update social.cover_uploads x set status = 'failed', finished_at = pg_catalog.now()
           where x.status = 'pending' and x.created_at < pg_catalog.now() - interval '24 hours'
           returning x.path loop
    perform ops.queue_media_deletion('profile-covers', u.path, 'cover upload never committed');
  end loop;
  -- Cover events are kept 30 days (the limits read only the last 24 hours), and no longer
  -- than their account, except while a kept profile report holds the member's cover.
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
      -- Covers: never someone's current cover; held while a profile report about it keeps its data.
      and not (q.bucket = 'profile-covers' and exists (select 1 from social.profile_covers c where c.path = q.path))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.cover_report_holds h join ops.content_reports r on r.id = h.report_id
                                                       where h.path = q.path and (r.data_purged_at is null or r.legal_hold)))
    order by q.queued_at, q.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update of q skip locked
  )
  update ops.media_deletions d set attempts = d.attempts + 1, last_attempt_at = pg_catalog.now()
  from eligible e where d.id = e.id
  returning d.id, d.bucket, d.path;
end;
$$;

-- ops.storage_cleanup_candidates exactly as 20261125000000 wrote it; the grants are unchanged.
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
                    where u.path = o.name and (u.status = 'committed' or u.created_at > pg_catalog.now() - interval '1 hour'));
end;
$$;

drop table ops.sample_identity_media;
alter table ops.sample_post_queue
  drop constraint sample_post_queue_approved_has_image,
  drop constraint sample_post_queue_text_has_no_media,
  drop column media_approved_at,
  drop column media_description,
  drop column media_sha256,
  drop column upload_id,
  drop column format;

alter table ops.sample_actions drop constraint sample_actions_action_check;
alter table ops.sample_actions add constraint sample_actions_action_check check (action in ('provisioned', 'refreshed', 'retired', 'queue_paused', 'queue_resumed',
                                              'creator_paused', 'creator_resumed', 'batch_loaded', 'post_cancelled',
                                              'post_replaced', 'post_requeued'));

delete from supabase_migrations.schema_migrations where version = '20270125000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the sample media functions, records and queue columns are removed; the publisher, worker, cleanup and picture cleanup list are as 20270121000000, 20261231500000 and 20261125000000 wrote them; every member, post, queue row, upload, picture, cover and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
