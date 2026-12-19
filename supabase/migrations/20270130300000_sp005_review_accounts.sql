-- SP-PRODUCT-005 Staging review data registry (founder decision Dec 19, 2026: "Option A, unmarked review members",
-- strictly on Staging, with a separate registry of every synthetic account for reliable cleanup, and those accounts
-- excluded from genuine pilot analytics, economic assessments, external emails and financial activity). Held from
-- member Production (supabase/members-held-migrations.txt); on member Production both registries stay empty and
-- refuse every row.
--
-- The review members are ordinary member accounts (cohort creator or fan, not sample, synthetic, managed, tester,
-- founder or administrator), so the eligibility rules Champions, the engine and the privacy notice apply to genuine
-- members apply to them unchanged: nothing here feeds ops.champions_excluded, the award path, any limit or any
-- switch. What the registry changes is how the founder's reports count them, additively, exactly where a test
-- account is already counted apart:
--
--   1. ops.review_accounts (user_id, label, created_at, created_by, reason): every review member, owner only (RLS on,
--      no grants). ops.is_review_account(uuid), server only: true for a registered account.
--   2. ops.review_waitlist_entries (entry_id, label, created_at, created_by, reason): every review waitlist
--      application, by its waitlist id (ops.waitlist.id, the same id as ops.waitlist_review.waitlist_id,
--      ops.invitations.waitlist_id and ops.waitlist_wave_members.waitlist_id), owner only.
--      ops.is_review_waitlist_entry(uuid), server only: true for a registered application; an invitation is a review
--      invitation when its waitlist id is.
--   3. Both registries refuse every row on member Production (env_identity.marker) and never take the founder, an
--      administrator, a tester or a managed account (a test account is already counted apart; the founder's own
--      activity must never be reclassified).
--   4. analytics.class_for answers 'test' for a review account (the event stream's data_class, sim.pilot_counted's
--      pilot figures, the founder dashboard's groups and the award records' classes), so no review activity is
--      'actual'; analytics.reporting_class answers 3 (synthetic or controlled) when either side is a review
--      account; ops.connections and analytics.connection_pairs flag a pair with a review account as test, as a
--      tester pair (the North Star, activation, retention and acquisition cohorts already leave test pairs out); and
--      sim.settlement_candidates never offers a review account's entry to a settlement close (no review account's
--      points are ever settled, even as a simulation).
--
-- No rate, cap, split, threshold, rule version, switch, ledger entry, award or member answer is changed. Each
-- redefinition is the latest definition with the review account test added beside the tester test.

-- ---------------------------------------------------------------------------
-- 1 and 2. The registries.

create table ops.review_accounts (
  user_id    uuid primary key,
  label      text not null,
  created_at timestamptz not null default pg_catalog.now(),
  created_by text not null,
  reason     text not null,
  constraint review_accounts_label_format check (label ~ '^[a-z0-9_-]{1,60}$'),
  constraint review_accounts_created_by_format check (created_by ~ '^[a-z0-9_.-]{1,60}$'),
  constraint review_accounts_reason_length check (pg_catalog.length(pg_catalog.btrim(reason)) between 3 and 300)
);
alter table ops.review_accounts enable row level security;
revoke all on table ops.review_accounts from public, anon, authenticated, service_role;
comment on table ops.review_accounts is 'SP-PRODUCT-005 Staging review data (20270130300000): every fictional review member a Staging review seed created, for reliable cleanup and for counting them apart from genuine members. Owner only. Empty and refusing every row on member Production.';

create table ops.review_waitlist_entries (
  entry_id   uuid primary key,
  label      text not null,
  created_at timestamptz not null default pg_catalog.now(),
  created_by text not null,
  reason     text not null,
  constraint review_waitlist_entries_label_format check (label ~ '^[a-z0-9_-]{1,60}$'),
  constraint review_waitlist_entries_created_by_format check (created_by ~ '^[a-z0-9_.-]{1,60}$'),
  constraint review_waitlist_entries_reason_length check (pg_catalog.length(pg_catalog.btrim(reason)) between 3 and 300)
);
alter table ops.review_waitlist_entries enable row level security;
revoke all on table ops.review_waitlist_entries from public, anon, authenticated, service_role;
comment on table ops.review_waitlist_entries is 'SP-PRODUCT-005 Staging review data (20270130300000): every fictional waitlist application a Staging review seed created, by its waitlist id (ops.waitlist.id = ops.waitlist_review.waitlist_id = ops.invitations.waitlist_id), for cleanup and for counting applications and invitations apart. Owner only. Empty and refusing every row on member Production.';

create function ops.review_registry_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); review data exists on Staging and test databases only';
  end if;
  if tg_table_name <> 'review_accounts' then
    return new;
  end if;
  v_user := (pg_catalog.to_jsonb(new) ->> 'user_id')::uuid;
  if exists (select 1 from ops.member_access a where a.user_id = v_user and a.cohort in ('founder', 'tester'))
     or exists (select 1 from ops.admins x where x.user_id = v_user)
     or ops.is_managed(v_user) or social.is_official(v_user) then
    raise exception 'refused: the founder, an administrator, a tester, a managed or the official account is never a review account';
  end if;
  return new;
end;
$$;
revoke all on function ops.review_registry_guard() from public, anon, authenticated, service_role;
comment on function ops.review_registry_guard() is 'SP-PRODUCT-005 Staging review data (20270130300000): refuses a registry row on member Production, and a review account that is the founder, an administrator, a tester, a managed or the official account. Trigger only.';

create trigger review_accounts_guard before insert or update on ops.review_accounts
  for each row execute function ops.review_registry_guard();
create trigger review_waitlist_entries_guard before insert or update on ops.review_waitlist_entries
  for each row execute function ops.review_registry_guard();

create function ops.is_review_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and exists (select 1 from ops.review_accounts r where r.user_id = p_user);
$$;
revoke all on function ops.is_review_account(uuid) from public, anon, authenticated, service_role;
comment on function ops.is_review_account(uuid) is 'SP-PRODUCT-005 Staging review data (20270130300000): true for an account in ops.review_accounts (a fictional Staging review member). Server use only. Always false on member Production.';

create function ops.is_review_waitlist_entry(p_waitlist_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_waitlist_id is not null and exists (select 1 from ops.review_waitlist_entries r where r.entry_id = p_waitlist_id);
$$;
revoke all on function ops.is_review_waitlist_entry(uuid) from public, anon, authenticated, service_role;
comment on function ops.is_review_waitlist_entry(uuid) is 'SP-PRODUCT-005 Staging review data (20270130300000): true for a waitlist id (ops.waitlist.id, ops.waitlist_review.waitlist_id, ops.invitations.waitlist_id) in ops.review_waitlist_entries (a fictional Staging review application or its invitation). Server use only. Always false on member Production.';

-- ---------------------------------------------------------------------------
-- 4. Counted apart, beside the tester test.

create or replace function analytics.class_for(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
           -- SP-ACT-001 (20270122000000): sample creators and synthetic fans are simulated accounts.
           when ops.is_managed(p_user) then 'simulated'
           -- SP-PRODUCT-005 (20270130300000): a Staging review member is counted as a test account.
           when ops.is_review_account(p_user) then 'test'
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
         or exists (select 1 from ops.member_access a where a.user_id in (p_actor, p_creator) and a.cohort = 'tester')
         -- SP-PRODUCT-005 (20270130300000): a Staging review member on either side.
         or ops.is_review_account(p_actor) or ops.is_review_account(p_creator) then 3
    when ops.is_sample(p_creator) then 2
    else 1
  end)::smallint;
$$;
comment on function analytics.reporting_class(uuid, uuid) is 'SP-ACT-001 R3.3 (20270122000000): the reporting class of an action by p_actor toward p_creator. 1 genuine creator ecosystem; 2 genuine members with Splitpost-managed sample creators; 3 synthetic or controlled (a synthetic fan on either side, a sample account acting, a test account, the official account, and since 20270130300000 a Staging review member on either side). Decided at query time. Server use only.';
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
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester')
           -- SP-PRODUCT-005 (20270130300000): a pair with a Staging review member is a test pair.
           or ops.is_review_account(p.consumer) or ops.is_review_account(p.creator),
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'founder'),
         analytics.reporting_class(p.consumer, p.creator)
  from pairs p;
$$;
comment on function analytics.connection_pairs(timestamptz, timestamptz) is 'SP-ACT-001 R3.3 (20270122000000): the North Star pairs of ops.connections with sample creators and synthetic accounts kept, each with its reporting class. Server use only. A pair with a Staging review member is a test pair (20270130300000).';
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
         exists (select 1 from ops.member_access m where m.user_id in (p.consumer, p.creator) and m.cohort = 'tester')
           -- SP-PRODUCT-005 (20270130300000): a pair with a Staging review member is a test pair.
           or ops.is_review_account(p.consumer) or ops.is_review_account(p.creator),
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
  where x.confirmed_at < p_cutoff
    -- SP-PRODUCT-005 (20270130300000): a Staging review member's points are never settled.
    and not ops.is_review_account(x.member_id);
$$;
revoke all on function sim.settlement_candidates(timestamptz, uuid) from public, anon, authenticated;
