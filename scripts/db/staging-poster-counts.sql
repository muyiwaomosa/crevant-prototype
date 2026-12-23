-- Read only: how many videos on STAGING have a poster, and the counts a view, a qualified view or an award would move
-- (SP-PRODUCT-007, 20270130700000). The founder's Staging poster workflow runs it before and after posters are added;
-- inside a read-only transaction that is always rolled back, so it cannot change anything. Aggregates only: no member,
-- path or post is printed.
--
--   psql "<staging url>" -X -q -At -v ON_ERROR_STOP=1 -f scripts/db/staging-poster-counts.sql
\set ON_ERROR_STOP on
begin transaction read only;
set local statement_timeout = '30s';
-- Line 1: live post videos (published, on a post neither deleted nor hidden): all|with a poster|without one.
select concat_ws('|', count(*), count(*) filter (where u.feed_bytes is not null), count(*) filter (where u.feed_bytes is null))
from social.media_uploads u
where u.kind = 'video' and u.status = 'published' and u.purpose = 'post'
  and exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
              where m.upload_id = u.id and m.kind = 'video' and s.author_id = u.user_id and s.deleted_at is null and s.hidden_at is null);
-- Line 2: what views and awards have recorded, to compare before and after: post views|video sessions|qualifications|
-- qualification decisions|points ledger|loyalty ledger|loyalty CP awards|shadow ledger.
select concat_ws('|', (select count(*) from social.post_views), (select count(*) from sim.video_sessions), (select count(*) from sim.qualifications),
                 (select count(*) from sim.qualification_decisions), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                 (select count(*) from sim.loyalty_cp_awards), (select count(*) from sim.shadow_ledger));
rollback;
