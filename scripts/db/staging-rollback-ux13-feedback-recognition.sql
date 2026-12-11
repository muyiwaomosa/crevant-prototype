-- Staging only: undoes 20270126400000 (SP-UX-002 v1.3 — Engagement & Experience
-- Update, S6 feedback recognition). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-ux13-feedback-recognition-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux13-feedback-recognition.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 FEEDBACK RECOGNITION' -f scripts/db/staging-rollback-ux13-feedback-recognition.sql
--
-- Removes the founder's recognition award and reversal, the member's recognition
-- total, the five sim.feedback_recognition_* server functions,
-- sim.recognition_settings, sim.recognition_events, the feedback_recognition
-- point rule and its name in the point action list (the rest kept in order),
-- and the migration record, and restores sim.connection_score exactly as
-- 20270117000000 defined it (owner, grants and no comment are unchanged by the
-- migration, which used create or replace). Every other point rule, ledger entry, member,
-- feedback entry and switch is kept; sim.recognition_awards belongs to
-- 20270126000000 and stays.
--
-- Refuses, changing nothing, if the record or an object is missing, a later
-- migration is recorded, another function uses an object of the migration, or
-- the migration has acted: an award, an audit event or a feedback_recognition
-- ledger entry exists, or the caps were changed (those records are kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array['public.app_founder_feedback_recognise(uuid, text)', 'public.app_founder_feedback_recognition_reverse(uuid, text)',
    'public.app_my_feedback_recognition()', 'sim.feedback_recognition_live(bigint)', 'sim.feedback_recognition_issue(bigint)',
    'sim.feedback_recognition_award(uuid, uuid, uuid[], uuid, text)', 'sim.feedback_recognition_reverse(uuid, uuid, text)',
    'sim.feedback_recognition_points(uuid)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX13 FEEDBACK RECOGNITION' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX13 FEEDBACK RECOGNITION';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126400000')
     or to_regclass('sim.recognition_settings') is null or to_regclass('sim.recognition_events') is null
     or (select count(*) from sim.point_rules where action = 'feedback_recognition') <> 1
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     -- sim.connection_score as 20270126400000 left it (20270117000000's plus the feedback_recognition exclusion).
     or (select md5(prosrc) from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure) <> '3ffb9868194d53ca5d3dc83192a435ba' then
    raise exception 'refused: expected objects are missing (20270126400000 ux13 feedback recognition), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126400000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from sim.recognition_awards) or exists (select 1 from sim.recognition_events)
     or exists (select 1 from sim.points_ledger where action = 'feedback_recognition')
     or exists (select 1 from sim.recognition_settings where updated_by <> 'migration:20270126400000' or monthly_cap <> 1 or pilot_cap <> 3) then
    raise exception 'refused, nothing changed: feedback recognition was used (an award, an audit event or recognition points exist, or the caps were changed), and those records are kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '(feedback_recognition_(live|issue|award|reverse|points)|recognition_settings|recognition_events|app_founder_feedback_recognise|app_founder_feedback_recognition_reverse|app_my_feedback_recognition)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270126400000';
  end if;
end $$;

lock table sim.point_rules in share row exclusive mode;

drop function public.app_founder_feedback_recognise(uuid, text);
drop function public.app_founder_feedback_recognition_reverse(uuid, text);
drop function public.app_my_feedback_recognition();
drop function sim.feedback_recognition_award(uuid, uuid, uuid[], uuid, text);
drop function sim.feedback_recognition_reverse(uuid, uuid, text);
drop function sim.feedback_recognition_issue(bigint);
drop function sim.feedback_recognition_points(uuid);
drop function sim.feedback_recognition_live(bigint);
drop table sim.recognition_events;
drop table sim.recognition_settings;

-- sim.connection_score exactly as 20270117000000 (prosrc 028c2c046c484366488a1a224ea272bc).
create or replace function sim.connection_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.points), 0)::bigint + sim.loyalty_confirmed_points(p_member) from sim.points_ledger l
  where l.member_id = p_member and l.reverses is null and l.points > 0
    and (not l.redeemable or l.economy)
    and sim.award_state(l.id) in ('recognized', 'approved', 'settled');
$$;
do $$
begin
  if (select md5(prosrc) from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure) <> '028c2c046c484366488a1a224ea272bc' then
    raise exception 'sim.connection_score could not be restored exactly';
  end if;
end $$;

-- The point rule, and its name in the point action list (the rest kept in order).
delete from sim.point_rules where action = 'feedback_recognition';
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'sim.point_rules'::regclass and c.conname = 'point_rules_action_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not ('feedback_recognition' = any (v_list)) or not ('qualified_referral' = any (v_list)) then
    raise exception 'the point action list could not be read';
  end if;
  v_list := pg_catalog.array_remove(v_list, 'feedback_recognition');
  alter table sim.point_rules drop constraint point_rules_action_check;
  execute pg_catalog.format('alter table sim.point_rules add constraint point_rules_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270126400000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: SP-UX-002 v1.3 feedback recognition (the point rule, its caps and audit record, the founder award and reversal, the member total) is removed; every other point rule, ledger entry, member, feedback entry and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
