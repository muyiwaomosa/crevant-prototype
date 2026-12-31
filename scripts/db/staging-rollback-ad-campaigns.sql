-- Undoes 20270204000000 (test advertisers and campaigns). Tested locally by scripts/db/rollback-ad-campaigns-test.sh.
-- Written for Staging; on member Production only by the founder's decision, after a fresh backup.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ad-campaigns.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE AD CAMPAIGNS' -f ...
--
-- The everyday way back needs no database change: turn the campaigns off in Control Center, or switch ad_test off.
--
-- app_ad_test and app_founder_ad_test_save are exactly as 20270201000000 wrote them again (their grants never changed). The
-- advertisers, the campaigns, where each ad was shown, the Discover choice and the founder's functions are removed. What was
-- counted (ops.ad_test_views) is kept. The app goes back to its own four made up ads on Home. No file is deleted.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, an ad for a real business is on
-- or test ads show on Discover (turn both off first), or another function uses one of its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE AD CAMPAIGNS' then
    raise exception 'apply needs the confirmation phrase: REMOVE AD CAMPAIGNS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270204000000')
     or to_regclass('ops.ad_test_advertisers') is null
     or to_regclass('ops.ad_test_campaigns') is null
     or to_regprocedure('public.app_ad_test_placed(uuid, text, integer, text)') is null
     or to_regprocedure('public.app_founder_ad_campaigns(integer)') is null
     or to_regprocedure('public.app_founder_ad_advertiser_save(uuid, text, boolean, text)') is null
     or to_regprocedure('public.app_founder_ad_campaign_save(jsonb)') is null
     or to_regprocedure('public.app_founder_ad_discover(boolean)') is null
     or to_regprocedure('ops.ad_test_real_notice_accepted(uuid)') is null
     or to_regprocedure('ops.ad_test_file_ready(text, boolean)') is null
     or to_regprocedure('ops.ad_test_ads_for(uuid)') is null
     or to_regprocedure('ops.ad_test_card(ops.ad_test_campaigns)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'ops.ad_test_views'::regclass and attname = 'place' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = 'ops.ad_test_settings'::regclass and attname = 'discover' and not attisdropped) then
    raise exception 'refused: expected objects are missing (20270204000000 ad campaigns), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270204000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.ad_test_campaigns c join ops.ad_test_advertisers a on a.id = c.advertiser_id where c.enabled and not a.made_up) then
    raise exception 'refused, nothing changed: an ad for a real business is on; turn it off in Control Center first';
  end if;
  if (ops.ad_test_setting()).discover then
    raise exception 'refused, nothing changed: test ads show on Discover; turn that off in Control Center first';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_ad_test_placed(uuid, text, integer, text)'::regprocedure,
                        'public.app_founder_ad_campaigns(integer)'::regprocedure,
                        'public.app_founder_ad_advertiser_save(uuid, text, boolean, text)'::regprocedure,
                        'public.app_founder_ad_campaign_save(jsonb)'::regprocedure,
                        'public.app_founder_ad_discover(boolean)'::regprocedure,
                        'ops.ad_test_real_notice_accepted(uuid)'::regprocedure,
                        'ops.ad_test_file_ready(text, boolean)'::regprocedure,
                        'ops.ad_test_ads_for(uuid)'::regprocedure,
                        'ops.ad_test_card(ops.ad_test_campaigns)'::regprocedure,
                        'public.app_ad_test()'::regprocedure,
                        'public.app_founder_ad_test_save(integer, integer, integer, integer, integer, integer)'::regprocedure)
      and p.prosrc ~ '(ops\.ad_test_(advertisers|campaigns|real_notice|file_ready|ads_for|card)|app_ad_test_placed|app_founder_ad_(campaign|advertiser|discover))') then
    raise exception 'refused, nothing changed: another function uses an object of 20270204000000';
  end if;
end $$;

-- As 20270201000000 wrote them.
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
                        where v.member_id = v_uid and v.hidden_at is not null), '[]'::jsonb));
end;
$$;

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
  insert into ops.ad_test_settings (posts_per_ad, control_percent, round, cpm_cents, cpc_cents, creator_percent, fan_pool_percent)
  values (p_every, p_control, v_now.round + case when p_control <> v_now.control_percent then 1 else 0 end, p_cpm_cents, p_cpc_cents, p_creator, p_fan_pool);
end;
$$;

drop function public.app_ad_test_placed(uuid, text, integer, text);
drop function public.app_founder_ad_campaigns(integer);
drop function public.app_founder_ad_advertiser_save(uuid, text, boolean, text);
drop function public.app_founder_ad_campaign_save(jsonb);
drop function public.app_founder_ad_discover(boolean);
drop function ops.ad_test_real_notice_accepted(uuid);
drop function ops.ad_test_file_ready(text, boolean);
drop function ops.ad_test_ads_for(uuid);
drop function ops.ad_test_card(ops.ad_test_campaigns);
drop table ops.ad_test_campaigns;
drop table ops.ad_test_advertisers;
alter table ops.ad_test_views drop column place;
alter table ops.ad_test_settings drop column discover;

delete from supabase_migrations.schema_migrations where version = '20270204000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the test advertisers and campaigns are removed, and the app shows its own four made up ads on Home again; every counted ad, member, post, ledger row and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
