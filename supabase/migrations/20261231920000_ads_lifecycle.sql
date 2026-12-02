-- SP-UX-002 UX-47 build B: founder-managed campaign lifecycle and a total
-- delivery limit (docs/sp-ux-002/founder-advertising-assessment.md, section
-- 4 B). One migration on the existing ads engine (20261208000000 and later),
-- independent of the migrations held from member Production
-- (supabase/members-held-migrations.txt) and of the other SP-UX-002
-- migrations in flight. Founder-managed only: no self-service, no bidding,
-- no payments, no new placement, and the `ads` switch is not touched.
--
--   1. ads.campaigns.delivery_limit: an optional total number of served ads
--      for the campaign (its delivery budget). Null means no total limit
--      (every existing campaign keeps today's behaviour).
--   2. Enforced where ads are served. ads.choose (last defined in
--      20261212000000, not held) leaves out a campaign once its served ads
--      reach the limit, so every version of public.app_ad_for (including the
--      held ones, which call ads.choose) stops serving it. A new trigger on
--      ads.impressions also takes a per-campaign lock and refuses a serve
--      past the limit, so two members served at once can't overshoot it.
--   3. Lifecycle, founder only (public.app_founder_set_campaign_status):
--      draft -> active (Publish), active -> paused (Pause), paused -> active
--      (Resume), draft, active or paused -> completed (End). Completed is
--      final: nothing reopens it. Publishing or resuming also refuses a
--      campaign whose end date has passed or whose delivery limit is reached.
--      In the Control Center, active reads "Live" and completed "Ended".
--   4. Every status change is recorded in ads.campaign_status_events (from,
--      to, who, when and the reason), append-only and readable only through
--      founder functions. A three-argument form takes the reason; the
--      existing two-argument form records "No reason given".
--   5. Editing (public.app_founder_save_campaign): a live campaign is locked
--      (pause it first) and an ended one can't be changed. Drafts and paused
--      campaigns can be edited; the delivery limit is saved with the rest.
--   6. public.app_founder_ads_lifecycle(): per campaign, the served count and
--      the status history, for delivery against the limit in the Control
--      Center.
--
-- Not touched: public.app_ad_for and ads.campaign_report (their latest
-- definitions are in the held 20261226000000 and 20261227000000), and every
-- other object a held migration defines (ads.check_targeting,
-- ads.impressions_once, ads.category_is_sensitive,
-- public.app_my_campaign_report). Frequency caps, labels, measurement and the
-- simulated attribution are unchanged. Nothing economic is read or written.

-- ---------------------------------------------------------------------------
-- 1. The delivery limit

alter table ads.campaigns add column delivery_limit integer
  constraint campaigns_delivery_limit_check check (delivery_limit is null or delivery_limit between 1 and 10000000);
comment on column ads.campaigns.delivery_limit is 'Optional total number of served ads for the campaign (its delivery budget). Serving stops once reached. Null: no total limit.';

-- ---------------------------------------------------------------------------
-- 2. The status change log

create table ads.campaign_status_events (
  id          bigint generated always as identity primary key,
  campaign_id uuid not null references ads.campaigns (id) on delete cascade,
  from_status text check (from_status in ('draft', 'active', 'paused', 'completed')),
  to_status   text not null check (to_status in ('draft', 'active', 'paused', 'completed')),
  reason      text not null check (char_length(reason) between 1 and 300),
  changed_by  text not null,
  changed_at  timestamptz not null default pg_catalog.now()
);
create index campaign_status_events_campaign on ads.campaign_status_events (campaign_id, changed_at);
comment on table ads.campaign_status_events is 'Every campaign status change (created, published, paused, resumed, ended): from, to, who, when and why. Append-only; read only through founder functions.';
alter table ads.campaign_status_events enable row level security;
revoke all on table ads.campaign_status_events from public, anon, authenticated;

create function ads.campaign_status_events_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Rows go only with their campaign (on delete cascade); otherwise they are kept as written.
  if tg_op = 'DELETE' and not exists (select 1 from ads.campaigns c where c.id = old.campaign_id) then
    return old;
  end if;
  raise exception 'campaign status events are kept as written';
end;
$$;
create trigger campaign_status_events_append_only before update or delete on ads.campaign_status_events
  for each row execute function ads.campaign_status_events_append_only();

-- ---------------------------------------------------------------------------
-- 3. Serving stops at the limit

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
      -- The total delivery limit (20261231920000): nothing more once it is reached.
      and (c.delivery_limit is null
           or (select count(*) from ads.impressions i where i.campaign_id = c.id) < c.delivery_limit)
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

-- Two members served at the same moment can't both take the last place: one
-- serve per campaign at a time, counted again under the lock.
create function ads.enforce_delivery_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_limit integer;
begin
  select c.delivery_limit into v_limit from ads.campaigns c where c.id = new.campaign_id;
  if v_limit is null then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ads.delivery_limit:' || new.campaign_id::text, 0));
  if (select count(*) from ads.impressions i where i.campaign_id = new.campaign_id) >= v_limit then
    raise exception 'delivery_limit_reached' using errcode = 'P0001', detail = 'This campaign has reached its delivery limit.';
  end if;
  return new;
end;
$$;
create trigger impressions_delivery_limit before insert on ads.impressions
  for each row execute function ads.enforce_delivery_limit();

-- ---------------------------------------------------------------------------
-- 4. Editing: drafts and paused campaigns only

create or replace function public.app_founder_save_campaign(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_status text;
  v_limit integer := nullif(pg_catalog.btrim(coalesce(p->>'delivery_limit', '')), '')::integer;
begin
  if v_id is null then
    insert into ads.campaigns (advertiser_id, name, placement, categories, context_topics, allow_general, starts_on, ends_on, daily_cap, price_cents,
                               headline, body, cta_label, landing_url, creative_kind, media_path, media_alt, delivery_limit)
    values ((p->>'advertiser_id')::uuid, pg_catalog.btrim(p->>'name'), p->>'placement', ads.text_array(p->'categories'), ads.text_array(p->'context_topics'),
            coalesce((p->>'allow_general')::boolean, false), (p->>'starts_on')::date, (p->>'ends_on')::date, coalesce((p->>'daily_cap')::integer, 3),
            coalesce((p->>'price_cents')::bigint, 0), pg_catalog.btrim(p->>'headline'), pg_catalog.btrim(p->>'body'), pg_catalog.btrim(p->>'cta_label'),
            pg_catalog.btrim(p->>'landing_url'), coalesce(nullif(p->>'creative_kind', ''), 'text'),
            nullif(pg_catalog.btrim(coalesce(p->>'media_path', '')), ''), nullif(pg_catalog.btrim(coalesce(p->>'media_alt', '')), ''), v_limit)
    returning id into v_id;
    insert into ads.campaign_status_events (campaign_id, from_status, to_status, reason, changed_by)
    values (v_id, null, 'draft', 'Created as a draft', 'founder:' || v_uid::text);
  else
    select c.status into v_status from ads.campaigns c where c.id = v_id for update;
    if not found then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    -- A live campaign is locked (members are being served it): pause it first. An ended one is final.
    if v_status = 'active' then
      raise exception 'campaign_live' using errcode = 'P0001', detail = 'Pause the campaign before editing it.';
    elsif v_status = 'completed' then
      raise exception 'campaign_ended' using errcode = 'P0001', detail = 'An ended campaign can''t be changed or restarted.';
    end if;
    update ads.campaigns set name = pg_catalog.btrim(p->>'name'), placement = p->>'placement', categories = ads.text_array(p->'categories'),
           context_topics = ads.text_array(p->'context_topics'), allow_general = coalesce((p->>'allow_general')::boolean, false),
           starts_on = (p->>'starts_on')::date, ends_on = (p->>'ends_on')::date, daily_cap = coalesce((p->>'daily_cap')::integer, 3),
           price_cents = coalesce((p->>'price_cents')::bigint, 0), headline = pg_catalog.btrim(p->>'headline'), body = pg_catalog.btrim(p->>'body'),
           cta_label = pg_catalog.btrim(p->>'cta_label'), landing_url = pg_catalog.btrim(p->>'landing_url'),
           creative_kind = coalesce(nullif(p->>'creative_kind', ''), 'text'),
           media_path = nullif(pg_catalog.btrim(coalesce(p->>'media_path', '')), ''), media_alt = nullif(pg_catalog.btrim(coalesce(p->>'media_alt', '')), ''),
           delivery_limit = v_limit
    where id = v_id;
  end if;
  return v_id;
exception
  when check_violation or not_null_violation or invalid_text_representation or foreign_key_violation or numeric_value_out_of_range then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Check every campaign field (dates, https:// link, lengths, delivery limit).';
end;
$$;
comment on function public.app_founder_save_campaign(jsonb) is 'Founder: saves a managed campaign (a new one as a draft). Drafts and paused campaigns can be edited; a live campaign is locked (pause it first) and an ended one is final. Includes the optional total delivery limit.';

-- ---------------------------------------------------------------------------
-- 5. Status changes: allowed transitions, recorded with who and why

create or replace function public.app_founder_set_campaign_status(p_campaign uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  c ads.campaigns%rowtype;
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
begin
  if p_status is null or p_status not in ('active', 'paused', 'completed') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 300 then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Keep the reason to 300 characters.';
  end if;
  select * into c from ads.campaigns where id = p_campaign for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- draft -> active, active -> paused, paused -> active, and any -> completed. Completed is final.
  if c.status = 'completed' then
    raise exception 'campaign_ended' using errcode = 'P0001', detail = 'An ended campaign can''t be changed or restarted.';
  end if;
  if not ((c.status = 'draft' and p_status = 'active')
          or (c.status = 'active' and p_status = 'paused')
          or (c.status = 'paused' and p_status = 'active')
          or p_status = 'completed') then
    raise exception 'invalid_transition' using errcode = 'P0001',
      detail = pg_catalog.format('A %s campaign can''t be set to %s.', c.status, p_status);
  end if;
  if p_status = 'active' then
    if not exists (select 1 from ads.advertisers a where a.id = c.advertiser_id and a.status = 'approved') then
      raise exception 'advertiser_not_approved' using errcode = 'P0001', detail = 'Approve the advertiser before activating a campaign.';
    end if;
    -- An image or video campaign needs its file uploaded first, of the right type.
    if not ads.creative_ready(p_campaign) then
      raise exception 'creative_missing' using errcode = 'P0001', detail = 'Upload the image or video to the ad-creatives bucket first (JPEG, PNG or WebP image, or MP4 video up to 8 MB).';
    end if;
    if c.ends_on < (pg_catalog.now() at time zone 'utc')::date then
      raise exception 'campaign_dates_passed' using errcode = 'P0001', detail = 'The end date has passed. Change the dates first.';
    end if;
    if c.delivery_limit is not null and (select count(*) from ads.impressions i where i.campaign_id = c.id) >= c.delivery_limit then
      raise exception 'delivery_limit_reached' using errcode = 'P0001', detail = 'This campaign has reached its delivery limit.';
    end if;
  end if;
  update ads.campaigns set status = p_status where id = p_campaign;
  insert into ads.campaign_status_events (campaign_id, from_status, to_status, reason, changed_by)
  values (p_campaign, c.status, p_status, coalesce(v_reason, 'No reason given'), 'founder:' || v_uid::text);
end;
$$;
comment on function public.app_founder_set_campaign_status(uuid, text, text) is 'Founder: publishes (draft to active), pauses, resumes (paused to active) or ends (to completed, final) a campaign, recording who, when and why. Publishing needs an approved advertiser, a ready creative, an end date not passed and the delivery limit not reached.';
revoke all on function public.app_founder_set_campaign_status(uuid, text, text) from public, anon;
grant execute on function public.app_founder_set_campaign_status(uuid, text, text) to authenticated;

create or replace function public.app_founder_set_campaign_status(p_campaign uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform public.app_founder_set_campaign_status(p_campaign, p_status, null);
end;
$$;
comment on function public.app_founder_set_campaign_status(uuid, text) is 'Founder: the same as the three-argument form, recorded with "No reason given".';

-- ---------------------------------------------------------------------------
-- 6. Delivery and history for the Control Center

create function public.app_founder_ads_lifecycle()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'campaign_id', c.id,
             'delivery_limit', c.delivery_limit,
             'served', (select count(*) from ads.impressions i where i.campaign_id = c.id),
             'events', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                          'from', e.from_status, 'to', e.to_status, 'reason', e.reason,
                                          'by', case when e.changed_by like 'founder:%' then 'Founder' else e.changed_by end,
                                          'at', e.changed_at) order by e.changed_at, e.id)
                                 from ads.campaign_status_events e where e.campaign_id = c.id), '[]'::jsonb))
           order by c.created_at desc)
    from ads.campaigns c), '[]'::jsonb);
end;
$$;
comment on function public.app_founder_ads_lifecycle() is 'Founder: per campaign, the ads served so far, the delivery limit and the status history (from, to, who, when, why). Aggregate only; never a member.';
revoke all on function public.app_founder_ads_lifecycle() from public, anon;
grant execute on function public.app_founder_ads_lifecycle() to authenticated;

revoke all on function ads.enforce_delivery_limit() from public, anon, authenticated;
revoke all on function ads.campaign_status_events_append_only() from public, anon, authenticated;
