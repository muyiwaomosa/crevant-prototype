# Gate 3: staging execution plan for the opening media

Approved in principle by the founder on Dec 8, 2026, with Claude running the upload. Scope: stage and apply the 134 accepted opening images on the **staging** project only (`kpudeppgokpjhvaqrprn`), then verify them end to end. No Production change, no publishing, no registration change. Gate 4 (member Production) stays reserved to the founder.

## Inventory going to staging

134 images: 22 profile pictures, 22 covers and 90 post photos, in five batches (`media-test-1` 18, `media-opening-2` 29, `media-opening-3` 25, `media-opening-4` 30, `media-opening-5` 32). Prepared locally from the accepted originals: 134 upload files, about 26 MB, one `apply.sql` per batch. Every original has formal provenance (`provenance/*.json`, linked to its generation request). travel-s05 and family-s06 are text-only posts by founder decision: their images are kept privately for audit and appear in no upload, manifest or `apply.sql`.

## Steps

| # | Step | Who | Check |
|---|---|---|---|
| 1 | PR `claude/sample-media-staging` into `staging`: migration 20270125000000, the post-media `/sample` route, upload script and workflows, the format plan with the two text-only posts, `03-set-formats.sql`, and the workflow test correction (`db-tls.test.mjs` expects sixteen workflows) | Claude | CI green, Claude merges per the release path |
| 2 | Staging database apply (`deploy-db-staging`) | Founder (GitHub) | Staging DB suite passes |
| 3 | Deploy post-media to staging and run `verify-functions`; record the approval in `config/function-deployments.json` by PR | Founder (Supabase), Claude (ledger PR) | The deployed build matches the merged commit |
| 3a | **Seed staging (prerequisite added Dec 8, below):** `04a-create-accounts.sql`, `05-provision-sample-creators.sql`, then `06-content-1.sql` to `06-content-5.sql`, from `docs/sp-act-001/owner-session/` on `main`, unchanged | Founder (SQL Editor) | 22 sample creators active; `queued_total` 2,112; `ops.sample_publishing.paused` still true |
| 4 | Formats: `docs/sp-act-001/media/03-set-formats.sql` in the staging SQL Editor | Founder (SQL Editor) | `changed` 1,476 on the first run; travel-s05 and family-s06 are text |
| 5 | The upload credential (below) | Founder | Claude confirms the proxy holds it, without seeing it |
| 6 | Validation batch: stage `media-test-1` (18 files) | Claude | Every stored sha256 equals the reviewed manifest; the run stops at the first difference |
| 7 | Apply `media-test-1`: its `apply.sql` in the staging SQL Editor | Founder | One row: 3 pictures, 3 covers and 12 photos attached to their queued posts |
| 8 | Technical and visual checks of the validation batch (below) | Claude | All pass, recorded in the register |
| 9 | Remaining batches 3, 4, 5 and 2 under the consolidated authorization, each staged then applied | Claude stages, founder applies | Same checks per batch |
| 10 | Remove the credential (below) and confirm the route refuses | Founder, then Claude | One request answered 401 |
| 10a | Staging synchronization: main's approved releases that never reached staging (frontend #265 onboarding and profile, #259 policy registry, the member Production release records and tests) plus the Gate 2 and 3 records, by PR #271 from `claude/opening-posts`. No migration, function or database test changes, so no database apply or function deploy | Claude (PR, merge when CI is green) | CI green; staging app deployment Ready |
| 11 | Gate 3 acceptance (`GATE-3-ACCEPTANCE-CHECKLIST.md`) | Founder | Opens Gate 4 for a separate decision |

`apply.sql` stays a founder step: it is owner-only by design (`ops.sample_media_apply`), and nothing staged is visible until it runs. The five files can be run back to back once each batch is staged, so the founder's part is three short SQL Editor sittings at most.


## Prerequisite added Dec 8: seeding staging (step 3a)

At step 4 the staging queue was empty (`ops.sample_post_queue` 0 rows): the sample creators and their 2,112 posts had only ever been prepared for the member Production owner session (`OWNER-SESSION.md` steps 4a, 5 and 6), never loaded on staging. Staging acceptance never loaded the queue. The plan assumed a seeded staging; it was not. Without the creators and the queue, the formats, the upload (`svc_sample_photo_begin` needs the queued row and an active creator) and `apply.sql` (it names each creator by username) all have nothing to act on.

The fix reuses the approved owner session files unchanged; no new script, migration or content:

* `04a-create-accounts.sql` creates the 23 Splitpost-managed accounts (official account and 22 creators), confirmed, with no password and sign-in disabled; no email is sent. Same `<mailbox>` and `<domain>` as the Production plan, so the identities match.
* `05-provision-sample-creators.sql` provisions the 22 creators from `content/PERSONAS.md`: the same names and usernames `apply.sql` names (all 22 checked).
* `06-content-1.sql` to `06-content-5.sql` load the 2,112 reviewed posts with their approved schedule (start date 2026-12-12; the 132 opening posts, batch `seed-1`, on December 9 to 11). Their content keys equal the format plan's 2,112 keys exactly. Each file refuses once its first post is due: file 1 must run **before 2026-12-09 11:50 UTC (06:50 Toronto)**. If that passes, Claude regenerates the files with the existing generator (`scripts/db/owner-session-sql.mjs`) for a later start date; no new development.

Not run on staging: `04b` (the official account's welcome post), `07a` to `07e` (the publishing jobs, resuming the queue, bringing the opening posts forward) and anything after. The queue is created paused (`ops.sample_publishing.paused` true) and stays paused: nothing publishes, and the scheduled times simply pass. A staged image on a queued row is protected from the 24-hour cleanup (`svc_media_drain_claim`). If staging publishing is ever resumed, overdue posts would be due at once, so it would first need `07e-reschedule-opening-posts.sql`; that is outside Gate 3.

## The upload credential

1. **What it is.** The staging project's `SAMPLE_MEDIA_KEY`: an Edge Function secret of the post-media function on staging only, presented in the `x-sample-media-key` header. It is not a database password, the service role key or a Supabase access token.
2. **What it allows.** Only the `/sample` route of post-media on staging: stage one image for a sample creator's picture or cover, or for a queued sample photo post. The database refuses anything else (`svc_sample_photo_begin` refuses a text post, a cancelled row or an unknown key). It cannot read data, publish, apply a batch or touch a genuine member's content. A staged image is invisible until the founder runs `apply.sql`.
3. **Temporary and restricted.** Supabase has no expiring function secret, so it is made temporary by procedure: the founder sets a brand-new random value (at least 32 characters, used nowhere else) on staging for this upload only, and unsets it afterwards. With it unset, the route refuses every request.
4. **Why Production is out of reach.**
   * The value exists only in the staging project's function secrets; member Production's function has its own secret (or none), so the staging value is refused there.
   * The network secret is bound to the one host `kpudeppgokpjhvaqrprn.supabase.co`: the proxy adds it only to requests to that host.
   * The upload script takes the project reference only from `config/supabase-projects.json` (`--target staging`), and Claude runs only `--target staging`.
   * The post-media function serves only the projects listed in its policy and refuses anywhere else.
5. **How it is kept out of logs, artifacts and the repository.** The founder enters the value twice, directly: in the Supabase dashboard (staging, Edge Functions, Secrets) and in the session's secure network secret form (personal environment "crevant development", header `x-sample-media-key`, no prefix). Claude never sees it. The script sends a placeholder that the proxy replaces, prints no headers, and records no key. The function logs only the kind of upload. Nothing is written to the repository, GitHub, the artifact or this conversation.
6. **Removal.** After the last batch is applied: the founder unsets `SAMPLE_MEDIA_KEY` on staging (dashboard, or `supabase secrets unset SAMPLE_MEDIA_KEY --project-ref kpudeppgokpjhvaqrprn`), which revokes it at once, and deletes the network secret (the environment menu, Edit, Network secrets). Claude then sends one request and records the 401.

The committed `staging-sample-media-upload.yml` workflow is not used: it reads prepared images from the public repository, which the standing rule forbids.

## Validation batch checks (media-test-1, before the other four)

* Technical: 18 of 18 staged with matching sha256; `apply.sql` counts 3, 3 and 12; `ops.sample_media_status()` shows those three creators with picture and cover, and their opening photo posts carry their image (food and fitness 4 of 5, with food-s05 and fitness-s05 coming in `media-opening-2`; faith 4 of 4); stored sizes 512 x 512, 1500 x 600, full photos at most 1600 px and feed copies at most 800 px.
* Visual, in the staging app: the three profiles show picture and cover with the subject in the centre band. With publishing paused no sample post is published on staging, so photos are checked from the stored files (sizes, sha256, the feed copy) and their attachment to the queued row (`media_approved_at`, alt text equal to the manifest), not in the feed.
* Any failure stops the run before the next batch.

## End to end verification on staging (all batches)

* All 22 creators show picture and cover.
* All 90 opening photo posts (queued, none published on staging) carry their approved photo for when publishing resumes (it stays paused).
* travel-s05 and family-s06 are text posts: format text, no media, nothing waiting for an image. (`images_missing` in `ops.sample_media_status()` also counts the 1,386 photo posts after the opening, which have no image in this inventory; the opening check is by content key.)
* `ops.sample_publishing.paused` is still true and `ops.sample_actions` holds no `queue_resumed`.
* The 132 opening posts are all still present, with their original text, creator and schedule.
* Sample photo storage grows by about 26 MB, well inside the 1.75 GB available.
* Sample badges and disclosures unchanged; no genuine member's content or counts change; nothing visible on member Production.

## Outside Gate 3: photo posts after the opening

The approved format plan has 1,476 photo posts; the Gate 2 inventory covers the 90 opening ones. The other 1,386 (December 12, 2026 to January 26, 2027, first `fitness-d01-1`) have no image, and by design a photo post without its image waits rather than publishing as text. On staging this changes nothing (publishing paused). Before publishing resumes anywhere past the opening posts, the founder needs a decision: images for them, or a format change. Recorded for Gate 4; no action in Gate 3.

## Stop rules

Any sha256 difference, any refusal from the target, any unexpected count from `apply.sql` or a failed visual check: stop, report, nothing more is sent. No step touches Production.
