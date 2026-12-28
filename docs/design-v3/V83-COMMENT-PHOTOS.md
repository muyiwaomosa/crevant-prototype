# Splitpost v8.3: photos in comments (20270131980000, post-media comment routes)

A member can add **one photo** to a comment or a reply, with or without words. The photo shows in the thread at its own
shape and opens full screen. It is behind a new switch, **`comment_photos`**, which the migration creates **off**. It
stays off until the founder's `ops.set_policy_requirements` run for Member Privacy Notice 1.6-interim on member
Production is confirmed (the 1.6 text itself is published in the app, PR 476).

Founder decision, Dec 27, 2026: "Approve with defaults, draft the privacy wording". The defaults:

| # | Decision | Where it is enforced |
| --- | --- | --- |
| 1 | Photo-only comments are allowed | `comments_body_valid`: words as before, or an empty body with a photo attached (`social.comments.attachment_kind = 'photo'`). Only `app_add_comment_photo` sets the kind. |
| 2 | Replies can have photos | `app_add_comment_photo(..., p_parent)`, with the same reply rules as `app_add_conversation_comment` |
| 3 | A GIF posts as a still of its first frame | The client draws the first frame (`preparePhoto`, unchanged) and says so in the tray. post-media stores JPEG only. |
| 4 | Up to 20 comment photos a day; the shared limits stay | `social.comment_photos_today` and the `comment_photo_limit` error, checked before the upload (`app_comment_photo_ready`) and again on add. Deleted comments still count. Each comment photo is also one of the **30 photo uploads a day** shared with photo posts (`app_photo_upload_begin`, unchanged). After **10 photo posts** in a day, the shared check refuses comment photo uploads too (`photo_limit`). |
| 5 | The same size rules as post photos | The same pipeline: originals up to 25 MB, stored at most 1600 px, private `post-photos` bucket, signed links |
| 6 | Follow the photo audience setting | `social.comment_photo_gate`: photos must be on (`ops.photos_open()`) for the member. The tray says "Everyone who can see this post can see it." |
| 7 | The description is optional | Up to 250 characters. Without one, the alt text is "Photo by <name>". |
| 8 | Creators turning off photo comments | Later. Nothing in this release. |
| 9 | Privacy notice 1.6 | Published in the app (1.6-interim, PR 476). `comment_photos` is created off and stays off until the founder's `ops.set_policy_requirements` run for 1.6-interim is confirmed (`docs/MEMBER-PRODUCTION.md`). |
| 10 | Sharing a comment as a reaction | Nothing. (Reactions are videos only since 20270131970000 and PR 475: the app no longer offers "Share as your reaction" for any comment.) |
| 11 | No points change | The legacy points trigger counts words only (`social.meaningful_comment`). A photo never makes a comment earn. Tested in `supabase/tests-local/9999_v83_comment_photos.sql`: words with or without a photo earn the same, and a photo alone earns nothing. |
| 12 | Rollback | `scripts/db/staging-rollback-v83-comment-photos.sql` **soft-deletes photo-only comments**, with the body "Photo". The header says so. |
| 13 | With the switch off, existing photos stay visible | `app_conversation` and `app_comment_photos` do not read the switch. Only adding a photo needs it. |

## What changed

* **Migration** `supabase/migrations/20270131980000_v83_comment_photos.sql` (additive; listed in
  `supabase/members-independent-migrations.txt`):
  * the switch;
  * `social.comment_media`, one photo per comment, pointing at the stored upload;
  * `social.comments.attachment_kind`;
  * `app_comment_photo_ready()`, `app_add_comment_photo(...)` and `app_comment_photos(uuid[])`, members only;
  * `app_conversation` gains `media` on each comment;
  * `app_report` keeps the comment's photo as evidence;
  * triggers that queue the files when the comment or its post is deleted, and keep them while they are held as
    evidence;
  * `ops.queue_hidden_comment_media(actor, confirm)`.

  No existing signature, return shape, switch ID or analytics ID changed.
* **Checks**:
  * `supabase/tests/157_v83_comment_photos.sql` (read only; also listed in `supabase/members-checks.txt`);
  * `supabase/tests-local/9999_v83_comment_photos.sql`;
  * the member surface audit entry;
  * the rollback test `scripts/db/rollback-v83-comment-photos-test.sh`, which runs in `scripts/db/rollback-test.sh`
    and the staging acceptance chain.
* **post-media** (`supabase/functions/post-media`):
  * `post-media/comment-photo` asks `app_comment_photo_ready` first and refuses before reading the body. It then runs
    the post photo steps unchanged.
  * `post-media/comment-links` signs links only for photos the caller may see.
  * `comment_photo_limit` answers 429.
  * Tests: `commentPhotos.test.ts` and `scripts/post-media-function.test.mjs`.
* **App**:
  * the composer photo button and its tray: preview, Remove, optional description, staged progress with Cancel, and
    the errors;
  * the thread photo at its own shape: landscape 200 px wide, portrait 148, replies 168 and 140;
  * the full-screen viewer with Reply, Copy link and Report; swipe down or Esc closes it;
  * "Photo" for photo-only comments in Activity, Conversations and quotes;
  * the dark skin;
  * Control Center text for `comment_photos`.

  The button shows only when `app_features` names `comment_photos` as on, conversations are on and photos are on for
  the member. So the frontend is unchanged against member Production until the migration is applied
  (`config/rpc-ahead-of-production.json`).

## Founder steps for Production, in this order

Each step is a separate approval. This branch merges into `main` first: with `comment_photos` absent or off, members
see no change.

**Staging is not part of this release** (founder decision, December 27, 2026: Production first, no Staging cycles).
The member Production workflows and the deploy script run from `main` and need nothing from Staging.

**Status (December 27, 2026):** steps 1 to 3 are done on member Production at `5779c23`: plan run 52183131888, release
run 52185436939 (20270131970000 and 20270131980000 applied together), check run 52187669907 (156 and 157 passed),
post-media v13 verified by run 52189699009, and privacy 1.6-interim required as of 23:50:52 UTC (as the founder
reported). All are recorded in `docs/MEMBER-PRODUCTION.md`. Step 4 (the switch) is not yet recorded.

1. **Migration on member Production.**
   This migration comes after **20270131970000** (reactions are videos, `docs/MEMBER-PRODUCTION.md`, "Prepared, not
   applied: 20270131970000"). Each plan below lists what is not yet applied, oldest first: **exactly
   `20270131970000` and `20270131980000`** if the video-only block has not been applied there yet (both are then
   applied together, in that order), or **exactly `20270131980000`** if it has. Anything else listed: stop.
   * Member Production: run `deploy-db-members-production.yml` in mode `plan`, with `expected_commit` set to the full
     40-character `main` SHA. It must list what is said above; if anything else is listed, stop. Confirm a
     backup. Then run `release-db-members-production.yml` with the same SHA, `confirm_project_ref`
     `brfdqkondnnzsguailcc`, `confirm_phrase` `APPLY TO MEMBER PRODUCTION` and `backup_confirmed` ticked. After that,
     `deploy-db-members-production.yml` mode `check` must pass with 157 included (`docs/MEMBER-PRODUCTION.md`).
2. **Deploy post-media to member Production**, from your computer, pinned to that `main` commit. Use the
   deploy script (`docs/FUNCTIONS-DEPLOYMENT.md`):
   ```bash
   node scripts/functions/deploy.mjs deploy --target member-production --function post-media --commit <full main sha> --db-check-run <the step 1 check run id> --operator <your label> --confirm "DEPLOY post-media TO brfdqkondnnzsguailcc"
   ```
   After the deploy, run **Verify Edge Functions** with the target, `post-media`, mode `deployed`, the commit and the
   version the script printed. Then record the deployment in `config/function-deployments.json` and
   `docs/function-evidence-log.md` by reviewed PR. The current approved post-media stays the rollback target.
3. **Require Member Privacy Notice 1.6-interim on member Production.** The 1.6 text is already published in the app
   (PR 476). The founder runs `ops.set_policy_requirements` for privacy 1.6-interim, as written in
   `docs/MEMBER-PRODUCTION.md` ("Pending founder step: Member Privacy Notice 1.6-interim"), and the run is recorded
   by its follow-up PR.
4. **Switch on**, only once step 3's run is confirmed: in Control Center on Production, turn on
   "Photos in comments" (`comment_photos`). Photos must already be on for the member.

Then make a ledger PR: `appliedThrough` set to `20270131980000` (with the 20270131970000 apply recorded too, if it was
applied in the same run), and the `app_add_comment_photo` entry removed from `config/rpc-ahead-of-production.json`.
Done: the v8.3 ledger PR records `appliedThrough` 20270131980000 (both migrations, one run), removes
`app_add_comment_photo`, and records post-media v13 and privacy 1.6-interim.

## Rollback

* **Turn the switch off.** No new comment photos can be added, and the existing ones stay visible.
* **Remove an Edge route.** Roll post-media back to the previous approved commit
  (`scripts/functions/deploy.mjs rollback`). The app then shows "This photo couldn't load" for comment photos.
* **Remove the database part.** Run `scripts/db/staging-rollback-v83-comment-photos.sql` with the phrase
  `REMOVE V83 COMMENT PHOTOS`, after the switch is off. It refuses while the switch is on or a later migration exists.
  It runs before the 20270131970000 rollback (`scripts/db/staging-rollback-v83-video-only-reactions.sql`), if that one
  is ever needed: rollbacks go newest first.
  It soft-deletes photo-only comments, keeps the words of the others, queues every comment photo's files for deletion,
  and restores the earlier `app_features`, `app_conversation` and `app_report` exactly.

## Preview (local, sample data only)

The signature harness, premium scenario, has `&cp=1` for photos in comments (`e2e/harness/signature/v83commentPhotos.ts`):

```bash
node_modules/.bin/vite build --config e2e/harness/signature.vite.config.ts
node_modules/.bin/vite preview --config e2e/harness/signature.vite.config.ts --host 127.0.0.1 --port 4181
```

* Thread: `http://127.0.0.1:4181/app/post/00000000-0000-4000-b000-000000000002?sp=premium&v3=1&px=1&cp=1`. It shows
  Lena's landscape photo with words and a description, Noor's photo-only portrait reply and Marcus's photo-only
  portrait comment.
* Composer: tap the photo button beside "Reply to Priya…" and choose any picture. The tray shows "Photo added", the
  audience note and "Describe this photo". Comment shows the staged progress with Cancel, then the new photo comment.
* Viewer: tap any photo. Swipe down or press Esc to close it.
* Daily limit error: add `&cpfail=limit`.
* Dark skin: set the app's theme to Dark (it is kept in the browser as `splitpost.theme` = `dark`).

To run the browser check, with the harness running, use
`HARNESS_URL=http://127.0.0.1:4181 node e2e/v83-comment-photos.cjs`. It checks the thread in light and dark (each
photo's shape and width, axe), the tray, sending, the viewer (Esc and swipe down), and the daily limit with "Send words
only". A hosted Staging journey is not included: it needs the migration and the deployed post-media on Staging, and
`comment_photos` on.
