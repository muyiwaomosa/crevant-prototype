-- Staging only: undoes 20270129100000 (SP-PRODUCT-005A: the pilot waitlist application and the founder's
-- recruitment view). Never run it against a Production project. Tested locally by
-- scripts/db/rollback-sp005-waitlist-application-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-waitlist-application.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 WAITLIST APPLICATION' -f ...
--
-- Puts back ops.waitlist_founder_overview and public.app_founder_waitlist_decide exactly as 20261224000000 wrote
-- them, the review decision rule (pending, approved, declined) and the waitlist rule on creator details exactly as
-- 20261110000000 wrote it; drops submit_v3, join_waitlist_v3, the recruitment counts, the answers by id, the bridge's
-- new steps, the fixed lists and validators, and the new columns; removes the migration record.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, another function
-- uses an object of this migration, or any answer would be lost: a waitlist entry or review copy that holds an
-- application, or a deferred review copy. (Staging has no applications while the waitlist is closed; if it ever
-- has, they are deleted or kept by a forward migration, never dropped by this script.) The deployed join-waitlist
-- function calls submit_v3: deploy the previous function first, or the closed form answers 'unavailable'.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 WAITLIST APPLICATION' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 WAITLIST APPLICATION';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270129100000')
     or to_regprocedure('waitlist_api.submit_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)') is null
     or to_regprocedure('ops.join_waitlist_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)') is null
     or to_regprocedure('ops.waitlist_recruitment_summary()') is null
     or to_regprocedure('waitlist_api.handoff_application_details(uuid[])') is null
     or to_regprocedure('public.svc_waitlist_recruitment_summary(jsonb)') is null
     or to_regprocedure('public.svc_waitlist_application_details(uuid[], jsonb)') is null
     or to_regprocedure('ops.waitlist_profile_url_ok(text)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'ops.waitlist'::regclass and attname = 'participation' and not attisdropped)
     or to_regclass('ops.waitlist_review') is null
     or not exists (select 1 from pg_attribute where attrelid = 'ops.waitlist_review'::regclass and attname = 'details_at' and not attisdropped) then
    raise exception 'refused: expected objects are missing (20270129100000 waitlist application), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270129100000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('waitlist_api.submit_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)'::regprocedure,
                        'ops.join_waitlist_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text)'::regprocedure,
                        'ops.waitlist_recruitment_summary()'::regprocedure, 'waitlist_api.admin_recruitment_summary()'::regprocedure,
                        'waitlist_api.handoff_recruitment_summary()'::regprocedure, 'waitlist_api.handoff_application_details(uuid[])'::regprocedure,
                        'ops.waitlist_details_needed()'::regprocedure, 'ops.bridge_application_details(uuid[], jsonb)'::regprocedure,
                        'ops.bridge_recruitment_summary(jsonb)'::regprocedure, 'public.svc_waitlist_details_needed()'::regprocedure,
                        'public.svc_waitlist_application_details(uuid[], jsonb)'::regprocedure,
                        'public.svc_waitlist_recruitment_summary(jsonb)'::regprocedure,
                        'ops.waitlist_founder_overview()'::regprocedure)
      and p.prosrc ~ '(waitlist_country_codes|waitlist_content_interest_codes|waitlist_profile_url_ok|waitlist_motivation_ok|join_waitlist_v3|submit_v3|waitlist_recruitment_summary|admin_recruitment_summary|handoff_recruitment_summary|handoff_application_details|waitlist_details_needed|bridge_application_details|bridge_recruitment_summary|svc_waitlist_details_needed|svc_waitlist_application_details|svc_waitlist_recruitment_summary|recruitment_summary_at|creator_profile_url|publishing_frequency|content_interests)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270129100000';
  end if;
  if exists (select 1 from ops.waitlist where participation is not null) then
    raise exception 'refused, nothing changed: waitlist entries hold application answers that this rollback would drop';
  end if;
  if exists (select 1 from ops.waitlist_review where participation is not null or decision = 'deferred') then
    raise exception 'refused, nothing changed: review copies hold application answers or a deferral that this rollback would drop';
  end if;
end $$;

lock table ops.waitlist, ops.waitlist_review, ops.waitlist_bridge_state in share row exclusive mode;

-- The founder's overview and decision, exactly as 20261224000000 wrote them.
create or replace function ops.waitlist_founder_overview()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform ops.waitlist_review_expire();
  return pg_catalog.jsonb_build_object(
    'applicants', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'waitlist_id', w.waitlist_id, 'email', w.email, 'joined_at', w.joined_at, 'verified_at', w.verified_at,
        'groups', pg_catalog.to_jsonb(w.groups), 'intent', w.intent, 'platform', w.platform, 'audience_band', w.audience_band,
        'introduced_by_creator', w.introduced_by_creator, 'source', w.source, 'from_creator_link', w.creator_ref is not null,
        'decision', w.decision, 'cohort', w.cohort, 'expires_at', w.expires_at) order by w.joined_at)
      from ops.waitlist_review w), '[]'::jsonb),
    'invitations', ops.waitlist_invitation_summary() -> 'invitations',
    'recent', ops.waitlist_invitation_summary() -> 'recent',
    'may_send', ops.invites_may_send(),
    'last_import_at', (select last_import_at from ops.waitlist_bridge_state where id),
    'pending_deletions', (select count(*) from ops.waitlist_forget_queue),
    'pending_outcomes', pg_catalog.jsonb_array_length(ops.waitlist_outcomes_pending())
  );
end;
$$;

create or replace function public.app_founder_waitlist_decide(p_ids uuid[], p_decision text, p_cohort text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  if p_decision is null or p_decision not in ('approved', 'declined', 'pending') then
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
$$;

-- Member side: the bridge's new steps, the stored counts, the answers on review copies, the deferral.
drop function public.svc_waitlist_details_needed();
drop function public.svc_waitlist_application_details(uuid[], jsonb);
drop function public.svc_waitlist_recruitment_summary(jsonb);
drop function ops.waitlist_details_needed();
drop function ops.bridge_application_details(uuid[], jsonb);
drop function ops.bridge_recruitment_summary(jsonb);
alter table ops.waitlist_bridge_state
  drop constraint waitlist_bridge_state_summary_object,
  drop column recruitment_summary,
  drop column recruitment_summary_at;
alter table ops.waitlist_review drop constraint waitlist_review_decision_allowed;
alter table ops.waitlist_review add constraint waitlist_review_decision_allowed check (decision in ('pending', 'approved', 'declined'));
comment on column ops.waitlist_review.decision is null;
alter table ops.waitlist_review
  drop column country, drop column participation, drop column content_interests, drop column motivation,
  drop column feedback_willing, drop column audience_size, drop column publishing_frequency,
  drop column creator_profile_url, drop column heard_via, drop column details_at;

-- Waitlist side: the submission, the counts, the answers by id, the columns and the fixed lists.
drop function waitlist_api.submit_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text);
drop function ops.join_waitlist_v3(text, text, text, text[], text, text, text, text, text, text, text, text, boolean, boolean, text, text, text, text);
drop function waitlist_api.admin_recruitment_summary();
drop function waitlist_api.handoff_recruitment_summary();
drop function waitlist_api.handoff_application_details(uuid[]);
drop function ops.waitlist_recruitment_summary();
-- The rule on creator details, exactly as 20261110000000 wrote it.
alter table ops.waitlist drop constraint waitlist_creator_details_need_yes;
alter table ops.waitlist add constraint waitlist_creator_details_need_yes check (shares_content = 'yes' or (platform is null and audience_band is null));
alter table ops.waitlist
  drop column country, drop column participation, drop column content_interests, drop column motivation,
  drop column feedback_willing, drop column audience_size, drop column publishing_frequency,
  drop column creator_profile_url, drop column heard_via;
drop function ops.waitlist_country_codes();
drop function ops.waitlist_content_interest_codes();
drop function ops.waitlist_profile_url_ok(text);
drop function ops.waitlist_motivation_ok(text);

delete from supabase_migrations.schema_migrations where version = '20270129100000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the waitlist application is removed (submit_v2, the review and the overview are as 20261224000000 left them); every entry, consent, review copy, invitation and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
