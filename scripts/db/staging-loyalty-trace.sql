-- STAGING ONLY. Read-only trace of one member's Clique loyalty journey. Changes nothing (read-only transaction,
-- rolled back). Calls no award function.
--   psql "$STAGING_DB_URL" -X -v member=you@example.com -f staging-loyalty-trace.sql
-- Shows, for the member's last 48 hours: the engine settings, their Clique, which recent Clique posts can earn
-- and why not, every reading session and its outcome, refusals, qualifications, awards with their reasons, the
-- ledger and the one balance.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'

begin read only;

select exists (select 1 from auth.users u where lower(u.email) = lower(:'member')) as found,
       coalesce((select u.id::text from auth.users u where lower(u.email) = lower(:'member')), '') as m \gset
\if :found
\else
  \echo 'No account with that email here. Check the address and run it again.'
  rollback;
  \quit
\endif

\echo '--- 0. engine and this member (switches on, loyalty-eb2, not paused, policies accepted)'
select ops.feature_on('reading_sessions') as reading_sessions, ops.feature_on('clique_loyalty') as clique_loyalty,
       (select config_version from sim.loyalty_settings where id) as config,
       (select paused from sim.reward_settings where id) as rewards_paused,
       (select earning_paused from sim.loyalty_emergency where id) as earning_paused;
select a.cohort, a.status, a.expires_at, ops.policies_outstanding(:'m') as policies_outstanding
from ops.member_access a where a.user_id = :'m';

\echo '--- 1. Clique: creators joined, and whether each earns now'
select p.username as creator, cm.added_at as joined, cm.removed_at as left,
       sim.loyalty_slot(c, :'m'::uuid, cm.creator_id, pg_catalog.now()) ->> 'earning' as earning,
       sim.loyalty_slot(c, :'m'::uuid, cm.creator_id, pg_catalog.now()) ->> 'reason' as not_earning_because
from social.clique_members cm
join public.profiles p on p.id = cm.creator_id
cross join lateral (select c.* from sim.loyalty_configs c join sim.loyalty_settings s on s.id and c.version = s.config_version) c
where cm.fan_id = :'m'
order by cm.added_at;

\echo '--- 2. Clique posts of the last 7 days, and what reading each can earn'
select left(po.id::text, 8) as post, p.username as creator, po.created_at, coalesce(po.media_kind, 'text') as kind,
       pg_catalog.array_length(pg_catalog.regexp_split_to_array(pg_catalog.btrim(coalesce(po.body, '')), '\s+'), 1) as words,
       case
         when po.deleted_at is not null or po.hidden_at is not null then 'removed or hidden'
         when po.media_kind = 'video' then 'video: earns through its own video session'
         when po.created_at < cm.added_at then 'posted before you joined this Clique: never earns'
         when po.created_at < pg_catalog.now() - interval '168 hours' then 'older than 7 days: never earns'
         else 'can earn: read it on screen, active, for its reading time'
       end as verdict,
       (select string_agg(coalesce(rs.outcome, 'open'), ',') from sim.reading_sessions rs where rs.member_id = :'m' and rs.post_id = po.id) as sessions,
       (select la.outcome || coalesce(':' || la.reason, '') from sim.loyalty_awards la where la.member_id = :'m' and la.post_id = po.id) as award
from social.clique_members cm
join social.posts po on po.author_id = cm.creator_id and po.created_at > pg_catalog.now() - interval '7 days'
join public.profiles p on p.id = cm.creator_id
where cm.fan_id = :'m' and cm.removed_at is null
order by po.created_at desc
limit 40;

\echo '--- 3. reading sessions, last 48 hours (no rows: the app never started one)'
select left(rs.post_id::text, 8) as post, rs.started_at, rs.format, rs.required_ms, rs.visible_ms, rs.reports,
       coalesce(rs.outcome, 'open') as outcome, rs.finished_at
from sim.reading_sessions rs
where rs.member_id = :'m' and rs.started_at > pg_catalog.now() - interval '48 hours'
order by rs.started_at desc
limit 40;

\echo '--- 4. reading sessions refused at the start, last 48 hours'
select left(rr.post_id::text, 8) as post, rr.reason, rr.created_at
from sim.reading_rejections rr
where rr.member_id = :'m' and rr.created_at > pg_catalog.now() - interval '48 hours'
order by rr.created_at desc
limit 40;

\echo '--- 5. qualifications, last 48 hours'
select left(q.post_id::text, 8) as post, q.format, q.source, q.required_ms, q.visible_ms, q.qualified_at
from sim.reading_qualifications q
where q.member_id = :'m' and q.qualified_at > pg_catalog.now() - interval '48 hours'
order by q.qualified_at desc
limit 40;

\echo '--- 6. loyalty awards, last 48 hours (outcome and reason say why points were or were not given)'
select left(la.post_id::text, 8) as post, la.outcome, la.reason, la.base_points, la.bonus_points, la.config_version,
       la.hold_reasons, la.created_at
from sim.loyalty_awards la
where la.member_id = :'m' and la.created_at > pg_catalog.now() - interval '48 hours'
order by la.created_at desc
limit 40;

\echo '--- 7. loyalty ledger, last 48 hours'
select left(l.post_id::text, 8) as post, l.component, l.status, l.points, l.config_version, l.created_at
from sim.loyalty_ledger l
where l.member_id = :'m' and l.created_at > pg_catalog.now() - interval '48 hours'
order by l.created_at desc
limit 40;

\echo '--- 8. the one balance (what the chip and My Split show)'
select sim.loyalty_points_balance(:'m') ->> 'balance' as balance, sim.loyalty_points_balance(:'m') ->> 'pending' as pending;

rollback;
