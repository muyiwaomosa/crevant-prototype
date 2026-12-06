-- SP-ACT-001 Release 1, registration journey (founder decisions of December 6,
-- 2026: docs/sp-act-001/DECISIONS.md, IMPLEMENTATION-REGISTER.md R1.6 to R1.8).
--
-- Adds three things and changes nothing that exists, except one widened
-- check constraint (section 3). Safe on every database: the funnel switch is
-- created OFF, and the other two only answer the signed-in account or the
-- visitor about their own link.
--
-- 1. Early capacity check (R1.7). public.app_registration_link_status(code),
--    callable by visitors, answers one coarse word for an invitation or
--    referral link: ok, full, paused, referrer_limit or invalid. It is
--    ops.registration_check (the account creation hook's and the claim's own
--    check) mapped to those words; 'closed' (external access not approved)
--    reads as 'paused'. No counts, no limits, no owner, nothing personal. The
--    register page asks it when the link opens and before the sign-up, so a
--    full or paused registration is shown before the password; the hook and
--    the claim still check everything again.
-- 2. Registration funnel events (R1.8; D7: 90 days, then aggregated, founder
--    and service role only). analytics.registration_funnel_events keeps a
--    random per-tab session id, an allow-listed event and reason code, and the
--    time: no account, email, address, device or IP. Visitors and members
--    record through public.app_record_funnel_event, which stores nothing and
--    answers false while the registration_funnel switch is OFF (created OFF:
--    the privacy notice that discloses it is not published yet). At most 40
--    events per session and 5000 an hour are kept. analytics.
--    registration_funnel_retention(), run daily from pg_cron (not scheduled
--    here), adds every whole day older than 90 days to
--    analytics.registration_funnel_daily (counts only) and deletes its events.
--    The founder reads both through public.app_founder_registration_funnel.
-- 3. Finish joining (R1.6). A signed-in account with no membership (the
--    sign-up was interrupted: no link on the account, a link no longer valid,
--    or documents required after it signed up) gives a link, the 18+
--    confirmation and acceptance of the current documents.
--    public.app_finish_joining records the confirmation and the acceptances
--    at that moment (source in_app and joining), then claims through
--    public.app_claim_access, unchanged, so every check, the lock and the
--    attribution are the claim's own. Nothing is kept unless membership is
--    granted. public.app_joining_status tells the app what to ask.
--    ops.policy_acceptances.source gains 'joining'.
--
-- Independent of the migrations held from member Production: it replaces
-- nothing any of them defines.

-- ---------------------------------------------------------------------------
-- 1. Early capacity check (visitors)

create function public.app_registration_link_status(p_code text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text := lower(pg_catalog.btrim(coalesce(p_code, '')));
  v_status text;
begin
  if v_code !~ '^[0-9a-f]{16}$' then
    return 'invalid';
  end if;
  v_status := (ops.registration_check(v_code)).status;
  return case v_status
    when 'valid' then 'ok'
    when 'full' then 'full'
    when 'referrer_limit' then 'referrer_limit'
    when 'paused' then 'paused'
    when 'closed' then 'paused'
    else 'invalid'
  end;
end;
$$;
comment on function public.app_registration_link_status(text) is 'Visitors: one coarse word for a registration link (ok, full, paused, referrer_limit, invalid) from ops.registration_check, so the register page can say so before the password. No counts or personal data; sign-up and the claim check again (20270119000000).';
revoke all on function public.app_registration_link_status(text) from public;
grant execute on function public.app_registration_link_status(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Registration funnel events

-- The switch, OFF (the list of switch names is read from the constraint and extended).
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('registration_funnel' = any (v_list)) then
    v_list := v_list || 'registration_funnel'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('registration_funnel', false);

create table analytics.registration_funnel_events (
  id           bigint generated always as identity primary key,
  session_id   text not null check (session_id ~ '^[0-9a-f]{32}$'),
  event        text not null check (event in ('link_opened', 'form_submitted', 'signup_sent', 'resend_requested',
                                               'link_expired', 'confirmed', 'setup_completed', 'refused')),
  reason       text check (reason in ('invalid', 'paused', 'closed', 'full', 'referrer_limit', 'adult_required',
                                      'policies_required', 'email_invalid', 'weak_password', 'rate_limited',
                                      'captcha_failed', 'signup_disabled', 'expired', 'error')),
  occurred_at  timestamptz not null default pg_catalog.now()
);
comment on table analytics.registration_funnel_events is 'Registration funnel steps (20270119000000): a random per-tab session id, the step, an optional reason code and the time. No account, email, address, device or IP. Kept 90 days, then counted in registration_funnel_daily and deleted (registration_funnel_retention). Founder and service role only.';
create index registration_funnel_events_by_time on analytics.registration_funnel_events (occurred_at);
create index registration_funnel_events_by_session on analytics.registration_funnel_events (session_id);
alter table analytics.registration_funnel_events enable row level security;
revoke all on table analytics.registration_funnel_events from public, anon, authenticated;

create table analytics.registration_funnel_daily (
  day       date not null,
  event     text not null,
  reason    text not null default '',
  events    integer not null check (events >= 0),
  sessions  integer not null check (sessions >= 0),
  primary key (day, event, reason)
);
comment on table analytics.registration_funnel_daily is 'Registration funnel counts per Toronto day, step and reason (empty: none), for days older than the 90 days of registration_funnel_events (20270119000000). Counts only.';
alter table analytics.registration_funnel_daily enable row level security;
revoke all on table analytics.registration_funnel_daily from public, anon, authenticated;

-- Records one step. True while recording is on (whether or not a limit kept
-- this one out), false while the switch is off (nothing stored).
create function ops.registration_funnel_record(p_session text, p_event text, p_reason text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_session text := lower(coalesce(p_session, ''));
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
begin
  if not ops.feature_on('registration_funnel') then
    return false;
  end if;
  if v_session !~ '^[0-9a-f]{32}$'
     or p_event is null or p_event not in ('link_opened', 'form_submitted', 'signup_sent', 'resend_requested',
                                           'link_expired', 'confirmed', 'setup_completed', 'refused')
     or (v_reason is not null and v_reason not in ('invalid', 'paused', 'closed', 'full', 'referrer_limit', 'adult_required',
                                                   'policies_required', 'email_invalid', 'weak_password', 'rate_limited',
                                                   'captcha_failed', 'signup_disabled', 'expired', 'error')) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Per session, and overall per hour, so a flood can't fill the table.
  if (select count(*) from analytics.registration_funnel_events e where e.session_id = v_session) >= 40
     or (select count(*) from analytics.registration_funnel_events e where e.occurred_at > pg_catalog.now() - interval '1 hour') >= 5000 then
    return true;
  end if;
  insert into analytics.registration_funnel_events (session_id, event, reason) values (v_session, p_event, v_reason);
  return true;
end;
$$;
comment on function ops.registration_funnel_record(text, text, text) is 'Records one registration funnel step while the registration_funnel switch is on (40 per session, 5000 an hour); false while it is off, storing nothing (20270119000000). Called by public.app_record_funnel_event.';
revoke all on function ops.registration_funnel_record(text, text, text) from public, anon, authenticated;

create function public.app_record_funnel_event(p_session text, p_event text, p_reason text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return ops.registration_funnel_record(p_session, p_event, p_reason);
end;
$$;
comment on function public.app_record_funnel_event(text, text, text) is 'Visitors and members: records one registration funnel step (random session id, allow-listed step and reason; nothing personal). Stores nothing and answers false while the registration_funnel switch is off (20270119000000).';
revoke all on function public.app_record_funnel_event(text, text, text) from public;
grant execute on function public.app_record_funnel_event(text, text, text) to anon, authenticated;

-- Retention (D7): run daily from pg_cron, for example
--   select cron.schedule('registration-funnel-retention', '41 4 * * *', 'select analytics.registration_funnel_retention()');
-- Every whole Toronto day older than 90 days is counted into
-- registration_funnel_daily, then its events are deleted. Idempotent.
create function analytics.registration_funnel_retention()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_before date := (pg_catalog.now() at time zone 'America/Toronto')::date - 90;
  v_days integer;
  v_deleted integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('splitpost:registration_funnel_retention'));
  insert into analytics.registration_funnel_daily as d (day, event, reason, events, sessions)
  select (e.occurred_at at time zone 'America/Toronto')::date, e.event, coalesce(e.reason, ''), count(*), count(distinct e.session_id)
  from analytics.registration_funnel_events e
  where (e.occurred_at at time zone 'America/Toronto')::date < v_before
  group by 1, 2, 3
  on conflict (day, event, reason) do update set events = d.events + excluded.events, sessions = d.sessions + excluded.sessions;
  get diagnostics v_days = row_count;
  delete from analytics.registration_funnel_events e where (e.occurred_at at time zone 'America/Toronto')::date < v_before;
  get diagnostics v_deleted = row_count;
  return pg_catalog.jsonb_build_object('before', v_before, 'counted_rows', v_days, 'deleted_events', v_deleted);
end;
$$;
comment on function analytics.registration_funnel_retention() is 'D7 retention: counts every whole Toronto day older than 90 days of registration funnel events into registration_funnel_daily, then deletes those events. Run daily from pg_cron; not scheduled by the migration (20270119000000).';
revoke all on function analytics.registration_funnel_retention() from public, anon, authenticated;

-- The founder's view: per day, step and reason, events and sessions, from the
-- events still kept and from the daily counts.
create function ops.registration_funnel_report(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with since as (select (pg_catalog.now() at time zone 'America/Toronto')::date - least(greatest(coalesce(p_days, 30), 1), 400) + 1 as d),
  rows_ as (
    select (e.occurred_at at time zone 'America/Toronto')::date as day, e.event, coalesce(e.reason, '') as reason,
           count(*)::integer as events, count(distinct e.session_id)::integer as sessions
    from analytics.registration_funnel_events e, since
    where (e.occurred_at at time zone 'America/Toronto')::date >= since.d
    group by 1, 2, 3
    union all
    select a.day, a.event, a.reason, a.events, a.sessions
    from analytics.registration_funnel_daily a, since
    where a.day >= since.d
  )
  select pg_catalog.jsonb_build_object(
    'recording', ops.feature_on('registration_funnel'),
    'days', least(greatest(coalesce(p_days, 30), 1), 400),
    'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('day', r.day, 'event', r.event, 'reason', nullif(r.reason, ''),
                                                                                'events', r.events, 'sessions', r.sessions)
                                                  order by r.day desc, r.event, r.reason) from rows_ r), '[]'::jsonb));
$$;
comment on function ops.registration_funnel_report(integer) is 'Registration funnel counts per Toronto day, step and reason over the last p_days days (1 to 400), from kept events and daily counts (20270119000000). Called by public.app_founder_registration_funnel.';
revoke all on function ops.registration_funnel_report(integer) from public, anon, authenticated;

create function public.app_founder_registration_funnel(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.registration_funnel_report(p_days);
end;
$$;
comment on function public.app_founder_registration_funnel(integer) is 'Founder: registration funnel counts per day, step and reason, and whether recording is on (20270119000000).';
revoke all on function public.app_founder_registration_funnel(integer) from public, anon;
grant execute on function public.app_founder_registration_funnel(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Finish joining (signed-in accounts without membership)

alter table ops.policy_acceptances drop constraint policy_acceptances_source_check;
alter table ops.policy_acceptances add constraint policy_acceptances_source_check
  check (source in ('registration', 'in_app', 'joining'));
comment on column ops.policy_acceptances.source is 'registration: accepted when signing up. in_app: an existing member accepted a later required version in the app (20261231200000). joining: accepted when finishing joining after an interrupted registration (20270119000000).';

-- What the finish joining step asks: the required versions (null: none), and
-- whether the account already confirmed it is 18 or older.
create function public.app_joining_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object(
    'required', ops.required_policies(),
    'adult_attested', exists (select 1 from ops.age_attestations t where t.user_id = v_uid),
    'member', exists (select 1 from ops.member_access a where a.user_id = v_uid));
end;
$$;
comment on function public.app_joining_status() is 'Signed-in accounts: what finishing joining asks (the required document versions, whether the 18+ confirmation is recorded, whether a membership exists) (20270119000000).';
revoke all on function public.app_joining_status() from public, anon;
grant execute on function public.app_joining_status() to authenticated;

-- Records the 18+ confirmation and the acceptance of exactly the required
-- versions, as given now, then claims through public.app_claim_access. Kept
-- only if membership is granted; otherwise the claim's answer is returned and
-- nothing is recorded. Answers as app_claim_access, plus 'adult_required'.
create function public.app_finish_joining(p_code text, p_adult_attested boolean, p_adult_wording text, p_policy_wording text, p_policy_versions jsonb)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_result text;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  -- An account that has (or had) membership gets the claim's answer, unchanged.
  if exists (select 1 from ops.member_access a where a.user_id = v_uid) then
    return public.app_claim_access(p_code, p_adult_attested, p_adult_wording);
  end if;
  if (select x.email_confirmed_at from auth.users x where x.id = v_uid) is null then
    return 'not_confirmed';
  end if;
  if p_adult_attested is not true then
    return 'adult_required';
  end if;
  if p_adult_wording is null or p_adult_wording !~ '^[a-z0-9][a-z0-9._-]{0,31}$' then
    raise exception 'invalid_wording_version' using errcode = 'P0001';
  end if;
  if exists (select 1 from ops.policy_requirements) then
    if p_policy_wording is null or p_policy_wording !~ '^[a-z0-9][a-z0-9._-]{0,31}$'
       or p_policy_versions is null or pg_catalog.jsonb_typeof(p_policy_versions) <> 'object' then
      raise exception 'invalid_request' using errcode = 'P0001';
    end if;
    -- The account must have been shown exactly the versions now required.
    if exists (select 1 from ops.policy_requirements r where (p_policy_versions ->> r.document) is distinct from r.version) then
      raise exception 'versions_changed' using errcode = 'P0001',
        detail = 'The required versions changed since the page was opened. Reload to see the current ones.';
    end if;
  end if;

  begin
    insert into ops.age_attestations (user_id, wording_version, source)
    values (v_uid, p_adult_wording, 'in_app')
    on conflict (user_id) do nothing;
    insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
    select v_uid, r.document, r.version, p_policy_wording, pg_catalog.now(), 'joining'
    from ops.policy_requirements r
    where not exists (select 1 from ops.policy_acceptances a where a.user_id = v_uid and a.document = r.document and a.version = r.version)
    on conflict (user_id, document, version) do nothing;
    v_result := public.app_claim_access(p_code, true, p_adult_wording);
    if v_result is distinct from 'active' then
      -- Undo the confirmation and acceptances recorded above; return the claim's answer.
      raise exception using errcode = 'SPJ01', message = coalesce(v_result, 'invalid');
    end if;
  exception when sqlstate 'SPJ01' then
    v_result := sqlerrm;
  end;
  return v_result;
end;
$$;
comment on function public.app_finish_joining(text, boolean, text, text, jsonb) is 'Signed-in accounts without membership: records the 18+ confirmation and acceptance of exactly the required document versions, at this moment, and claims membership through public.app_claim_access (its checks, lock and attribution). Kept only if membership is granted (20270119000000).';
revoke all on function public.app_finish_joining(text, boolean, text, text, jsonb) from public, anon;
grant execute on function public.app_finish_joining(text, boolean, text, text, jsonb) to authenticated;
