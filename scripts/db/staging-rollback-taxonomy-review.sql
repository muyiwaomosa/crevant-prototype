-- Staging only: undoes 20270112000000 (SP-MVP-EXT-001 round 3, stream T:
-- taxonomy review, the focus consent trigger, Discover settings on the
-- deletion register and in the member's access copy). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-taxonomy-review-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-taxonomy-review.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING TAXONOMY REVIEW' -f ...
--
-- Drops the five member and founder functions, the two review tables, the
-- standard check, the focus consent trigger, the Discover settings register
-- trigger and its recovery function; removes the taxonomy_delegated_review
-- switch and only that name from the switch list, and only discover_settings
-- from the register kinds; removes the migration record. Nothing older is
-- restored because 20270112000000 replaced nothing. The taxonomy, every
-- mapping and its review status, the focus and creator profile stores, P18
-- and the Discover ranking are untouched.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed, a
-- delegate or a delegated decision is recorded, the register holds a
-- discover_settings row, or another function uses an object of 20270112000000.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own text[] := array[
    'public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text)',
    'public.app_founder_taxonomy_set_delegate(uuid, boolean, text)', 'public.app_founder_taxonomy_delegates()',
    'public.app_founder_taxonomy_review_records(bigint)', 'public.app_my_personalisation_copy()',
    'taxonomy.mapping_is_standard(bigint, text, text, text)', 'focus.require_high_consent()',
    'discover.register_behavioural_off()', 'ops.reapply_discover_settings_withdrawals(jsonb, timestamptz)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING TAXONOMY REVIEW' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING TAXONOMY REVIEW';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270112000000')
     or not exists (select 1 from ops.feature_switches where feature = 'taxonomy_delegated_review')
     or to_regclass('taxonomy.review_delegates') is null or to_regclass('taxonomy.mapping_review_records') is null
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     or not exists (select 1 from pg_trigger where tgname = 'member_selections_high_consent' and tgrelid = 'focus.member_selections'::regclass)
     or not exists (select 1 from pg_trigger where tgname = 'member_settings_behavioural_register' and tgrelid = 'discover.member_settings'::regclass) then
    raise exception 'refused: expected objects are missing (20270112000000 taxonomy review), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270112000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'taxonomy_delegated_review'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'taxonomy_delegated_review') then
    raise exception 'refused, nothing changed: the taxonomy_delegated_review switch was changed (its history is kept)';
  end if;
  if exists (select 1 from taxonomy.review_delegates) or exists (select 1 from taxonomy.mapping_review_records) then
    raise exception 'refused, nothing changed: a review delegate or a delegated decision is recorded (they are kept)';
  end if;
  if exists (select 1 from ops.deletion_register where kind = 'discover_settings') then
    raise exception 'refused, nothing changed: the deletion register holds a discover_settings row (it is kept)';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '(review_delegates|mapping_review_records|mapping_is_standard|app_taxonomy_delegate_review_mapping|app_founder_taxonomy_set_delegate|app_founder_taxonomy_delegates|app_founder_taxonomy_review_records|app_my_personalisation_copy|require_high_consent|register_behavioural_off|reapply_discover_settings_withdrawals|''taxonomy_delegated_review''|''discover_settings'')') then
    raise exception 'refused, nothing changed: another function uses an object of 20270112000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table ops.deletion_register in share row exclusive mode;

drop function public.app_my_personalisation_copy();
drop function public.app_founder_taxonomy_review_records(bigint);
drop function public.app_founder_taxonomy_delegates();
drop function public.app_founder_taxonomy_set_delegate(uuid, boolean, text);
drop function public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text);
drop function taxonomy.mapping_is_standard(bigint, text, text, text);
drop table taxonomy.mapping_review_records;
drop table taxonomy.review_delegates;
drop trigger member_selections_high_consent on focus.member_selections;
drop function focus.require_high_consent();
drop trigger member_settings_behavioural_register on discover.member_settings;
drop function discover.register_behavioural_off();
drop function ops.reapply_discover_settings_withdrawals(jsonb, timestamptz);

-- Removes one name from a check list (col in ('a', 'b', ...)), keeping the rest in order.
create function pg_temp.narrow(p_table regclass, p_constraint text, p_column text, p_name text) returns void language plpgsql as $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c where c.conrelid = p_table and c.conname = p_constraint),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not (p_name = any (v_list)) then
    raise exception 'the list of % could not be read', p_constraint;
  end if;
  v_list := pg_catalog.array_remove(v_list, p_name);
  execute pg_catalog.format('alter table %s drop constraint %I', p_table, p_constraint);
  execute pg_catalog.format('alter table %s add constraint %I check (%I in (%s))', p_table, p_constraint, p_column,
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end;
$$;
delete from ops.feature_switches where feature = 'taxonomy_delegated_review';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'taxonomy_delegated_review');
select pg_temp.narrow('ops.deletion_register', 'deletion_register_kind_check', 'kind', 'discover_settings');

delete from supabase_migrations.schema_migrations where version = '20270112000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the taxonomy review foundations, the focus consent trigger and the Discover settings register are removed; the taxonomy and every mapping, member, store and other switch were kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
