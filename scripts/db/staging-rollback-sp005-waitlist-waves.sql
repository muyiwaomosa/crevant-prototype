-- Staging only: undoes 20270129700000 (SP-PRODUCT-005A: the explicit shortlist and controlled invitation waves).
-- Never run it against a Production project. Tested locally by scripts/db/rollback-sp005-waitlist-waves-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-waitlist-waves.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 WAITLIST WAVES' -f ...
--
-- Puts back public.svc_waitlist_bridge_pending exactly as 20261224000000 wrote it (the bridge's send then offers every
-- shortlisted applicant again, as before waves); drops the founder's two wave calls, the wave steps, the membership
-- triggers on the review copies and invitations, and the three wave tables; removes the migration record.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, another function
-- uses an object of this migration, or any wave exists (its members and append-only history would be lost; if the
-- founder has made waves on staging, they are kept or removed by a forward migration, never dropped by this script).
-- Every review copy, decision, invitation, member and switch is kept.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 WAITLIST WAVES' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 WAITLIST WAVES';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270129700000')
     or to_regclass('ops.waitlist_waves') is null or to_regclass('ops.waitlist_wave_members') is null or to_regclass('ops.waitlist_wave_events') is null
     or to_regprocedure('public.app_founder_waitlist_waves()') is null
     or to_regprocedure('public.app_founder_waitlist_wave(text, uuid, uuid[], integer)') is null
     or to_regprocedure('ops.waitlist_wave_act(uuid, text, uuid, uuid[], integer)') is null
     or to_regprocedure('ops.waitlist_waves_report()') is null
     or to_regprocedure('ops.waitlist_wave_follow_review()') is null
     or to_regprocedure('ops.waitlist_wave_follow_invitation()') is null
     or to_regprocedure('ops.waitlist_wave_guard()') is null
     or to_regprocedure('ops.waitlist_creator_tier(text, text)') is null
     or to_regprocedure('public.svc_waitlist_bridge_pending()') is null
     or not exists (select 1 from pg_trigger where tgname = 'waitlist_review_wave_follow')
     or not exists (select 1 from pg_trigger where tgname = 'invitations_wave_follow') then
    raise exception 'refused: expected objects are missing (20270129700000 waitlist waves), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270129700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_founder_waitlist_waves()'::regprocedure, 'public.app_founder_waitlist_wave(text, uuid, uuid[], integer)'::regprocedure,
                        'ops.waitlist_wave_act(uuid, text, uuid, uuid[], integer)'::regprocedure, 'ops.waitlist_waves_report()'::regprocedure,
                        'ops.waitlist_wave_follow_review()'::regprocedure, 'ops.waitlist_wave_follow_invitation()'::regprocedure,
                        'ops.waitlist_wave_guard()'::regprocedure, 'ops.waitlist_creator_tier(text, text)'::regprocedure,
                        'public.svc_waitlist_bridge_pending()'::regprocedure)
      and p.prosrc ~ '(waitlist_waves|waitlist_wave_|waitlist_creator_tier)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270129700000';
  end if;
  if exists (select 1 from ops.waitlist_waves) or exists (select 1 from ops.waitlist_wave_events) then
    raise exception 'refused, nothing changed: invitation waves or their history exist, which this rollback would drop';
  end if;
end $$;

lock table ops.waitlist_review, ops.invitations, ops.waitlist_waves, ops.waitlist_wave_members, ops.waitlist_wave_events in share row exclusive mode;

-- The bridge's pending steps, exactly as 20261224000000 wrote them.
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
    'approved', coalesce((select pg_catalog.jsonb_agg(w.waitlist_id order by w.decided_at) from (
        select * from ops.waitlist_review where decision = 'approved' and expires_at > pg_catalog.now() order by decided_at limit 50) w), '[]'::jsonb),
    'may_send', ops.invites_may_send()
  );
$$;

drop trigger waitlist_review_wave_follow on ops.waitlist_review;
drop trigger invitations_wave_follow on ops.invitations;
drop function public.app_founder_waitlist_waves();
drop function public.app_founder_waitlist_wave(text, uuid, uuid[], integer);
drop function ops.waitlist_waves_report();
drop function ops.waitlist_wave_act(uuid, text, uuid, uuid[], integer);
drop function ops.waitlist_wave_follow_review();
drop function ops.waitlist_wave_follow_invitation();
drop table ops.waitlist_wave_events;
drop table ops.waitlist_wave_members;
drop table ops.waitlist_waves;
drop function ops.waitlist_wave_guard();
drop function ops.waitlist_creator_tier(text, text);

delete from supabase_migrations.schema_migrations where version = '20270129700000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the invitation waves are removed (the bridge offers every shortlisted applicant again, as 20261224000000 left it); every review copy, decision, invitation, member and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
