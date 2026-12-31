-- Test ads: advertisers and campaigns the founder manages, links to an advertiser's website, and Discover (founder, Dec 31, 2026:
-- "clickable feed advertising, brand-accurate creative assets and advertiser management"). Additive; switches nothing on. Applying it
-- changes nothing a member sees: the four made up ads stay as they are, Discover stays off and every ad for a real business starts off.
--
--   1. ops.ad_test_advertisers and ops.ad_test_campaigns: who and what the test ads show, in place of the app's fixed list. A real
--      business needs its permission on record before any of its ads can be turned on.
--   2. ops.ad_test_views.place (home or discover) and ops.ad_test_settings.discover (off).
--   3. public.app_ad_test also names the ads the caller may be shown; public.app_ad_test_placed counts one, with where it was.
--   4. The founder's side: app_founder_ad_campaigns, app_founder_ad_advertiser_save, app_founder_ad_campaign_save, app_founder_ad_discover.
--
-- Members are shown an ad for a real business, or any on Discover, only after accepting Member Privacy Notice 1.9 or later: 1.8 covers
-- made up ads on Home. Files are in the ad-creatives bucket (20261209000000), which only the founder can add to.
-- No advertiser pays, nobody is paid. Apart from the ads schema (real, managed advertising, switch ads), which it neither reads nor
-- changes. No point, reward, view or ledger is read or written.
--
-- Rollback: turn the campaigns off in Control Center, or switch ad_test off. Full removal: scripts/db/staging-rollback-ad-campaigns.sql.

create table ops.ad_test_advertisers (
  id             uuid primary key default pg_catalog.gen_random_uuid(),
  name           text not null check (pg_catalog.char_length(name) between 1 and 40 and name = pg_catalog.btrim(name)),
  made_up        boolean not null,
  -- Who at the business agreed, when and to what. Needed before an ad for a real business can be turned on.
  permission     text check (permission is null or pg_catalog.char_length(permission) between 10 and 500),
  permission_at  timestamptz,
  created_at     timestamptz not null default pg_catalog.now(),
  check (not made_up or permission is null),
  check ((permission is null) = (permission_at is null))
);
create unique index ad_test_advertisers_name on ops.ad_test_advertisers (pg_catalog.lower(name));
comment on table ops.ad_test_advertisers is 'Test ads (20270204000000): the businesses in them, made up or real. Nobody here pays. permission: the business''s agreement as the founder recorded it.';
alter table ops.ad_test_advertisers enable row level security;
revoke all on table ops.ad_test_advertisers from public, anon, authenticated, service_role;

create table ops.ad_test_campaigns (
  -- What ops.ad_test_views.ad holds. Never reused, so results never mix.
  ad            text primary key check (ad ~ '^[a-z][a-z0-9_]{1,39}$'),
  advertiser_id uuid not null references ops.ad_test_advertisers (id),
  headline      text not null check (pg_catalog.char_length(headline) between 1 and 60),
  body          text check (body is null or pg_catalog.char_length(body) between 1 and 120),
  cta           text not null check (pg_catalog.char_length(cta) between 1 and 24),
  -- Where a tap goes: a plain address, with nothing after ? or #, so it can never carry who tapped. None for a made up business.
  url           text check (url is null or (url ~ '^https://([a-z0-9-]+\.)+[a-z]{2,}(/[A-Za-z0-9._~/-]*)?$' and pg_catalog.char_length(url) <= 200)),
  -- /media/... is a picture in the app itself; anything else is a file in the ad-creatives bucket.
  image         text not null check (image ~ '^(/media/)?[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$' and image !~ '\.\.'),
  image_alt     text not null check (pg_catalog.char_length(image_alt) between 1 and 250),
  image_focus   text check (image_focus is null or image_focus ~ '^[0-9]{1,3}% [0-9]{1,3}%$'),
  video         text check (video is null or (video ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}\.mp4$' and video !~ '\.\.')),
  enabled       boolean not null default false,
  created_at    timestamptz not null default pg_catalog.now(),
  changed_at    timestamptz not null default pg_catalog.now()
);
create index ad_test_campaigns_by_advertiser on ops.ad_test_campaigns (advertiser_id);
comment on table ops.ad_test_campaigns is 'Test ads (20270204000000): each ad, its words, files and address. enabled: may be shown while the ad_test switch is on.';
alter table ops.ad_test_campaigns enable row level security;
revoke all on table ops.ad_test_campaigns from public, anon, authenticated, service_role;

-- The four made up ads, exactly as the app has had them, on. pesa's six, off, waiting for its permission, its files and notice 1.9.
insert into ops.ad_test_advertisers (name, made_up) values
  ('Nettlewood Bakes', true), ('Hollowfern Trails', true), ('Tallowby Gear', true), ('Inkmoss Paper', true), ('pesa', false);
insert into ops.ad_test_campaigns (ad, advertiser_id, headline, body, cta, url, image, image_alt, image_focus, video, enabled)
select v.ad, a.id, v.headline, v.body, v.cta, v.url, v.image, v.image_alt, v.image_focus, v.video, v.enabled
from (values
  ('baking', 'Nettlewood Bakes', 'Learn to bake your first sourdough', null, 'See the class', null, '/media/landing/photos/hero-bread-960.webp', 'A fresh loaf of bread on a table', '50% 60%', null, true),
  ('walks', 'Hollowfern Trails', 'Guided weekend walks for beginners', null, 'See the walks', null, '/media/tour/posts/theo-trail.jpg', 'A trail through a valley at sunset', null, null, true),
  ('phone_stand', 'Tallowby Gear', 'The phone stand that stays put', null, 'See the stand', null, '/media/landing/photos/usecase-business-800.webp', 'A phone on a stand, recording', '50% 62%', null, true),
  ('notebooks', 'Inkmoss Paper', 'Notebooks that open flat', null, 'See the notebooks', null, '/media/tour/posts/hana-book.jpg', 'A notebook and a cup of tea on a table', null, null, true),
  ('pesa_send_home', 'pesa', 'Send money home.', 'Send to 40+ countries with pesa.', 'Visit pesa.co', 'https://www.pesa.co/', 'pesa/send-home.webp', 'A smiling man in a suit walking outdoors with his phone', null, 'pesa/send-home.mp4', false),
  ('pesa_one_wallet', 'pesa', 'One wallet. Many currencies.', 'Hold multiple currencies in one pesa account.', 'Visit pesa.co', 'https://www.pesa.co/', 'pesa/one-wallet.webp', 'A woman smiling at her phone on a city street', null, 'pesa/one-wallet.mp4', false),
  ('pesa_todays_rate', 'pesa', 'Check today’s exchange rate.', 'See live exchange rates on pesa before you send.', 'Visit pesa.co', 'https://www.pesa.co/', 'pesa/todays-rate.webp', 'A man in a shirt and tie checking his phone outdoors', null, 'pesa/todays-rate.mp4', false),
  ('pesa_family', 'pesa', 'Support your family from abroad.', 'Send money to friends and family across borders.', 'Visit pesa.co', 'https://www.pesa.co/', 'pesa/family.webp', 'A couple laughing together on the floor at home', null, 'pesa/family.mp4', false),
  ('pesa_no_borders', 'pesa', 'Money without borders.', 'Send, spend and save across borders with pesa.', 'Visit pesa.co', 'https://www.pesa.co/', 'pesa/no-borders.webp', 'An aeroplane wing over land at sunset', null, 'pesa/no-borders.mp4', false),
  ('pesa_your_money', 'pesa', 'Your money, wherever life takes you.', 'Send, save, spend and connect in one pesa app.', 'Visit pesa.co', 'https://www.pesa.co/', 'pesa/your-money.webp', 'A man in a blue suit and hat on the phone in a sunny city', null, 'pesa/your-money.mp4', false)
) as v(ad, advertiser, headline, body, cta, url, image, image_alt, image_focus, video, enabled)
join ops.ad_test_advertisers a on a.name = v.advertiser;

alter table ops.ad_test_views add column place text not null default 'home' check (place in ('home', 'discover'));
comment on column ops.ad_test_views.place is 'Where it was shown (20270204000000).';
alter table ops.ad_test_settings add column discover boolean not null default false;
comment on column ops.ad_test_settings.discover is 'Whether test ads also show on Discover (20270204000000), to members who accepted privacy notice 1.9.';

-- Whether a member accepted Member Privacy Notice 1.9 or later: real businesses, links out and Discover.
create function ops.ad_test_real_notice_accepted(p_member uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from ops.policy_acceptances a
    cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
    where a.user_id = p_member and a.document = 'privacy'
      and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 9)));
$$;
revoke all on function ops.ad_test_real_notice_accepted(uuid) from public, anon, authenticated, service_role;

-- Whether a file is there and of the right kind. The app's own pictures always are.
create function ops.ad_test_file_ready(p_path text, p_video boolean)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_type text;
begin
  if p_path is null then
    return false;
  end if;
  if not p_video and p_path like '/media/%' then
    return true;
  end if;
  if pg_catalog.to_regclass('storage.objects') is null then
    return false;
  end if;
  execute $q$select o.metadata->>'mimetype' from storage.objects o where o.bucket_id = 'ad-creatives' and o.name = $1$q$ into v_type using p_path;
  return coalesce(case when p_video then v_type = 'video/mp4' else v_type in ('image/jpeg', 'image/png', 'image/webp') end, false);
end;
$$;
revoke all on function ops.ad_test_file_ready(text, boolean) from public, anon, authenticated, service_role;

-- The ads a member may be shown now.
create function ops.ad_test_ads_for(p_member uuid)
returns setof ops.ad_test_campaigns
language sql
stable
set search_path = ''
as $$
  select c.* from ops.ad_test_campaigns c
  join ops.ad_test_advertisers a on a.id = c.advertiser_id
  where c.enabled and ops.ad_test_file_ready(c.image, false)
    and (a.made_up or (a.permission is not null and ops.ad_test_real_notice_accepted(p_member)));
$$;
revoke all on function ops.ad_test_ads_for(uuid) from public, anon, authenticated, service_role;

create function ops.ad_test_card(c ops.ad_test_campaigns)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('ad', c.ad, 'name', a.name, 'made_up', a.made_up, 'headline', c.headline, 'body', c.body, 'cta', c.cta,
                                       'url', c.url, 'image', c.image, 'image_alt', c.image_alt, 'image_focus', c.image_focus)
  from ops.ad_test_advertisers a where a.id = c.advertiser_id;
$$;
revoke all on function ops.ad_test_card(ops.ad_test_campaigns) from public, anon, authenticated, service_role;

-- 20270201000000's, plus the ads themselves and whether they show on Discover. An app from before ignores both.
create or replace function public.app_ad_test()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ad_test') or not ops.ad_test_notice_accepted(v_uid) then
    return pg_catalog.jsonb_build_object('available', false);
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true,
    'show', ops.ad_test_group(v_uid) = 'ads',
    'every', (ops.ad_test_setting()).posts_per_ad,
    'hidden', coalesce((select pg_catalog.jsonb_agg(distinct v.ad) from ops.ad_test_views v
                        where v.member_id = v_uid and v.hidden_at is not null), '[]'::jsonb),
    'discover', (ops.ad_test_setting()).discover and ops.ad_test_real_notice_accepted(v_uid),
    'ads', coalesce((select pg_catalog.jsonb_agg(ops.ad_test_card(c) order by c.created_at, c.ad) from ops.ad_test_ads_for(v_uid) c), '[]'::jsonb));
end;
$$;

create function public.app_ad_test_placed(p_id uuid, p_ad text, p_slot integer, p_place text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_id is null or p_ad is null or p_slot is null or p_slot not between 1 and 500 or p_place is null or p_place not in ('home', 'discover') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('ad_test') or not ops.ad_test_notice_accepted(v_uid) or ops.ad_test_group(v_uid) <> 'ads'
     or not exists (select 1 from ops.ad_test_ads_for(v_uid) c where c.ad = p_ad)
     or (p_place = 'discover' and not ((ops.ad_test_setting()).discover and ops.ad_test_real_notice_accepted(v_uid))) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if (select pg_catalog.count(*) from ops.ad_test_views v where v.member_id = v_uid and v.shown_at > pg_catalog.now() - interval '24 hours') >= 200 then
    return;
  end if;
  insert into ops.ad_test_views (id, member_id, ad, slot, place) values (p_id, v_uid, p_ad, p_slot, p_place) on conflict (id) do nothing;
end;
$$;
comment on function public.app_ad_test_placed(uuid, text, integer, text) is 'Test ads (20270204000000): one the caller may be shown came on screen, and where. app_ad_test_shown for apps from before. Earns nothing.';
revoke all on function public.app_ad_test_placed(uuid, text, integer, text) from public, anon;
grant execute on function public.app_ad_test_placed(uuid, text, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The founder's side.

create function public.app_founder_ad_campaigns(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_from timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v_files jsonb := '[]'::jsonb;
begin
  if pg_catalog.to_regclass('storage.objects') is not null then
    execute $q$select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('path', o.name, 'type', o.metadata->>'mimetype') order by o.created_at desc), '[]'::jsonb)
               from storage.objects o where o.bucket_id = 'ad-creatives'$q$ into v_files;
  end if;
  return pg_catalog.jsonb_build_object(
    'discover', (ops.ad_test_setting()).discover,
    'files', v_files,
    'advertisers', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.id, 'name', a.name, 'made_up', a.made_up,
                      'permission', a.permission, 'permission_at', a.permission_at) order by a.made_up, a.name), '[]'::jsonb) from ops.ad_test_advertisers a),
    'campaigns', (select coalesce(pg_catalog.jsonb_agg(ops.ad_test_card(c) || pg_catalog.jsonb_build_object('advertiser', c.advertiser_id, 'video', c.video,
                      'enabled', c.enabled, 'image_ready', ops.ad_test_file_ready(c.image, false), 'video_ready', ops.ad_test_file_ready(c.video, true))
                    order by c.created_at, c.ad), '[]'::jsonb) from ops.ad_test_campaigns c),
    -- Genuine members only, and only once at least 10 were shown that ad in that place.
    'results', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by x.place, x.ad), '[]'::jsonb) from (
                  select v.ad, v.place, pg_catalog.count(*) as shown, pg_catalog.count(v.viewed_at) as viewed, pg_catalog.count(v.clicked_at) as clicks,
                         pg_catalog.count(v.hidden_at) as hidden, pg_catalog.count(distinct v.member_id) filter (where v.viewed_at is not null) as members
                  from ops.ad_test_views v where v.shown_at > v_from and ops.ad_test_counted(v.member_id)
                  group by v.ad, v.place having pg_catalog.count(distinct v.member_id) filter (where v.viewed_at is not null) >= 10) x));
end;
$$;
comment on function public.app_founder_ad_campaigns(integer) is 'Founder only: the test advertisers and campaigns, the files in the ad-creatives bucket, and how each ad did in each place, in totals from 10 members (20270204000000).';
revoke all on function public.app_founder_ad_campaigns(integer) from public, anon;
grant execute on function public.app_founder_ad_campaigns(integer) to authenticated;

create function public.app_founder_ad_advertiser_save(p_id uuid, p_name text, p_made_up boolean, p_permission text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_id uuid;
  v_name text := pg_catalog.btrim(p_name);
  v_permission text := nullif(pg_catalog.btrim(p_permission), '');
begin
  if v_name is null or pg_catalog.char_length(v_name) not between 1 and 40 or p_made_up is null
     or (p_made_up and v_permission is not null) or (v_permission is not null and pg_catalog.char_length(v_permission) not between 10 and 500) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if exists (select 1 from ops.ad_test_advertisers a where pg_catalog.lower(a.name) = pg_catalog.lower(v_name) and a.id is distinct from p_id) then
    raise exception 'ad_name_taken' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into ops.ad_test_advertisers (name, made_up, permission, permission_at)
    values (v_name, p_made_up, v_permission, case when v_permission is not null then pg_catalog.now() end) returning id into v_id;
    return v_id;
  end if;
  -- Made up or real is settled when it is added: a real business can never be passed off as a made up one.
  update ops.ad_test_advertisers a
  set name = v_name, permission = v_permission,
      permission_at = case when v_permission is null then null when a.permission = v_permission then a.permission_at else pg_catalog.now() end
  where a.id = p_id and a.made_up = p_made_up returning a.id into v_id;
  if v_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Permission gone: its ads go off, and stay off until each is turned on again.
  if not p_made_up and v_permission is null then
    update ops.ad_test_campaigns c set enabled = false, changed_at = pg_catalog.now() where c.advertiser_id = p_id and c.enabled;
  end if;
  return v_id;
end;
$$;
comment on function public.app_founder_ad_advertiser_save(uuid, text, boolean, text) is 'Founder only: adds or changes a test advertiser. A real business''s ads can be turned on only with its permission on record; taking it away turns them off (20270204000000).';
revoke all on function public.app_founder_ad_advertiser_save(uuid, text, boolean, text) from public, anon;
grant execute on function public.app_founder_ad_advertiser_save(uuid, text, boolean, text) to authenticated;

create function public.app_founder_ad_campaign_save(p jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_ad text := p ->> 'ad';
  v_from ops.ad_test_advertisers;
  v ops.ad_test_campaigns;
begin
  begin
    select a.* into v_from from ops.ad_test_advertisers a where a.id = (p ->> 'advertiser')::uuid for update;
    v.enabled := coalesce((p ->> 'enabled')::boolean, false);
  exception when invalid_text_representation then
    raise exception 'invalid_request' using errcode = 'P0001';
  end;
  v.headline := nullif(pg_catalog.btrim(p ->> 'headline'), '');
  v.body := nullif(pg_catalog.btrim(p ->> 'body'), '');
  v.cta := nullif(pg_catalog.btrim(p ->> 'cta'), '');
  v.url := nullif(pg_catalog.btrim(p ->> 'url'), '');
  v.image := nullif(pg_catalog.btrim(p ->> 'image'), '');
  v.image_alt := nullif(pg_catalog.btrim(p ->> 'image_alt'), '');
  v.video := nullif(pg_catalog.btrim(p ->> 'video'), '');
  -- A real business's ad goes to its website; a made up one has none.
  if v_from.id is null or v_from.made_up <> (v.url is null) then
    raise exception 'ad_address' using errcode = 'P0001';
  end if;
  if v.enabled then
    if not v_from.made_up and v_from.permission is null then
      raise exception 'ad_permission_needed' using errcode = 'P0001';
    end if;
    if not ops.ad_test_file_ready(v.image, false) then
      raise exception 'ad_file_missing' using errcode = 'P0001';
    end if;
  end if;
  begin
    if v_ad is null then
      v_ad := 'ad_' || pg_catalog.substr(pg_catalog.md5(pg_catalog.gen_random_uuid()::text), 1, 12);
      insert into ops.ad_test_campaigns (ad, advertiser_id, headline, body, cta, url, image, image_alt, video, enabled)
      values (v_ad, v_from.id, v.headline, v.body, v.cta, v.url, v.image, v.image_alt, v.video, v.enabled);
    else
      update ops.ad_test_campaigns c
      set headline = v.headline, body = v.body, cta = v.cta, url = v.url, image = v.image, image_alt = v.image_alt, video = v.video, enabled = v.enabled,
          image_focus = case when c.image = v.image then c.image_focus end, changed_at = pg_catalog.now()
      where c.ad = v_ad and c.advertiser_id = v_from.id;
      if not found then
        raise exception 'invalid_request' using errcode = 'P0001';
      end if;
    end if;
  exception when check_violation or not_null_violation then
    raise exception 'invalid_request' using errcode = 'P0001';
  end;
  return v_ad;
end;
$$;
comment on function public.app_founder_ad_campaign_save(jsonb) is 'Founder only: adds or changes a test ad and turns it on or off. On needs its picture and, for a real business, its permission. The address can hold nothing after ? or # (20270204000000).';
revoke all on function public.app_founder_ad_campaign_save(jsonb) from public, anon;
grant execute on function public.app_founder_ad_campaign_save(jsonb) to authenticated;

create function public.app_founder_ad_discover(p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_now ops.ad_test_settings;
begin
  if p_on is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  lock table ops.ad_test_settings in share row exclusive mode;
  v_now := ops.ad_test_setting();
  if v_now.discover = p_on then
    return;
  end if;
  insert into ops.ad_test_settings (posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent, discover)
  values (v_now.posts_per_ad, v_now.control_percent, v_now.round, v_now.cpm_cents, v_now.cpc_cents, v_now.creator_percent, v_now.fan_pool_percent, p_on);
end;
$$;
comment on function public.app_founder_ad_discover(boolean) is 'Founder only: whether test ads also show on Discover (20270204000000). Members see them there only with the ad_test switch on and notice 1.9 accepted.';
revoke all on function public.app_founder_ad_discover(boolean) from public, anon;
grant execute on function public.app_founder_ad_discover(boolean) to authenticated;

-- 20270201000000's, keeping the Discover choice.
create or replace function public.app_founder_ad_test_save(p_every integer, p_control integer, p_cpm_cents integer, p_cpc_cents integer, p_creator integer, p_fan_pool integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_now ops.ad_test_settings;
begin
  if p_every is null or p_control is null or p_cpm_cents is null or p_cpc_cents is null or p_creator is null or p_fan_pool is null
     or p_every not between 3 and 30 or p_control not between 0 and 50 or p_cpm_cents not between 0 and 100000 or p_cpc_cents not between 0 and 10000
     or p_creator not between 0 and 100 or p_fan_pool not between 0 and 100 or p_creator + p_fan_pool > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  lock table ops.ad_test_settings in share row exclusive mode;
  v_now := ops.ad_test_setting();
  if (v_now.posts_per_ad, v_now.control_percent, v_now.cpm_cents, v_now.cpc_cents, v_now.creator_percent, v_now.fan_pool_percent)
     = (p_every, p_control, p_cpm_cents, p_cpc_cents, p_creator, p_fan_pool) then
    return;
  end if;
  insert into ops.ad_test_settings (posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent, discover)
  values (p_every, p_control, v_now.round + case when p_control <> v_now.control_percent then 1 else 0 end, p_cpm_cents, p_cpc_cents, p_creator, p_fan_pool, v_now.discover);
end;
$$;
