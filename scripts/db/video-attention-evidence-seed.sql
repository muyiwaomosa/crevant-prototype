-- TEST ONLY (local throwaway database, scripts/db/video-attention-evidence.sh). A synthetic creator with three
-- 12-second video posts (the e2e/fixtures/video/vp8-12s-test-pattern.webm fixture's duration) and a synthetic viewer.
\set ON_ERROR_STOP on
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000ad70001', 'video-creator@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-00000ad70002', 'video-viewer@example.test', now(), '{}');
reset role;
update public.profiles set username = 'test_video_creator', display_name = 'Test Video Creator' where id = '00000000-0000-4000-8000-00000ad70001';
update public.profiles set username = 'test_video_viewer', display_name = 'Test Video Viewer' where id = '00000000-0000-4000-8000-00000ad70002';
select ops.grant_member_access(id, 'fan', 'video-evidence')
from (values ('00000000-0000-4000-8000-00000ad70001'::uuid), ('00000000-0000-4000-8000-00000ad70002'::uuid)) v(id);
insert into ops.age_attestations (user_id, wording_version, source)
values ('00000000-0000-4000-8000-00000ad70001', 'adult-v1', 'test'), ('00000000-0000-4000-8000-00000ad70002', 'adult-v1', 'test')
on conflict do nothing;
-- Three posts of the same video: one per scenario (a video awarded once is never eligible again for that member).
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, stored_at, purpose, duration_ms, codec, declared_bytes)
select ('00000000-0000-4000-8000-00000ad7f00' || i)::uuid, '00000000-0000-4000-8000-00000ad70001', 'video',
       '00000000-0000-4000-8000-00000ad70001/00000000-0000-4000-8000-00000ad7f00' || i || '.mp4', '00000000-0000-4000-8000-00000ad70001/00000000-0000-4000-8000-00000ad7f00' || i || '-poster.jpg',
       'published', 720, 1280, 1000000, now(), 'post', 12000, 'avc1', 1000000
from generate_series(1, 3) i;
insert into social.posts (id, author_id, body, media_kind)
select ('00000000-0000-4000-8000-00000ad7e00' || i)::uuid, '00000000-0000-4000-8000-00000ad70001', 'Test video ' || i || ' for the attention evidence', 'video'
from generate_series(1, 3) i;
insert into social.post_media (post_id, upload_id, kind)
select ('00000000-0000-4000-8000-00000ad7e00' || i)::uuid, ('00000000-0000-4000-8000-00000ad7f00' || i)::uuid, 'video'
from generate_series(1, 3) i;
