# SP-ACT-001 Gate 4: member Production release and controlled opening

Prepared December 8, 2026, after the founder's Gate 3 acceptance (staging `f10e3f3`, 26 of 26 checks, safeguards `true, 0, 0, 2`). **Not authorized.** Nothing in this plan runs until the founder authorizes it. Member Production is Supabase project `brfdqkondnnzsguailcc` behind `app.splitpost.ca`. Times are America/Toronto.

Principles: reuse the approved and staging-proven work unchanged, one consolidated authorization, the founder acts only where their access is required, no image generation, no spending.

## 1. Where member Production stands

From the owner session (`OWNER-SESSION.md`) and the register:

* Steps 1 to 9 of the owner session ran on December 8. 22 sample creators exist, 2,112 posts are loaded, and `07c` brought the 132 opening posts forward. **The queue was then paused for visual content: 22 introductions (the `s01` posts) are published as text and 110 opening posts wait.**
* Migration 20270125000000 (sample media) is **not** on member Production: it is held in `supabase/members-held-migrations.txt`. Every queued post is therefore text, and no picture, cover or photo exists there.
* post-media on member Production is version 5 (`9b1ab728`), without the sample route.
* Registration is paused. Steps 10 (open registration) and 11 (pilot start, `2026-12-12 00:00`) have not been confirmed as run.
* The app on member Production already runs `main` (#265 onboarding and profile, #259 policies). Staging carries the same frontend plus the Gate 2 and 3 work.

Step G4-0 confirms all of this with one read-only query before anything changes.

## 2. What goes to member Production

`staging` differs from `main` by 67 files and **no app screen**: the only `src/` change is a test. The release is:

* migration 20270125000000 (released from the held list, as #261 released 20270124300000);
* post-media with the `/sample` route (`handler.ts`, `identity.ts`, `index.ts`), the same code as staging v13;
* the media scripts, workflows, tests, the format plan and the Gate 2 and 3 records (provenance, manifests, apply files: sha256 and alt text only, **no image**).

Merging it to `main` redeploys the app with no visible change. The images reach member Production only through the post-media function, exactly as on staging.

## 3. The decision needed on the 1,386 later photo posts

The format plan marks 1,476 posts as photo, but only the 90 opening photos have images. The other 1,386 (December 12 to January 25, first `fitness-d01-1` at December 12, 07:40) have none. By design a photo post without its image **waits**: it never publishes as text and never fails. Left as it is, that means:

* about 70 percent of the 45-day schedule (1,386 of 1,980 posts) never appears, and each creator publishes only its 27 or so text posts;
* the waiting rows become overdue one by one. If an image were ever added later, the post would publish at once, out of its place.

These posts were written, reviewed and approved as **text** (R2.7: "text only"). Photo was assigned later by the format plan. A check of all 1,386 bodies found no wording that depends on an attached image (68 mention a photo or picture in passing, for example "No photo, no date of birth" in a CV tip).

| Option | What happens | Cost and work |
|---|---|---|
| **A. Return them to text (recommended)** | The 1,386 publish as the approved text on their approved schedule. Photo stays only where an approved image exists: 90 posts. Plan: 90 photo, 2,022 text. | No spending. One small change to the existing generator (`format-plan.mjs`: photo only where the reviewed manifest has an image), its `--check` and test, a regenerated `03-set-formats.sql`, through the usual PR into `staging` and a staging rerun (expected `changed 1386`). |
| B. Leave them waiting | 594 later text posts publish; the 1,386 never do unless images come later. | No work now; a thin schedule. A later image would need a reschedule before it is applied. |
| C. Cancel them | Like B, but the rows are closed with `ops.sample_post_cancel`. | 1,386 owner actions or a generated file; irreversible content loss. |
| D. Generate the images | Full photo volume. | Spending (about US$85 at the Gate 2 rate) and a new generation gate. Not authorized; not proposed. |

Option A can be reversed for any post later: a text row with no image can be set back to photo by `ops.sample_set_formats`.

## 4. Schedule validity

* **Fixed dates:** day 1 is December 12 (first later post 07:40). The pilot start the owner session planned is December 12, 00:00.
* **The 110 waiting opening posts** are replanned by `07e-reschedule-opening-posts.sql` (waking hours 07:00 to 22:00, 4 hours apart per creator, 3 minutes between creators, the other 1,980 dates unchanged by fingerprint). It refuses, changing nothing, if the last opener would fall after the pilot start. They need about 24 waking hours, so **the latest first time that fits is December 10, about 20:00**. A first time of December 10, 07:00 finishes on December 11 in the afternoon.
* **Elapsed dates:** while paused nothing publishes. Once resumed, every overdue approved row publishes at once (up to 50 a minute). So the resume step refuses unless nothing is overdue, after `07e` has replanned the openers.
* **If Gate 4 cannot reach the resume by December 10, 20:00:** stop at that point with publishing paused. The safe correction is to move the start: Claude prepares one generated, rehearsed owner file that shifts every unpublished row by the same whole number of days (spacing and order kept, recorded as `schedule_moved`) and the pilot start with it. That is a small piece of new SQL and needs the founder's go-ahead at that time; it is not part of this authorization.

## 5. Execution sequence

Founder actions are marked **(F)**; everything else is Claude's. Each SQL file refuses with `STOP:` and changes nothing when a precondition fails.

| Step | Action | Who | Expected |
|---|---|---|---|
| G4-0 | `docs/sp-act-001/media/gate-4/00-production-state.sql` in the member Production SQL Editor (read only) | **F** | As in its comment; Claude confirms the starting point |
| G4-1 | Option A change (if chosen): PR into `staging`, CI green, Claude merges; founder reruns the new `03-set-formats.sql` on staging | Claude, then **F** | staging `changed 1386`; 90 photo, 2,022 text |
| G4-2 | Release PR `staging` to `main`: everything in section 2, 20270125000000 removed from the held list, six CI checks green | Claude prepares, **F** approves and merges | App deployment Ready, no visible change |
| G4-3 | `deploy-db-members-production` at the merge commit: plan (exactly 20270125000000), apply, check | **F** (three dispatches) | All jobs pass; check run id recorded |
| G4-4 | post-media to member Production: `scripts/functions/deploy.mjs deploy --target member-production --function post-media --commit <merge> --db-check-run <G4-3 check run>` from your computer, then `verify-functions` | **F** | Next platform version, verify passes; Claude records the ledger entry by PR |
| G4-5 | `03-set-formats.sql` on member Production | **F** | `formats_set` recorded; 90 photo, 2,022 text (A) |
| G4-6 | Temporary upload key: a fresh `SAMPLE_MEDIA_KEY` in member Production's Edge Function secrets, and the same value as this session's network secret for `brfdqkondnnzsguailcc.supabase.co`, header `x-sample-media-key`, no prefix. Claude never sees it | **F** | No-op probe answers 400, not 401 |
| G4-7 | Claude stages all five batches with `sample-media-upload.mjs --target members`, from the preserved files (section 6), stopping at the first checksum difference | Claude | 134 of 134, every sha256 equal to the reviewed manifest |
| G4-8 | `docs/sp-act-001/media/gate-4/08-apply-all.sql`: one paste, one statement (a single `do` block, so one transaction however the SQL Editor sends it; corrected Dec 9, see section 13). It records the 8 introductions' fingerprints, runs the five apply files' calls unchanged, and undoes everything unless every fingerprint is identical, each of the 8 has one photo and the totals are 22, 22, 90. Then the check in section 7 and `08-introductions-fingerprint.sql` | **F** | 22 pictures, 22 covers, 82 queued and 8 published photos; fingerprints unchanged |
| G4-9 | Revoke: delete the Supabase secret; Claude verifies 401 twice; delete the network secret | **F**, Claude | 401; no credential left |
| G4-10 | `07e` with its first time set (by December 10, 20:00), then the guarded resume (section 7) | **F** | `moved` 110, `photo_openers_missing_image` 0, overdue 0, queue running |
| G4-11 | Profile and photo checks while the openers publish (section 8); `07d` after the last one | **F** | Every value true, `opening_published` 132 |
| G4-12 | Registration: `10-open-registration.sql` when you choose, then `11-pilot-start.sql` before December 12, 00:00 if not already set | **F** | Registration open at 103, 50, 25; pilot start recorded |

Steps G4-2 to G4-9 fit in one sitting of about 90 minutes. G4-10 must start by December 10, 20:00.

**What changes on Production at G4-8, while publishing is still paused:** the 22 profile pictures and covers appear, and the 8 published introductions whose format is photo (art, books, food, gaming, music, sports, style and travel `s01`) get their photos added in place: same post, time, author, likes and points (G4-0 confirms which 22 are published; expected `published_photos` 8 and `queued_photos` 82 across the five apply results). On staging all 90 photos were on queued posts, so this in-place path runs on a hosted project for the first time. Correction (Dec 8): the database suite does **not** cover it, as this plan first said. It was rehearsed instead on a local stand-in of member Production in its current state (section 13), and `08-apply-all.sql` enforces the founder's condition on the 8 posts inside the transaction. Registration is closed, so only the 7 current members can see it.

## 6. Reuse of the 134 images

* No generation and no spending. The images are the 134 the founder accepted in Gate 2 and verified on staging in Gate 3.
* The exact files staged on staging (134 upload files, the five manifests and apply files) are preserved in the private, owner-only artifact `00a517d2-73ae-486e-9b7a-f92a0756414d` under `prepared/` with `prepared/SHA256SUMS.txt`. Every stored checksum was verified on December 8. The originals, rejected and excluded versions stay alongside them. Nothing goes to the public repository.
* The upload is the staging-proven path: Claude runs the script directly with a temporary key the founder sets. The `members-sample-media-upload.yml` workflow is **not** used, because it needs the batch committed to the repository.
* Sample photos stay inside the 2 GB cap with the 256 MB member reserve (20 MB on staging).

## 7. Verification

**After G4-8 (read only):**

```sql
select
  (select count(*) from ops.sample_media_status() s where s.has_picture) as pictures,
  (select count(*) from ops.sample_media_status() s where s.has_cover) as covers,
  (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1') as opening_posts,
  (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.format = 'photo' and q.media_approved_at is not null) as opening_photos_ready,
  (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.format = 'text') as opening_text,
  (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.format = 'photo' and q.media_approved_at is null) as opening_photo_missing,
  (select pg_catalog.sum(s.published_awaiting_image) from ops.sample_media_status() s) as published_awaiting_image,
  (select count(*) from ops.sample_post_queue q where q.content_key in ('travel-s05', 'family-s06') and q.format = 'text' and q.upload_id is null) as text_only_pair,
  (select p.paused from ops.sample_publishing p) as publishing_paused,
  (select s.paused from ops.registration_settings s) as registration_paused;
```

Expected: `22, 22, 132, 90, 42, 0, 0, 2, true, true`.

**G4-10, the guarded resume** (after `07e`):

```sql
do $$
begin
  if exists (select 1 from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now()) then
    raise exception 'STOP: posts are overdue; resuming would publish them at once';
  end if;
  if exists (select 1 from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved' and q.format = 'photo' and q.media_approved_at is null) then
    raise exception 'STOP: an opening photo post has no approved image';
  end if;
end $$;
select ops.sample_queue_resume('founder', 'SP-ACT-001 Gate 4: opening posts with their images, schedule from 07e');
```

## 8. Founder visual and functional checks

* **22 profiles** (`https://app.splitpost.ca/app/u/<username>`, the list in `GATE-3-ACCEPTANCE-CHECKLIST.md` section D): picture and cover match the approved image, name and username, the "Sample creator, run by Splitpost" badge and bio disclosure, no Follow back or messaging oddities.
* **The 8 in-place photos** right after G4-8, and **the 90 opening photos** as they publish: image matches the post, alt text present, feed and full size open, likes and comments work, the post is attributed to the right creator. `07d` confirms all 132 at the end.
* **No video and no text-only photo:** travel-s05 and family-s06 publish as text.

## 9. Registration readiness and the controlled opening

Before `10-open-registration.sql` (it refuses on its own unless these hold): policies required (1.1, 1.3, 1.0, 1.4 interim), registration funnel on, capacity 103, 50, 25, publishing running. Also the owner session's step 9c Auth settings (sign-ups allowed, Confirm email on, Site URL `https://app.splitpost.ca`, Resend SMTP). Recommended moment: after `07d` reads all true, so the first new members see all 22 creators with their opening posts. Then a referral link in a private window shows the form and the four current documents. `referral_auto_confirm` stays off (`REFERRAL-ACTIVATION.md`).

## 10. Safeguards and rollback

| Area | Safeguard | Rollback or stop |
|---|---|---|
| App | No screen changes in the release | Vercel instant rollback to the current Production deployment |
| post-media | Route refuses without the key; member uploads use the same encoder (test-proven) | `deploy.mjs rollback --target member-production --function post-media --commit 9b1ab728d50fb0495bc0fd50ed1c15abae66b342` (version 5, the ledger's last member Production entry) |
| Database | Plan shows exactly one migration; the check run gates the function deploy | Before formats or images are applied, nothing has acted. After that, forward fix only: the staging rollback is staging-only by design and refuses once the migration has acted. Content is kept; publishing is paused while Claude prepares the fix |
| Images | sha256 must match the reviewed manifest on upload and on apply; staged files are invisible until applied | A queued photo can be replaced before approval; a creator can be paused with `ops.sample_creator_pause` |
| Publishing | Paused until G4-10; resume refuses with overdue rows | `select ops.sample_queue_pause('founder', 'incident: <why>');` |
| Registration | Closed until G4-12; capacity 103, 50, 25 | `select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);` and the hard stop `select ops.set_external_access('founder', false);` |
| Credential | Temporary, never seen by Claude, never logged | Deleted at G4-9, 401 verified |
| Spending | No generation; storage within the existing cap | Nothing to roll back |

## 11. Final acceptance criteria

Gate 4 is complete when:

1. The release is on `main`, the member database check passed, post-media is recorded in the ledger, and the upload key is revoked (401).
2. 22 creators have their picture and cover; the 90 opening photos and 42 opening texts have published, with `07d` all true and no failure.
3. The 1,386 later posts are handled as decided (A: 2,022 text on the approved schedule) and the later schedule fingerprint is unchanged.
4. Registration is open at 103, 50, 25 with the current policies, and the pilot start is set.
5. The founder's visual walk of the 22 profiles and the opening photos passes, and the founder accepts.

## 12. What the authorization needs to say

1. Gate 4 authorized as planned.
2. The 1,386 posts: option A (recommended), B or C.
3. The activation window: G4-2 to G4-10 completed by December 10, 20:00, or the schedule shift prepared instead.
4. Registration opening: after `07d`, or a later day you name.

## 13. Rehearsal of the database path (Dec 8, 2026)

A throwaway local PostgreSQL 16 database built exactly as `scripts/db/owner-session-rehearsal.sh` builds its member Production stand-in (the member migration set without the held migrations), then owner session steps 1 to 9 and `07c`; the 22 `s01` introductions published by the worker and the queue paused, as on Production; a like and a comment from a member on each of the 8 introductions that get photos. Then the Gate 4 files, unchanged: 56 of 56 checks passed.

* G4-0: `00-production-state.sql` reads the Production baseline (22 published, 110 waiting, 1,980 later, fingerprint true, sample media not applied).
* G4-3: 20270125000000 applies on the member set without any held migration.
* G4-5: the new `03-set-formats.sql`: `changed 90`; 90 photo, 2,022 text, no later post a photo post.
* G4-7: the server's staging calls for all 134 files with the reviewed sha256 (a stand-in for the upload).
* G4-8: a copy of `08-apply-all.sql` made to fail its last check rolled back everything (no picture, no photo). The real file committed 22 pictures, 22 covers, 82 queued and 8 published photos. Section 7's check read `22 22 132 90 42 0 0 2 t t`. `08-introductions-fingerprint.sql` before and after: post id, time, author, likes, comments, points and fingerprint identical for all 8; each now has `media_kind` photo and one photo with its approved alt text. A second run stops and changes nothing.
* G4-8 correction (Dec 9): the first version (temporary tables inside `begin ... commit`) stopped on member Production with 42P01, relation "g4_intro_before" does not exist: the hosted SQL Editor ran its statements separately, so each `on commit drop` temporary table was gone before the next statement, and every batch insert was rejected before it could apply anything. The rehearsal above ran the file through psql, one session, which hides this. Reproduced on a stand-in rebuilt by this rehearsal on a server clock set to December 8 (statement by statement: the same error at the `do` block, 0 photos, 0 batches applied, 134 still staged). The corrected file is one `do` block with the five calls byte-identical, validated in three modes (psql, whole file as one query, statement by statement on separate connections): 21 of 21 checks, each mode: a copy made to fail its last check undoes everything; the real file applies 22, 22, 82 and 8 with the per batch rows as expected; section 7's check `22 22 132 90 42 0 0 2 t t`; the 8 fingerprints identical; each of the 8 has one photo with its alt text; a second run stops and changes nothing. A copy that adds a member's like to `art-s01` mid-apply stops with "these introductions changed beyond their photo: art-s01" and undoes everything, the like included.
* G4-10: `07e` moved 110 (from December 9, 07:15 to December 10, 08:03 when run on the evening of December 8), queue still paused, no opening photo without its image. The guarded resume refused while a post was overdue, then ran after `07e`.
* G4-11: the worker published the 110 (50, 50, 10); `07d` all true with 132 published; 90 opening photo posts carry their image and alt text, 42 are text with no media; the 1,980 later posts are text, approved, from December 12.
