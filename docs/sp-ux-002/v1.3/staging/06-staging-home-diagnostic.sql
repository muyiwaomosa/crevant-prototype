-- STAGING ONLY, READ ONLY. SP-UX-002 v1.3: why Home timed out (error 57014) in hosted run 48613478300 (Dec 10, 2026).
-- Paste the whole file into the Supabase SQL editor of the Staging project (kpudeppgokpjhvaqrprn) and press Run.
-- Changes nothing: the one timed Home call is inside a transaction that is rolled back.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '5s';

-- 1. The switches and cap the app reads.
select ops.feature_on('video_posts') as video_posts_on, ops.videos_open() as videos_open,
       ops.feature_on('ux13_home_suggestions') as home_suggestions_on,
       (select video_storage_cap_bytes / 1073741824 from ops.media_settings limit 1) as video_cap_gb;

-- 2. Sessions holding a transaction open, or waiting on a lock (the usual cause of 57014 on fast queries).
select pid, usename, application_name, state, wait_event_type, wait_event,
       now() - xact_start as open_for, left(query, 120) as last_query
from pg_stat_activity
where datname = current_database() and pid <> pg_backend_pid()
  and (state like 'idle in transaction%' or wait_event_type = 'Lock' or now() - xact_start > interval '30 seconds')
order by xact_start;

-- 3. Locks other sessions are waiting for, and who holds them.
select w.pid as waiting_pid, h.pid as holding_pid, w.locktype, w.relation::regclass as relation, w.mode
from pg_locks w
join pg_locks h on h.granted and not w.granted and h.locktype = w.locktype
  and h.database is not distinct from w.database and h.relation is not distinct from w.relation
  and h.transactionid is not distinct from w.transactionid and h.pid <> w.pid;

-- 4. Home's own time today, as the review supporter (rolled back below).
select set_config('request.jwt.claims', json_build_object('sub',
  (select id from public.profiles where username = 'review_fixture_supporter'),
  'role', 'authenticated')::text, true) is not null as acting;
select clock_timestamp() as started;
select count(*) as home_rows from public.app_home_page('all', null, null, 20);
select clock_timestamp() as finished;
rollback;
