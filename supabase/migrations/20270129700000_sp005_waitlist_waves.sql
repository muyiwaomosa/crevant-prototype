-- SP-PRODUCT-005A (founder-approved matrix rows A12, A14, A15): an explicit shortlist and controlled invitation waves
-- for the pilot waitlist (docs/sp-product-005/WAITLIST-DESIGN.md, section 9). Member side only: staging and member
-- Production, where the BL-009 review copies (20261224000000) and the application answers (20270129100000) exist. The
-- waitlist project never applies it (it is not in supabase/production-migrations.txt, and it has no review copies).
-- Infrastructure only: nothing here opens, sends or switches anything.
--
--   ops.waitlist_waves         one row per wave: its number, the founder's size limit (1 to 50: the hard maximum, the
--                              most one send run of the waitlist-bridge invites), and its state: draft (being
--                              assembled), confirmed (the founder chose to invite it) or cancelled. Who created,
--                              confirmed or cancelled it, and when. Never deleted.
--   ops.waitlist_wave_members  which shortlisted applicants are in which wave: the waitlist id already on the review
--                              copy, the cohort and the creator size band (emerging under 10,000, established 10,000 or
--                              more) taken from the copy, and when. One wave per applicant. A member leaves the wave
--                              when they are no longer shortlisted, or their copy goes without an invitation (expiry,
--                              withdrawal, deletion request, decline), or their invitation goes (withdrawal, deletion).
--   ops.waitlist_wave_events   append-only history of every founder action on a wave (who, when, how many, the limit),
--                              counts only: never an id, address or answer, so a deletion request never touches it.
--   public.app_founder_waitlist_waves()  the founder's waves with their composition and invitation progress
--                              (invited, delivery confirmed, failed, expired, accepted) and the history.
--   public.app_founder_waitlist_wave(action, wave, ids, value)  the founder's wave actions: create (with a size
--                              limit), add or remove shortlisted applicants, change the limit, confirm (with the count
--                              the founder saw), cancel. Founder only (social.current_founder()).
--   public.svc_waitlist_bridge_pending()  replaced: 'approved' (what the waitlist-bridge's send invites) now lists only
--                              shortlisted applicants in a wave the founder confirmed. Waves never send on their own:
--                              the founder confirms each one, then the bridge's send creates the invitations exactly as
--                              before (recheck with the waitlist, verified email still required, single-use link).
--
-- Shortlisting stays the review copy decision 'approved' into a cohort (no new waitlist status). Role is segmentation
-- only: the cohort decides which wave an applicant is counted in, never what Splitpost they get. No new personal data:
-- the waves hold only ids already on review copies, and copies still last at most 30 days.
-- Rollback: scripts/db/staging-rollback-sp005-waitlist-waves.sql.

-- ---------------------------------------------------------------------------
-- 1. Waves, their members and their history.

create table ops.waitlist_waves (
  id           uuid primary key default pg_catalog.gen_random_uuid(),
  number       integer not null,
  size_limit   integer not null,
  status       text not null default 'draft',
  created_by   uuid not null,
  created_at   timestamptz not null default pg_catalog.now(),
  confirmed_by uuid,
  confirmed_at timestamptz,
  cancelled_by uuid,
  cancelled_at timestamptz,
  constraint waitlist_waves_number_unique unique (number),
  constraint waitlist_waves_number_positive check (number >= 1),
  constraint waitlist_waves_size_limit check (size_limit between 1 and 50),
  constraint waitlist_waves_status_allowed check (status in ('draft', 'confirmed', 'cancelled')),
  constraint waitlist_waves_confirmed_record check ((status = 'confirmed') = (confirmed_at is not null) and (confirmed_at is null) = (confirmed_by is null)),
  constraint waitlist_waves_cancelled_record check ((status = 'cancelled') = (cancelled_at is not null) and (cancelled_at is null) = (cancelled_by is null))
);
-- One wave is assembled at a time.
create unique index waitlist_waves_one_draft on ops.waitlist_waves ((true)) where status = 'draft';
comment on table ops.waitlist_waves is 'Controlled invitation waves (SP-PRODUCT-005A A15): a founder-set size limit (hard maximum 50), draft, confirmed by the founder, or cancelled; who and when. Never deleted. Server code only.';

create table ops.waitlist_wave_members (
  waitlist_id  uuid primary key,
  wave_id      uuid not null references ops.waitlist_waves (id),
  cohort       text not null,
  creator_tier text,
  added_at     timestamptz not null default pg_catalog.now(),
  constraint waitlist_wave_members_cohort_allowed check (cohort in ('creator', 'fan', 'tester')),
  constraint waitlist_wave_members_tier_allowed check (creator_tier is null or (cohort = 'creator' and creator_tier in ('emerging', 'established')))
);
create index waitlist_wave_members_wave on ops.waitlist_wave_members (wave_id);
comment on table ops.waitlist_wave_members is 'Shortlisted applicants placed in a wave (SP-PRODUCT-005A A15): the waitlist id already on the review copy, its cohort and creator size band, one wave per applicant. Removed when the applicant is no longer shortlisted, or their copy or invitation goes. Server code only.';

create table ops.waitlist_wave_events (
  id          bigint generated always as identity primary key,
  wave_id     uuid not null references ops.waitlist_waves (id),
  action      text not null,
  actor       uuid not null,
  occurred_at timestamptz not null default pg_catalog.now(),
  changed     integer not null,
  members     integer not null,
  size_limit  integer not null,
  constraint waitlist_wave_events_action_allowed check (action in ('created', 'members_added', 'members_removed', 'limit_changed', 'confirmed', 'cancelled')),
  constraint waitlist_wave_events_counts check (changed >= 0 and members between 0 and 50 and size_limit between 1 and 50)
);
comment on table ops.waitlist_wave_events is 'Every founder action on an invitation wave (append only): who, when, how many changed, the members and the limit after it. Counts only: never an applicant id, address or answer.';
create trigger waitlist_wave_events_no_update
before update or delete on ops.waitlist_wave_events
for each row execute function ops.history_append_only();
create trigger waitlist_wave_events_no_truncate
before truncate on ops.waitlist_wave_events
for each statement execute function ops.history_append_only();

-- A wave keeps its number, creator and limit once confirmed or cancelled; it moves only from draft to confirmed or
-- cancelled, and is never deleted.
create function ops.waitlist_wave_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op <> 'UPDATE' then
    raise exception 'invitation waves are never deleted' using errcode = 'P0001';
  end if;
  if new.id <> old.id or new.number <> old.number or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'a wave keeps its number and creator' using errcode = 'P0001';
  end if;
  if old.status <> 'draft' and (new is distinct from old) then
    raise exception 'a confirmed or cancelled wave never changes' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function ops.waitlist_wave_guard() from public, anon, authenticated;
create trigger waitlist_waves_guard
before update or delete on ops.waitlist_waves
for each row execute function ops.waitlist_wave_guard();
create trigger waitlist_waves_no_truncate
before truncate on ops.waitlist_waves
for each statement execute function ops.history_append_only();

alter table ops.waitlist_waves enable row level security;
alter table ops.waitlist_wave_members enable row level security;
alter table ops.waitlist_wave_events enable row level security;
revoke all on table ops.waitlist_waves, ops.waitlist_wave_members, ops.waitlist_wave_events from public, anon, authenticated;

-- Emerging (under 10,000) or established (10,000 or more): the founder's balance of the creator cohort.
create function ops.waitlist_creator_tier(p_cohort text, p_audience text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case when p_cohort <> 'creator' or p_audience is null then null
              when p_audience in ('under_1k', '1k_5k', '5k_10k') then 'emerging'
              when p_audience in ('10k_50k', '50k_100k', '100k_500k', '500k_plus') then 'established' end;
$$;
revoke all on function ops.waitlist_creator_tier(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Membership follows the review copy and the invitation.

-- No longer shortlisted, or the copy gone without an invitation (expired, withdrawn, deleted, declined): out of the
-- wave. Shortlisted into another cohort: the wave counts the new cohort.
create function ops.waitlist_wave_follow_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or new.decision <> 'approved' then
    delete from ops.waitlist_wave_members m
    where m.waitlist_id = old.waitlist_id
      and not exists (select 1 from ops.invitations i where i.waitlist_id = old.waitlist_id);
  else
    update ops.waitlist_wave_members m
    set cohort = new.cohort, creator_tier = ops.waitlist_creator_tier(new.cohort, new.audience_size)
    where m.waitlist_id = new.waitlist_id
      and (m.cohort, m.creator_tier) is distinct from (new.cohort, ops.waitlist_creator_tier(new.cohort, new.audience_size));
  end if;
  return null;
end;
$$;
revoke all on function ops.waitlist_wave_follow_review() from public, anon, authenticated;
create trigger waitlist_review_wave_follow
after update of decision, cohort, audience_size or delete on ops.waitlist_review
for each row execute function ops.waitlist_wave_follow_review();

-- The last invitation of an applicant whose copy is gone was removed (withdrawal, deletion request, account
-- deletion): out of the wave too.
create function ops.waitlist_wave_follow_invitation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.waitlist_id is not null
     and not exists (select 1 from ops.invitations i where i.waitlist_id = old.waitlist_id)
     and not exists (select 1 from ops.waitlist_review w where w.waitlist_id = old.waitlist_id) then
    delete from ops.waitlist_wave_members where waitlist_id = old.waitlist_id;
  end if;
  return null;
end;
$$;
revoke all on function ops.waitlist_wave_follow_invitation() from public, anon, authenticated;
create trigger invitations_wave_follow
after delete on ops.invitations
for each row execute function ops.waitlist_wave_follow_invitation();

-- ---------------------------------------------------------------------------
-- 3. The founder's wave actions (checked by the caller, public.app_founder_waitlist_wave).

create function ops.waitlist_wave_act(p_actor uuid, p_action text, p_wave uuid, p_ids uuid[], p_value integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  w ops.waitlist_waves;
  v_ids uuid[] := coalesce((select pg_catalog.array_agg(distinct x) from pg_catalog.unnest(p_ids) x where x is not null), '{}');
  v_members integer;
  v_changed integer := 0;
begin
  if p_actor is null then
    raise exception 'not_founder' using errcode = 'P0001';
  end if;
  if p_action is null or p_action not in ('create', 'add', 'remove', 'limit', 'confirm', 'cancel') then
    raise exception 'invalid_action' using errcode = 'P0001';
  end if;

  if p_action = 'create' then
    if p_value is null or p_value not between 1 and 50 then
      raise exception 'invalid_size' using errcode = 'P0001';
    end if;
    lock table ops.waitlist_waves in share row exclusive mode;
    if exists (select 1 from ops.waitlist_waves where status = 'draft') then
      raise exception 'draft_exists' using errcode = 'P0001';
    end if;
    insert into ops.waitlist_waves (number, size_limit, status, created_by)
    values (coalesce((select max(number) from ops.waitlist_waves), 0) + 1, p_value, 'draft', p_actor)
    returning * into w;
    insert into ops.waitlist_wave_events (wave_id, action, actor, changed, members, size_limit) values (w.id, 'created', p_actor, 0, 0, w.size_limit);
    return pg_catalog.jsonb_build_object('wave_id', w.id, 'number', w.number, 'status', w.status, 'members', 0, 'size_limit', w.size_limit);
  end if;

  select * into w from ops.waitlist_waves where id = p_wave for update;
  if not found then
    raise exception 'wave_not_found' using errcode = 'P0001';
  end if;
  if w.status <> 'draft' then
    raise exception 'wave_not_draft' using errcode = 'P0001';
  end if;
  perform ops.waitlist_review_expire();
  select count(*) into v_members from ops.waitlist_wave_members where wave_id = w.id;

  if p_action = 'add' then
    if pg_catalog.cardinality(v_ids) not between 1 and 50 then
      raise exception 'invalid_selection' using errcode = 'P0001';
    end if;
    -- Only shortlisted applicants (approved into a cohort, copy still valid) never invited, in no other wave.
    if exists (select 1 from pg_catalog.unnest(v_ids) x
               where not exists (select 1 from ops.waitlist_review r where r.waitlist_id = x and r.decision = 'approved' and r.expires_at > pg_catalog.now())
                  or exists (select 1 from ops.invitations i where i.waitlist_id = x)) then
      raise exception 'not_shortlisted' using errcode = 'P0001';
    end if;
    if exists (select 1 from ops.waitlist_wave_members m where m.waitlist_id = any (v_ids) and m.wave_id <> w.id) then
      raise exception 'already_in_wave' using errcode = 'P0001';
    end if;
    if v_members + (select count(*) from pg_catalog.unnest(v_ids) x where not exists (select 1 from ops.waitlist_wave_members m where m.waitlist_id = x)) > w.size_limit then
      raise exception 'wave_full' using errcode = 'P0001';
    end if;
    insert into ops.waitlist_wave_members (waitlist_id, wave_id, cohort, creator_tier)
    select r.waitlist_id, w.id, r.cohort, ops.waitlist_creator_tier(r.cohort, r.audience_size)
    from ops.waitlist_review r where r.waitlist_id = any (v_ids)
    on conflict (waitlist_id) do nothing;
    get diagnostics v_changed = row_count;
    v_members := v_members + v_changed;
    insert into ops.waitlist_wave_events (wave_id, action, actor, changed, members, size_limit) values (w.id, 'members_added', p_actor, v_changed, v_members, w.size_limit);

  elsif p_action = 'remove' then
    if pg_catalog.cardinality(v_ids) not between 1 and 50 then
      raise exception 'invalid_selection' using errcode = 'P0001';
    end if;
    delete from ops.waitlist_wave_members where wave_id = w.id and waitlist_id = any (v_ids);
    get diagnostics v_changed = row_count;
    v_members := v_members - v_changed;
    insert into ops.waitlist_wave_events (wave_id, action, actor, changed, members, size_limit) values (w.id, 'members_removed', p_actor, v_changed, v_members, w.size_limit);

  elsif p_action = 'limit' then
    if p_value is null or p_value not between 1 and 50 then
      raise exception 'invalid_size' using errcode = 'P0001';
    end if;
    if p_value < v_members then
      raise exception 'below_members' using errcode = 'P0001';
    end if;
    update ops.waitlist_waves set size_limit = p_value where id = w.id returning * into w;
    insert into ops.waitlist_wave_events (wave_id, action, actor, changed, members, size_limit) values (w.id, 'limit_changed', p_actor, 0, v_members, w.size_limit);

  elsif p_action = 'confirm' then
    -- The founder confirms exactly what they saw: the count must match, and nobody is invited while invitations
    -- may not be sent. Confirming sends nothing by itself: the waitlist-bridge's send then invites the wave.
    if v_members = 0 then
      raise exception 'wave_empty' using errcode = 'P0001';
    end if;
    if p_value is distinct from v_members then
      raise exception 'wave_changed' using errcode = 'P0001';
    end if;
    if not ops.invites_may_send() then
      raise exception 'invitations_closed' using errcode = 'P0001';
    end if;
    update ops.waitlist_waves set status = 'confirmed', confirmed_by = p_actor, confirmed_at = pg_catalog.now() where id = w.id returning * into w;
    v_changed := v_members;
    insert into ops.waitlist_wave_events (wave_id, action, actor, changed, members, size_limit) values (w.id, 'confirmed', p_actor, v_members, v_members, w.size_limit);

  else -- cancel: the members go back to the shortlist.
    delete from ops.waitlist_wave_members where wave_id = w.id;
    get diagnostics v_changed = row_count;
    v_members := 0;
    update ops.waitlist_waves set status = 'cancelled', cancelled_by = p_actor, cancelled_at = pg_catalog.now() where id = w.id returning * into w;
    insert into ops.waitlist_wave_events (wave_id, action, actor, changed, members, size_limit) values (w.id, 'cancelled', p_actor, v_changed, 0, w.size_limit);
  end if;

  return pg_catalog.jsonb_build_object('wave_id', w.id, 'number', w.number, 'status', w.status, 'members', v_members, 'size_limit', w.size_limit, 'changed', v_changed);
end;
$$;
revoke all on function ops.waitlist_wave_act(uuid, text, uuid, uuid[], integer) from public, anon, authenticated;

-- The waves with their composition and invitation progress, and the latest history. Member ids only while the
-- applicant is still under review (the founder's overview already lists them); afterwards counts only.
create function ops.waitlist_waves_report()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform ops.waitlist_review_expire();
  return pg_catalog.jsonb_build_object(
    'hard_max', 50,
    'may_send', ops.invites_may_send(),
    'waves', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', v.id, 'number', v.number, 'status', v.status, 'size_limit', v.size_limit,
        'created_at', v.created_at, 'confirmed_at', v.confirmed_at, 'cancelled_at', v.cancelled_at,
        'member_ids', coalesce((select pg_catalog.jsonb_agg(m.waitlist_id order by m.added_at) from ops.waitlist_wave_members m
                                where m.wave_id = v.id and exists (select 1 from ops.waitlist_review r where r.waitlist_id = m.waitlist_id)), '[]'::jsonb),
        'progress', (select pg_catalog.jsonb_build_object(
            'members', count(*),
            'creators', count(*) filter (where s.cohort = 'creator'),
            'emerging', count(*) filter (where s.creator_tier = 'emerging'),
            'established', count(*) filter (where s.creator_tier = 'established'),
            'members_cohort', count(*) filter (where s.cohort = 'fan'),
            'testers', count(*) filter (where s.cohort = 'tester'),
            'not_invited', count(*) filter (where not s.invited),
            'invited', count(*) filter (where s.invited),
            'delivered', count(*) filter (where s.delivered),
            'failed', count(*) filter (where s.failed),
            'expired', count(*) filter (where s.expired),
            'accepted', count(*) filter (where s.accepted))
          from (select m.cohort, m.creator_tier,
                       exists (select 1 from ops.invitations i where i.waitlist_id = m.waitlist_id) as invited,
                       exists (select 1 from ops.invitations i where i.waitlist_id = m.waitlist_id and i.accepted_at is not null) as accepted,
                       exists (select 1 from ops.invitations i where i.waitlist_id = m.waitlist_id and i.revoked_at is null
                               and (i.accepted_at is not null or i.delivery_status in ('delivered', 'complained'))) as delivered,
                       exists (select 1 from ops.invitations i where i.waitlist_id = m.waitlist_id and i.revoked_at is null and i.accepted_at is null
                               and i.delivery_status in ('failed', 'bounced')) as failed,
                       exists (select 1 from ops.invitations i where i.waitlist_id = m.waitlist_id and i.revoked_at is null and i.accepted_at is null
                               and i.expires_at <= pg_catalog.now()) as expired
                from ops.waitlist_wave_members m where m.wave_id = v.id) s)
      ) order by v.number desc) from ops.waitlist_waves v), '[]'::jsonb),
    'history', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'number', h.number, 'action', h.action, 'at', h.occurred_at, 'changed', h.changed, 'members', h.members, 'size_limit', h.size_limit) order by h.id desc)
      from (select e.id, v.number, e.action, e.occurred_at, e.changed, e.members, e.size_limit
            from ops.waitlist_wave_events e join ops.waitlist_waves v on v.id = e.wave_id order by e.id desc limit 100) h), '[]'::jsonb)
  );
end;
$$;
revoke all on function ops.waitlist_waves_report() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Control Center (the founder only).

create function public.app_founder_waitlist_waves()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.waitlist_waves_report();
end;
$$;

create function public.app_founder_waitlist_wave(p_action text, p_wave uuid, p_ids uuid[], p_value integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return ops.waitlist_wave_act(v_uid, p_action, p_wave, p_ids, p_value);
end;
$$;

revoke all on function public.app_founder_waitlist_waves() from public, anon;
revoke all on function public.app_founder_waitlist_wave(text, uuid, uuid[], integer) from public, anon;
grant execute on function public.app_founder_waitlist_waves() to authenticated;
grant execute on function public.app_founder_waitlist_wave(text, uuid, uuid[], integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The bridge invites confirmed waves only.

-- Everything 20261224000000 returned; 'approved' now lists only shortlisted applicants in a wave the founder confirmed
-- (oldest confirmation first, at most 50 a run: one wave's hard maximum).
create or replace function public.svc_waitlist_bridge_pending()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    -- Read again from an hour before the last withdrawal seen (applying one twice
    -- changes nothing), so one committed late is never skipped.
    'withdrawals_since', (select case when withdrawals_since = '-infinity' then withdrawals_since else withdrawals_since - interval '1 hour' end
                          from ops.waitlist_bridge_state where id),
    'outcomes', ops.waitlist_outcomes_pending(),
    'forget', coalesce((select pg_catalog.jsonb_agg(q.waitlist_id order by q.queued_at) from (select * from ops.waitlist_forget_queue order by queued_at limit 500) q), '[]'::jsonb),
    'declined', coalesce((select pg_catalog.jsonb_agg(w.waitlist_id) from ops.waitlist_review w where w.decision = 'declined'), '[]'::jsonb),
    'approved', coalesce((select pg_catalog.jsonb_agg(x.waitlist_id order by x.confirmed_at, x.decided_at) from (
        select w.waitlist_id, v.confirmed_at, w.decided_at
        from ops.waitlist_review w
        join ops.waitlist_wave_members m on m.waitlist_id = w.waitlist_id
        join ops.waitlist_waves v on v.id = m.wave_id and v.status = 'confirmed'
        where w.decision = 'approved' and w.expires_at > pg_catalog.now()
        order by v.confirmed_at, w.decided_at limit 50) x), '[]'::jsonb),
    'may_send', ops.invites_may_send()
  );
$$;
-- (svc_waitlist_bridge_pending keeps the grants 20261224000000 gave it: service_role only.)
