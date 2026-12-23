-- Read only: video posters on MEMBER PRODUCTION, and a fingerprint of every record a view, a qualified view, an award,
-- points or money could touch (SP-PRODUCT-007, the founder-authorised one-off poster run;
-- docs/sp-product-007/PRODUCTION-POSTER-BACKFILL.md). The member Production poster workflow runs it before and after
-- the posters are added, inside a read-only transaction that is always rolled back, so it cannot change anything.
-- Aggregates only: no member, path, post or row is printed.
--
--   psql "<member Production url>" -X -q -At -v ON_ERROR_STOP=1 -f scripts/db/members-poster-counts.sql
--
-- Line 1: live post videos (published, on a post neither deleted nor hidden): all|with a poster|without one.
-- Line 2: the fingerprint, one entry per table, sorted: schema.table=rows:md5 of every row. The tables are
--   social.post_views, every table in the sim schema, and every table in an application schema whose name says it holds
--   a ledger, an award, points, loyalty, a qualification, a video session, a reward, a redemption, a payout, a payment,
--   a wallet or earnings. Tables that do not exist on member Production are simply not listed, so the same file works
--   whatever is released there. Any added, removed or changed row in any of them changes the line.
\set ON_ERROR_STOP on
begin transaction read only;
set local statement_timeout = '120s';
select concat_ws('|', count(*), count(*) filter (where u.feed_bytes is not null), count(*) filter (where u.feed_bytes is null))
from social.media_uploads u
where u.kind = 'video' and u.status = 'published' and u.purpose = 'post'
  and exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
              where m.upload_id = u.id and m.kind = 'video' and s.author_id = u.user_id and s.deleted_at is null and s.hidden_at is null);
with watched as (
  select c.oid, n.nspname, c.relname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p')
    and n.nspname not in ('auth', 'storage', 'realtime', 'extensions', 'graphql', 'graphql_public', 'vault', 'net', 'cron',
                          'pgsodium', 'pgsodium_masks', 'pgbouncer', 'information_schema', 'supabase_functions',
                          'supabase_migrations', 'pg_catalog', 'pg_toast')
    and n.nspname not like 'pg\_%'
    and ((n.nspname = 'social' and c.relname = 'post_views')
         or n.nspname = 'sim'
         or c.relname ~ '(ledger|award|points|loyalty|qualification|video_session|reward|redemption|payout|payment|wallet|earning)')
)
select coalesce(string_agg(format('%s.%s=%s', w.nspname, w.relname,
         (xpath('/row/f/text()', query_to_xml(format(
            'select count(*)::text || '':'' || coalesce(md5(string_agg(t::text, E''\n'' order by t::text)), ''-'') as f from %I.%I t',
            w.nspname, w.relname), false, true, '')))[1]::text), ';' order by w.nspname, w.relname), 'none')
from watched w;
rollback;
