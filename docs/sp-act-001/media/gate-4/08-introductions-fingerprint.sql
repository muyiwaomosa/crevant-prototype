-- SP-ACT-001 Gate 4, steps G4-8 before and after: the 8 published introductions that receive a photo in place.
-- READ ONLY. Founder, SQL Editor of member Production: run it once BEFORE the first apply file and once AFTER
-- the last one, and send both results. (08-apply-all.sql makes the same comparison inside its own transaction.) Each row's `unchanged_fingerprint` must be identical in the two runs.
--
-- The fingerprint covers what must not change (founder condition, Dec 8, 2026): the post id, publication time,
-- author, request id, text, edited, hidden and deleted state, likes, comments, saves, reposts, shares,
-- points (every points ledger row for the post) and attribution (the sample creator account, its badge
-- class and the creator's interest labels by node and role). What the apply is meant to change is shown
-- separately: media_kind (null to photo), the photo row and its description. Views are shown but left out of
-- the fingerprint: members reading the post add views, which is expected.
with intro as (
  select q.content_key, q.post_id, q.user_id
  from ops.sample_post_queue q
  where q.status = 'published' and q.content_key in ('art-s01', 'books-s01', 'food-s01', 'gaming-s01', 'music-s01', 'sports-s01', 'style-s01', 'travel-s01')
)
select i.content_key,
       p.id as post_id,
       p.created_at at time zone 'America/Toronto' as published_toronto,
       pr.username as author,
       (select count(*) from social.likes l where l.post_id = p.id) as likes,
       (select count(*) from social.comments c where c.post_id = p.id and c.deleted_at is null) as comments,
       (select coalesce(pg_catalog.sum(x.points), 0) from sim.points_ledger x where x.post_id = p.id) as points,
       (select count(*) from social.post_views v where v.post_id = p.id) as views,
       pg_catalog.md5(pg_catalog.concat_ws('|',
         p.id, p.author_id, p.created_at, p.client_request_id, pg_catalog.md5(p.body), p.edited_at, p.hidden_at, p.deleted_at, p.topic,
         (select count(*) from social.likes l where l.post_id = p.id),
         (select pg_catalog.string_agg(c.id::text || c.created_at::text || coalesce(c.deleted_at::text, ''), ',' order by c.id) from social.comments c where c.post_id = p.id),
         (select count(*) from social.saves s where s.post_id = p.id),
         (select count(*) from social.reposts r where r.post_id = p.id),
         (select count(*) from social.shares s where s.post_id = p.id),
         (select pg_catalog.string_agg(x.id::text || ':' || x.points || ':' || x.status || ':' || x.action, ',' order by x.id) from sim.points_ledger x where x.post_id = p.id),
         (select m.kind || ':' || coalesce(m.retired_at::text, '') from ops.managed_accounts m where m.user_id = p.author_id),
         (select pg_catalog.string_agg(l.facet || ':' || l.node_id || ':' || l.role || ':' || l.source, ',' order by l.facet, l.node_id, l.role, l.source) from intel.post_labels l where l.post_id = p.id)
       )) as unchanged_fingerprint,
       p.media_kind,
       (select pg_catalog.count(*) from social.post_media m where m.post_id = p.id) as photos,
       (select m.description from social.post_media m where m.post_id = p.id limit 1) as photo_description
from intro i
join social.posts p on p.id = i.post_id
join public.profiles pr on pr.id = p.author_id
order by i.content_key;
-- Expected: 8 rows. Before: media_kind null, photos 0. After: media_kind photo, photos 1 with the approved alt
-- text, and every other column, unchanged_fingerprint included, exactly as before.
