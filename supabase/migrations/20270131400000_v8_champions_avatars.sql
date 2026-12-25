-- Premium redesign v8 (Staging): Community Champions rows carry the member's id (for their public profile photo) and
-- their public interest label, for members who opted in under the new wording. Founder decisions, Dec 25, 2026:
--   * "Allow profile photos": "Rows carry the member's ID, used only to show their public profile photo and interest.
--     The same opt-in, blocking and exclusion rules apply, and points stay rounded."
--   * "New wording, new opt-ins": the opt-in text becomes "Let other members see your display name, profile photo, main
--     interest, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay
--     private. You can turn this off anytime." Photos and interests show only for members who opt in under it;
--     members who opted in under the old wording keep initials until they turn it on again.
--   * "Record the wording": the opt-in records which wording the member accepted.
-- Held from member Production (supabase/members-held-migrations.txt) until the founder approves its release there. No
-- switch. Who appears on the board, positions, rounding, movement and rising are unchanged.
--
--   1. ops.champions_board_fields (+ _events, ops.set_champions_board_fields): the extra row fields the founder
--      approved (member_id, interest), recorded like the approved privacy versions of 20270129550000: who, when, why,
--      append-only history, changed only by the owner (SQL Editor).
--   2. The opt-in wording: social.champion_preferences.opt_in_wording (null = the earlier wording, or off);
--      sim.champions_opt_in_wording() = '2026-12-25', the current approved wording; app_champions_set_show(p_show,
--      p_wording) records it (p_wording must be the current one); app_champions_set_show(p_show), the earlier client,
--      still works and records no wording (that client shows the earlier text). app_champions_opt_in() reports
--      opt_in_wording (the current version) and the caller's show_in_champions and my_opt_in_wording; the boards'
--      answers keep their shape.
--   3. sim.champions_row_extras(member): member_id (the app signs the public profile photo by it, avatarLinks) and
--      interest (the label of the member's first public posting topic, as on their profile), only when the member's
--      recorded wording is the current one, the field is approved, and the profile is not hidden by a moderator.
--   4. sim.champions_board, sim.champions_period_board and sim.champions_category_board: exactly as before, except that
--      each listed row is extended with sim.champions_row_extras. The answers' top-level shape, me and the rising list
--      are unchanged.
--
-- Nothing here writes a ledger, award, balance, total or earning rule. Rollback:
-- scripts/db/staging-rollback-v8-champions-avatars.sql (restores the boards and app_champions_set_show exactly as before
-- and drops the column, the overload and the new objects).

-- ---------------------------------------------------------------------------
-- 1. The approved extra fields, and their history.

create table ops.champions_board_fields (
  field        text primary key check (field in ('member_id', 'interest')),
  approved_at  timestamptz not null default pg_catalog.now(),
  approved_by  text not null check (char_length(approved_by) between 1 and 100 and strpos(approved_by, '@') = 0),
  reason       text not null check (char_length(reason) between 1 and 500)
);
comment on table ops.champions_board_fields is 'Premium redesign v8 (20270131400000, founder decision Dec 25, 2026): the extra fields the founder approved for Community Champions rows (member_id: for the public profile photo; interest: the public posting topic label), beside the approved privacy versions (ops.champions_privacy_versions). Changed only through ops.set_champions_board_fields (recorded in ops.champions_board_fields_events).';
alter table ops.champions_board_fields enable row level security;
revoke all on table ops.champions_board_fields from public, anon, authenticated, service_role;

create table ops.champions_board_fields_events (
  id               bigint generated always as identity primary key,
  changed_at       timestamptz not null default pg_catalog.now(),
  changed_by       text not null,
  reason           text not null,
  before_fields    jsonb not null,
  after_fields     jsonb not null,
  db_session_user  text not null default session_user
);
comment on table ops.champions_board_fields_events is 'Premium redesign v8 (20270131400000): every change to the extra Champions row fields (ops.champions_board_fields), with who, why, before and after. Append-only.';
alter table ops.champions_board_fields_events enable row level security;
revoke all on table ops.champions_board_fields_events from public, anon, authenticated, service_role;
create trigger champions_board_fields_events_no_update
before update or delete on ops.champions_board_fields_events
for each row execute function ops.history_append_only();
create trigger champions_board_fields_events_no_truncate
before truncate on ops.champions_board_fields_events
for each statement execute function ops.history_append_only();

create function ops.set_champions_board_fields(p_actor text, p_fields text[], p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_new text[] := coalesce((select pg_catalog.array_agg(distinct pg_catalog.btrim(x)) from pg_catalog.unnest(p_fields) x), '{}');
begin
  if p_actor is null or char_length(pg_catalog.btrim(p_actor)) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Give a label for who is making the change (no email address).';
  end if;
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) not between 1 and 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_catalog.unnest(v_new) x where x is null or x not in ('member_id', 'interest')) then
    raise exception 'invalid_field' using errcode = 'P0001', detail = 'Each field must be member_id or interest.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('splitpost:champions_board_fields'));
  v_before := coalesce((select pg_catalog.jsonb_agg(f.field order by f.field) from ops.champions_board_fields f), '[]'::jsonb);
  delete from ops.champions_board_fields f where not (f.field = any (v_new));
  insert into ops.champions_board_fields (field, approved_by, reason)
  select x, pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason) from pg_catalog.unnest(v_new) x
  on conflict (field) do nothing;
  v_after := coalesce((select pg_catalog.jsonb_agg(f.field order by f.field) from ops.champions_board_fields f), '[]'::jsonb);
  insert into ops.champions_board_fields_events (changed_by, reason, before_fields, after_fields)
  values (pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason), v_before, v_after);
  return v_after;
end;
$$;
comment on function ops.set_champions_board_fields(text, text[], text) is 'Premium redesign v8 (20270131400000): founder only (SQL Editor). Sets the whole list of extra Champions row fields (member_id, interest; an empty or null list approves none), with a label for the actor (no email address) and a reason; recorded in ops.champions_board_fields_events. A field kept keeps its first approval. Returns the approved fields.';
revoke all on function ops.set_champions_board_fields(text, text[], text) from public, anon, authenticated, service_role;

-- The founder's decision of Dec 25, 2026.
do $$
begin
  perform ops.set_champions_board_fields('founder', array['member_id', 'interest'],
    'Dec 25, 2026: founder approved: member id for public avatar and interest only (the same opt-in, blocking and exclusion rules; points stay rounded).');
end $$;

-- ---------------------------------------------------------------------------
-- 2. The opt-in wording.

alter table social.champion_preferences add column opt_in_wording text
  check (opt_in_wording is null or opt_in_wording ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
comment on column social.champion_preferences.opt_in_wording is 'Premium redesign v8 (20270131400000): the opt-in wording the member accepted when they last turned Champions on (sim.champions_opt_in_wording, e.g. 2026-12-25); null for the earlier wording, an earlier client, or off.';

create function sim.champions_opt_in_wording()
returns text
language sql
immutable
set search_path = ''
as $$ select '2026-12-25'::text $$;
comment on function sim.champions_opt_in_wording() is 'Premium redesign v8 (20270131400000): the current founder-approved Champions opt-in wording (Dec 25, 2026): "Let other members see your display name, profile photo, main interest, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime."';
revoke all on function sim.champions_opt_in_wording() from public, anon, authenticated, service_role;

create function public.app_champions_opt_in()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object(
    'opt_in_wording', sim.champions_opt_in_wording(),
    'show_in_champions', coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = v_uid), false),
    'my_opt_in_wording', (select c.opt_in_wording from social.champion_preferences c where c.member_id = v_uid and c.show_in_champions));
end;
$$;
comment on function public.app_champions_opt_in() is 'Premium redesign v8 (20270131400000), while community_champions is on: the Champions opt-in wording: opt_in_wording (the current founder-approved wording version, sim.champions_opt_in_wording), and the signed-in member''s own show_in_champions and my_opt_in_wording (the wording they accepted while shown, else null). The boards'' answers are unchanged. Members only; no-store.';
revoke all on function public.app_champions_opt_in() from public, anon;
grant execute on function public.app_champions_opt_in() to authenticated;

-- The earlier client: unchanged in effect, and it records no wording (it shows the earlier text).
create or replace function public.app_champions_set_show(p_show boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_show is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.champion_preferences (member_id, show_in_champions, updated_at, opt_in_wording)
  values (v_uid, p_show, pg_catalog.now(), null)
  on conflict (member_id) do update set show_in_champions = excluded.show_in_champions, updated_at = excluded.updated_at,
                                        opt_in_wording = null;
  return pg_catalog.jsonb_build_object('show_in_champions', p_show);
end;
$$;
comment on function public.app_champions_set_show(boolean) is 'Community Champions (20270126500000), while community_champions is on: the signed-in member''s own choice to appear (show_in_champions, default false). Takes effect on the next app_champions call (no refresh needed). Since 20270131400000 it records no opt-in wording (the earlier client''s text); app_champions_set_show(boolean, text) records the current one.';

create function public.app_champions_set_show(p_show boolean, p_wording text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_show is null or (p_show and p_wording is distinct from sim.champions_opt_in_wording()) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.champion_preferences (member_id, show_in_champions, updated_at, opt_in_wording)
  values (v_uid, p_show, pg_catalog.now(), case when p_show then p_wording end)
  on conflict (member_id) do update set show_in_champions = excluded.show_in_champions, updated_at = excluded.updated_at,
                                        opt_in_wording = excluded.opt_in_wording;
  return pg_catalog.jsonb_build_object('show_in_champions', p_show, 'opt_in_wording', case when p_show then p_wording end);
end;
$$;
comment on function public.app_champions_set_show(boolean, text) is 'Premium redesign v8 (20270131400000), while community_champions is on: the signed-in member''s own choice to appear, recording the opt-in wording they accepted (p_wording must be the current one, sim.champions_opt_in_wording, to turn it on; turning it off records none). invalid_request otherwise.';
revoke all on function public.app_champions_set_show(boolean, text) from public, anon;
grant execute on function public.app_champions_set_show(boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. One row's approved extras.

create function sim.champions_row_extras(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_member is null
      or not exists (select 1 from social.champion_preferences c
                     where c.member_id = p_member and c.show_in_champions and c.opt_in_wording = sim.champions_opt_in_wording())
      or exists (select 1 from social.profile_details d where d.user_id = p_member and d.hidden_at is not null) then '{}'::jsonb
    else pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'member_id', case when exists (select 1 from ops.champions_board_fields f where f.field = 'member_id') then p_member end,
      'interest', case when exists (select 1 from ops.champions_board_fields f where f.field = 'interest') then (
        select s.label from social.creator_topics c join social.topics s on s.slug = c.topic and s.active
        where c.user_id = p_member order by s.sort_order limit 1) end))
  end;
$$;
comment on function sim.champions_row_extras(uuid) is 'Premium redesign v8 (20270131400000): the extra fields of one Community Champions row the boards already list: member_id (for the public profile photo) and interest (the label of the member''s first public posting topic, as on their profile), only when the member opted in under the current wording (social.champion_preferences.opt_in_wording = sim.champions_opt_in_wording()), the field is approved (ops.champions_board_fields) and the profile is not hidden by a moderator. Reads no points. Server use only.';
revoke all on function sim.champions_row_extras(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The three boards: each listed row extended with its extras; nothing else.

CREATE OR REPLACE FUNCTION sim.champions_board(p_uid uuid, p_period text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with caller as (
    -- The caller's own current choice, and whether the caller is an eligible signed-in member now who accepted an
    -- approved privacy version.
    select coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false) as show,
           not ops.champions_excluded(p_uid) and sim.champions_privacy_approved(p_uid) as ok,
           case p_period
             when 'week' then sim.champions_week_of(pg_catalog.now())
             when 'month' then sim.champions_month_of(pg_catalog.now())
             else (select s.launched_on from sim.champions_settings s where s.id) end as start
  ), visible as (
    -- Every check is read live, now: whatever the totals table holds, a row failing one is never returned.
    select t.member_id, t.points, p.display_name
    from caller k
    join sim.champions_totals t on t.period = p_period and t.period_start = k.start
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where k.ok
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
  ), ranked as (
    -- Positions over the rows this caller may see only, from the exact points: a hidden member leaves no gap. The
    -- caller's own points exact; every other member's rounded to the nearest 10, half up (Q4, Dec 18).
    select v.member_id, v.display_name,
           case when v.member_id = p_uid then v.points else pg_catalog.round(v.points / 10.0) * 10 end as points,
           pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  )
  select pg_catalog.jsonb_build_object(
    'period', p_period,
    'show_in_champions', (select k.show from caller k),
    'me', (select pg_catalog.jsonb_build_object('position', r.position, 'points', r.points) from ranked r where r.member_id = p_uid),
    'rows', coalesce((select pg_catalog.jsonb_agg((pg_catalog.jsonb_build_object('position', r.position, 'display_name', r.display_name, 'points', r.points)
                                                   || sim.champions_row_extras(r.member_id))
                                                  order by r.position)
                      from ranked r where r.position <= 50), '[]'::jsonb));
$function$;
comment on function sim.champions_board(uuid, text) is 'SP-PRODUCT-005D (20270129550000): the Weekly, Monthly or All-time Community Champions board one caller may see now (see public.app_champions). Every opt-in, access, exclusion, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible rows only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact. Server use only. Since 20270131400000 each listed row also carries sim.champions_row_extras (member_id, interest: opt-ins under the current wording only).';
revoke all on function sim.champions_board(uuid, text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION sim.champions_period_board(p_uid uuid, p_period text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_kind text := case p_period when 'clique' then 'week' else p_period end;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_start date;
  v_prev_start date;
  v_prev_from timestamptz;
  v_clique_at timestamptz := v_week::timestamp at time zone 'America/Toronto';
  v_show boolean;
  v_empty jsonb;
  v_board jsonb;
begin
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- The caller: an eligible member who accepted an approved privacy version; a founder, tester or sample caller sees nothing.
  if p_uid is null or ops.champions_excluded(p_uid) or not ops.member_access_active(p_uid)
     or not ops.adult_attested(p_uid) or not sim.champions_privacy_approved(p_uid) then
    return v_empty;
  end if;
  v_start := case v_kind when 'week' then v_week when 'month' then v_month
                         else (select s.launched_on from sim.champions_settings s where s.id) end;
  v_prev_start := case v_kind when 'week' then v_week - 7 when 'month' then (v_month - interval '1 month')::date end;
  v_prev_from := v_prev_start::timestamp at time zone 'America/Toronto';

  with visible as (
    -- Every check read live, now, whatever the totals hold.
    select t.member_id, t.points, p.display_name, c.updated_at as chosen_at
    from sim.champions_totals t
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where t.period = v_kind and t.period_start = v_start
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and ops.adult_attested(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
      -- My Clique (Q1 option A): the caller and the creators in the caller's own Clique as it was when the week began.
      and (p_period <> 'clique' or t.member_id = p_uid
           or exists (select 1 from social.clique_members m
                      where m.fan_id = p_uid and m.creator_id = t.member_id
                        and m.added_at <= v_clique_at and (m.removed_at is null or m.removed_at > v_clique_at)))
  ), ranked as (
    -- Positions from the exact points.
    select v.*, pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  ), previous as (
    -- The previous ranking over the same members, from stored points only; a member whose choice changed after the
    -- previous period began takes no part (S7).
    select v.member_id,
           pg_catalog.row_number() over (order by x.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
    join sim.champions_previous_totals x on x.member_id = v.member_id and x.period = v_kind and x.period_start = v_prev_start
    where v_prev_start is not null and v.chosen_at <= v_prev_from
  ), moved as (
    -- Q4 (Dec 18): the caller's own points exact; every other member's rounded to the nearest 10, half up, from the exact
    -- amount (numeric rounding, so it stays right if points become fixed precision).
    select r.member_id, r.display_name,
           case when r.member_id = p_uid then r.points else pg_catalog.round(r.points / 10.0) * 10 end as points,
           r.position, (pv.position - r.position)::integer as movement
    from ranked r left join previous pv on pv.member_id = r.member_id
  ), counts as (
    select count(*) as everyone, count(*) filter (where m.member_id <> p_uid) as others from moved m
  ), rising as (
    select m.member_id, m.display_name, m.movement, m.position from moved m, counts n
    where n.everyone >= 10 and m.position <= 50 and m.movement >= 3
    order by m.movement desc, m.position
    limit 3
  )
  select case when p_period = 'clique' and (select n.others from counts n) < 5 then v_empty else
    pg_catalog.jsonb_build_object(
      'scope', p_period,
      'show_in_champions', v_show,
      'me', (select pg_catalog.jsonb_build_object('position', m.position, 'points', m.points, 'movement', m.movement)
             from moved m where m.member_id = p_uid),
      'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                 'position', m.position, 'display_name', m.display_name, 'points', m.points, 'movement', m.movement,
                                 'rising', exists (select 1 from rising x where x.member_id = m.member_id))
                                 || sim.champions_row_extras(m.member_id) order by m.position)
                        from moved m where m.position <= 50), '[]'::jsonb),
      'rising', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('display_name', x.display_name, 'gained', x.movement)
                                                      order by x.movement desc, x.position)
                          from rising x), '[]'::jsonb)) end
  into v_board;
  return v_board;
end;
$function$;
comment on function sim.champions_period_board(uuid, text) is 'SP-PRODUCT-005D (20270129400000; founder decisions 20270129550000): the Champions period board one caller may see now (see public.app_champions_period). Every opt-in, access, exclusion, age, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible members only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact; movement from stored previous points only. Server use only. Since 20270131400000 each listed row also carries sim.champions_row_extras (member_id, interest: opt-ins under the current wording only).';
revoke all on function sim.champions_period_board(uuid, text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION sim.champions_category_board(p_uid uuid, p_period text, p_category text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_kind text := p_period;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_start date;
  v_prev_start date;
  v_prev_from timestamptz;
  v_show boolean;
  v_empty jsonb;
  v_board jsonb;
begin
  -- Overall: exactly the Overall board (20270129400000, founder decisions 20270129550000), unchanged.
  if p_category = 'overall' then
    return sim.champions_period_board(p_uid, p_period);
  end if;
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- Top Creators and Top Supporters: Weekly, Monthly and All-time (My Clique ranks on Overall only, F2).
  if p_category is null or p_category not in ('creators', 'supporters') or p_period is null or p_period not in ('week', 'month', 'all') then
    return v_empty;
  end if;
  -- The caller: an eligible member who accepted an approved privacy version; a founder, tester or sample caller sees nothing.
  if p_uid is null or ops.champions_excluded(p_uid) or not ops.member_access_active(p_uid)
     or not ops.adult_attested(p_uid) or not sim.champions_privacy_approved(p_uid) then
    return v_empty;
  end if;
  v_start := case v_kind when 'week' then v_week when 'month' then v_month
                         else (select s.launched_on from sim.champions_settings s where s.id) end;
  v_prev_start := case v_kind when 'week' then v_week - 7 when 'month' then (v_month - interval '1 month')::date end;
  v_prev_from := v_prev_start::timestamp at time zone 'America/Toronto';

  with visible as (
    -- Every check read live, now, whatever the totals hold: the same checks as the Overall board.
    select t.member_id, t.points, p.display_name, c.updated_at as chosen_at
    from sim.champions_category_totals t
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where t.category = p_category and t.period = v_kind and t.period_start = v_start
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and ops.adult_attested(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
  ), ranked as (
    -- Positions within the category, from the exact points.
    select v.*, pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  ), previous as (
    -- The previous ranking within the category over the same members, from stored points only; a member whose choice
    -- changed after the previous period began takes no part.
    select v.member_id,
           pg_catalog.row_number() over (order by x.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
    join sim.champions_category_previous_totals x
      on x.member_id = v.member_id and x.category = p_category and x.period = v_kind and x.period_start = v_prev_start
    where v_prev_start is not null and v.chosen_at <= v_prev_from
  ), moved as (
    -- The caller's own points exact; every other member's rounded to the nearest 10, half up, from the exact amount.
    select r.member_id, r.display_name,
           case when r.member_id = p_uid then r.points else pg_catalog.round(r.points / 10.0) * 10 end as points,
           r.position, (pv.position - r.position)::integer as movement
    from ranked r left join previous pv on pv.member_id = r.member_id
  ), counts as (
    select count(*) as everyone, count(*) filter (where m.member_id <> p_uid) as others from moved m
  ), rising as (
    select m.member_id, m.display_name, m.movement, m.position from moved m, counts n
    where n.everyone >= 10 and m.position <= 50 and m.movement >= 3
    order by m.movement desc, m.position
    limit 3
  )
  -- Top Creators: at least 5 other visible members, else empty (F3), like My Clique.
  select case when p_category = 'creators' and (select n.others from counts n) < 5 then v_empty else
    pg_catalog.jsonb_build_object(
      'scope', p_period,
      'show_in_champions', v_show,
      'me', (select pg_catalog.jsonb_build_object('position', m.position, 'points', m.points, 'movement', m.movement)
             from moved m where m.member_id = p_uid),
      'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                 'position', m.position, 'display_name', m.display_name, 'points', m.points, 'movement', m.movement,
                                 'rising', exists (select 1 from rising x where x.member_id = m.member_id))
                                 || sim.champions_row_extras(m.member_id) order by m.position)
                        from moved m where m.position <= 50), '[]'::jsonb),
      'rising', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('display_name', x.display_name, 'gained', x.movement)
                                                      order by x.movement desc, x.position)
                          from rising x), '[]'::jsonb)) end
  into v_board;
  return v_board;
end;
$function$;
comment on function sim.champions_category_board(uuid, text, text) is 'SP-PRODUCT-005D (20270130100000): the Champions board one caller may see now, by category (see public.app_champions_category). overall: exactly sim.champions_period_board(uuid, text). creators and supporters (week, month or all): the same live opt-in, access, exclusion, age, approved privacy version and block checks; positions within the category over the visible members, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact; movement from stored previous category points only; rising within the category with at least 10 visible; Top Creators empty below 5 other visible members. Server use only. Since 20270131400000 each listed row also carries sim.champions_row_extras (member_id, interest: opt-ins under the current wording only).';
revoke all on function sim.champions_category_board(uuid, text, text) from public, anon, authenticated, service_role;
