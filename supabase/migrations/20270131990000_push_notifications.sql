-- Phone notifications (founder approval of the screens, Dec 29, 2026: "Build notifications"). Additive only; behind one
-- new switch, push_notifications, created OFF. It stays off until the Member Privacy Notice that covers notifications
-- (1.7 or later) is published and required; turning it on is the founder's separate step.
--
--   1. The switch push_notifications (off), named by public.app_features (20270131980000's body plus the new name).
--   2. ops.push_devices: the browsers a member asked us to notify. The address comes from the phone's own push service
--      (Google, Apple, Mozilla or Microsoft; nothing else is accepted) with the two public keys messages are encrypted to.
--      ops.push_members: the member's choices, their time zone, and how far their notifications have been sent.
--      ops.push_settings: the worker's public key, which a browser needs to subscribe. All closed to members.
--   3. public.app_push_state, app_push_save, app_push_device_add and app_push_device_remove: the member's own settings and
--      devices only. Removing a device works whatever the switch says, so signing out always stops notifications.
--   4. public.svc_push_claim and svc_push_gone, for the push-notifications Edge Function's worker only.
--
-- What is sent comes from social.activity_items (Activity's own list: never the member's own activity, deleted or hidden
-- content, muted conversations, suspended or departed members). A claim also checks, for the member it writes to: active,
-- unsuspended, every required document accepted, a privacy notice that covers notifications accepted; and for each
-- item: no block either way, the actor not muted, the post not hidden, not already seen or read in Activity, under an
-- hour old. Someone's Clique is never mentioned: nothing here reads it.
--
-- Each window of time is claimed once and the claim is recorded before anything is sent, so a failed send is never
-- repeated: a notification may be missed (it is still in Activity), never sent twice.
--
-- Points, rewards, views and ledgers: nothing here reads or writes them.
--
-- Rollback: first, switch push_notifications off (nothing more is sent or offered). Full removal:
-- scripts/db/staging-rollback-push-notifications.sql.

-- ---------------------------------------------------------------------------
-- 1. The switch.

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('push_notifications' = any (v_list)) then
    v_list := v_list || 'push_notifications'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('push_notifications', false) on conflict (feature) do nothing;

-- The app's switch list: 20270131980000's body, plus push_notifications.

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
    'taxonomy_delegated_review', ops.feature_on('taxonomy_delegated_review'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    -- 20270116000000: legacy content awards retired (the app then shows no legacy award text, schedule or daily limit).
    'legacy_content_retired', sim.legacy_content_retired(),
    -- 20270117000000: the rewards consolidation acts (it is applied and the handover is recorded).
    'rewards_consolidated', sim.legacy_content_retired(),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false))
    -- 20270126000000: SP-UX-002 v1.3 switches (all off until each release is approved).
    || pg_catalog.jsonb_build_object(
    'ux13_navigation', ops.feature_on('ux13_navigation'),
    'ux13_post_layout', ops.feature_on('ux13_post_layout'),
    'ux13_three_topics', ops.feature_on('ux13_three_topics'),
    'ux13_my_interests', ops.feature_on('ux13_my_interests'),
    'ux13_discover', ops.feature_on('ux13_discover'),
    'ux13_home_suggestions', ops.feature_on('ux13_home_suggestions'),
    'ux13_layout', ops.feature_on('ux13_layout'),
    'ux13_feedback', ops.feature_on('ux13_feedback'),
    'feedback_recognition', ops.feature_on('feedback_recognition'),
    'community_champions', ops.feature_on('community_champions'))
    -- 20270126900000: SP-PRODUCT-003 v3.1 Package A switches (all off until the founder turns each on).
    || pg_catalog.jsonb_build_object(
    'my_split_tabs', ops.feature_on('my_split_tabs'),
    'membership_interest', ops.feature_on('membership_interest'),
    'repost_mutes', ops.feature_on('repost_mutes'))
    -- 20270127100000: SP-PRODUCT-003 v3.1 Package C (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'reactions', ops.feature_on('reactions'))
    -- 20270127200000: SP-PRODUCT-003 v3.1 Package D (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'conversations', ops.feature_on('conversations'))
    -- 20270127300000: SP-PRODUCT-003 v3.1 Package E (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'activity_centre', ops.feature_on('activity_centre'))
    -- 20270127400000: SP-PRODUCT-003 v3.1 Package F (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'pilot_split', ops.feature_on('pilot_split'))
    -- 20270127700000: SP-PRODUCT-004 v1.1, the member's own posts in Home (off until turned on).
    || pg_catalog.jsonb_build_object(
    'home_own_posts', ops.feature_on('home_own_posts'))
    -- 20270127800000: SP-PRODUCT-004 v1.1 interface switches (off until turned on).
    || pg_catalog.jsonb_build_object(
    'profile_grid', ops.feature_on('profile_grid'),
    'composer_v2', ops.feature_on('composer_v2'))
    -- 20270127900000: SP-PRODUCT-004 v1.1 recorded @mentions in Notifications (off until turned on).
    || pg_catalog.jsonb_build_object(
    'mentions', ops.feature_on('mentions'))
    -- 20270128000000: SP-PRODUCT-004 v1.1 Phase 2, the new visual system (off until turned on).
    || pg_catalog.jsonb_build_object(
    'design_v2', ops.feature_on('design_v2'))
    -- 20270128100000: SP-PRODUCT-004 v1.1 Phase 3 take switches (off until turned on).
    || pg_catalog.jsonb_build_object(
    'take_v2', ops.feature_on('take_v2'),
    'take_capture', ops.feature_on('take_capture'))
    -- 20270128200000: SP-PRODUCT-004 v1.1 creator styling (off until turned on).
    || pg_catalog.jsonb_build_object(
    'creator_styling', ops.feature_on('creator_styling'))
    -- 20270128300000: SP-PRODUCT-004 v1.1 sequenced takes (off until turned on).
    || pg_catalog.jsonb_build_object(
    'take_sequencing', ops.feature_on('take_sequencing'))
    -- 20270128500000: SP-PRODUCT-004, the live camera's rollback switch (created on for Staging).
    || pg_catalog.jsonb_build_object(
    'live_camera', ops.feature_on('live_camera'))
    -- 20270128600000: SP-PRODUCT-004, muted video autoplay (created off).
    || pg_catalog.jsonb_build_object(
    'video_autoplay', ops.feature_on('video_autoplay'))
    -- 20270129000000: SP-PRODUCT-005 interface switches (created off).
    || pg_catalog.jsonb_build_object(
    'reaction_identity', ops.feature_on('reaction_identity'),
    'profile_reactions', ops.feature_on('profile_reactions'),
    'activity_feed', ops.feature_on('activity_feed'))
    -- 20270129200000: SP-PRODUCT-005 program switches (created off).
    || pg_catalog.jsonb_build_object(
    'live_points', ops.feature_on('live_points'),
    'reaction_permanence', ops.feature_on('reaction_permanence'),
    'split_journey', ops.feature_on('split_journey'),
    'champions_periods', ops.feature_on('champions_periods'),
    'guide_v2', ops.feature_on('guide_v2'),
    'founder_intelligence', ops.feature_on('founder_intelligence'))
    -- 20270129800000: SP-PRODUCT-005 B3.5, @mentions in the text pieces of sequenced reactions (created off).
    || pg_catalog.jsonb_build_object(
    'sequenced_mentions', ops.feature_on('sequenced_mentions'))
    -- 20270130500000: SP-PRODUCT-007 visual first (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'visual_first', ops.feature_on('visual_first'))
    -- 20270131100000: the premium redesign, PR A (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'design_v3', ops.feature_on('design_v3'))
    -- 20270131980000: Splitpost v8.3, photos in comments (created off; on only once Privacy Notice 1.6 is published).
    || pg_catalog.jsonb_build_object(
    'comment_photos', ops.feature_on('comment_photos'))
    -- 20270131990000: phone notifications (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'push_notifications', ops.feature_on('push_notifications'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Devices, choices and the public key.

-- The push services a browser can hand us an address for, and nothing else: the worker sends requests to these addresses.
create function ops.push_endpoint_ok(p_endpoint text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.char_length(p_endpoint) <= 1000
     and p_endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[!-~]+$';
$$;
revoke all on function ops.push_endpoint_ok(text) from public, anon, authenticated;

create table ops.push_settings (
  id boolean primary key default true check (id),
  public_key text check (public_key ~ '^B[A-Za-z0-9_-]{86}$'),
  updated_at timestamptz not null default now()
);
comment on table ops.push_settings is 'Phone notifications (20270131990000): the worker''s public key (not a secret), written by the worker. Empty until the worker first runs, and nothing is offered to members before that.';
insert into ops.push_settings (id) values (true);
alter table ops.push_settings enable row level security;
revoke all on table ops.push_settings from public, anon, authenticated, service_role;

create table ops.push_members (
  member_id uuid primary key references public.profiles (id) on delete cascade,
  reactions boolean not null default true,
  comments boolean not null default true,
  mentions boolean not null default true,
  likes boolean not null default true,
  follows boolean not null default true,
  posts boolean not null default false,
  quiet_hours boolean not null default true,
  show_words boolean not null default true,
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  instant_through timestamptz not null default now(),
  digest_through timestamptz not null default now(),
  digest_day date,
  hour_started timestamptz not null default now(),
  hour_sent integer not null default 0 check (hour_sent >= 0),
  updated_at timestamptz not null default now()
);
comment on table ops.push_members is 'Phone notifications (20270131990000): what a member chose to hear about, their time zone (for quiet hours and the daily summary), and how far their notifications have been sent.';
create index push_members_by_turn on ops.push_members (instant_through);
alter table ops.push_members enable row level security;
revoke all on table ops.push_members from public, anon, authenticated, service_role;

create table ops.push_devices (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (ops.push_endpoint_ok(endpoint)),
  p256dh text not null check (p256dh ~ '^B[A-Za-z0-9_-]{86}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
comment on table ops.push_devices is 'Phone notifications (20270131990000): the browsers a member asked us to notify: the push service''s address and the public keys messages are encrypted to. One member per browser: whoever turned notifications on there last.';
create index push_devices_by_member on ops.push_devices (member_id, seen_at desc);
alter table ops.push_devices enable row level security;
revoke all on table ops.push_devices from public, anon, authenticated, service_role;

-- Whether a member accepted a Member Privacy Notice that covers notifications (1.7 or later), whatever is required now.
create function ops.push_notice_accepted(p_member uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from ops.policy_acceptances a
    cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
    where a.user_id = p_member and a.document = 'privacy'
      and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 7)));
$$;
revoke all on function ops.push_notice_accepted(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The member's own settings and devices.

create function public.app_push_state(p_endpoint text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_key text;
  v_row ops.push_members%rowtype;
begin
  select s.public_key into v_key from ops.push_settings s where s.id;
  if not ops.feature_on('push_notifications') or v_key is null or not ops.push_notice_accepted(v_uid) then
    return pg_catalog.jsonb_build_object('available', false);
  end if;
  select * into v_row from ops.push_members m where m.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'available', true,
    'public_key', v_key,
    'this_device', p_endpoint is not null and exists (select 1 from ops.push_devices d where d.member_id = v_uid and d.endpoint = p_endpoint),
    'reactions', coalesce(v_row.reactions, true),
    'comments', coalesce(v_row.comments, true),
    'mentions', coalesce(v_row.mentions, true),
    'likes', coalesce(v_row.likes, true),
    'follows', coalesce(v_row.follows, true),
    'posts', coalesce(v_row.posts, false),
    'quiet_hours', coalesce(v_row.quiet_hours, true),
    'show_words', coalesce(v_row.show_words, true));
end;
$$;
comment on function public.app_push_state(text) is 'Phone notifications (20270131990000): whether they are available to the caller, the public key a browser subscribes with, the caller''s choices, and whether the given browser address is registered to the caller.';
revoke all on function public.app_push_state(text) from public, anon;
grant execute on function public.app_push_state(text) to authenticated;

create function public.app_push_save(p_reactions boolean default null, p_comments boolean default null, p_mentions boolean default null,
                                     p_likes boolean default null, p_follows boolean default null, p_posts boolean default null,
                                     p_quiet_hours boolean default null, p_show_words boolean default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('push_notifications') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  insert into ops.push_members (member_id) values (v_uid) on conflict (member_id) do nothing;
  update ops.push_members m
  set reactions = coalesce(p_reactions, m.reactions), comments = coalesce(p_comments, m.comments), mentions = coalesce(p_mentions, m.mentions),
      likes = coalesce(p_likes, m.likes), follows = coalesce(p_follows, m.follows), posts = coalesce(p_posts, m.posts),
      quiet_hours = coalesce(p_quiet_hours, m.quiet_hours), show_words = coalesce(p_show_words, m.show_words),
      updated_at = pg_catalog.now()
  where m.member_id = v_uid;
end;
$$;
comment on function public.app_push_save(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) is 'Phone notifications (20270131990000): the caller changes what they hear about. A choice left out keeps its value.';
revoke all on function public.app_push_save(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.app_push_save(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) to authenticated;

create function public.app_push_device_add(p_endpoint text, p_p256dh text, p_auth text, p_time_zone text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_zone text;
begin
  if not ops.feature_on('push_notifications') or not ops.push_notice_accepted(v_uid) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if ops.push_endpoint_ok(p_endpoint) is not true or coalesce(p_p256dh, '') !~ '^B[A-Za-z0-9_-]{86}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- A name the database doesn't know (or none) reads as UTC rather than refusing the phone.
  select z.name into v_zone from pg_catalog.pg_timezone_names z where z.name = p_time_zone;
  -- The member's row first: it also makes two adds of one member take turns.
  insert into ops.push_members (member_id, time_zone) values (v_uid, coalesce(v_zone, 'UTC'))
  on conflict (member_id) do update set time_zone = coalesce(v_zone, ops.push_members.time_zone);
  -- The first device: nothing from before it is ever sent.
  if not exists (select 1 from ops.push_devices d where d.member_id = v_uid) then
    update ops.push_members set instant_through = pg_catalog.now(), digest_through = pg_catalog.now() where member_id = v_uid;
  end if;
  insert into ops.push_devices (member_id, endpoint, p256dh, auth) values (v_uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set created_at = case when ops.push_devices.member_id = excluded.member_id then ops.push_devices.created_at else pg_catalog.now() end,
        member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth, seen_at = pg_catalog.now();
  -- At most 10: the ones used longest ago go.
  delete from ops.push_devices d
  where d.member_id = v_uid
    and d.id not in (select k.id from ops.push_devices k where k.member_id = v_uid
                     order by (k.endpoint = p_endpoint) desc, k.seen_at desc, k.id limit 10);
end;
$$;
comment on function public.app_push_device_add(text, text, text, text) is 'Phone notifications (20270131990000): registers the caller''s browser (or refreshes it, or moves it from the account that used it before). At most 10 per member.';
revoke all on function public.app_push_device_add(text, text, text, text) from public, anon;
grant execute on function public.app_push_device_add(text, text, text, text) to authenticated;

-- Any signed-in account, whatever the switch, its membership or the documents it still has to accept: turning
-- notifications off always works, and it can only ever remove the caller's own devices.
create function public.app_push_device_remove(p_endpoint text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  delete from ops.push_devices d where d.member_id = v_uid and (p_endpoint is null or d.endpoint = p_endpoint);
end;
$$;
comment on function public.app_push_device_remove(text) is 'Phone notifications (20270131990000): the caller''s browser is forgotten, or every one of theirs when none is named (signing out everywhere). Works while the switch is off, so signing out always stops notifications.';
revoke all on function public.app_push_device_remove(text) from public, anon;
grant execute on function public.app_push_device_remove(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The worker.

-- "2 reactions and 1 comment": the counts above zero, in the order given, as one phrase.
create function ops.push_counts(p_counts integer[], p_one text[], p_many text[])
returns text
language sql
immutable
set search_path = ''
as $$
  with parts as (
    select pg_catalog.array_agg(c.n || ' ' || case when c.n = 1 then p_one[c.i] else p_many[c.i] end order by c.i) as x
    from unnest(p_counts) with ordinality as c(n, i) where c.n > 0
  )
  select case pg_catalog.cardinality(x) when 1 then x[1]
              else pg_catalog.array_to_string(x[1:pg_catalog.cardinality(x) - 1], ', ') || ' and ' || x[pg_catalog.cardinality(x)] end
  from parts where x is not null;
$$;
revoke all on function ops.push_counts(integer[], text[], text[]) from public, anon, authenticated;

-- Someone's words on one line, at most 120 characters. Null when there are none.
create function ops.push_words(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when t = '' then null when pg_catalog.char_length(t) > 120 then pg_catalog.rtrim(pg_catalog.left(t, 119)) || '…' else t end
  from (select pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')) as t) x;
$$;
revoke all on function ops.push_words(text) from public, anon, authenticated;

-- Whether a member may be told about someone: no block either way, and not muted.
create function ops.push_person_ok(p_member uuid, p_actor uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not exists (select 1 from social.blocks b where (b.blocker_id = p_member and b.blocked_id = p_actor) or (b.blocker_id = p_actor and b.blocked_id = p_member))
     and not exists (select 1 from social.mutes u where u.member_id = p_member and u.creator_id = p_actor);
$$;
revoke all on function ops.push_person_ok(uuid, uuid) from public, anon, authenticated;

-- Whether a member may be told about an Activity item: the person, a post that is not hidden, and not read already.
create function ops.push_item_ok(p_member uuid, p_kind text, p_at timestamptz, p_actor uuid, p_post uuid, p_comment uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select ops.push_person_ok(p_member, p_actor)
     and not exists (select 1 from social.posts s where s.id = p_post and (s.deleted_at is not null or s.hidden_at is not null))
     and not exists (select 1 from social.activity_item_reads r
                     where r.member_id = p_member and r.item_key = social.activity_item_key(p_kind, p_at, p_actor, p_post, p_comment));
$$;
revoke all on function ops.push_item_ok(uuid, text, timestamptz, uuid, uuid, uuid) from public, anon, authenticated;

create function public.svc_push_claim(p_public_key text, p_members integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m ops.push_members%rowtype;
  v_out jsonb := '[]'::jsonb;
  v_devices jsonb;
  v_messages jsonb;
  -- Up to 15 seconds ago, so an item whose transaction is still finishing is not skipped over.
  v_cut timestamptz := pg_catalog.now() - interval '15 seconds';
  v_local timestamp;
  v_quiet boolean;
  v_seen timestamptz;
  v_n integer;
  v_c integer[];
  v_text text;
begin
  if coalesce(p_public_key, '') !~ '^B[A-Za-z0-9_-]{86}$' or p_members is null or p_members not between 1 and 500 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update ops.push_settings set public_key = p_public_key, updated_at = pg_catalog.now() where id and public_key is distinct from p_public_key;
  if not ops.feature_on('push_notifications') then
    return pg_catalog.jsonb_build_object('state', 'off', 'sends', v_out);
  end if;

  for v_m in
    select m.* from ops.push_members m
    where m.instant_through < v_cut and exists (select 1 from ops.push_devices d where d.member_id = m.member_id)
    order by m.instant_through
    limit p_members
    for update of m skip locked
  loop
    -- Stop in good time for the schedule's 20 second limit; whoever is left goes first on the next run.
    exit when pg_catalog.clock_timestamp() > pg_catalog.now() + interval '6 seconds';

    -- Someone who can't use Splitpost now hears nothing, and nothing is saved up for later.
    if not exists (select 1 from ops.member_access a where a.user_id = v_m.member_id and a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()))
       or not exists (select 1 from social.visible_members v where v.id = v_m.member_id)
       or ops.policies_outstanding(v_m.member_id) or not ops.push_notice_accepted(v_m.member_id) then
      update ops.push_members set instant_through = v_cut, digest_through = v_cut where member_id = v_m.member_id;
      continue;
    end if;

    v_messages := '[]'::jsonb;
    v_local := pg_catalog.now() at time zone v_m.time_zone;
    v_quiet := v_m.quiet_hours and (extract(hour from v_local) >= 22 or extract(hour from v_local) < 8);
    if v_m.hour_started < pg_catalog.now() - interval '1 hour' then
      v_m.hour_started := pg_catalog.now();
      v_m.hour_sent := 0;
    end if;
    -- Everything up to here was already looked at in Activity.
    select greatest((select s.seen_at from social.activity_seen s where s.member_id = v_m.member_id),
                    (select r.read_through from social.activity_read r where r.member_id = v_m.member_id), '-infinity'::timestamptz) into v_seen;

    -- Right away: reactions, comments, replies and mentions.
    if not v_quiet and (v_m.reactions or v_m.comments or v_m.mentions) then
      with items as (
        select i.*, a.display_name, ops.push_words(i.excerpt) as words
        from social.activity_items(v_m.member_id, null, 200) i
        join social.visible_members a on a.id = i.actor_id
        where i.at > greatest(v_m.instant_through, v_seen, pg_catalog.now() - interval '1 hour') and i.at <= v_cut
          and ((i.kind = 'take' and v_m.reactions) or (i.kind in ('comment', 'reply') and v_m.comments) or (i.kind = 'mention' and v_m.mentions))
          and ops.push_item_ok(v_m.member_id, i.kind, i.at, i.actor_id, i.post_id, i.comment_id)
      )
      select pg_catalog.count(*)::integer,
             array[pg_catalog.count(*) filter (where kind = 'take'), pg_catalog.count(*) filter (where kind in ('comment', 'reply')),
                   pg_catalog.count(*) filter (where kind = 'mention')]::integer[],
             pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'title', pg_catalog.left(display_name, 60) || case kind when 'take' then ' reacted to your post' when 'reply' then ' replied to you'
                                                                      when 'comment' then ' commented' else ' mentioned you' end,
               'body', case when kind = 'take' then 'Tap to watch the reaction.'
                            when words is not null then '“' || words || '”'
                            when comment_id is not null then 'Sent a photo'
                            else 'Tap to see the post.' end,
               'url', '/app/post/' || post_id || case when comment_id is not null then '?comment=' || comment_id else '' end,
               'tag', social.activity_item_key(kind, at, actor_id, post_id, comment_id)) order by at)
      into v_n, v_c, v_messages
      from items;
      v_messages := coalesce(v_messages, '[]'::jsonb);
      if v_n > 0 and (not v_m.show_words or v_n > 3 or v_m.hour_sent + v_n > 6) then
        -- Many at once, a busy hour, or a private lock screen: one line that replaces the last one, and links to Activity.
        v_messages := pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
          'title', 'New on Splitpost',
          'body', case when v_m.show_words then ops.push_counts(v_c, array['new reaction', 'new comment', 'new mention'], array['new reactions', 'new comments', 'new mentions']) || '.'
                       else 'Tap to see what''s new.' end,
          'url', '/app/activity', 'tag', 'activity', 'silent', v_m.hour_sent >= 6));
      end if;
    end if;

    -- Once a day, from 6 in the evening where the member is: likes, reposts, new followers and new posts together.
    if not v_quiet and extract(hour from v_local) >= 18 and v_m.digest_day is distinct from v_local::date then
      select array[pg_catalog.count(*) filter (where i.kind = 'like'), pg_catalog.count(*) filter (where i.kind = 'repost'),
                   pg_catalog.count(*) filter (where i.kind = 'follow')]::integer[]
      into v_c
      from social.activity_items(v_m.member_id, null, 1000) i
      where i.at > greatest(v_m.digest_through, v_seen, pg_catalog.now() - interval '2 days') and i.at <= v_cut
        and ((i.kind in ('like', 'repost') and v_m.likes) or (i.kind = 'follow' and v_m.follows))
        and ops.push_item_ok(v_m.member_id, i.kind, i.at, i.actor_id, i.post_id, i.comment_id);
      select v_c || case when v_m.posts then pg_catalog.count(*)::integer else 0 end into v_c
      from social.posts s
      join social.follows f on f.creator_id = s.author_id and f.follower_id = v_m.member_id
      join social.visible_members a on a.id = s.author_id
      where v_m.posts and s.deleted_at is null and s.hidden_at is null and s.listable
        and s.created_at > greatest(v_m.digest_through, pg_catalog.now() - interval '2 days') and s.created_at <= v_cut
        and ops.push_person_ok(v_m.member_id, s.author_id);
      v_text := ops.push_counts(v_c, array['like', 'repost', 'new follower', 'new post from people you follow'],
                                     array['likes', 'reposts', 'new followers', 'new posts from people you follow']);
      if v_text is not null then
        v_messages := v_messages || pg_catalog.jsonb_build_object(
          'title', case when v_m.show_words then 'Your day on Splitpost' else 'New on Splitpost' end,
          'body', case when v_m.show_words then v_text || '.' else 'Tap to see what''s new.' end,
          'url', case when v_c[1] + v_c[2] + v_c[3] = 0 then '/app' else '/app/activity' end, 'tag', 'day');
      end if;
      v_m.digest_day := v_local::date;
      v_m.digest_through := v_cut;
    end if;

    v_n := pg_catalog.jsonb_array_length(v_messages);
    update ops.push_members
    set instant_through = v_cut, digest_through = v_m.digest_through, digest_day = v_m.digest_day,
        hour_started = v_m.hour_started, hour_sent = v_m.hour_sent + v_n
    where member_id = v_m.member_id;
    if v_n > 0 then
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth) order by d.id)
      into v_devices from ops.push_devices d where d.member_id = v_m.member_id;
      v_out := v_out || pg_catalog.jsonb_build_object('devices', v_devices, 'messages', v_messages);
    end if;
  end loop;
  return pg_catalog.jsonb_build_object('state', 'on', 'sends', v_out);
end;
$$;
comment on function public.svc_push_claim(text, integer) is 'Phone notifications (20270131990000), worker only: records the worker''s public key and, while the switch is on, claims the next window of each member with a device and returns what to send. Each window is claimed once.';
revoke all on function public.svc_push_claim(text, integer) from public, anon, authenticated;
grant execute on function public.svc_push_claim(text, integer) to service_role;

create function public.svc_push_gone(p_devices uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if p_devices is null or pg_catalog.cardinality(p_devices) > 5000 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  delete from ops.push_devices d where d.id = any (p_devices);
  get diagnostics n = row_count;
  return n;
end;
$$;
comment on function public.svc_push_gone(uuid[]) is 'Phone notifications (20270131990000), worker only: forgets devices whose push service says they are gone.';
revoke all on function public.svc_push_gone(uuid[]) from public, anon, authenticated;
grant execute on function public.svc_push_gone(uuid[]) to service_role;
