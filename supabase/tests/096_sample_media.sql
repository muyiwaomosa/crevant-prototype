-- Staging-safe, read-only: SP-ACT-001 sample creator media (20270125000000).
--   * the owner functions (formats, apply, status, the publisher, the worker, the label helpers) are callable by no
--     client role and not by the service role;
--   * the Edge Function's sample steps are callable by the service role only (never anon or authenticated);
--   * every function of the migration is security definer with an empty search path;
--   * the staged identity images table is private (row level security on, no client privilege);
--   * the queue carries a format of text or photo, and the checks that a text row has no image and an approved
--     image is complete;
--   * the worker still requires an approved, stored image before it publishes a photo row.
-- Catalog reads only: no data condition, so the check holds at every step of the owner's batches.
-- Skipped until 20270125000000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.sample_media_apply(text, jsonb, text)') is not null as sample_media_applied \gset
\if :sample_media_applied

do $$
declare
  bad text[] := '{}';
  f text;
  r text;
  owner_only text[] := array['ops.sample_set_formats(text, jsonb, text)', 'ops.sample_media_apply(text, jsonb, text)',
                             'ops.sample_media_status()', 'ops.sample_publish_one(ops.sample_post_queue)',
                             'ops.publish_due_sample_posts(integer)', 'ops.sample_label_hash(uuid)', 'ops.sample_rehash_labels(uuid, text)'];
  server_steps text[] := array['public.svc_sample_photo_begin(text)', 'public.svc_sample_photo_stored(uuid, integer, integer, integer, integer, text)',
                               'public.svc_sample_identity_begin(text, text)', 'public.svc_sample_identity_stored(uuid, integer, text)',
                               'public.svc_sample_media_failed(uuid)'];
begin
  foreach f in array owner_only loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(r, f, 'execute') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  foreach f in array server_steps loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'execute') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
    if not has_function_privilege('service_role', f, 'execute') then
      bad := bad || format('%s is not callable by the service role', f);
    end if;
  end loop;
  if exists (select 1 from pg_proc p
             where p.oid = any ((owner_only || server_steps)::regprocedure[])
               and (not p.prosecdef or coalesce(array_to_string(p.proconfig, ','), '') not like '%search_path=""%')) then
    bad := bad || 'a sample media function is not security definer with an empty search path'::text;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'ops.sample_identity_media'::regclass)
     or has_table_privilege('anon', 'ops.sample_identity_media', 'select') or has_table_privilege('authenticated', 'ops.sample_identity_media', 'select') then
    bad := bad || 'ops.sample_identity_media is not private'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'ops.sample_post_queue'::regclass and c.conname = 'sample_post_queue_text_has_no_media')
     or not exists (select 1 from pg_constraint c where c.conrelid = 'ops.sample_post_queue'::regclass and c.conname = 'sample_post_queue_approved_has_image')
     or not exists (select 1 from pg_constraint c where c.conrelid = 'ops.sample_post_queue'::regclass and c.contype = 'c'
                    and pg_get_constraintdef(c.oid) like '%format%text%photo%') then
    bad := bad || 'the queue''s format and image constraints are missing'::text;
  end if;
  if pg_get_functiondef('ops.publish_due_sample_posts(integer)'::regprocedure) not like '%q.media_approved_at is not null%u.status = ''stored''%' then
    bad := bad || 'the worker no longer waits for an approved, stored image'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: sample media: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: sample media: owner functions callable by no client or service role; the Edge Function''s steps by the service role only; all security definer with an empty search path; staged identity images private; queue format and image constraints present; the worker waits for an approved, stored image';
end $$;

\else
\echo 'Skipped 096_sample_media.sql: 20270125000000 is not applied here.'
\endif
