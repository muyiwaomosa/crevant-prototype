-- Staging only: undoes 20261226000000 (sponsored distribution to several
-- categories, UX-004-05). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-ads-multi-category-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ads-multi-category.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING ADS MULTI CATEGORY' -f ...
--
-- Restores the targeting trigger, the observation guard, ad serving and the
-- campaign reports exactly as 20261208000000, 20261209000000, 20261211000000
-- and 20261214000000 left them; drops the sensitive-category check and its
-- function and the served ads' matched category (the per-category split of
-- staging test delivery goes with it; every served ad, view, click,
-- preference and campaign stays). Campaign category lists keep any duplicate
-- removed. Removes the migration record. Refuses, changing nothing, if the
-- record is missing or a later migration exists.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING ADS MULTI CATEGORY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING ADS MULTI CATEGORY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261226000000')
     or to_regprocedure('ads.category_is_sensitive(text, text)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'ads.impressions'::regclass and attname = 'matched_category' and not attisdropped) then
    raise exception 'refused: expected objects are missing (20261226000000 ads multi category), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261226000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- As 20261208000000 left it.
create or replace function ads.check_targeting()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  t text;
begin
  foreach t in array new.categories loop
    if not exists (select 1 from ads.categories c where c.slug = t) then
      raise exception 'invalid_ad_category' using errcode = 'P0001', detail = 'Choose commercial categories from the list.';
    end if;
  end loop;
  if tg_table_name = 'campaigns' then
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

-- As 20261209000000 left it.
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

-- As 20261214000000 left it.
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
  if (select count(*) from ads.impressions i where i.member_id = v_uid and i.served_at > pg_catalog.date_trunc('day', pg_catalog.now())) >= 6
     or exists (select 1 from ads.impressions i where i.member_id = v_uid and i.served_at > pg_catalog.now() - interval '20 seconds'
                and i.surface = p_surface and i.post_id is not distinct from p_post) then
    return;
  end if;
  select * into v_pick from ads.choose(v_uid, p_surface, v_topic);
  if v_pick.campaign_id is null then
    return;
  end if;
  insert into ads.impressions (campaign_id, member_id, surface, post_id, creator_id, match, matched)
  values (v_pick.campaign_id, v_uid, p_surface, p_post, v_creator, v_pick.match, v_pick.matched)
  returning id into v_id;
  return query
  select v_id, a.name, c.headline, c.body, c.cta_label, c.landing_url, v_pick.match, v_pick.matched, p_surface,
         c.creative_kind, c.media_path, c.media_alt,
         (select m.display_name from social.visible_members m where m.id = v_creator)
  from ads.campaigns c join ads.advertisers a on a.id = c.advertiser_id
  where c.id = v_pick.campaign_id;
end;
$$;
comment on function public.app_ad_for(text, uuid) is 'One ad for a surface, matched by rules (a declared commercial preference, then the non-sensitive topic of the post, then a non-personalized ad if allowed), or none. Never uses content interests. Records the served ad. Image and video creatives come from the public ad-creatives bucket.';
revoke all on function public.app_ad_for(text, uuid) from public, anon;
grant execute on function public.app_ad_for(text, uuid) to authenticated;

-- As 20261211000000 left it.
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
  -- Eligible audience: members who chose one of the campaign's categories and excluded none of it.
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
      group by m.match)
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

-- As 20261214000000 left it.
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
  -- Every count about members is withheld under 10, including delivery by match,
  -- and the click-through rate is withheld until there are 10 impressions.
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
                'relevant', ads.private_count((r->>'relevant')::bigint),
                'not_relevant', ads.private_count((r->>'not_relevant')::bigint),
                'hidden', ads.private_count((r->>'hidden')::bigint),
                'reported', ads.private_count((r->>'reported')::bigint));
end;
$$;

alter table ads.categories drop constraint categories_not_sensitive;
drop function ads.category_is_sensitive(text, text);
alter table ads.impressions drop column matched_category;
comment on table ads.categories is 'The reviewed commercial categories. No sensitive or prohibited category is on the list, so none can be targeted.';
comment on column ads.campaigns.categories is null;
revoke all on all functions in schema ads from public, anon, authenticated;
delete from supabase_migrations.schema_migrations where version = '20261226000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: targeting, serving and reports are as before 20261226000000, the sensitive-category check and the matched category were removed, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
