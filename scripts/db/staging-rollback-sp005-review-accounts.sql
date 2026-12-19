-- Staging only: undoes 20270130300000 (SP-PRODUCT-005 Staging review data registry). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-sp005-review-accounts-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-review-accounts.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 REVIEW ACCOUNTS' -f ...
--
-- Restores analytics.class_for, analytics.reporting_class, analytics.connection_pairs and ops.connections exactly as
-- 20270122000000 wrote them and sim.settlement_candidates exactly as 20270117000000 wrote it (source, comment and
-- privileges), drops ops.is_review_account, ops.is_review_waitlist_entry, the registries, their guard and the
-- migration record. Every member, post, award, ledger row, settlement, waitlist entry, invitation and switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, another function
-- uses an object of the migration, or a registry still holds a row (remove the review data first:
-- scripts/db/staging-review-data.sql mode=remove, which deletes the registered accounts and applications through the
-- registry; dropping a registry with rows would leave review accounts counted as genuine members).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 REVIEW ACCOUNTS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 REVIEW ACCOUNTS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130300000')
     or to_regclass('ops.review_accounts') is null or to_regclass('ops.review_waitlist_entries') is null
     or to_regprocedure('ops.is_review_account(uuid)') is null
     or to_regprocedure('ops.is_review_waitlist_entry(uuid)') is null
     or to_regprocedure('ops.review_registry_guard()') is null
     or position('ops.is_review_account(p_user)' in pg_get_functiondef('analytics.class_for(uuid)'::regprocedure)) = 0
     or position('ops.is_review_account(x.member_id)' in pg_get_functiondef('sim.settlement_candidates(timestamptz,uuid)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270130300000 SP-PRODUCT-005 review accounts), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130300000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.review_accounts) or exists (select 1 from ops.review_waitlist_entries) then
    raise exception 'refused, nothing changed: the review registry still holds rows; remove the review data first (scripts/db/staging-review-data.sql mode=remove)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('ops.is_review_account(uuid)'::regprocedure, 'ops.is_review_waitlist_entry(uuid)'::regprocedure,
                        'ops.review_registry_guard()'::regprocedure, 'analytics.class_for(uuid)'::regprocedure,
                        'analytics.reporting_class(uuid,uuid)'::regprocedure,
                        'analytics.connection_pairs(timestamptz,timestamptz)'::regprocedure,
                        'ops.connections(timestamptz,timestamptz)'::regprocedure,
                        'sim.settlement_candidates(timestamptz,uuid)'::regprocedure)
      and p.prosrc ~ '(is_review_account|is_review_waitlist_entry|review_accounts|review_waitlist_entries|review_registry_guard)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130300000';
  end if;
end $$;

-- Each function exactly as its earlier migration wrote it.
create or replace function analytics.class_for(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
           -- SP-ACT-001 (20270122000000): sample creators and synthetic fans are simulated accounts.
           when ops.is_managed(p_user) then 'simulated'
           else case (select a.cohort from ops.member_access a where a.user_id = p_user)
                  when 'tester' then 'test'
                  when 'founder' then 'founder'
                  else 'actual'
                end
         end;
$$;
revoke all on function analytics.class_for(uuid) from public, anon, authenticated;

create or replace function analytics.reporting_class(p_actor uuid, p_creator uuid)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select (case
    when ops.is_synthetic(p_actor) or ops.is_synthetic(p_creator) or ops.is_sample(p_actor)
         or social.is_official(p_actor) or social.is_official(p_creator)
         or exists (select 1 from ops.member_access a where a.user_id in (p_actor, p_creator) and a.cohort = 'tester') then 3
    when ops.is_sample(p_creator) then 2
    else 1
  end)::smallint;
$$;
comment on function analytics.reporting_class(uuid, uuid) is 'SP-ACT-001 R3.3 (20270122000000): the reporting class of an action by p_actor toward p_creator. 1 genuine creator ecosystem; 2 genuine members with Splitpost-managed sample creators; 3 synthetic or controlled (a synthetic fan on either side, a sample account acting, a test account, the official account). Decided at query time. Server use only.';
revoke all on function analytics.reporting_class(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function analytics.connection_pairs(p_from timestamptz, p_to timestamptz)
returns table (consumer uuid, creator uuid, test boolean, founder_dependent boolean, reporting_class smallint)
language sql
stable
security definer
set search_path = ''
as $$
  with acts as (
    select c.author_id as consumer, s.author_id as creator, c.created_at as at
    from social.comments c join social.posts s on s.id = c.post_id
    where c.created_at >= p_from and c.created_at < p_to and c.deleted_at is null and social.meaningful_comment(c.body)
    union all
    select v.member_id, s.author_id, v.saved_at from social.saves v join social.posts s on s.id = v.post_id
    where v.saved_at >= p_from and v.saved_at < p_to
    union all
    select r.reposter_id, s.author_id, r.created_at from social.reposts r join social.posts s on s.id = r.post_id
    where r.created_at >= p_from and r.created_at < p_to
    union all
    select h.member_id, s.author_id, h.created_at from social.shares h join social.posts s on s.id = h.post_id
    where h.created_at >= p_from and h.created_at < p_to
    union all
    select o.viewer_id, s.author_id, o.opened_at from social.post_opens o join social.posts s on s.id = o.post_id
    where o.opened_at >= p_from and o.opened_at < p_to
  ),
  pairs as (
    select distinct a.consumer, a.creator
    from acts a
    where a.consumer <> a.creator
      and not social.is_official(a.consumer) and not social.is_official(a.creator)
      and exists (select 1 from social.follows f where f.follower_id = a.consumer and f.creator_id = a.creator and f.followed_at <= a.at)
      and not exists (select 1 from social.blocks b where (b.blocker_id = a.consumer and b.blocked_id = a.creator)
                                                      or (b.blocker_id = a.creator and b.blocked_id = a.consumer))
  )
  select p.consumer, p.creator,
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester'),
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'founder'),
         analytics.reporting_class(p.consumer, p.creator)
  from pairs p;
$$;
comment on function analytics.connection_pairs(timestamptz, timestamptz) is 'SP-ACT-001 R3.3 (20270122000000): the North Star pairs of ops.connections with sample creators and synthetic accounts kept, each with its reporting class. Server use only.';
revoke all on function analytics.connection_pairs(timestamptz, timestamptz) from public, anon, authenticated, service_role;

create or replace function ops.connections(p_from timestamptz, p_to timestamptz)
returns table (consumer uuid, creator uuid, test boolean, founder_dependent boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with acts as (
    select c.author_id as consumer, s.author_id as creator, c.created_at as at
    from social.comments c join social.posts s on s.id = c.post_id
    where c.created_at >= p_from and c.created_at < p_to and c.deleted_at is null and social.meaningful_comment(c.body)
    union all
    select v.member_id, s.author_id, v.saved_at from social.saves v join social.posts s on s.id = v.post_id
    where v.saved_at >= p_from and v.saved_at < p_to
    union all
    select r.reposter_id, s.author_id, r.created_at from social.reposts r join social.posts s on s.id = r.post_id
    where r.created_at >= p_from and r.created_at < p_to
    union all
    select h.member_id, s.author_id, h.created_at from social.shares h join social.posts s on s.id = h.post_id
    where h.created_at >= p_from and h.created_at < p_to
    union all
    select o.viewer_id, s.author_id, o.opened_at from social.post_opens o join social.posts s on s.id = o.post_id
    where o.opened_at >= p_from and o.opened_at < p_to
  ),
  pairs as (
    select distinct a.consumer, a.creator
    from acts a
    where a.consumer <> a.creator
      -- The official account (20261225000000) is never a consumer or a creator here.
      and not social.is_official(a.consumer) and not social.is_official(a.creator)
      -- Nor (20270122000000) a Splitpost-managed sample creator or a synthetic fan: class 2 and 3 are reported apart.
      and not ops.is_managed(a.consumer) and not ops.is_managed(a.creator)
      and exists (select 1 from social.follows f where f.follower_id = a.consumer and f.creator_id = a.creator and f.followed_at <= a.at)
      and not exists (select 1 from social.blocks b where (b.blocker_id = a.consumer and b.blocked_id = a.creator)
                                                      or (b.blocker_id = a.creator and b.blocked_id = a.consumer))
  )
  select p.consumer, p.creator,
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester'),
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'founder')
  from pairs p;
$$;
revoke all on function ops.connections(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function sim.settlement_candidates(p_cutoff timestamptz, p_member uuid)
returns table (ledger text, entry_id bigint, member_id uuid, points bigint, confirmed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.* from (
    select 'legacy'::text as ledger, l.id as entry_id, l.member_id, l.points::bigint as points, sim.award_confirmed_at(l.id) as confirmed_at
    from sim.points_ledger l
    where l.member_id is not null and (p_member is null or l.member_id = p_member)
      and l.redeemable and l.reverses is null and l.points > 0 and sim.in_pool(l.id)
      and not exists (select 1 from sim.settlement_entries e where e.ledger = 'legacy' and e.entry_id = l.id)
    union all
    select 'loyalty'::text, l.id, l.member_id, l.points::bigint, sim.loyalty_confirmed_at(l.id)
    from sim.loyalty_ledger l
    where (p_member is null or l.member_id = p_member)
      and l.reverses is null and l.points > 0 and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')
      and not exists (select 1 from sim.settlement_entries e where e.ledger = 'loyalty' and e.entry_id = l.id)
  ) x
  where x.confirmed_at < p_cutoff;
$$;
revoke all on function sim.settlement_candidates(timestamptz, uuid) from public, anon, authenticated;

drop function ops.is_review_account(uuid);
drop function ops.is_review_waitlist_entry(uuid);
drop table ops.review_accounts;
drop table ops.review_waitlist_entries;
drop function ops.review_registry_guard();

delete from supabase_migrations.schema_migrations where version = '20270130300000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the founder''s reports count accounts as 20270122000000 did (analytics.class_for, analytics.reporting_class, analytics.connection_pairs, ops.connections and sim.settlement_candidates restored), the empty review registries and their helpers are dropped; every member, post, award, ledger row, settlement, waitlist entry, invitation and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
