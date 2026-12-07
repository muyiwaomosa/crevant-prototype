-- Staging only: undoes 20270124300000 (automatic confirmation of legitimate
-- qualified referrals). Never run it against a Production project. Tested
-- locally by scripts/db/rollback-referral-auto-confirm-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-referral-auto-confirm.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING REFERRAL AUTO CONFIRM' -f scripts/db/staging-rollback-referral-auto-confirm.sql
--
-- Removes the ledger trigger, the decision, concern, founder-related,
-- confirmation, reconciliation and owner approval functions, the three
-- records, and the referral_auto_confirm
-- switch (its name leaves the switch list, the rest kept in order); restores
-- public.app_founder_review_referral and public.app_founder_referral_queue
-- exactly as 20261205000000 wrote them, with their grants; removes the
-- migration record. Every referral award and decision, member and other switch
-- is kept. The app then shows the queue without reasons, as before.
--
-- Refuses, changing nothing, if the record or an object is missing, a later
-- migration is recorded, another function uses an object of the migration, or
-- the migration has acted: the switch was ever changed, a referral was
-- confirmed by the system or by the owner approval, or an escalation,
-- reconciliation or owner approval is recorded
-- (those are economic records and are kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array[
    'sim.review_referral(bigint, boolean, text)', 'sim.referral_mailbox(text)', 'sim.referral_auto_confirm_concerns(bigint)',
    'sim.referral_auto_confirm(bigint, text)', 'sim.referral_auto_confirm_on_award()', 'ops.reconcile_referral_auto_confirm(text, text)',
    'sim.referral_founder_related(bigint)', 'ops.approve_founder_referral(bigint, text, text)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING REFERRAL AUTO CONFIRM' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING REFERRAL AUTO CONFIRM';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270124300000')
     or not exists (select 1 from ops.feature_switches where feature = 'referral_auto_confirm')
     or to_regclass('sim.referral_escalations') is null or to_regclass('sim.referral_reconciliations') is null
     or to_regclass('sim.founder_referral_approvals') is null
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.points_ledger'::regclass and tgname = 'referral_auto_confirm')
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null) then
    raise exception 'refused: expected objects are missing (20270124300000 referral auto confirm), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270124300000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'referral_auto_confirm'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'referral_auto_confirm') then
    raise exception 'refused, nothing changed: the referral_auto_confirm switch was changed (its history is kept)';
  end if;
  if exists (select 1 from sim.points_ledger where source_key like 'review:%:system' or source_key like 'review:%:owner-%')
     or exists (select 1 from sim.referral_escalations) or exists (select 1 from sim.referral_reconciliations)
     or exists (select 1 from sim.founder_referral_approvals) then
    raise exception 'refused, nothing changed: referrals were confirmed, kept for review or reconciled by the system, and those records are kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.oid <> 'public.app_founder_review_referral(bigint, boolean)'::regprocedure
               and p.oid <> 'public.app_founder_referral_queue()'::regprocedure
               and p.prosrc ~ '(sim\.review_referral\(|referral_mailbox|referral_auto_confirm|referral_escalations|referral_reconciliations|referral_founder_related|founder_referral_approvals|approve_founder_referral)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270124300000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop trigger referral_auto_confirm on sim.points_ledger;
drop function sim.referral_auto_confirm_on_award();
drop function ops.reconcile_referral_auto_confirm(text, text);
drop function ops.approve_founder_referral(bigint, text, text);
drop function sim.referral_auto_confirm(bigint, text);
drop function sim.referral_auto_confirm_concerns(bigint);
drop function sim.referral_mailbox(text);

-- public.app_founder_review_referral exactly as 20261205000000 wrote it, with its comment; the grants are unchanged.
create or replace function public.app_founder_review_referral(p_award bigint, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_award sim.points_ledger%rowtype;
begin
  select * into v_award from sim.points_ledger l where l.id = p_award and l.action = 'qualified_referral' and l.reverses is null;
  if not found or sim.award_state(v_award.id) <> 'pending_review' or p_approve is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, reverses)
  values (v_award.member_id, v_award.action, case when p_approve then 0 else -v_award.points end, true,
          case when p_approve then 'approved' else 'rejected' end, v_award.rule_version,
          'review:' || v_award.id || ':' || v_uid, v_award.creator_id, null, v_award.id);
end;
$$;
comment on function public.app_founder_review_referral(bigint, boolean) is 'Founder: approves or rejects a pending qualified referral (recorded as a ledger row; rejection reverses the points).';
drop function sim.review_referral(bigint, boolean, text);

-- public.app_founder_referral_queue exactly as 20261205000000 wrote it, with its grants.
drop function public.app_founder_referral_queue();
create function public.app_founder_referral_queue()
returns table (award_id bigint, referrer_username text, referred_username text, first_follow_username text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform v_uid;
  return query
  select l.id, rp.username,
         (select p.username from social.visible_members p where p.id = pg_catalog.substr(l.source_key, 10)::uuid),
         cp.username, l.created_at
  from sim.points_ledger l
  left join social.visible_members rp on rp.id = l.member_id
  left join social.visible_members cp on cp.id = l.creator_id
  where l.action = 'qualified_referral' and l.reverses is null and sim.award_state(l.id) = 'pending_review'
  order by l.id;
end;
$$;
revoke all on function public.app_founder_referral_queue() from public, anon;
grant execute on function public.app_founder_referral_queue() to authenticated;

drop function sim.referral_founder_related(bigint);
drop table sim.referral_reconciliations;
drop table sim.founder_referral_approvals;
drop table sim.referral_escalations;

-- The switch, and its name in the switch list (the rest kept in order).
delete from ops.feature_switches where feature = 'referral_auto_confirm';
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not ('referral_auto_confirm' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  v_list := pg_catalog.array_remove(v_list, 'referral_auto_confirm');
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270124300000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the automatic referral confirmation (trigger, functions, records and switch) is removed; the founder review and queue are as 20261205000000 wrote them; every referral award and decision, member and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
