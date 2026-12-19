-- TEST ONLY (throwaway databases). SP-PRODUCT-005 Staging review data registry (20270130300000). One transaction,
-- rolled back. Proves:
--   * ops.is_review_account and ops.is_review_waitlist_entry answer from their registries only, and no client role
--     (anon, authenticated, service_role) can run them or read either registry;
--   * the guard refuses the founder, a tester, an administrator and every row once env_identity.marker exists
--     (member Production), for both registries;
--   * a registered account: analytics.class_for 'test' (an unregistered fan stays 'actual'), so sim.pilot_counted is
--     false; analytics.reporting_class 3 as actor or creator (and the unregistered pair stays 1); ops.connections and
--     analytics.connection_pairs flag its pairs test and leave the genuine pair untested; sim.settlement_candidates
--     never offers its entries while the genuine member's entry stays a candidate;
--   * the registry does not touch Champions eligibility: ops.champions_excluded answers the same for a registered
--     account as before it was registered.
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99800' || n)::uuid $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: sp005 review accounts: %', what; end if;
end $$;
create function pg_temp.refused(sql text) returns boolean language plpgsql as $$
begin
  execute sql;
  return false;
exception when others then
  return true;
end $$;
create function pg_temp.as_role(r text, sql text) returns boolean language plpgsql as $$
begin
  execute format('set local role %I', r);
  execute sql;
  reset role;
  return true;
exception when others then
  reset role;
  return false;
end $$;
grant execute on function pg_temp.as_role(text, text) to authenticated, anon, service_role;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'rv-' || lpad(n::text, 2, '0') || '@sp005-review.invalid', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 6) n;
reset role;
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('rv-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'rv-test');
select ops.grant_member_access(pg_temp.u('02'), 'tester', 'rv-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), case when n = 3 then 'creator' else 'fan' end, 'rv-test') from generate_series(3, 6) n;
-- 03 a review creator, 04 a review supporter, 05 a genuine creator, 06 a genuine supporter.
select ops.set_external_access('rv-test', false, 'APPROVE EXTERNAL MEMBER ACCESS');

create temp table champions_before as select n, ops.champions_excluded(pg_temp.u(n)) as excluded from (values ('03'), ('04')) v(n);

select pg_temp.ok(not ops.is_review_account(pg_temp.u('03')) and not ops.is_review_account(null), 'an unregistered account is not a review account');
select pg_temp.ok(analytics.class_for(pg_temp.u('03')) = 'actual', 'an unregistered creator is actual before registration');

-- The guard.
select pg_temp.ok(pg_temp.refused($$insert into ops.review_accounts (user_id, label, created_by, reason) values (pg_temp.u('01'), 'founder', 'test', 'founder never')$$), 'the founder is refused');
select pg_temp.ok(pg_temp.refused($$insert into ops.review_accounts (user_id, label, created_by, reason) values (pg_temp.u('02'), 'tester', 'test', 'tester never')$$), 'a tester is refused');
insert into ops.admins (user_id) values (pg_temp.u('06'));
select pg_temp.ok(pg_temp.refused($$insert into ops.review_accounts (user_id, label, created_by, reason) values (pg_temp.u('06'), 'admin', 'test', 'admin never')$$), 'an administrator is refused');
delete from ops.admins where user_id = pg_temp.u('06');

insert into ops.review_accounts (user_id, label, created_by, reason)
values (pg_temp.u('03'), 'review-03', 'local-test', 'local test review creator'), (pg_temp.u('04'), 'review-04', 'local-test', 'local test review supporter');
insert into ops.review_waitlist_entries (entry_id, label, created_by, reason) values (pg_temp.u('91'), 'review-w91', 'local-test', 'local test application');

select pg_temp.ok(ops.is_review_account(pg_temp.u('03')) and ops.is_review_account(pg_temp.u('04')) and not ops.is_review_account(pg_temp.u('05')), 'registered accounts are review accounts, others not');
select pg_temp.ok(ops.is_review_waitlist_entry(pg_temp.u('91')) and not ops.is_review_waitlist_entry(pg_temp.u('92')) and not ops.is_review_waitlist_entry(null), 'a registered application is a review entry, others not');

-- Member Production refuses every row.
create schema env_identity;
create table env_identity.marker (id int);
select pg_temp.ok(pg_temp.refused($$insert into ops.review_accounts (user_id, label, created_by, reason) values (pg_temp.u('05'), 'prod', 'test', 'production never')$$), 'member Production refuses a review account');
select pg_temp.ok(pg_temp.refused($$insert into ops.review_waitlist_entries (entry_id, label, created_by, reason) values (pg_temp.u('93'), 'prod', 'test', 'production never')$$), 'member Production refuses a review application');
drop schema env_identity cascade;

-- No client role.
select pg_temp.ok(not pg_temp.as_role(r, 'select ops.is_review_account(null)') and not pg_temp.as_role(r, 'select ops.is_review_waitlist_entry(null)')
                  and not pg_temp.as_role(r, 'select count(*) from ops.review_accounts') and not pg_temp.as_role(r, 'select count(*) from ops.review_waitlist_entries'),
                  format('%s cannot run the helpers or read the registries', r))
from unnest(array['anon', 'authenticated', 'service_role']) r;

-- Counted apart.
select pg_temp.ok(analytics.class_for(pg_temp.u('03')) = 'test' and analytics.class_for(pg_temp.u('04')) = 'test'
                  and analytics.class_for(pg_temp.u('05')) = 'actual' and analytics.class_for(pg_temp.u('06')) = 'actual', 'review accounts are test accounts; genuine stay actual');
select pg_temp.ok(not sim.pilot_counted(pg_temp.u('04')) and sim.pilot_counted(pg_temp.u('06')), 'pilot figures leave review accounts out');
select pg_temp.ok(analytics.reporting_class(pg_temp.u('04'), pg_temp.u('05')) = 3 and analytics.reporting_class(pg_temp.u('06'), pg_temp.u('03')) = 3
                  and analytics.reporting_class(pg_temp.u('06'), pg_temp.u('05')) = 1, 'a review account on either side is class 3; the genuine pair stays class 1');

-- Connections: 04 and 06 save posts of 03 and 05 after following.
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u(a), pg_temp.u(c), now() - interval '10 days' from (values ('04', '03'), ('06', '05'), ('06', '03')) v(a, c);
insert into social.posts (id, author_id, body, created_at)
values (pg_temp.u('71'), pg_temp.u('03'), 'review creator post', now() - interval '5 days'),
       (pg_temp.u('72'), pg_temp.u('05'), 'genuine creator post', now() - interval '5 days');
insert into social.saves (member_id, post_id, saved_at)
values (pg_temp.u('04'), pg_temp.u('71'), now() - interval '2 days'), (pg_temp.u('06'), pg_temp.u('72'), now() - interval '2 days'),
       (pg_temp.u('06'), pg_temp.u('71'), now() - interval '2 days');
select pg_temp.ok((select bool_and(c.test) from ops.connections(now() - interval '7 days', now()) c where c.creator = pg_temp.u('03'))
                  and (select count(*) from ops.connections(now() - interval '7 days', now()) c where c.creator = pg_temp.u('03')) = 2,
                  'every North Star pair with a review account is a test pair');
select pg_temp.ok((select not c.test from ops.connections(now() - interval '7 days', now()) c where c.consumer = pg_temp.u('06') and c.creator = pg_temp.u('05')),
                  'the genuine pair is not a test pair');
select pg_temp.ok((select bool_and(c.test = (c.creator = pg_temp.u('03'))) and bool_and((c.reporting_class = 3) = (c.creator = pg_temp.u('03')))
                   from analytics.connection_pairs(now() - interval '7 days', now()) c where c.consumer in (pg_temp.u('04'), pg_temp.u('06')))
                  and (select count(*) from analytics.connection_pairs(now() - interval '7 days', now()) c where c.consumer in (pg_temp.u('04'), pg_temp.u('06'))) = 3,
                  'connection_pairs flags review pairs test and class 3, the genuine pair neither');

-- Settlement candidates.
create temp table rv_awards (m text, id bigint);
with a as (
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points, bonus_points,
                                  config_version, integrity_class, hold_reasons, created_at)
  select pg_temp.u(v.m), pg_temp.u(v.p), pg_temp.u(v.p), pg_temp.u(v.c), now() - interval '40 days', 'issued', 4, 0, 'loyalty-eb2',
         'legitimate_high_volume', '{}', now() - interval '40 days'
  from (values ('04', '71', '03'), ('06', '72', '05')) v(m, p, c)
  returning id, member_id)
insert into rv_awards select right(a.member_id::text, 2), a.id from a;
insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
select pg_temp.u(w.m), w.id, 'base', 'recognized', 4, 'loyalty-eb2', 'loyalty:test:rv-' || w.m, now() - interval '40 days' from rv_awards w;
select pg_temp.ok(not exists (select 1 from sim.settlement_candidates(now(), null) c where c.member_id = pg_temp.u('04'))
                  and not exists (select 1 from sim.settlement_candidates(now(), pg_temp.u('04'))),
                  'a review account''s entries are never settlement candidates');
select pg_temp.ok(exists (select 1 from sim.settlement_candidates(now(), pg_temp.u('06'))), 'the genuine member''s entry stays a candidate');

-- Champions eligibility is untouched by the registry.
select pg_temp.ok(not exists (select 1 from champions_before b where ops.champions_excluded(pg_temp.u(b.n)) <> b.excluded),
                  'Champions exclusions are the same before and after registration');

\o
select 'PASS: sp005 review accounts: helpers answer from their registries, owner only; guard refuses founder, tester, administrator and member Production; class test, pilot figures out, reporting class 3, North Star test pairs, no settlement candidate; genuine accounts unchanged; Champions eligibility untouched' as result;
rollback;
