-- Staging only: undoes 20270130400000 (SP-PRODUCT-005 Staging review data email guard). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp005-review-email-guard-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-review-email-guard.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 REVIEW EMAIL GUARD' -f ...
--
-- Restores public.svc_waitlist_bridge_pending exactly as 20270129700000 wrote it and public.svc_invitation_create and
-- public.svc_invitation_retry_list exactly as 20261224000000 wrote them (source, comment and privileges), drops the
-- wave member and invitation guards and their function, the retry filter's helper ops.is_review_invitation, and the
-- migration record. Every waitlist entry, wave,
-- invitation and switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, another function
-- uses the guard, or a review application is still registered (the guard is what keeps an invitation email from ever
-- being attempted for one: remove the review data first, scripts/db/staging-review-data.sql mode=remove).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 REVIEW EMAIL GUARD' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 REVIEW EMAIL GUARD';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130400000')
     or to_regprocedure('ops.review_entry_email_guard()') is null
     or to_regprocedure('ops.is_review_invitation(uuid)') is null
     or not exists (select 1 from pg_trigger where tgname = 'review_entry_wave_guard' and tgrelid = 'ops.waitlist_wave_members'::regclass)
     or not exists (select 1 from pg_trigger where tgname = 'review_entry_invitation_guard' and tgrelid = 'ops.invitations'::regclass)
     or position('is_review_waitlist_entry' in pg_get_functiondef('public.svc_invitation_create(uuid)'::regprocedure)) = 0
     or position('is_review_waitlist_entry' in pg_get_functiondef('public.svc_waitlist_bridge_pending()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270130400000 SP-PRODUCT-005 review email guard), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130400000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.review_waitlist_entries) then
    raise exception 'refused, nothing changed: a review application is still registered; remove the review data first (scripts/db/staging-review-data.sql mode=remove)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('ops.review_entry_email_guard()'::regprocedure, 'ops.is_review_invitation(uuid)'::regprocedure,
                        'public.svc_invitation_retry_list()'::regprocedure)
      and p.prosrc ~ 'review_entry_email_guard|is_review_invitation\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130400000';
  end if;
end $$;

drop trigger review_entry_wave_guard on ops.waitlist_wave_members;
drop trigger review_entry_invitation_guard on ops.invitations;
drop function ops.review_entry_email_guard();

-- Each function exactly as its earlier migration wrote it (create or replace keeps the service_role grants).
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
create or replace function public.svc_invitation_create(p_waitlist_id uuid) returns jsonb language sql volatile security definer set search_path = ''
as $$ select ops.bridge_invitation_create(p_waitlist_id) $$;
create or replace function public.svc_invitation_retry_list() returns jsonb language sql stable security definer set search_path = ''
as $$ select ops.bridge_invitation_retry_list() $$;
drop function ops.is_review_invitation(uuid);
comment on function public.svc_invitation_create(uuid) is null;

delete from supabase_migrations.schema_migrations where version = '20270130400000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the waitlist bridge''s lists, invitation create and retry list are as 20270129700000 and 20261224000000 wrote them, and the review application guards are dropped; every waitlist entry, wave, invitation and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
