-- Staging only: undoes 20261227000000 (SP-UX-004 acceptance refinements to
-- the official Splitpost account). Never run it against a Production project
-- (the migration is held from member Production).
-- Tested locally by scripts/db/rollback-official-refinements-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-official-refinements.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING OFFICIAL REFINEMENTS' -f ...
--
-- Puts back ad serving (public.app_ad_for) exactly as 20261226000000 left it
-- and the official setup (ops.setup_official_account) exactly as
-- 20261225000000 left it; drops the guard on simulated revenue; clears the
-- official account's bio and link in bio where they are still the ones
-- 20261227000000 set (its details row stays: every other field is as it was)
-- and drops the function that set them;
-- and removes the migration record. Every served ad and every revenue entry is
-- kept. Refuses, changing nothing, if the record is missing or a later
-- migration exists.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING OFFICIAL REFINEMENTS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING OFFICIAL REFINEMENTS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261227000000')
     or to_regprocedure('ops.official_no_creator_revenue()') is null
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.revenue_entries'::regclass and tgname = 'revenue_entries_not_official') then
    raise exception 'refused: expected objects are missing (20261227000000 official refinements), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261227000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- As 20261226000000 left it.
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
    if v_creator is null or v_creator = v_uid then
      return; -- no ad on a post the member can't see, or on their own post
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

-- As 20261225000000 left it.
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
comment on function ops.setup_official_account(uuid, text) is 'Owner only (the founder, SQL Editor): makes a new, unused, confirmed account the official Splitpost account (@splitpost, "Splitpost"), disables its sign-in and publishes the welcome post once. Rerunning it for the same account refreshes the name. Recorded in ops.official_actions.';
revoke all on function ops.setup_official_account(uuid, text) from public, anon, authenticated, service_role;

drop trigger revenue_entries_not_official on sim.revenue_entries;
drop function ops.official_no_creator_revenue();
drop function social.set_official_bio_and_link(uuid);

-- The bio and link in bio 20261227000000 gave the official account.
update social.profile_details d
set bio = case when d.bio = 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.' then null else d.bio end,
    website = case when d.website = 'https://splitpost.ca' then null else d.website end,
    updated_at = pg_catalog.now()
from social.official_account o
where o.id and d.user_id = o.user_id
  and (d.bio = 'Don''t just post. Get your split. Discover. Connect. Create. Contribute. Earn.' or d.website = 'https://splitpost.ca');

delete from supabase_migrations.schema_migrations where version = '20261227000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: ad serving and the official setup are as before 20261227000000, the guard on simulated revenue and the official bio and link in bio were removed, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
