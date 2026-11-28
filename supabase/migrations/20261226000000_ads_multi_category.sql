-- UX-004-05 sponsored distribution: one campaign, several approved commercial
-- categories. Review guide: docs/design/ux-004/UX-004-05-sponsored.md.
--
-- This extends the existing managed advertising (20261208000000 and later);
-- it is not a new ad engine. A campaign already keeps its commercial
-- categories as a list (ads.campaigns.categories, text[]), and matching
-- (ads.choose) already treats the list as "any of": a declared commercial
-- preference in ANY of the campaign's categories first, then the
-- non-sensitive topic of the post, then a non-personalized ad if the campaign
-- allows it. Every existing campaign keeps its categories unchanged; no data
-- moves. What this migration adds:
--
-- 1. Sensitive categories can never be approved or attached. Today the
--    reviewed list (ads.categories) simply leaves them out. Now a check on the
--    list refuses any category about health, religion, politics, sexuality or
--    dating, ethnicity, finance hardship, alcohol, gambling, weapons, private
--    engagement activity and the other prohibited attributes
--    (ads.category_is_sensitive), and the targeting trigger refuses them on a
--    campaign or an advertiser with its own error (sensitive_ad_category),
--    before it checks the list. The list stays the approval: a category is
--    approved when it is on the reviewed list, and only a reviewed migration
--    can add one.
-- 2. A campaign's categories are kept once each, in the order chosen
--    (duplicates collapse on save), so nothing can be counted twice.
-- 3. Attribution, once: each served ad that matched a declared preference
--    records the ONE category it matched (ads.impressions.matched_category,
--    the member's chosen category that comes first in the list order, the
--    same one "Why this ad" names). A member who chose several of the
--    campaign's categories is still one recipient: one row per served ad,
--    the same per-campaign and per-member daily caps, one view, one click.
--    Recorded once and never rewritten, like every observation.
-- 4. Reporting by category: the campaign report lists the campaign's
--    categories and splits preference delivery by the category matched. The
--    split adds up exactly to the preference delivery; the eligible audience
--    and reach count each member once. The advertiser's own report withholds
--    every category figure under 10, like the rest of it.
--
-- Unchanged: the frequency controls (6 a day per member, a campaign at most 3
-- a day, one every 20 seconds per slot), the Sponsored label and "Why this
-- ad", preferences, exclusions (excluding any one of a campaign's categories
-- still excludes the whole campaign), hiding, reporting, verified
-- conversions (per campaign and month) and the simulated revenue
-- attribution. No real payments.

-- ---------------------------------------------------------------------------
-- 1. Sensitive categories

create function ads.category_is_sensitive(p_slug text, p_label text default null)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_slug, '') || ' ' || coalesce(p_label, '') ~* (
    '(health|wellness|medic|pharma|clinic|therap|diet|weight|mental'
    || '|faith|relig|church|mosque|temple|spiritual|prayer'
    || '|politic|election|partisan|campaign_issue'
    || '|dating|sexual|sexuality|lgbt|gender|adult'
    || '|ethnic|racial|nationality|immigra|caste'
    || '|disab|pregnan|fertility'
    || '|debt|loan|payday|credit|bankrupt|crypto|insur'
    || '|alcohol|liquor|gambl|betting|casino|tobacco|vape|cannabis'
    || '|weapon|firearm|union|criminal'
    || '|engagement|browsing|viewed|follower|activity)');
$$;
comment on function ads.category_is_sensitive(text, text) is 'Whether a commercial category is about a sensitive or prohibited attribute (health, religion, politics, sexuality or dating, ethnicity, finance hardship, alcohol, gambling, weapons, private engagement activity and so on). Such a category can never be on the reviewed list or attached to a campaign or advertiser.';

alter table ads.categories add constraint categories_not_sensitive check (not ads.category_is_sensitive(slug, label));
comment on table ads.categories is 'The reviewed (approved) commercial categories. A sensitive or prohibited category can never be added (categories_not_sensitive), so none can be targeted. Only a reviewed migration adds one.';

-- Only reviewed, non-sensitive categories (each once), and never sensitive
-- content topics, on a campaign or advertiser.
create or replace function ads.check_targeting()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  t text;
begin
  -- Each category once, in the order chosen.
  new.categories := coalesce((select pg_catalog.array_agg(u.t order by u.o)
                              from (select x.t, min(x.o) as o from unnest(new.categories) with ordinality x(t, o) group by x.t) u), '{}');
  foreach t in array new.categories loop
    if ads.category_is_sensitive(t) then
      raise exception 'sensitive_ad_category' using errcode = 'P0001', detail = 'Sensitive or prohibited categories are never used for ads.';
    end if;
    if not exists (select 1 from ads.categories c where c.slug = t) then
      raise exception 'invalid_ad_category' using errcode = 'P0001', detail = 'Choose commercial categories from the list.';
    end if;
  end loop;
  if tg_table_name = 'campaigns' then
    new.context_topics := coalesce((select pg_catalog.array_agg(u.t order by u.o)
                                    from (select x.t, min(x.o) as o from unnest(new.context_topics) with ordinality x(t, o) group by x.t) u), '{}');
    foreach t in array new.context_topics loop
      if ads.topic_is_sensitive(t) or not exists (select 1 from social.topics s where s.slug = t) then
        raise exception 'invalid_topic' using errcode = 'P0001', detail = 'Faith and health content is never used for ads.';
      end if;
    end loop;
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

-- Existing campaigns keep their categories; any repeated entry collapses to one.
update ads.campaigns set categories = categories
where cardinality(categories) <> (select count(distinct t) from unnest(categories) t);

comment on column ads.campaigns.categories is 'The campaign''s approved commercial categories, one or more, each once. A member matches when they chose ANY of them (and excluded none of them); they are still one recipient.';

-- ---------------------------------------------------------------------------
-- 2. Attribution: the one category a served ad matched

alter table ads.impressions add column matched_category text references ads.categories (slug);
comment on column ads.impressions.matched_category is 'For an ad served because of a declared commercial preference: the one campaign category it matched (the member''s chosen category that comes first in the list). Null for contextual and non-personalized ads.';

-- Earlier preference serves: the category is the one whose label was recorded.
update ads.impressions i set matched_category = k.slug
from ads.campaigns c, ads.categories k
where i.match = 'preference' and i.matched_category is null and c.id = i.campaign_id
  and k.label = i.matched and k.slug = any (c.categories)
  and (select count(*) from ads.categories k2 where k2.label = k.label) = 1;

create or replace function ads.impressions_once()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'impressions are kept for reporting';
  end if;
  -- Only the observation columns may change, each from empty to a value once.
  -- (member_id and creator_id may also become null when an account is deleted.)
  if new.id <> old.id or new.campaign_id <> old.campaign_id or new.surface <> old.surface
     or new.post_id is distinct from old.post_id or new.match <> old.match
     or new.matched is distinct from old.matched or new.served_at <> old.served_at
     or new.matched_category is distinct from old.matched_category
     or (new.member_id is distinct from old.member_id and new.member_id is not null)
     or (new.creator_id is distinct from old.creator_id and new.creator_id is not null)
     or (old.viewed_at is not null and new.viewed_at is distinct from old.viewed_at)
     or (old.clicked_at is not null and new.clicked_at is distinct from old.clicked_at)
     or (old.feedback is not null and new.feedback is distinct from old.feedback)
     or (old.played_at is not null and new.played_at is distinct from old.played_at)
     or (old.completed_at is not null and new.completed_at is distinct from old.completed_at) then
    raise exception 'impressions: each observation is recorded once';
  end if;
  return new;
end;
$$;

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

-- ---------------------------------------------------------------------------
-- 3. Reporting by category (aggregate; each member and each served ad once)

create or replace function ads.campaign_report(p_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c ads.campaigns%rowtype;
  v_audience bigint;
begin
  select * into c from ads.campaigns where id = p_campaign;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Eligible audience: members who chose any of the campaign's categories and
  -- excluded none of it, each counted once however many they chose.
  select count(distinct p.member_id) into v_audience
  from ads.preferences p
  where p.category = any (c.categories)
    and not exists (select 1 from ads.exclusions x where x.member_id = p.member_id
                    and ((x.kind = 'category' and x.target = any (c.categories)) or (x.kind = 'campaign' and x.target = c.id::text)
                         or (x.kind = 'advertiser' and x.target = c.advertiser_id::text)));
  return (
    with i as (select * from ads.impressions where campaign_id = c.id),
    by_match as (
      select m.match,
             count(i.id) filter (where i.viewed_at is not null) as views,
             count(i.id) filter (where i.clicked_at is not null) as clicks
      from (values ('preference'), ('context'), ('general')) m(match)
      left join i on i.match = m.match
      group by m.match),
    -- Each preference serve belongs to exactly one category, so these add up
    -- to the preference delivery.
    by_category as (
      select k.slug, k.label, k.sort_order,
             count(i.id) filter (where i.viewed_at is not null) as views,
             count(i.id) filter (where i.clicked_at is not null) as clicks
      from ads.categories k
      left join i on i.matched_category = k.slug and i.match = 'preference'
      where k.slug = any (c.categories) or exists (select 1 from i i2 where i2.matched_category = k.slug)
      group by k.slug, k.label, k.sort_order)
    select pg_catalog.jsonb_build_object(
      'kind', 'actual observations',
      'minimum_group', 10,
      'eligible_audience', ads.private_count(v_audience),
      'served', (select count(*) from i),
      'impressions', (select count(*) from i where viewed_at is not null),
      'clicks', (select count(*) from i where clicked_at is not null),
      'ctr', case when (select count(*) from i where viewed_at is not null) > 0
                  then pg_catalog.round((select count(*) from i where clicked_at is not null)::numeric / (select count(*) from i where viewed_at is not null), 4) end,
      'reach', ads.private_count((select count(distinct member_id) from i where viewed_at is not null)),
      'relevant', (select count(*) from i where feedback = 'relevant'),
      'not_relevant', (select count(*) from i where feedback = 'not_relevant'),
      'hidden', (select count(*) from i where feedback = 'hidden'),
      'reported', (select count(*) from i where feedback = 'reported'),
      'by_match', (select pg_catalog.jsonb_object_agg(b.match, pg_catalog.jsonb_build_object('impressions', b.views, 'clicks', b.clicks)) from by_match b),
      'categories', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('slug', k.slug, 'label', k.label) order by u.o)
                              from unnest(c.categories) with ordinality u(slug, o) join ads.categories k on k.slug = u.slug), '[]'::jsonb),
      'by_category', coalesce((select pg_catalog.jsonb_object_agg(b.slug, pg_catalog.jsonb_build_object('label', b.label, 'impressions', b.views, 'clicks', b.clicks))
                               from by_category b), '{}'::jsonb),
      'creative_kind', c.creative_kind,
      'video_plays', (select count(*) from i where played_at is not null),
      'video_completions', (select count(*) from i where completed_at is not null),
      'content_impressions', (select count(*) from i where viewed_at is not null and surface = 'content'),
      'feed_impressions', (select count(*) from i where viewed_at is not null and surface = 'feed'),
      'verified_conversions', coalesce((select sum(v.verified) from ads.conversions v where v.campaign_id = c.id), 0),
      'self_reported_conversions', (select sum(v.self_reported) from ads.conversions v where v.campaign_id = c.id),
      'advertiser_satisfaction', (select f.satisfaction from ads.advertiser_feedback f where f.campaign_id = c.id),
      'simulated_revenue_cents', coalesce((select sum(r.net_cents) from ads.revenue_attributions r where r.campaign_id = c.id), 0)));
end;
$$;

create or replace function public.app_my_campaign_report(p_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  r jsonb;
begin
  if not exists (select 1 from ads.campaigns c join ads.advertisers a on a.id = c.advertiser_id
                 where c.id = p_campaign and a.requested_by = v_uid and a.status = 'approved') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  r := ads.campaign_report(p_campaign);
  -- Every count about members is withheld under 10, including delivery by match
  -- and by category, and the click-through rate is withheld until there are 10
  -- impressions.
  return r - 'advertiser_satisfaction'
           || pg_catalog.jsonb_build_object(
                'served', ads.private_count((r->>'served')::bigint),
                'impressions', ads.private_count((r->>'impressions')::bigint),
                'clicks', ads.private_count((r->>'clicks')::bigint),
                'ctr', case when coalesce((r->>'impressions')::bigint, 0) >= 10 then r->'ctr' else 'null'::jsonb end,
                'video_plays', ads.private_count((r->>'video_plays')::bigint),
                'video_completions', ads.private_count((r->>'video_completions')::bigint),
                'content_impressions', ads.private_count((r->>'content_impressions')::bigint),
                'feed_impressions', ads.private_count((r->>'feed_impressions')::bigint),
                'by_match', (select pg_catalog.jsonb_object_agg(k, pg_catalog.jsonb_build_object(
                               'impressions', ads.private_count((v->>'impressions')::bigint),
                               'clicks', ads.private_count((v->>'clicks')::bigint)))
                             from pg_catalog.jsonb_each(r->'by_match') e(k, v)),
                'by_category', coalesce((select pg_catalog.jsonb_object_agg(k, pg_catalog.jsonb_build_object(
                               'label', v->'label',
                               'impressions', ads.private_count((v->>'impressions')::bigint),
                               'clicks', ads.private_count((v->>'clicks')::bigint)))
                             from pg_catalog.jsonb_each(r->'by_category') e(k, v)), '{}'::jsonb),
                'relevant', ads.private_count((r->>'relevant')::bigint),
                'not_relevant', ads.private_count((r->>'not_relevant')::bigint),
                'hidden', ads.private_count((r->>'hidden')::bigint),
                'reported', ads.private_count((r->>'reported')::bigint));
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Privileges

revoke all on all functions in schema ads from public, anon, authenticated;
