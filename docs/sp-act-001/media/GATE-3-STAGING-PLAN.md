# Gate 3: staging execution plan for the opening media

Prepared Dec 8, 2026 for founder approval. Scope: stage and apply the 136 opening images on the **staging** project only, then verify them end to end. No Production change, no publishing, no registration change. Gate 4 (member Production) stays reserved to the founder.

## Preconditions

1. **Gate 2 closed.** 134 of 136 accepted. Two still need the founder:
   * **travel-s05**: no crop works (branded patches on two backpacks across the frame). The authorized final regeneration (simpler prompt, already in `opening/opening-2.json`) was refused by Google with HTTP 402: the prepaid credit is used up. It runs once credit is added.
   * **family-s06**: the keys sit too far into the frame. Every crop that removes them is smaller than the 1024 x 680 minimum, so a crop would mean enlarging. A decision is needed: one final regeneration without car keys (recommended, same credit top-up), or another option.
   * Cost of both: about US$0.10 on the ledger (US$8.27 now, US$8.37 after, under the US$8.75 cap). A top-up of US$1 is plenty.
2. Provenance recorded for batches 2 and 3 once those two images are accepted (`image-brief.mjs --status ... --record`). Batches 1, 4 and 5 are recorded.
3. Founder approval of this plan, including the transfer option below.

## Steps

| # | Step | Who | Check |
|---|---|---|---|
| 1 | PR `claude/sample-media-staging` into `staging`: migration 20270125000000, the post-media `/sample` route, upload script and workflows. One fix first: `scripts/db-tls.test.mjs` expects fifteen workflows that use a database secret and needs `staging-sample-media-upload.yml` added (it fails on this branch today, independent of the media work). | Claude | CI green, Claude merges per the release path |
| 2 | Staging database apply of the migration (`deploy-db-staging`) | Founder | Staging DB suite passes |
| 3 | Prepare each batch from the accepted originals (`sample-media-prepare.mts`): 136 upload files, about 27.4 MB, one `apply.sql` per batch | Claude | Done locally for all five batches; redone after Gate 2 closes |
| 4 | Stage `media-test-1` first (18 files) as a canary, then batches 3, 4, 5 and 2 | See transfer below | The server re-encodes with the member upload code; every stored sha256 must equal the reviewed manifest, and the run stops at the first difference |
| 5 | Apply each batch: its `apply.sql` in the staging SQL Editor (`ops.sample_media_apply`, all or nothing, safe to re-run) | Founder | One row of counts per batch: pictures, covers, queued photos, published photos |
| 6 | End to end verification on staging (below) | Claude, then founder | Evidence recorded in the register |
| 7 | Gate 3 acceptance | Founder | Opens Gate 4 for a separate decision |

## Transfer of the prepared files (founder decision)

The committed workflow `staging-sample-media-upload.yml` reads prepared batches from `docs/sp-act-001/media/batches/` in the repository. The repository is public and image files must not be committed, so the workflow cannot be used as it stands. Options, all using the same `sample-media-upload.mjs` and the same sha256 checks:

* **A (recommended): Claude runs the upload from the session.** The staging key (`STAGING_SAMPLE_MEDIA_KEY`) is saved once as a network secret for the staging functions host (header `x-sample-media-key`), so the session never sees it. The script takes the project only from `config/supabase-projects.json`. What it loses compared with the workflow is the owner-only start and the protected branch check, which the founder's approval of each run replaces.
* **B: the founder runs the upload locally.** Claude exports the prepared folders to the private artifact; the founder runs the script with the key on their own computer.
* **C: commit the prepared files.** Not allowed under the standing rule.

## End to end verification on staging

* Every sample creator shows its picture and cover; covers keep the subject in the centre band.
* The 8 published openers with a photo show it in place; the 84 queued opening posts carry their photo for when publishing resumes (it stays paused).
* Alt text is stored with every photo and matches the manifest.
* Feed copies are at most 800 px; full photos at most 1600 px.
* Sample photo storage grows by about 27 MB, well inside the 1.75 GB available.
* Sample badges and disclosures are unchanged; no genuine member's content or counts change.
* Nothing is visible on member Production.

## Stop rules

Any sha256 difference, any refusal from the staging target check, or any unexpected count from `apply.sql`: stop, report, nothing more is sent. No step touches Production.
