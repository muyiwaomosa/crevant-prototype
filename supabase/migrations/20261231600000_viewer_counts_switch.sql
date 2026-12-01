-- SP-UX-001 migration M3: a privacy switch for viewer counts on other
-- members' posts (docs/SP-UX-001-PRODUCTION-RELEASE.md, section 4, the
-- recommended gate; docs/SP-UX-001.md, section 10.8). One migration after
-- 20261231500000 (M2), independent of the migrations held from member
-- Production (supabase/members-held-migrations.txt): it widens the switch
-- list, adds one switch (off) and replaces only
-- public.app_post_viewer_counts, which M2 created and no held migration
-- defines. No point value, cap, multiplier, target, settlement, ledger or
-- award path changes; nothing economic is read or written.
--
--   1. ops.feature_switches gains `post_viewer_counts`, created OFF. It is
--      changed only by the founder through public.app_founder_set_switch
--      (feature, enabled, reason), which records every change with its reason
--      in ops.feature_switch_events. It stays off until privacy notice v1.1
--      (which names viewer counts) is published and required.
--   2. public.app_post_viewer_counts: M2's body with one added condition. A
--      count is returned for another member's post only while
--      `post_viewer_counts` is on; the author always gets their own posts'
--      counts (the same figure as their Post insights). Everything else is
--      M2's: the post's visibility (app_post's rules), the threshold of 5
--      unique viewers, at most 100 posts, never a member id, never a 0.
--
-- The client needs nothing new: it shows the eye with a number only where a
-- count comes back, and the author's own posts keep theirs.

-- 1. The switch, off.
alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores', 'profile_covers', 'post_viewer_counts'));
insert into ops.feature_switches (feature, enabled) values ('post_viewer_counts', false);

-- 2. Viewer counts: other members' posts only while the switch is on.
-- As 20261231500000 wrote it, plus `and (s.author_id = v_uid or
-- ops.feature_on('post_viewer_counts'))`: while the switch is off, the only
-- posts counted are the caller's own.
create or replace function public.app_post_viewer_counts(p_posts uuid[])
returns table (post_id uuid, viewers bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_visible uuid[];
begin
  if pg_catalog.cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  -- What the caller may see: the rules of app_post (visible_members reads the caller's blocks).
  -- Another member's post only while the post_viewer_counts switch is on; the author's own always.
  select coalesce(pg_catalog.array_agg(s.id), '{}') into v_visible
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.id = any (p_posts) and s.deleted_at is null and v_uid is not null
    and (s.author_id = v_uid or ops.feature_on('post_viewer_counts'));
  return query
  select c.post_id, c.viewers
  from social.post_viewer_counts(v_visible) c
  where c.viewers >= 5;
end;
$$;
comment on function public.app_post_viewer_counts(uuid[]) is 'Unique viewers of up to 100 posts the signed-in member may see (live, by a visible member: no block either way, not suspended, not hidden), only at 5 viewers or more; nothing for any other post. Another member''s post is counted only while the post_viewer_counts switch is on; the author always gets their own. Viewers, not views. Never a member id (UX-23, decision F3, 20261231500000; switch, 20261231600000).';
revoke all on function public.app_post_viewer_counts(uuid[]) from public, anon;
grant execute on function public.app_post_viewer_counts(uuid[]) to authenticated;
