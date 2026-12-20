-- SP-PRODUCT-005A: the pilot waitlist application and the founder's recruitment view (founder decisions of
-- Dec 18, 2026; docs/sp-product-005/WAITLIST-DESIGN.md). Infrastructure only: nothing here opens anything.
--
-- Waitlist side (every database with the waitlist: the waitlist project, staging and, unused, member Production):
--
--   ops.waitlist (new columns)  the application answers: country (ISO 3166-1 alpha-2, self-declared only), how the
--                               person sees themselves using Splitpost (participation: creating, supporting, both or
--                               exploring; recruitment research only, never a role, never copied to an account),
--                               content interests (the member topic slugs, faith excluded), a short motivation
--                               (280 characters, plain text), willingness to give feedback, and for creators the
--                               audience size band, publishing frequency and an optional public https profile link,
--                               plus an optional "how did you hear about us". The existing platform column holds the
--                               primary platform. Entries made before this migration keep every answer and get none
--                               of the new ones (participation stays empty: a legacy entry).
--   ops.join_waitlist_v3        the submission with those answers. Every check of join_waitlist_v2 runs in the same
--                               order (switch, approved notice, email, 18+, consent, notice version, salted keys, the
--                               same three rate limits, new addresses only, consent recorded with the notice version,
--                               the creator link resolved by the server); the new answers are validated with the
--                               other answers, before any rate limit is counted.
--   waitlist_api.submit_v3      its entry point, for waitlist_writer only (submit and submit_v2 stay as they were)
--   ops.waitlist_recruitment_summary  counts only, never an address, id or free text:
--     waitlist_api.admin_recruitment_summary      for waitlist_admin (the admin workflow)
--     waitlist_api.handoff_recruitment_summary    for waitlist_handoff (Control Center, through the bridge)
--   waitlist_api.handoff_application_details  for waitlist_handoff: the application answers of entries already handed
--                               off for review and still eligible (verified, consenting, in retention, undecided).
--                               handoff_export is unchanged; the answers travel by id, without the address.
--
-- Member side (only where the BL-009 review copies exist, 20261224000000: staging and member Production; skipped on
-- the waitlist project, so this one migration applies to the waitlist subset too):
--
--   ops.waitlist_review (new columns)  the same answers on the temporary review copy, and when they arrived
--   ops.waitlist_review decision       adds 'deferred' (the founder's "not now": the copy expires after 30 days as
--                               before, and the applicant is offered again by the next import after that)
--   ops.waitlist_bridge_state          the last waitlist-wide recruitment counts and when they were read
--   public.svc_waitlist_details_needed / svc_waitlist_application_details / svc_waitlist_recruitment_summary
--                               the waitlist-bridge function's new steps (service_role only)
--   ops.waitlist_founder_overview      replaced: the same applicants and counts, plus the new answers and the
--                               recruitment aggregates (the founder only, through app_founder_waitlist_overview)
--   public.app_founder_waitlist_decide replaced: also accepts 'deferred'
--
-- Status model for the founder (no new waitlist status; the least disruptive mapping):
--   Pending verification  waitlist entry not verified           Verified       verified, not yet imported
--   Under review          review copy, decision pending          Shortlisted    review copy approved into a cohort
--   Deferred              review copy, decision deferred         Declined       review copy declined / outcome declined
--   Invited               invitation created (verified email required, unchanged)   Accepted   invitation accepted
-- Nobody is ever rejected automatically: no answer (follower count included) decides anything; selection is manual.
--
-- Nothing is switched on: ops.settings, the function switch and the site form are untouched, no email is sent, no
-- role is created and no password is set. Rollback: scripts/db/staging-rollback-sp005-waitlist-application.sql.

-- ---------------------------------------------------------------------------
-- 1. Fixed lists.

-- ISO 3166-1 alpha-2, every officially assigned code (249). Self-declared by the applicant; never inferred.
create function ops.waitlist_country_codes()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select array[
    'AD','AE','AF','AG','AI','AL','AM','AO','AQ','AR','AS','AT','AU','AW','AX','AZ','BA','BB','BD','BE','BF','BG','BH','BI',
    'BJ','BL','BM','BN','BO','BQ','BR','BS','BT','BV','BW','BY','BZ','CA','CC','CD','CF','CG','CH','CI','CK','CL','CM','CN',
    'CO','CR','CU','CV','CW','CX','CY','CZ','DE','DJ','DK','DM','DO','DZ','EC','EE','EG','EH','ER','ES','ET','FI','FJ','FK',
    'FM','FO','FR','GA','GB','GD','GE','GF','GG','GH','GI','GL','GM','GN','GP','GQ','GR','GS','GT','GU','GW','GY','HK','HM',
    'HN','HR','HT','HU','ID','IE','IL','IM','IN','IO','IQ','IR','IS','IT','JE','JM','JO','JP','KE','KG','KH','KI','KM','KN',
    'KP','KR','KW','KY','KZ','LA','LB','LC','LI','LK','LR','LS','LT','LU','LV','LY','MA','MC','MD','ME','MF','MG','MH','MK',
    'ML','MM','MN','MO','MP','MQ','MR','MS','MT','MU','MV','MW','MX','MY','MZ','NA','NC','NE','NF','NG','NI','NL','NO','NP',
    'NR','NU','NZ','OM','PA','PE','PF','PG','PH','PK','PL','PM','PN','PR','PS','PT','PW','PY','QA','RE','RO','RS','RU','RW',
    'SA','SB','SC','SD','SE','SG','SH','SI','SJ','SK','SL','SM','SN','SO','SR','SS','ST','SV','SX','SY','SZ','TC','TD','TF',
    'TG','TH','TJ','TK','TL','TM','TN','TO','TR','TT','TV','TW','TZ','UA','UG','UM','US','UY','UZ','VA','VC','VE','VG','VI',
    'VN','VU','WF','WS','YE','YT','ZA','ZM','ZW']::text[];
$$;
comment on function ops.waitlist_country_codes() is 'ISO 3166-1 alpha-2 codes (249) a waitlist applicant may declare as their country (SP-PRODUCT-005A). Self-declared only; never inferred from a network address.';

-- The content interests an applicant may choose: the member topic slugs (social.topics, 20261123000000), without
-- faith (a special category of personal data the waitlist does not need).
create function ops.waitlist_content_interest_codes()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select array['food', 'money', 'tech', 'learning', 'music', 'film', 'comedy', 'gaming', 'art', 'style', 'books',
               'fitness', 'sports', 'wellness', 'travel', 'family']::text[];
$$;
comment on function ops.waitlist_content_interest_codes() is 'Content interests a waitlist applicant may choose: the member topic slugs without faith (SP-PRODUCT-005A).';

-- A public creator profile link: https only, no credentials, no spaces or markup, at most 200 characters.
create function ops.waitlist_profile_url_ok(p_url text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_url is not null
    and pg_catalog.char_length(p_url) between 12 and 200
    and p_url ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]<>"''`\\]*)?$';
$$;
comment on function ops.waitlist_profile_url_ok(text) is 'True for an https link to a named host (lowercase, no credentials, no spaces, quotes or markup), 12 to 200 characters (SP-PRODUCT-005A).';

-- Plain short text: trimmed, 1 to 280 characters, no control characters and no markup brackets.
create function ops.waitlist_motivation_ok(p_text text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_text is not null
    and pg_catalog.char_length(p_text) between 1 and 280
    and p_text = pg_catalog.btrim(p_text)
    and p_text !~ '[[:cntrl:]<>]';
$$;
comment on function ops.waitlist_motivation_ok(text) is 'True for plain short text: trimmed, 1 to 280 characters, no control characters, no < or > (SP-PRODUCT-005A).';

revoke all on function ops.waitlist_country_codes() from public, anon, authenticated;
revoke all on function ops.waitlist_content_interest_codes() from public, anon, authenticated;
revoke all on function ops.waitlist_profile_url_ok(text) from public, anon, authenticated;
revoke all on function ops.waitlist_motivation_ok(text) from public, anon, authenticated;
grant execute on function ops.waitlist_country_codes() to service_role;
grant execute on function ops.waitlist_content_interest_codes() to service_role;
grant execute on function ops.waitlist_profile_url_ok(text) to service_role;
grant execute on function ops.waitlist_motivation_ok(text) to service_role;

-- ---------------------------------------------------------------------------
-- 2. The application answers on the waitlist.

alter table ops.waitlist
  add column country              text,
  add column participation        text,
  add column content_interests    text[] not null default '{}',
  add column motivation           text,
  add column feedback_willing     text,
  add column audience_size        text,
  add column publishing_frequency text,
  add column creator_profile_url  text,
  add column heard_via            text,
  add constraint waitlist_country_allowed check (country is null or country = any (ops.waitlist_country_codes())),
  add constraint waitlist_participation_allowed check (participation is null or participation in ('creating', 'supporting', 'both', 'exploring')),
  add constraint waitlist_content_interests_allowed check (content_interests <@ ops.waitlist_content_interest_codes() and pg_catalog.cardinality(content_interests) <= 16),
  add constraint waitlist_motivation_format check (motivation is null or ops.waitlist_motivation_ok(motivation)),
  add constraint waitlist_feedback_allowed check (feedback_willing is null or feedback_willing in ('yes', 'maybe', 'no')),
  add constraint waitlist_audience_size_allowed check (audience_size is null or audience_size in ('under_1k', '1k_5k', '5k_10k', '10k_50k', '50k_100k', '100k_500k', '500k_plus')),
  add constraint waitlist_publishing_frequency_allowed check (publishing_frequency is null or publishing_frequency in ('daily', 'several_weekly', 'weekly', 'monthly', 'occasionally')),
  add constraint waitlist_creator_profile_url_format check (creator_profile_url is null or ops.waitlist_profile_url_ok(creator_profile_url)),
  add constraint waitlist_heard_via_allowed check (heard_via is null or heard_via in ('friend', 'creator', 'social_media', 'search', 'news', 'event', 'other')),
  -- An application (participation answered) is complete: country, at least one interest, motivation and feedback.
  add constraint waitlist_application_complete check (
    participation is null
    or (country is not null and pg_catalog.cardinality(content_interests) >= 1 and motivation is not null and feedback_willing is not null)),
  -- Creator details only for people who create, or are exploring creating; required for creating and both.
  add constraint waitlist_creator_answers_need_creator check (
    (audience_size is null and publishing_frequency is null and creator_profile_url is null)
    or participation in ('creating', 'both', 'exploring')),
  add constraint waitlist_creator_answers_required check (
    participation is null or participation not in ('creating', 'both')
    or (platform is not null and audience_size is not null and publishing_frequency is not null));

-- The platform (from 20261110000000) is now also the primary platform of an applicant who creates or is exploring
-- creating, not only of someone who answered "yes, I share content".
alter table ops.waitlist drop constraint waitlist_creator_details_need_yes;
alter table ops.waitlist add constraint waitlist_creator_details_need_yes
  check (shares_content = 'yes' or participation in ('creating', 'both', 'exploring') or (platform is null and audience_band is null));

comment on column ops.waitlist.country is 'ISO 3166-1 alpha-2 code the applicant declared (SP-PRODUCT-005A). Self-declared only; never inferred from a network address; no residency is tracked.';
comment on column ops.waitlist.participation is 'How the applicant sees themselves using Splitpost: creating, supporting, both or exploring. Recruitment research only: never a role, never copied to an account, never decides what anyone can do. Null: an entry made before the application (legacy).';
comment on column ops.waitlist.content_interests is 'Primary content interests (member topic slugs, faith excluded). Recruitment research only.';
comment on column ops.waitlist.motivation is 'Why the applicant wants to join: plain text, at most 280 characters. Read only by the founder, for manual selection.';
comment on column ops.waitlist.feedback_willing is 'Willing to give feedback during the pilot: yes, maybe or no.';
comment on column ops.waitlist.audience_size is 'Creators only: audience size band (under_1k to 500k_plus). Never decides anything automatically; selection is manual.';
comment on column ops.waitlist.publishing_frequency is 'Creators only: how often they publish.';
comment on column ops.waitlist.creator_profile_url is 'Creators only, optional: a public https profile link the applicant chose to share, for manual review.';
comment on column ops.waitlist.heard_via is 'Optional: how the applicant heard about Splitpost (self-reported, a fixed list). Separate from ?src and ?ref.';

-- ---------------------------------------------------------------------------
-- 3. The submission. Same answers and the same order of checks as join_waitlist_v2.

create function ops.join_waitlist_v3(
  p_email                 text,
  p_country               text,
  p_participation         text,
  p_content_interests     text[],
  p_motivation            text,
  p_feedback_willing      text,
  p_platform              text,
  p_audience_size         text,
  p_publishing_frequency  text,
  p_creator_profile_url   text,
  p_heard_via             text,
  p_source                text,
  p_age_confirmed         boolean,
  p_waitlist_consent      boolean,
  p_notice_version        text,
  p_email_key             text,
  p_client_key            text,
  p_creator_ref           text
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_email      text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  v_country    text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_country, '')));
  v_part       text := nullif(pg_catalog.btrim(coalesce(p_participation, '')), '');
  v_interests  text[];
  -- Whitespace runs (line breaks included) become one space; the result is trimmed.
  v_motivation text := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_motivation, ''), '[[:space:]]+', ' ', 'g')), '');
  v_feedback   text := nullif(pg_catalog.btrim(coalesce(p_feedback_willing, '')), '');
  v_platform   text := nullif(pg_catalog.btrim(coalesce(p_platform, '')), '');
  v_audience   text := nullif(pg_catalog.btrim(coalesce(p_audience_size, '')), '');
  v_frequency  text := nullif(pg_catalog.btrim(coalesce(p_publishing_frequency, '')), '');
  v_url        text := nullif(pg_catalog.btrim(coalesce(p_creator_profile_url, '')), '');
  v_heard      text := nullif(pg_catalog.btrim(coalesce(p_heard_via, '')), '');
  v_source     text := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_source, ''))), '');
  v_ref        text := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_creator_ref, ''))), '');
  v_creator    boolean;
  v_link       uuid;
  v_notice     text;
  v_id         uuid := gen_random_uuid();
  v_inserted   integer;
begin
  if not coalesce((select s.enabled from ops.settings s where s.key = 'waitlist_submissions'), false) then
    return 'closed';
  end if;
  v_notice := (select s.value from ops.settings s where s.key = 'waitlist_notice_version');
  if v_notice is null then
    return 'closed';
  end if;

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or pg_catalog.length(v_email) > 254
     or coalesce(p_age_confirmed, false) is false
     or coalesce(p_waitlist_consent, false) is false then
    return 'invalid';
  end if;
  if p_notice_version is distinct from v_notice then
    return 'notice_changed';
  end if;

  -- The application: every required answer present and from its list.
  if p_content_interests is null or pg_catalog.cardinality(p_content_interests) > 16
     or pg_catalog.array_position(p_content_interests, null) is not null then
    return 'invalid';
  end if;
  v_interests := array(select distinct pg_catalog.btrim(x) from unnest(p_content_interests) x order by 1);
  if v_country = '' or not (v_country = any (ops.waitlist_country_codes()))
     or v_part is null or v_part not in ('creating', 'supporting', 'both', 'exploring')
     or pg_catalog.cardinality(v_interests) < 1 or not (v_interests <@ ops.waitlist_content_interest_codes())
     or v_motivation is null or not ops.waitlist_motivation_ok(v_motivation)
     or v_feedback is null or v_feedback not in ('yes', 'maybe', 'no')
     or (v_heard is not null and v_heard not in ('friend', 'creator', 'social_media', 'search', 'news', 'event', 'other')) then
    return 'invalid';
  end if;
  -- Creator details: only for creating, both or exploring; required for creating and both; checked when given.
  v_creator := v_part in ('creating', 'both', 'exploring');
  if (not v_creator and (v_platform is not null or v_audience is not null or v_frequency is not null or v_url is not null))
     or (v_part in ('creating', 'both') and (v_platform is null or v_audience is null or v_frequency is null))
     or (v_platform is not null and v_platform not in ('youtube', 'tiktok', 'instagram', 'twitch', 'x', 'facebook', 'podcast', 'newsletter', 'other'))
     or (v_audience is not null and v_audience not in ('under_1k', '1k_5k', '5k_10k', '10k_50k', '50k_100k', '100k_500k', '500k_plus'))
     or (v_frequency is not null and v_frequency not in ('daily', 'several_weekly', 'weekly', 'monthly', 'occasionally'))
     or (v_url is not null and not ops.waitlist_profile_url_ok(v_url)) then
    return 'invalid';
  end if;

  if v_source is not null and v_source !~ '^[a-z0-9_-]{1,40}$' then v_source := null; end if;

  if coalesce(p_email_key, '') !~ '^[0-9a-f]{64}$' or coalesce(p_client_key, '') !~ '^[0-9a-f]{64}$' then
    return 'invalid';
  end if;

  delete from ops.waitlist_rate_limits where window_start < pg_catalog.now() - interval '2 days';
  if ops.waitlist_rate_hit('global', interval '1 minute', 60) then
    return 'rate_limited';
  end if;
  if ops.waitlist_rate_hit('client:' || p_client_key, interval '1 hour', 10) then
    return 'rate_limited';
  end if;
  if ops.waitlist_rate_hit('email:' || p_email_key, interval '1 day', 3) then
    return 'rate_limited';
  end if;

  if v_ref is not null then
    select r.link_id into v_link from ops.resolve_creator_link(v_ref) r where r.status = 'valid';
  end if;

  -- New addresses only. An address already on the list is not touched (answers, consent and retention stay).
  -- intent (20261116000000) is filled from participation, so the existing summaries keep working.
  insert into ops.waitlist (
    id, email, interests, shares_content, platform, audience_band, source,
    age_confirmed, waitlist_consent_version, waitlist_consented_at,
    intent, introduced_by_creator, creator_link_id,
    country, participation, content_interests, motivation, feedback_willing,
    audience_size, publishing_frequency, creator_profile_url, heard_via
  )
  values (
    v_id, v_email, '{}', null, case when v_creator then v_platform end, null, v_source,
    true, v_notice, pg_catalog.now(),
    case v_part when 'creating' then 'create' when 'supporting' then 'discover' when 'both' then 'both' end, null, v_link,
    v_country, v_part, v_interests, v_motivation, v_feedback,
    case when v_creator then v_audience end, case when v_creator then v_frequency end, case when v_creator then v_url end, v_heard
  )
  on conflict (email) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    insert into ops.waitlist_consents (waitlist_id, kind, granted, notice_version)
    values (v_id, 'waitlist', true, v_notice);
    insert into ops.acquisition_events (event, source, self_reported_referral, creator_link_id)
    values ('waitlist_signup', v_source, coalesce(v_heard = 'creator', false), v_link);
  end if;

  return 'ok';
end;
$$;
revoke all on function ops.join_waitlist_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)
  from public, anon, authenticated;
grant execute on function ops.join_waitlist_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)
  to service_role;

create function waitlist_api.submit_v3(
  p_email                 text,
  p_country               text,
  p_participation         text,
  p_content_interests     text[],
  p_motivation            text,
  p_feedback_willing      text,
  p_platform              text,
  p_audience_size         text,
  p_publishing_frequency  text,
  p_creator_profile_url   text,
  p_heard_via             text,
  p_source                text,
  p_age_confirmed         boolean,
  p_waitlist_consent      boolean,
  p_notice_version        text,
  p_email_key             text,
  p_client_key            text,
  p_creator_ref           text
)
returns text
language sql
security definer
set search_path = ''
as $$
  select ops.join_waitlist_v3(
    p_email, p_country, p_participation, p_content_interests, p_motivation, p_feedback_willing,
    p_platform, p_audience_size, p_publishing_frequency, p_creator_profile_url, p_heard_via, p_source,
    p_age_confirmed, p_waitlist_consent, p_notice_version, p_email_key, p_client_key, p_creator_ref
  );
$$;

-- ---------------------------------------------------------------------------
-- 4. Recruitment counts: one dimension at a time, counts only (no address, id, date or free text). The
--    distributions count verified entries only, so unverified junk never shapes them; totals show both.

create function ops.waitlist_recruitment_summary()
returns jsonb
language sql
stable
set search_path = ''
as $$
  with v as (select * from ops.waitlist w where w.verified)
  select pg_catalog.jsonb_build_object(
    'total', (select count(*) from ops.waitlist),
    'pending_verification', (select count(*) from ops.waitlist w where not w.verified),
    'verified', (select count(*) from v),
    'verified_applications', (select count(*) from v where v.participation is not null),
    'verified_legacy', (select count(*) from v where v.participation is null),
    'awaiting_review', (select count(*) from ops.waitlist w where w.handoff_exported_at is null and ops.waitlist_handoff_eligible(w)),
    'handed_off', (select count(*) from ops.waitlist w where w.handoff_exported_at is not null),
    'invited', (select count(*) from ops.waitlist w where w.status = 'invited'),
    'declined', (select count(*) from ops.waitlist w where w.status = 'not_selected'),
    'participation', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select coalesce(v.participation, 'legacy') k, count(*) n from v group by 1) s), '{}'::jsonb),
    'audience_size', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select v.audience_size k, count(*) n from v where v.audience_size is not null group by 1) s), '{}'::jsonb),
    'publishing_frequency', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select v.publishing_frequency k, count(*) n from v where v.publishing_frequency is not null group by 1) s), '{}'::jsonb),
    'platform', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select v.platform k, count(*) n from v where v.platform is not null group by 1) s), '{}'::jsonb),
    'country', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select v.country k, count(*) n from v where v.country is not null group by 1) s), '{}'::jsonb),
    'content_interests', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select i k, count(*) n from v, unnest(v.content_interests) i group by 1) s), '{}'::jsonb),
    'feedback_willing', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select v.feedback_willing k, count(*) n from v where v.feedback_willing is not null group by 1) s), '{}'::jsonb),
    'source', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select coalesce(v.source, 'unknown') k, count(*) n from v group by 1) s), '{}'::jsonb),
    'heard_via', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
        select v.heard_via k, count(*) n from v where v.heard_via is not null group by 1) s), '{}'::jsonb),
    'from_creator_links', (select count(*) from v where v.creator_link_id is not null)
  );
$$;
revoke all on function ops.waitlist_recruitment_summary() from public, anon, authenticated;

create function waitlist_api.admin_recruitment_summary()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select ops.waitlist_recruitment_summary();
$$;

create function waitlist_api.handoff_recruitment_summary()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select ops.waitlist_recruitment_summary();
$$;

-- The application answers of entries already handed off and still eligible, by id. Never the address: the review
-- copy already has it. At most 500 ids.
create function waitlist_api.handoff_application_details(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if pg_catalog.cardinality(coalesce(p_ids, '{}')) > 500 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'waitlist_id', w.id,
      'country', w.country,
      'participation', w.participation,
      'content_interests', pg_catalog.to_jsonb(w.content_interests),
      'motivation', w.motivation,
      'feedback_willing', w.feedback_willing,
      'audience_size', w.audience_size,
      'publishing_frequency', w.publishing_frequency,
      'creator_profile_url', w.creator_profile_url,
      'heard_via', w.heard_via) order by w.joined_at)
    from ops.waitlist w
    where w.id = any (coalesce(p_ids, '{}')) and w.handoff_exported_at is not null and ops.waitlist_handoff_eligible(w)), '[]'::jsonb);
end;
$$;

revoke all on function waitlist_api.submit_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function waitlist_api.admin_recruitment_summary() from public, anon, authenticated, service_role;
revoke all on function waitlist_api.handoff_recruitment_summary() from public, anon, authenticated, service_role;
revoke all on function waitlist_api.handoff_application_details(uuid[]) from public, anon, authenticated, service_role;
grant execute on function waitlist_api.submit_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)
  to waitlist_writer;
grant execute on function waitlist_api.admin_recruitment_summary() to waitlist_admin;
grant execute on function waitlist_api.handoff_recruitment_summary() to waitlist_handoff;
grant execute on function waitlist_api.handoff_application_details(uuid[]) to waitlist_handoff;

-- ---------------------------------------------------------------------------
-- 5. Member side: only where the BL-009 review copies exist (20261224000000).

do $member$
begin
  if to_regclass('ops.waitlist_review') is null then
    raise notice 'SP-PRODUCT-005A: no review copies here (the waitlist project); the member side is skipped';
    return;
  end if;

  execute $x$
    alter table ops.waitlist_review
      add column country              text,
      add column participation        text,
      add column content_interests    text[] not null default '{}',
      add column motivation           text,
      add column feedback_willing     text,
      add column audience_size        text,
      add column publishing_frequency text,
      add column creator_profile_url  text,
      add column heard_via            text,
      add column details_at           timestamptz,
      add constraint waitlist_review_country_allowed check (country is null or country = any (ops.waitlist_country_codes())),
      add constraint waitlist_review_participation_allowed check (participation is null or participation in ('creating', 'supporting', 'both', 'exploring')),
      add constraint waitlist_review_content_interests_allowed check (content_interests <@ ops.waitlist_content_interest_codes() and pg_catalog.cardinality(content_interests) <= 16),
      add constraint waitlist_review_motivation_format check (motivation is null or ops.waitlist_motivation_ok(motivation)),
      add constraint waitlist_review_feedback_allowed check (feedback_willing is null or feedback_willing in ('yes', 'maybe', 'no')),
      add constraint waitlist_review_audience_size_allowed check (audience_size is null or audience_size in ('under_1k', '1k_5k', '5k_10k', '10k_50k', '50k_100k', '100k_500k', '500k_plus')),
      add constraint waitlist_review_publishing_frequency_allowed check (publishing_frequency is null or publishing_frequency in ('daily', 'several_weekly', 'weekly', 'monthly', 'occasionally')),
      add constraint waitlist_review_creator_profile_url_format check (creator_profile_url is null or ops.waitlist_profile_url_ok(creator_profile_url)),
      add constraint waitlist_review_heard_via_allowed check (heard_via is null or heard_via in ('friend', 'creator', 'social_media', 'search', 'news', 'event', 'other'))
  $x$;
  execute $x$ alter table ops.waitlist_review drop constraint waitlist_review_decision_allowed $x$;
  execute $x$ alter table ops.waitlist_review add constraint waitlist_review_decision_allowed check (decision in ('pending', 'approved', 'deferred', 'declined')) $x$;
  execute $x$ comment on column ops.waitlist_review.details_at is 'When the application answers arrived from the waitlist (SP-PRODUCT-005A). Null: not yet read, or a legacy entry.' $x$;
  execute $x$ comment on column ops.waitlist_review.decision is 'pending (under review), approved (shortlisted into a cohort, invited on the next send), deferred (not now: the copy expires after 30 days and the applicant is offered again later) or declined.' $x$;

  execute $x$
    alter table ops.waitlist_bridge_state
      add column recruitment_summary    jsonb,
      add column recruitment_summary_at timestamptz,
      add constraint waitlist_bridge_state_summary_object check (recruitment_summary is null or (pg_catalog.jsonb_typeof(recruitment_summary) = 'object' and pg_catalog.octet_length(recruitment_summary::text) <= 65536))
  $x$;
  execute $x$ comment on column ops.waitlist_bridge_state.recruitment_summary is 'The last waitlist-wide recruitment counts read through the bridge (counts only: no address, id or free text), for the founder''s Control Center (SP-PRODUCT-005A).' $x$;

  -- Review copies whose application answers have not been read yet.
  execute $x$
    create function ops.waitlist_details_needed()
    returns jsonb
    language sql
    stable
    security definer
    set search_path = ''
    as $f$
      select coalesce(pg_catalog.jsonb_agg(x.waitlist_id), '[]'::jsonb)
      from (select w.waitlist_id from ops.waitlist_review w where w.details_at is null and w.expires_at > pg_catalog.now()
            order by w.imported_at limit 500) x;
    $f$
  $x$;

  -- Stores the answers the waitlist returned. A row that fails a check is skipped (the copy keeps no answers and is
  -- read again next time); every copy asked about is marked read. Returns how many were stored.
  execute $x$
    create function ops.bridge_application_details(p_ids uuid[], p_rows jsonb)
    returns integer
    language plpgsql
    volatile
    security definer
    set search_path = ''
    as $f$
    declare
      r jsonb;
      n integer := 0;
    begin
      if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) > 500
         or pg_catalog.cardinality(coalesce(p_ids, '{}')) > 500 then
        raise exception 'invalid_rows' using errcode = 'P0001';
      end if;
      for r in select * from pg_catalog.jsonb_array_elements(p_rows) loop
        begin
          update ops.waitlist_review w
          set country = r ->> 'country',
              participation = r ->> 'participation',
              content_interests = coalesce((select pg_catalog.array_agg(i) from pg_catalog.jsonb_array_elements_text(
                                    case when pg_catalog.jsonb_typeof(r -> 'content_interests') = 'array' then r -> 'content_interests' else '[]'::jsonb end) i), '{}'),
              motivation = r ->> 'motivation',
              feedback_willing = r ->> 'feedback_willing',
              audience_size = r ->> 'audience_size',
              publishing_frequency = r ->> 'publishing_frequency',
              creator_profile_url = r ->> 'creator_profile_url',
              heard_via = r ->> 'heard_via',
              details_at = pg_catalog.now()
          where w.waitlist_id = (r ->> 'waitlist_id')::uuid and w.waitlist_id = any (coalesce(p_ids, '{}'));
          if found then n := n + 1; end if;
        exception when check_violation or invalid_text_representation then
          null;
        end;
      end loop;
      update ops.waitlist_review set details_at = pg_catalog.now() where waitlist_id = any (coalesce(p_ids, '{}')) and details_at is null;
      return n;
    end;
    $f$
  $x$;

  execute $x$
    create function ops.bridge_recruitment_summary(p_summary jsonb)
    returns boolean
    language plpgsql
    volatile
    security definer
    set search_path = ''
    as $f$
    begin
      if p_summary is null or pg_catalog.jsonb_typeof(p_summary) <> 'object' or pg_catalog.octet_length(p_summary::text) > 65536
         or p_summary ? 'email' or p_summary ? 'waitlist_id' or p_summary ? 'motivation' then
        raise exception 'invalid_summary' using errcode = 'P0001';
      end if;
      update ops.waitlist_bridge_state set recruitment_summary = p_summary, recruitment_summary_at = pg_catalog.now() where id;
      return found;
    end;
    $f$
  $x$;

  execute $x$
    create function public.svc_waitlist_details_needed() returns jsonb language sql stable security definer set search_path = ''
    as $f$ select ops.waitlist_details_needed() $f$
  $x$;
  execute $x$
    create function public.svc_waitlist_application_details(p_ids uuid[], p_rows jsonb) returns integer language sql volatile security definer set search_path = ''
    as $f$ select ops.bridge_application_details(p_ids, p_rows) $f$
  $x$;
  execute $x$
    create function public.svc_waitlist_recruitment_summary(p_summary jsonb) returns boolean language sql volatile security definer set search_path = ''
    as $f$ select ops.bridge_recruitment_summary(p_summary) $f$
  $x$;

  -- The founder's overview: everything 20261224000000 returned, plus the answers and the recruitment aggregates.
  execute $x$
    create or replace function ops.waitlist_founder_overview()
    returns jsonb
    language plpgsql
    volatile
    security definer
    set search_path = ''
    as $f$
    begin
      perform ops.waitlist_review_expire();
      return pg_catalog.jsonb_build_object(
        'applicants', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'waitlist_id', w.waitlist_id, 'email', w.email, 'joined_at', w.joined_at, 'verified_at', w.verified_at,
            'groups', pg_catalog.to_jsonb(w.groups), 'intent', w.intent, 'platform', w.platform, 'audience_band', w.audience_band,
            'introduced_by_creator', w.introduced_by_creator, 'source', w.source, 'from_creator_link', w.creator_ref is not null,
            'decision', w.decision, 'cohort', w.cohort, 'expires_at', w.expires_at,
            'country', w.country, 'participation', w.participation, 'content_interests', pg_catalog.to_jsonb(w.content_interests),
            'motivation', w.motivation, 'feedback_willing', w.feedback_willing, 'audience_size', w.audience_size,
            'publishing_frequency', w.publishing_frequency, 'creator_profile_url', w.creator_profile_url, 'heard_via', w.heard_via,
            'details_at', w.details_at) order by w.joined_at)
          from ops.waitlist_review w), '[]'::jsonb),
        'invitations', ops.waitlist_invitation_summary() -> 'invitations',
        'recent', ops.waitlist_invitation_summary() -> 'recent',
        'may_send', ops.invites_may_send(),
        'last_import_at', (select last_import_at from ops.waitlist_bridge_state where id),
        'pending_deletions', (select count(*) from ops.waitlist_forget_queue),
        'pending_outcomes', pg_catalog.jsonb_array_length(ops.waitlist_outcomes_pending()),
        'recruitment', pg_catalog.jsonb_build_object(
          'waitlist', (select recruitment_summary from ops.waitlist_bridge_state where id),
          'waitlist_at', (select recruitment_summary_at from ops.waitlist_bridge_state where id),
          'review', (select pg_catalog.jsonb_build_object(
              'total', count(*),
              'decision', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
                  select r.decision k, count(*) n from ops.waitlist_review r group by 1) s), '{}'::jsonb),
              'shortlisted_by_cohort', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
                  select r.cohort k, count(*) n from ops.waitlist_review r where r.decision = 'approved' group by 1) s), '{}'::jsonb),
              -- Emerging creators: under 10,000; established: 10,000 or more. For balance only; never a filter applied for the founder.
              'shortlisted_creators', pg_catalog.jsonb_build_object(
                  'emerging', count(*) filter (where w.decision = 'approved' and w.cohort = 'creator' and w.audience_size in ('under_1k', '1k_5k', '5k_10k')),
                  'established', count(*) filter (where w.decision = 'approved' and w.cohort = 'creator' and w.audience_size in ('10k_50k', '50k_100k', '100k_500k', '500k_plus')),
                  'unknown', count(*) filter (where w.decision = 'approved' and w.cohort = 'creator' and w.audience_size is null)))
            from ops.waitlist_review w),
          'cohorts', (select pg_catalog.jsonb_build_object(
              'invited', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
                  select coalesce(i.cohort, 'unknown') k, count(*) n from ops.invitations i
                  where i.waitlist_id is not null and i.revoked_at is null group by 1) s), '{}'::jsonb),
              'accepted', coalesce((select pg_catalog.jsonb_object_agg(k, n) from (
                  select coalesce(i.cohort, 'unknown') k, count(*) n from ops.invitations i
                  where i.waitlist_id is not null and i.accepted_at is not null group by 1) s), '{}'::jsonb)))
        )
      );
    end;
    $f$
  $x$;

  -- Approve, defer or decline applicants, or set them back to under review. Only copies not yet invited change.
  execute $x$
    create or replace function public.app_founder_waitlist_decide(p_ids uuid[], p_decision text, p_cohort text)
    returns integer
    language plpgsql
    volatile
    security definer
    set search_path = ''
    as $f$
    declare
      v_uid uuid := social.current_founder();
    begin
      if p_decision is null or p_decision not in ('approved', 'declined', 'deferred', 'pending') then
        raise exception 'invalid_decision' using errcode = 'P0001';
      end if;
      if p_decision = 'approved' and (p_cohort is null or p_cohort not in ('creator', 'fan', 'tester')) then
        raise exception 'invalid_cohort' using errcode = 'P0001';
      end if;
      if pg_catalog.cardinality(coalesce(p_ids, '{}')) not between 1 and 500 then
        raise exception 'invalid_selection' using errcode = 'P0001';
      end if;
      return ops.waitlist_decide(p_ids, p_decision, p_cohort);
    end;
    $f$
  $x$;

  execute $x$ revoke all on function ops.waitlist_details_needed() from public, anon, authenticated $x$;
  execute $x$ revoke all on function ops.bridge_application_details(uuid[], jsonb) from public, anon, authenticated $x$;
  execute $x$ revoke all on function ops.bridge_recruitment_summary(jsonb) from public, anon, authenticated $x$;
  execute $x$ revoke all on function public.svc_waitlist_details_needed() from public, anon, authenticated $x$;
  execute $x$ revoke all on function public.svc_waitlist_application_details(uuid[], jsonb) from public, anon, authenticated $x$;
  execute $x$ revoke all on function public.svc_waitlist_recruitment_summary(jsonb) from public, anon, authenticated $x$;
  execute $x$ grant execute on function public.svc_waitlist_details_needed() to service_role $x$;
  execute $x$ grant execute on function public.svc_waitlist_application_details(uuid[], jsonb) to service_role $x$;
  execute $x$ grant execute on function public.svc_waitlist_recruitment_summary(jsonb) to service_role $x$;
  -- (ops.waitlist_founder_overview and app_founder_waitlist_decide keep the grants 20261224000000 gave them.)
end
$member$;
