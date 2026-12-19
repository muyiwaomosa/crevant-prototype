-- SP-PRODUCT-005 Staging review data: no invitation email can ever be attempted for a review application (founder
-- condition, Dec 19, 2026: the review accounts are excluded from external emails). Additive, after the registry
-- (20270130300000). Held from member Production with it (supabase/members-held-migrations.txt), where the registry is
-- always empty, so every check below is false there and nothing changes.
--
-- The only email a waitlist application can lead to is the invitation the waitlist-bridge Edge Function sends: its
-- send reads svc_waitlist_bridge_pending()'s 'approved' list (shortlisted applicants in a wave the founder
-- confirmed), creates each invitation with svc_invitation_create() and emails the ones that answer 'created', then
-- re-sends svc_invitation_retry_list(); its replace creates a new invitation (svc_invitation_replace) and emails it.
-- Every such path is closed for a registered review application (ops.is_review_waitlist_entry), in the database:
--
--   1. ops.waitlist_wave_members refuses a review application (trigger ops.review_entry_wave_guard: 'review_entry'),
--      so one can never join a wave, let alone a confirmed one. The founder's wave action shows the refusal.
--   2. ops.invitations refuses a row for a review application (trigger ops.review_entry_invitation_guard:
--      'review_entry'), whatever creates it (the bridge's create or replace, or any later path).
--   3. svc_waitlist_bridge_pending() leaves review applications out of every list it hands the bridge ('approved',
--      'declined', 'forget', 'outcomes'), so nothing about them is sent to the waitlist project either.
--   4. svc_invitation_create() answers {"status": "review_entry"} for a review application without creating
--      anything (the bridge counts any answer but 'created' as not to email and carries on with the others), and
--      svc_invitation_retry_list() never lists one.
--
-- No Edge Function changes: the bridge's behaviour for every genuine applicant is exactly as before.

-- ---------------------------------------------------------------------------
-- 1 and 2. The guards on the tables.

create function ops.review_entry_email_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if ops.is_review_waitlist_entry(new.waitlist_id) then
    raise exception 'review_entry' using errcode = 'P0001',
      detail = pg_catalog.format('%s: a Staging review application (ops.review_waitlist_entries) never joins an invitation wave and is never invited, so no email can be sent to it', tg_table_name);
  end if;
  return new;
end;
$$;
revoke all on function ops.review_entry_email_guard() from public, anon, authenticated, service_role;
comment on function ops.review_entry_email_guard() is 'SP-PRODUCT-005 Staging review data (20270130400000): refuses a wave member or an invitation for a registered review application (ops.is_review_waitlist_entry), so no invitation email can be attempted for one.';

create trigger review_entry_wave_guard before insert or update of waitlist_id on ops.waitlist_wave_members
  for each row execute function ops.review_entry_email_guard();
create trigger review_entry_invitation_guard before insert or update of waitlist_id on ops.invitations
  for each row when (new.waitlist_id is not null) execute function ops.review_entry_email_guard();

-- ---------------------------------------------------------------------------
-- 3. The bridge's lists: 20270129700000's definition, review applications left out of each.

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
    'outcomes', coalesce((select pg_catalog.jsonb_agg(o.id) from pg_catalog.jsonb_array_elements_text(ops.waitlist_outcomes_pending()) o(id)
                          where not ops.is_review_waitlist_entry(o.id::uuid)), '[]'::jsonb),
    'forget', coalesce((select pg_catalog.jsonb_agg(q.waitlist_id order by q.queued_at) from (
        select * from ops.waitlist_forget_queue f where not ops.is_review_waitlist_entry(f.waitlist_id) order by queued_at limit 500) q), '[]'::jsonb),
    'declined', coalesce((select pg_catalog.jsonb_agg(w.waitlist_id) from ops.waitlist_review w
                          where w.decision = 'declined' and not ops.is_review_waitlist_entry(w.waitlist_id)), '[]'::jsonb),
    'approved', coalesce((select pg_catalog.jsonb_agg(x.waitlist_id order by x.confirmed_at, x.decided_at) from (
        select w.waitlist_id, v.confirmed_at, w.decided_at
        from ops.waitlist_review w
        join ops.waitlist_wave_members m on m.waitlist_id = w.waitlist_id
        join ops.waitlist_waves v on v.id = m.wave_id and v.status = 'confirmed'
        where w.decision = 'approved' and w.expires_at > pg_catalog.now() and not ops.is_review_waitlist_entry(w.waitlist_id)
        order by v.confirmed_at, w.decided_at limit 50) x), '[]'::jsonb),
    'may_send', ops.invites_may_send()
  );
$$;
-- (Keeps its grants: service_role only.)

-- ---------------------------------------------------------------------------
-- 4. Create and retry: 20261224000000's thin wrappers, a review application skipped.

create or replace function public.svc_invitation_create(p_waitlist_id uuid) returns jsonb language sql volatile security definer set search_path = ''
as $$
  select case when ops.is_review_waitlist_entry(p_waitlist_id)
              then pg_catalog.jsonb_build_object('status', 'review_entry', 'reason', 'a Staging review application is never invited')
              else ops.bridge_invitation_create(p_waitlist_id) end
$$;
-- The invitation table is read only inside ops (supabase/tests/002_profiles_and_ops.sql), so the retry filter is
-- an ops helper: true when an invitation belongs to a registered review application.
create function ops.is_review_invitation(p_invitation_id uuid) returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from ops.invitations i where i.id = p_invitation_id and ops.is_review_waitlist_entry(i.waitlist_id))
$$;
revoke all on function ops.is_review_invitation(uuid) from public, anon, authenticated, service_role;
comment on function ops.is_review_invitation(uuid) is 'SP-PRODUCT-005 Staging review data (20270130400000): true when the invitation belongs to a registered review application (ops.is_review_waitlist_entry); svc_invitation_retry_list leaves such an invitation out.';
create or replace function public.svc_invitation_retry_list() returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(x), '[]'::jsonb)
  from pg_catalog.jsonb_array_elements(ops.bridge_invitation_retry_list()) x
  where not ops.is_review_invitation((x ->> 'invitation_id')::uuid)
$$;
comment on function public.svc_invitation_create(uuid) is 'The waitlist-bridge''s invitation create (20261224000000); a registered Staging review application answers {"status": "review_entry"} and nothing is created or emailed (20270130400000).';
