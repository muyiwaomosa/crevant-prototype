-- Staging only: undoes 20261231920000 (SP-UX-002 UX-47 build B, the ads
-- campaign lifecycle and total delivery limit). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-ads-lifecycle-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ads-lifecycle.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING ADS LIFECYCLE' -f ...
--
-- Restores ads.choose exactly as 20261212000000 wrote it, and
-- public.app_founder_save_campaign and the two-argument
-- public.app_founder_set_campaign_status exactly as 20261209000000 wrote them
-- (with their comments and privileges); removes the three-argument status
-- change, public.app_founder_ads_lifecycle, the serving trigger for the
-- delivery limit, the status log and ads.campaigns.delivery_limit; and
-- removes the migration record. Every advertiser, campaign (with its status),
-- impression and observation is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, a campaign has a delivery limit, or the status
-- log holds any entry (both would be lost: they are kept).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING ADS LIFECYCLE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING ADS LIFECYCLE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231920000')
     or to_regclass('ads.campaign_status_events') is null
     or to_regprocedure('public.app_founder_set_campaign_status(uuid, text, text)') is null
     or to_regprocedure('public.app_founder_ads_lifecycle()') is null
     or to_regprocedure('ads.enforce_delivery_limit()') is null
     or not exists (select 1 from pg_attribute where attrelid = 'ads.campaigns'::regclass and attname = 'delivery_limit' and not attisdropped)
     or position('c.delivery_limit is null' in (select prosrc from pg_proc where oid = 'ads.choose(uuid, text, text)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20261231920000 ads lifecycle), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231920000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ads.campaigns where delivery_limit is not null) then
    raise exception 'refused, nothing changed: a campaign has a delivery limit (it would be lost)';
  end if;
  if exists (select 1 from ads.campaign_status_events) then
    raise exception 'refused, nothing changed: the campaign status log has entries (they are kept)';
  end if;
end $$;

lock table ads.campaigns, ads.impressions, ads.campaign_status_events in share row exclusive mode;

-- Serving: the trigger goes, and ads.choose is 20261212000000's again.
drop trigger impressions_delivery_limit on ads.impressions;
drop function ads.enforce_delivery_limit();
create or replace function ads.choose(p_member uuid, p_surface text, p_topic text)
returns table (campaign_id uuid, match text, matched text)
language sql
stable
set search_path = ''
as $$
  with live as (
    select c.*
    from ads.campaigns c
    join ads.advertisers a on a.id = c.advertiser_id and a.status = 'approved'
    where c.status = 'active'
      and ops.feature_on('ads')
      and (pg_catalog.now() at time zone 'utc')::date between c.starts_on and c.ends_on
      and (c.placement = 'both' or c.placement = p_surface)
      and not exists (select 1 from ads.exclusions x where x.member_id = p_member
                      and ((x.kind = 'campaign' and x.target = c.id::text)
                        or (x.kind = 'advertiser' and x.target = c.advertiser_id::text)
                        or (x.kind = 'category' and x.target = any (c.categories))))
      and (select count(*) from ads.impressions i where i.campaign_id = c.id and i.member_id = p_member
           and i.served_at > pg_catalog.date_trunc('day', pg_catalog.now())) < c.daily_cap
  ),
  scored as (
    select l.id,
           case
             when exists (select 1 from ads.preferences p where p.member_id = p_member and p.category = any (l.categories)) then 'preference'
             when p_surface = 'content' and p_topic is not null and not ads.topic_is_sensitive(p_topic) and p_topic = any (l.context_topics) then 'context'
             when l.allow_general then 'general'
           end as match,
           case
             when exists (select 1 from ads.preferences p where p.member_id = p_member and p.category = any (l.categories))
               then (select c.label from ads.preferences p join ads.categories c on c.slug = p.category
                     where p.member_id = p_member and p.category = any (l.categories) order by c.sort_order limit 1)
             when p_surface = 'content' and p_topic is not null and not ads.topic_is_sensitive(p_topic) and p_topic = any (l.context_topics)
               then (select t.label from social.topics t where t.slug = p_topic)
           end as matched,
           (select count(*) from ads.impressions i where i.campaign_id = l.id and i.member_id = p_member
            and i.served_at > pg_catalog.date_trunc('day', pg_catalog.now())) as seen_today
    from live l
  )
  select s.id, s.match, s.matched
  from scored s
  where s.match is not null
  order by case s.match when 'preference' then 0 when 'context' then 1 else 2 end,
           s.seen_today,
           pg_catalog.md5(s.id::text || ((pg_catalog.now() at time zone 'utc')::date)::text)
  limit 1;
$$;
revoke all on function ads.choose(uuid, text, text) from public, anon, authenticated;

-- Saving and status changes exactly as 20261209000000 wrote them.
create or replace function public.app_founder_save_campaign(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_id uuid := nullif(p->>'id', '')::uuid;
begin
  if v_id is null then
    insert into ads.campaigns (advertiser_id, name, placement, categories, context_topics, allow_general, starts_on, ends_on, daily_cap, price_cents,
                               headline, body, cta_label, landing_url, creative_kind, media_path, media_alt)
    values ((p->>'advertiser_id')::uuid, pg_catalog.btrim(p->>'name'), p->>'placement', ads.text_array(p->'categories'), ads.text_array(p->'context_topics'),
            coalesce((p->>'allow_general')::boolean, false), (p->>'starts_on')::date, (p->>'ends_on')::date, coalesce((p->>'daily_cap')::integer, 3),
            coalesce((p->>'price_cents')::bigint, 0), pg_catalog.btrim(p->>'headline'), pg_catalog.btrim(p->>'body'), pg_catalog.btrim(p->>'cta_label'),
            pg_catalog.btrim(p->>'landing_url'), coalesce(nullif(p->>'creative_kind', ''), 'text'),
            nullif(pg_catalog.btrim(coalesce(p->>'media_path', '')), ''), nullif(pg_catalog.btrim(coalesce(p->>'media_alt', '')), ''))
    returning id into v_id;
  else
    update ads.campaigns set name = pg_catalog.btrim(p->>'name'), placement = p->>'placement', categories = ads.text_array(p->'categories'),
           context_topics = ads.text_array(p->'context_topics'), allow_general = coalesce((p->>'allow_general')::boolean, false),
           starts_on = (p->>'starts_on')::date, ends_on = (p->>'ends_on')::date, daily_cap = coalesce((p->>'daily_cap')::integer, 3),
           price_cents = coalesce((p->>'price_cents')::bigint, 0), headline = pg_catalog.btrim(p->>'headline'), body = pg_catalog.btrim(p->>'body'),
           cta_label = pg_catalog.btrim(p->>'cta_label'), landing_url = pg_catalog.btrim(p->>'landing_url'),
           creative_kind = coalesce(nullif(p->>'creative_kind', ''), 'text'),
           media_path = nullif(pg_catalog.btrim(coalesce(p->>'media_path', '')), ''), media_alt = nullif(pg_catalog.btrim(coalesce(p->>'media_alt', '')), '')
    where id = v_id;
    if not found then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
  end if;
  return v_id;
exception
  when check_violation or not_null_violation or invalid_text_representation or foreign_key_violation then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Check every campaign field (dates, https:// link, lengths).';
end;
$$;
comment on function public.app_founder_save_campaign(jsonb) is 'Founder: a managed campaign: placement, commercial categories, optional non-sensitive content topics, non-personalized fallback, dates, daily cap, simulated price and a text creative.';
revoke all on function public.app_founder_save_campaign(jsonb) from public, anon;
grant execute on function public.app_founder_save_campaign(jsonb) to authenticated;

create or replace function public.app_founder_set_campaign_status(p_campaign uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if p_status is null or p_status not in ('draft', 'active', 'paused', 'completed') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_status = 'active' and not exists (select 1 from ads.campaigns c join ads.advertisers a on a.id = c.advertiser_id
                                         where c.id = p_campaign and a.status = 'approved') then
    raise exception 'advertiser_not_approved' using errcode = 'P0001', detail = 'Approve the advertiser before activating a campaign.';
  end if;
  -- An image or video campaign needs its file uploaded first, of the right type.
  if p_status = 'active' and not ads.creative_ready(p_campaign) then
    raise exception 'creative_missing' using errcode = 'P0001', detail = 'Upload the image or video to the ad-creatives bucket first (JPEG, PNG or WebP image, or MP4 video up to 8 MB).';
  end if;
  update ads.campaigns set status = p_status where id = p_campaign;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;
comment on function public.app_founder_set_campaign_status(uuid, text) is 'Founder: activates, pauses or completes a campaign (only for an approved advertiser).';
revoke all on function public.app_founder_set_campaign_status(uuid, text) from public, anon;
grant execute on function public.app_founder_set_campaign_status(uuid, text) to authenticated;

drop function public.app_founder_set_campaign_status(uuid, text, text);
drop function public.app_founder_ads_lifecycle();

-- The status log and the limit.
drop table ads.campaign_status_events;
drop function ads.campaign_status_events_append_only();
alter table ads.campaigns drop column delivery_limit;

delete from supabase_migrations.schema_migrations where version = '20261231920000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the ads lifecycle is removed; ads.choose, app_founder_save_campaign and app_founder_set_campaign_status are as before 20261231920000; every advertiser, campaign and impression was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
