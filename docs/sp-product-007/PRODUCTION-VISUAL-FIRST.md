# SP-PRODUCT-007: visual first on member Production

Founder decision, Dec 23, 2026: visual first is confirmed for Production (launch with the existing media posts; hide
historical text-only posts from public surfaces; no deletion; captions, written reactions and comments kept; authors
keep their own posts). This document records the smallest Production-safe way to deliver it without the deferred
SP-PRODUCT-005 economics, leaderboards or policies, and what still needs the founder. Nothing here is applied to member
Production: the database release, the switch and any thumbnail run each need the founder's separate approval.

## 1. What is released (the member subset lists only; no new migration)

| Migration | What it does on member Production | Switch |
|---|---|---|
| 20270129800000 | SP-PRODUCT-005 B3.5 sequenced mentions. Released only because it is the newest definition of `app_features` before visual first. With its switch off, `ops.record_mentions` reads exactly the text it read before. Nothing earns; no point rule, ledger, award, leaderboard or policy. | `sequenced_mentions`, created off, stays off |
| 20270130500000 | Visual first: refuses new standalone text posts (`media_required`), and Home, the Clique strip, Discover, search, recommendations, reposts, other members' profiles and post counts list only photo and video posts and takes on them. Nothing deleted; authors keep their own posts; captions, takes and comments unchanged. | `visual_first`, created off; the founder turns it on |
| 20270130600000 | Poster backfill for the owner: a creator's own published videos without a poster get one once, through post-media's existing `video-poster` action (member Production already runs it). Never replaced; no view counted, nothing earns. | none |
| 20270130700000 | `svc_videos_without_poster` (service role only, read only). Nothing calls it on member Production: the post-media poster-backfill route refuses member Production, unchanged. | none |
| 20270130900000 | Clique strip performance: `social.posts.listable` kept by triggers, the partial index `posts_listable_by_author`, `app_unseen_creators` reading it while visual first is on. | none |

Changes: `supabase/members-held-migrations.txt` (the five leave the hold), `supabase/members-independent-migrations.txt`
(the five appended, each with its reason), two reviewed value uses in `scripts/db/members-held-guard.mjs`
(`feedback_recognition` read as `ops.feature_on` of that name in `app_features`, the same reason as the seventeen entries
before them), the fixture `scripts/fixtures/members-before-sp007-release`, and the release test in
`scripts/members-workflows.test.mjs`. No guard rule changed.

Still held: BL-009 and UX-004 holds, Group D (20270126400000 feedback recognition, 20270126500000 Community Champions),
PTS-2 (20270126800000), the SP-PRODUCT-005 waitlist, live engine, split journey, leaderboards, reaction permanence,
founder dashboard, invitation waves and revised economy (20270129100000 to 20270130300000 except 20270129800000), and the
Porcelain Conversations view (20270130400000, which redefines `app_activity_summary` after the held 20270129400000).

## 2. Why not a new independent migration

A new migration (for example 20270131000000) carrying visual first without the held ones cannot pass the hold rules:
20270130500000 already defines every listing function visual first needs, so while it stays held, hold rule R1 refuses any
newer released migration that redefines them (a later release of 20270130500000 would overwrite them). The only object
in 20270130500000 that conflicts with a held migration is `app_features` (R1 against the older held 20270129800000), plus
the switch name `feedback_recognition` (R2, the reviewed pattern). Releasing 20270129800000 with it removes the R1
conflict; the R2 value is the same reviewed use every released `app_features` since 20270126000000 carries. Proof: the
guard passes with the five released (`heldGuardProblems('.')` is empty), and refuses 20270130500000 alone
(`R1 20270130500000 redefines public.app_features, which the older held 20270129800000 defines or replaces`), both pinned
in the release test.

## 3. Thumbnails for existing member Production videos

* **Included, no Edge Function deploy:** with 20270130600000 applied, each creator's own videos without a poster get one
  when they open their own profile (at most three per visit, never replaced, no view or point).
* **Without creator visits (not included; needs its own approval):** the Staging runner (`posters-run-N` in
  `staging-sample-media-upload.yml`) calls the post-media `/poster-backfill` route, which refuses member Production
  (`posterBackfillAllowedFor`: staging and local only). Doing the same on member Production would need: an approval
  flag in `config/member-production.json` (as `postMediaFunctionApproved`), the route allowed for member Production only
  while that flag is true, a founder-only Edge Function deploy to member Production, a main-only, owner-only workflow
  in the `members-production` environment with the poster key there, and the same guarantees (posters only where none
  exists, never replaced, at most 25 per run, no view, award or point; counts before and after). Not changed here.
* **Read-only count for the founder** (Production SQL Editor, project brfdqkondnnzsguailcc; changes nothing):

```sql
begin transaction read only;
select coalesce(ma.kind, case when oa.user_id is not null then 'official' else 'member' end) as owner,
       count(*) filter (where u.feed_bytes is null) as videos_without_poster,
       count(*) as live_videos
  from social.media_uploads u
  join social.post_media m on m.upload_id = u.id and m.kind = 'video'
  join social.posts s on s.id = m.post_id and s.author_id = u.user_id and s.deleted_at is null and s.hidden_at is null
  left join ops.managed_accounts ma on ma.user_id = u.user_id and ma.retired_at is null
  left join social.official_account oa on oa.user_id = u.user_id
 where u.kind = 'video' and u.status = 'published' and u.purpose = 'post'
 group by 1 order by 1;
rollback;
```

## 4. Founder steps, in order (each a separate approval)

1. Approve the release candidate into main that carries this change (the frontend works against today's database:
   `visual_first` is absent, so the composer allows text exactly as before).
2. Run `release-db-members-production.yml` on main. **Treat starting it as authorizing the whole run:** GitHub
   required reviewers are disabled on the `members-production` environment (founder decision), so the run does not
   pause between plan and apply. Review the exact list first: 20270129800000, 20270130500000, 20270130600000,
   20270130700000, 20270130900000 (and nothing else pending: `appliedThrough` is 20270129200000). Its own safeguards
   still hold: owner only, main only, expected commit, the typed phrase and backup confirmation, target and identity
   checks, verification on throwaway databases first, apply refused if the pending list differs from the plan, every
   member check after (`--require-all`). `visual_first` and `sequenced_mentions` are created off.
3. Record the apply (`appliedThrough`, the released entries removed from `config/rpc-ahead-of-production.json`).
4. Photo audience: confirmed by the founder's read-only check (Dec 23): `photos_enabled = true`,
   `photos_audience = members`, cap set. Nothing to change.
5. Generate and verify posters for existing videos before visual first (founder preference; section 3), then turn `visual_first` on in Control Center. Rollback: turn it off (instant; nothing was deleted).
6. Verify: a member publishes a photo and a video with captions; a caption alone is refused; Home, Discover, search,
   profiles and counts show no text-only post; the author still sees their own; posters appear as owners open their
   profiles.
