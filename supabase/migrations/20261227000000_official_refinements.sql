-- SP-UX-004 acceptance refinements to the official Splitpost account
-- (20261225000000). STAGING ONLY: held from member Production
-- (supabase/members-held-migrations.txt), like 20261225000000 and
-- 20261226000000. Founder review of staging, Nov 28, 2026.
--
-- The founder's rule: the platform account must not create financial
-- expectations or take part in member reward allocations. Two safeguards:
--
--   1. No content ads on official posts. public.app_ad_for is its
--      20261226000000 definition, unchanged, except that a post by the
--      official account gets no content ad (as a member's own post gets none).
--      Otherwise a content impression on an official post would name the
--      official account as the creator when the founder attributes campaign
--      revenue (app_founder_attribute_campaign_revenue, 20261208000000), and
--      it would receive a creator share. Feed ads, members' posts, the caps,
--      matching and every split are unchanged.
--   2. Simulated revenue never names the official account as its creator: a
--      backstop on sim.revenue_entries refuses it (official_not_a_creator),
--      whatever records it (the founder's manual entry, campaign attribution,
--      or a correction, 20261218000000).
--
-- And two profile details, system-controlled (the account can't sign in):
--
--   3. Bio "Don't just post. Get your split. Discover. Connect. Create.
--      Contribute. Earn." and link in bio https://splitpost.ca, set by
--      ops.setup_official_account (its 20261225000000 body, unchanged, plus
--      these two details) and applied here to an official account that is
--      already set up, so it needs no rerun. First-time setup is not marked
--      done (onboarded_at is untouched). Members read them through the same
--      functions as any profile (app_member_details, app_member_website),
--      which read social.visible_members, and that view includes the
--      official account (20261225000000).
--
-- Members still can't take a name that reads as Splitpost (unchanged).

-- ---------------------------------------------------------------------------
-- 1. No content ads on official posts.

create or replace function public.app_ad_for(p_surface text, p_post uuid default null)
returns table (impression_id uuid, advertiser text, headline text, body text, cta_label text, landing_url text,
               match text, matched text, placement text, creative_kind text, media_path text, media_alt text, shown_with text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_topic text;
  v_creator uuid;
  v_pick record;
  v_category text;
  v_matched text;
  v_id uuid;
begin
  if p_surface is null or p_surface not in ('content', 'feed') or (p_surface = 'content') <> (p_post is not null) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_surface = 'content' then
    select s.topic, s.author_id into v_topic, v_creator
    from social.posts s join social.visible_members m on m.id = s.author_id
    where s.id = p_post and s.deleted_at is null;
    if v_creator is null or v_creator = v_uid or social.is_official(v_creator) then
      return; -- no ad on a post the member can't see, on their own post, or on an official post
    end if;
  end if;
  -- One serve at a time per member, so parallel requests can't pass the caps.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ads.serve:' || v_uid::text, 0));
  -- The approved frequency (SP-TA-001 6.1): at most 6 ads a day for a member,
  -- the same campaign at most 3 times a day, and one every 20 seconds per slot.
  -- Per campaign, never per category: a member who chose several of a
  -- campaign's categories is one recipient.
  if (select count(*) from ads.impressions i where i.member_id = v_uid and i.served_at > pg_catalog.date_trunc('day', pg_catalog.now())) >= 6
     or exists (select 1 from ads.impressions i where i.member_id = v_uid and i.served_at > pg_catalog.now() - interval '20 seconds'
                and i.surface = p_surface and i.post_id is not distinct from p_post) then
    return;
  end if;
  select * into v_pick from ads.choose(v_uid, p_surface, v_topic);
  if v_pick.campaign_id is null then
    return;
  end if;
  v_matched := v_pick.matched;
  -- The one category a preference serve is attributed to: the member's chosen
  -- campaign category that comes first in the list (the one Why this ad names).
  if v_pick.match = 'preference' then
    select k.slug, k.label into v_category, v_matched
    from ads.campaigns c
    join ads.preferences p on p.member_id = v_uid and p.category = any (c.categories)
    join ads.categories k on k.slug = p.category
    where c.id = v_pick.campaign_id
    order by k.sort_order, k.slug
    limit 1;
  end if;
  insert into ads.impressions (campaign_id, member_id, surface, post_id, creator_id, match, matched, matched_category)
  values (v_pick.campaign_id, v_uid, p_surface, p_post, v_creator, v_pick.match, v_matched, v_category)
  returning id into v_id;
  return query
  select v_id, a.name, c.headline, c.body, c.cta_label, c.landing_url, v_pick.match, v_matched, p_surface,
         c.creative_kind, c.media_path, c.media_alt,
         (select m.display_name from social.visible_members m where m.id = v_creator)
  from ads.campaigns c join ads.advertisers a on a.id = c.advertiser_id
  where c.id = v_pick.campaign_id;
end;
$$;
comment on function public.app_ad_for(text, uuid) is 'One ad for a surface, matched by rules (a declared commercial preference in any of the campaign''s categories, then the non-sensitive topic of the post, then a non-personalized ad if allowed), or none. Never uses content interests. Records the served ad once, with the one category it matched.';
revoke all on function public.app_ad_for(text, uuid) from public, anon;
grant execute on function public.app_ad_for(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Simulated revenue never names the official account as its creator.

do $$
begin
  if exists (select 1 from sim.revenue_entries r where social.is_official(r.creator_id)) then
    raise exception 'refused: simulated revenue already names the official Splitpost account as its creator; review those entries before applying 20261227000000';
  end if;
end $$;

create or replace function ops.official_no_creator_revenue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if social.is_official(new.creator_id) then
    raise exception 'official_not_a_creator' using errcode = 'P0001', detail = 'Splitpost''s official account never receives a creator share of revenue.';
  end if;
  return new;
end;
$$;
comment on function ops.official_no_creator_revenue() is 'Refuses simulated revenue that names the official Splitpost account as its creator (UX-004 acceptance).';
revoke all on function ops.official_no_creator_revenue() from public, anon, authenticated;
create or replace trigger revenue_entries_not_official
before insert on sim.revenue_entries
for each row execute function ops.official_no_creator_revenue();

-- ---------------------------------------------------------------------------
-- 3. The official account's bio and link in bio.

-- Server only (caller's privileges, like the other social helpers; run by the
-- owner-only setup and by this migration): sets the official account's bio
-- and link in bio. Leaves every other detail as it is and never marks
-- first-time setup done.
create or replace function social.set_official_bio_and_link(p_user uuid)
returns void
language sql
set search_path = ''
as $$
  insert into social.profile_details as d (user_id, bio, website)
  select o.user_id, 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.', 'https://splitpost.ca'
  from social.official_account o
  where o.id and o.user_id = p_user
  on conflict (user_id) do update set bio = excluded.bio, website = excluded.website, updated_at = pg_catalog.now();
$$;
comment on function social.set_official_bio_and_link(uuid) is 'Server only: the official Splitpost account''s system-controlled bio and link in bio (https://splitpost.ca). Does nothing for any other account.';
revoke all on function social.set_official_bio_and_link(uuid) from public, anon, authenticated, service_role;

create or replace function ops.setup_official_account(p_user uuid, p_actor text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing uuid;
  v_post uuid;
begin
  if p_actor is null or char_length(p_actor) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'setup refused: give a label for who is running it (no email address)';
  end if;
  select o.user_id into v_existing from social.official_account o where o.id;
  if v_existing is not null and v_existing is distinct from p_user then
    raise exception 'setup refused: a different account is already the official account';
  end if;
  if v_existing is null then
    if p_user is null or not exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) then
      raise exception 'setup refused: no confirmed account with that id';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_user) then
      raise exception 'setup refused: the account has no profile yet';
    end if;
    if exists (select 1 from ops.member_access a where a.user_id = p_user) then
      raise exception 'setup refused: that account is or was a pilot member; create an account used only for Splitpost';
    end if;
    if exists (select 1 from social.posts s where s.author_id = p_user)
       or exists (select 1 from social.comments c where c.author_id = p_user)
       or exists (select 1 from social.follows f where p_user in (f.follower_id, f.creator_id))
       or exists (select 1 from social.follow_events e where p_user in (e.follower_id, e.creator_id))
       or exists (select 1 from social.clique_members c where p_user in (c.fan_id, c.creator_id))
       or exists (select 1 from sim.points_ledger l where p_user in (l.member_id, l.creator_id))
       or exists (select 1 from ops.registrations r where r.user_id = p_user or r.referrer_id = p_user) then
      raise exception 'setup refused: that account already has activity; create an account used only for Splitpost';
    end if;
    if exists (select 1 from public.profiles p where p.username = 'splitpost' and p.id <> p_user) then
      raise exception 'setup refused: the username splitpost is taken by another account';
    end if;
    insert into social.official_account (user_id, set_up_by) values (p_user, p_actor);
  end if;

  update public.profiles set username = 'splitpost', display_name = 'Splitpost' where id = p_user;
  -- The bio and link in bio, system-controlled (never marks first-time setup done).
  perform social.set_official_bio_and_link(p_user);

  -- Nobody signs in as the official account (where Supabase Auth's column exists).
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute 'update auth.users set banned_until = $2 where id = $1' using p_user, '2999-12-31 00:00:00+00'::timestamptz;
  end if;

  -- The welcome post, once (the founder-approved principles).
  select o.post_id into v_post from social.official_posts o where o.kind = 'welcome' and o.withdrawn_at is null;
  if v_post is null then
    insert into social.posts (author_id, body)
    values (p_user, e'Welcome to Splitpost. Here is how it works:\n\n'
                 || e'Discover: Find valuable content and people who share your interests.\n'
                 || e'Connect: Build meaningful relationships through following and your Clique.\n'
                 || e'Create: Share your knowledge, creativity and experiences.\n'
                 || e'Contribute: Help others grow through meaningful engagement, sharing and genuine referrals.\n'
                 || e'Earn: Understand how eligible contributions, qualification, review and rewards allocation work together.\n\n'
                 || 'You follow Splitpost for updates. You can unfollow any time.')
    returning id into v_post;
    insert into social.official_posts (post_id, kind, audience) values (v_post, 'welcome', '{}'::jsonb);
    insert into ops.official_actions (action, actor, post_id, kind, recipients) values ('published', p_actor, v_post, 'welcome', 0);
  end if;
  insert into ops.official_actions (action, actor) values (case when v_existing is null then 'account_set_up' else 'account_refreshed' end, p_actor);
  return v_post;
end;
$$;
comment on function ops.setup_official_account(uuid, text) is 'Owner only (the founder, SQL Editor): makes a new, unused, confirmed account the official Splitpost account (@splitpost, "Splitpost"), sets its bio and link in bio (https://splitpost.ca), disables its sign-in and publishes the welcome post once. Rerunning it for the same account refreshes the name, bio and link. Recorded in ops.official_actions.';
revoke all on function ops.setup_official_account(uuid, text) from public, anon, authenticated, service_role;

-- The official account already set up (staging): the same details, once.
do $$
begin
  perform social.set_official_bio_and_link(o.user_id) from social.official_account o where o.id;
end $$;
