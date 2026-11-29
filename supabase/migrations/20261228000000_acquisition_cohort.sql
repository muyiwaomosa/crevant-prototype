-- Early access and the pilot baseline (controlled early access on member
-- Production, founder decisions of November 29, 2026). Review guide:
-- docs/INTELLIGENCE.md, "Early access and the pilot".
--
-- Early-access members are identifiable apart from the formal 60-day pilot,
-- in two separate ways:
--
-- 1. Acquisition cohort: how and when a member joined. Every membership row
--    (ops.member_access) gets acquisition_cohort, 'early_access' or 'pilot',
--    set by the database when the row is created: 'pilot' if the membership
--    was granted on or after the pilot start, otherwise 'early_access'.
--    Whatever writes the row (the registration claim, the founder, any later
--    path), the value is the database's, and it never changes afterwards.
--    Existing members are early access (no pilot start is set).
-- 2. Reporting period: when activity happened. ops.pilot_baseline holds the
--    pilot start, unset until the founder sets it (ops.set_pilot_start, SQL
--    Editor only, every change recorded). It can't be set in the past, and
--    once the pilot has started it is fixed, so cohorts and periods always
--    agree. Pilot figures count only activity on or after it; activity before
--    it stays visible as the early access period.
-- 3. public.app_founder_program(): the founder's split of the existing
--    intelligence (the North Star from ops.connections, registrations,
--    activation, content and simulated Connection Points) by period and by
--    acquisition cohort. A new function: app_founder_overview and
--    app_founder_activation are unchanged.
--
-- Nothing is migrated, reset or recalculated: early-access members carry into
-- the pilot with their content, relationships, Connection Points,
-- qualification progress and simulated earnings exactly as they are.
--
-- Independent of the migrations held from member Production (20261223000000
-- to 20261227000000): it creates only new objects and one column, redefines
-- no existing function or view, and uses only objects from unheld
-- migrations. It is listed in supabase/members-independent-migrations.txt and
-- proved by scripts/db/members-unheld-test.sh.

-- ---------------------------------------------------------------------------
-- 1. The pilot baseline

create table ops.pilot_baseline (
  id          boolean primary key default true check (id),
  starts_at   timestamptz,
  updated_at  timestamptz not null default pg_catalog.now(),
  updated_by  text not null default 'migration'
);
comment on table ops.pilot_baseline is 'The formal pilot start (one row). Unset until the founder sets it with ops.set_pilot_start; never in the past, and fixed once reached. Pilot figures count only activity on or after it.';
insert into ops.pilot_baseline (id) values (true);
alter table ops.pilot_baseline enable row level security;
revoke all on table ops.pilot_baseline from public, anon, authenticated;

create table ops.pilot_baseline_events (
  id               bigint generated always as identity primary key,
  changed_at       timestamptz not null default pg_catalog.now(),
  changed_by       text not null,
  reason           text not null,
  before_starts_at timestamptz,
  after_starts_at  timestamptz,
  db_session_user  text not null default session_user
);
comment on table ops.pilot_baseline_events is 'Every change to the pilot start. Append-only.';
alter table ops.pilot_baseline_events enable row level security;
revoke all on table ops.pilot_baseline_events from public, anon, authenticated;
create trigger pilot_baseline_events_no_update
before update or delete on ops.pilot_baseline_events
for each row execute function ops.history_append_only();

-- The pilot start, or null while none is set.
create function ops.pilot_starts_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select b.starts_at from ops.pilot_baseline b where b.id;
$$;
revoke all on function ops.pilot_starts_at() from public, anon, authenticated;

-- The acquisition cohort of someone joining at p_at.
create function ops.acquisition_cohort_at(p_at timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when b.starts_at is not null and p_at >= b.starts_at then 'pilot' else 'early_access' end
  from ops.pilot_baseline b where b.id;
$$;
revoke all on function ops.acquisition_cohort_at(timestamptz) from public, anon, authenticated;

-- Sets (or, with null, clears) the pilot start: the founder, in the SQL
-- Editor. Refused once the pilot has started, and for a time in the past.
create function ops.set_pilot_start(p_actor text, p_starts_at timestamptz, p_reason text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  b ops.pilot_baseline;
begin
  if p_actor is null or char_length(pg_catalog.btrim(p_actor)) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Give a label for who is making the change (no email address).';
  end if;
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) not between 1 and 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  select * into b from ops.pilot_baseline where id for update;
  if b.starts_at is not null and b.starts_at <= pg_catalog.now() then
    raise exception 'pilot_already_started' using errcode = 'P0001',
      detail = 'The pilot start is fixed once the pilot has started, so cohorts and periods stay consistent.';
  end if;
  if p_starts_at is not null and p_starts_at < pg_catalog.now() then
    raise exception 'pilot_start_in_past' using errcode = 'P0001',
      detail = 'Members who joined before now joined in early access; choose now or a later time.';
  end if;
  update ops.pilot_baseline set starts_at = p_starts_at, updated_at = pg_catalog.now(), updated_by = p_actor where id;
  insert into ops.pilot_baseline_events (changed_by, reason, before_starts_at, after_starts_at)
  values (p_actor, pg_catalog.btrim(p_reason), b.starts_at, p_starts_at);
  return p_starts_at;
end;
$$;
comment on function ops.set_pilot_start(text, timestamptz, text) is 'Founder only (SQL Editor): sets the formal pilot start, or clears one not yet reached. Never in the past; fixed once reached. Recorded in ops.pilot_baseline_events.';
revoke all on function ops.set_pilot_start(text, timestamptz, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The acquisition cohort

alter table ops.member_access
  add column acquisition_cohort text not null default 'early_access'
  check (acquisition_cohort in ('early_access', 'pilot'));
comment on column ops.member_access.acquisition_cohort is 'How the member joined: early_access (before the pilot start) or pilot (on or after it). Set by the database when the membership is created; never changed.';

create function ops.member_access_acquisition_cohort()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.acquisition_cohort := ops.acquisition_cohort_at(coalesce(new.granted_at, pg_catalog.now()));
  elsif new.acquisition_cohort is distinct from old.acquisition_cohort then
    raise exception 'the acquisition cohort cannot be changed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function ops.member_access_acquisition_cohort() from public, anon, authenticated;
create trigger member_access_acquisition_cohort
before insert or update on ops.member_access
for each row execute function ops.member_access_acquisition_cohort();

-- ---------------------------------------------------------------------------
-- 3. The founder's split by period and cohort

-- Figures for activity in [p_from, p_to), from the same records and
-- definitions as app_founder_overview. Test accounts are excluded from the
-- actual figures and counted apart.
create function ops.program_period(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select x.consumer, x.test, x.founder_dependent, a.acquisition_cohort as consumer_cohort
    from ops.connections(coalesce(p_from, '-infinity'::timestamptz), p_to) x
    left join ops.member_access a on a.user_id = x.consumer
  )
  select pg_catalog.jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'connections', pg_catalog.jsonb_build_object(
      'kind', 'actual',
      'definition', 'Unique (consumer, creator) pairs with a qualifying connection at any time in the period (the North Star rules, over the whole period rather than one week)',
      'total', (select count(*) from c where not c.test),
      'founder_dependent', (select count(*) from c where not c.test and c.founder_dependent),
      'early_access_consumers', (select count(*) from c where not c.test and c.consumer_cohort = 'early_access'),
      'pilot_consumers', (select count(*) from c where not c.test and c.consumer_cohort = 'pilot'),
      'test', (select count(*) from c where c.test)),
    'registrations', (select count(*) from ops.registrations r
                      where r.claimed_at >= coalesce(p_from, '-infinity'::timestamptz) and r.claimed_at < p_to and r.cohort <> 'tester'),
    'posts', (select count(*) from social.posts s
              where s.deleted_at is null and s.created_at >= coalesce(p_from, '-infinity'::timestamptz) and s.created_at < p_to
                and not exists (select 1 from ops.member_access a where a.user_id = s.author_id and a.cohort = 'tester')),
    'meaningful_comments', (select count(*) from social.comments m
                            where m.deleted_at is null and m.created_at >= coalesce(p_from, '-infinity'::timestamptz) and m.created_at < p_to
                              and social.meaningful_comment(m.body)
                              and not exists (select 1 from ops.member_access a where a.user_id = m.author_id and a.cohort = 'tester')),
    'follows', (select count(*) from social.follow_events e
                where e.action = 'followed' and e.occurred_at >= coalesce(p_from, '-infinity'::timestamptz) and e.occurred_at < p_to
                  and not exists (select 1 from ops.member_access a where a.user_id = e.follower_id and a.cohort = 'tester')),
    'recognized_points', pg_catalog.jsonb_build_object(
      'kind', 'simulated',
      'points', coalesce((select sum(l.points) from sim.points_ledger l
                          where not l.redeemable and l.created_at >= coalesce(p_from, '-infinity'::timestamptz) and l.created_at < p_to
                            and not exists (select 1 from ops.member_access a where a.user_id = l.member_id and a.cohort = 'tester')), 0)));
$$;
revoke all on function ops.program_period(timestamptz, timestamptz) from public, anon, authenticated;

create function public.app_founder_program()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_now timestamptz := pg_catalog.now();
  v_start timestamptz := ops.pilot_starts_at();
  -- The pilot period exists only once the start is reached.
  v_pilot timestamptz := case when v_start is not null and v_start <= v_now then v_start end;
  v_first_week timestamptz;
begin
  perform v_uid;
  v_first_week := ops.week_start(coalesce(v_pilot, v_now));
  return pg_catalog.jsonb_build_object(
    'generated_at', v_now,
    'pilot_starts_at', v_start,
    'pilot_started', v_pilot is not null,
    'joining_now', ops.acquisition_cohort_at(v_now),
    -- How members joined. Testers and the founder are excluded, as in app_founder_activation.
    'cohorts', (select pg_catalog.jsonb_object_agg(k.cohort, pg_catalog.jsonb_build_object(
                  'active_members', (select count(*) from ops.member_access a
                                     where a.acquisition_cohort = k.cohort and a.status = 'active'
                                       and (a.expires_at is null or a.expires_at > v_now) and a.cohort not in ('tester', 'founder')),
                  'registrations', (select count(*) from ops.registrations r join ops.member_access a on a.user_id = r.user_id
                                    where a.acquisition_cohort = k.cohort and r.cohort <> 'tester'),
                  'by_referral', (select count(*) from ops.registrations r join ops.member_access a on a.user_id = r.user_id
                                  where a.acquisition_cohort = k.cohort and r.cohort <> 'tester' and r.kind = 'referral'),
                  -- The overview's 7-day activation: within 7 days of registering, a follow and a qualifying connection.
                  'activation_eligible', (select count(*) from ops.registrations r join ops.member_access a on a.user_id = r.user_id
                                          where a.acquisition_cohort = k.cohort and r.cohort <> 'tester' and r.claimed_at < v_now - interval '7 days'),
                  'activated', (select count(*) from ops.registrations r join ops.member_access a on a.user_id = r.user_id
                                where a.acquisition_cohort = k.cohort and r.cohort <> 'tester' and r.claimed_at < v_now - interval '7 days'
                                  and exists (select 1 from social.follows f where f.follower_id = r.user_id and f.followed_at < r.claimed_at + interval '7 days')
                                  and exists (select 1 from ops.connections(r.claimed_at, r.claimed_at + interval '7 days') c where c.consumer = r.user_id))))
                from (values ('early_access'), ('pilot')) k (cohort)),
    -- When activity happened: early access is everything before the pilot start (or up to now).
    'periods', pg_catalog.jsonb_build_object(
      'early_access', ops.program_period(null, coalesce(v_pilot, v_now)),
      'pilot', case when v_pilot is null then null else ops.program_period(v_pilot, v_now) end),
    -- The North Star for pilot weeks only (the first week starts at the pilot start), at most 12.
    'pilot_weeks', case when v_pilot is null then '[]'::jsonb else
      (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'week_start', w.ws,
                'from', w.f,
                'connections', (select count(*) from ops.connections(w.f, w.t) c where not c.test),
                'founder_dependent', (select count(*) from ops.connections(w.f, w.t) c where not c.test and c.founder_dependent),
                'early_access_consumers', (select count(*) from ops.connections(w.f, w.t) c join ops.member_access a on a.user_id = c.consumer
                                           where not c.test and a.acquisition_cohort = 'early_access'),
                'pilot_consumers', (select count(*) from ops.connections(w.f, w.t) c join ops.member_access a on a.user_id = c.consumer
                                    where not c.test and a.acquisition_cohort = 'pilot'),
                'test', (select count(*) from ops.connections(w.f, w.t) c where c.test))
              order by w.ws), '[]'::jsonb)
       from (select ops.week_start(v_now, -n) as ws,
                    greatest(ops.week_start(v_now, -n), v_pilot) as f,
                    least(ops.week_start(v_now, 1 - n), v_now) as t
             from pg_catalog.generate_series(0, 11) n
             where ops.week_start(v_now, -n) >= v_first_week) w)
    end);
end;
$$;
comment on function public.app_founder_program() is 'Founder: early access apart from the formal pilot. Members by acquisition cohort (how they joined), figures by reporting period (before and from the pilot start), and the North Star for pilot weeks only, split by the consumer''s cohort. Same records and definitions as app_founder_overview; test data apart; aggregates only.';
revoke all on function public.app_founder_program() from public, anon;
grant execute on function public.app_founder_program() to authenticated;
