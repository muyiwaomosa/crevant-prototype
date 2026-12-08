# Gate 2: execution plan for the remaining 118 opening images

Prepared Dec 8, 2026 for founder approval; updated the same day after the founder's simplification (all 136 images from Gemini, cumulative cap US$8.75 adopted). Automated generation with the Gemini API (`gemini-3.1-flash-lite-image`, paid tier, key D5CQ through the network proxy) using the existing generator, manifest and review steps. No new development, infrastructure or services. No image original is committed to this repository (it is public); originals are kept in the private, owner-only artifact "media-test-1 originals" (slug `00a517d2-73ae-486e-9b7a-f92a0756414d`). Nothing is uploaded to the application or published; registration and sample publishing stay paused.

## Preconditions (founder)

1. Gate 2 approval of the `media-test-1` contact sheet: 18 images, all from Gemini (Rosa's ChatGPT originals abandoned; CRV-IMG-001 and 002 generated from the manifest).
2. Confirmation that the prepaid Google credit is sufficient (below). Credit is never bought automatically.
3. Then one bounded authorization covers batches 2 to 5, first passes and regenerations, under the **adopted cumulative ledger cap of US$8.75**, every earlier ledger entry included. No individual approvals during the run.

## Inventory

| Batch | Images | Pictures | Covers | Photos | Use a creator reference |
|---|---|---|---|---|---|
| media-opening-2 | 30 | 4 | 4 | 22 | 5 (fitness-s05 uses Marcus's approved picture from media-test-1) |
| media-opening-3 | 26 | 4 | 4 | 18 | 3 |
| media-opening-4 | 30 | 5 | 5 | 20 | 2 |
| media-opening-5 | 32 | 6 | 6 | 20 | 4 |
| **Total** | **118** | 19 | 19 | 80 | 14 |

Every reference picture is made earlier in the same run (manifest order puts each creator's picture first), so one shared output folder serves all four batches.

## Cost basis (observed, media-test-1)

* Ledger cost per request that returns an image: US$0.0477 on average (US$0.045 to US$0.050): a 1K image (1,120 tokens) at US$30 per million, a prompt allowance, and 300 to 500 extra output tokens counted at the image rate.
* Estimated actual Google charge per request: US$0.035 to US$0.048. The low end applies if the extra tokens are billed well below the image rate; the billing page settles it.
* Regeneration rate: 22 requests for 18 accepted images, 1.22 requests per accepted image (4 of 22 rejected: two no-text failures, two people and faces failures, all passed at the second version).
* Refused requests (quota, billing) are counted in the ledger but not billed by Google.

## Projection

| | Requests | Ledger (US$) | Estimated actual (US$) |
|---|---|---|---|
| Spent to date | 28 (22 images, 6 refusals) | 1.26 | 0.77 to 1.05 |
| First pass, 118 images | 118 | 5.63 | 4.13 to 5.63 |
| Regenerations at the observed rate | about 26 | 1.25 | 0.92 to 1.25 |
| **Remaining, expected** | **about 144** | **6.88** | **5.05 to 6.88** |
| **Cumulative, expected** | **about 172** | **8.14** | **5.82 to 7.93** |
| **Adopted cap (cumulative ledger)** | | **8.75** | |

Headroom above the expected total: US$0.61, about 12 more regenerations. The ledger always overstates the Google charge. If the cap is reached before the inventory is complete, the run stops under the cap rule and the founder is told how many images remain; nothing is sent past the cap.

**Credit needed.** At least US$6.88 available (about CA$9.83 at 0.70) covers the expected remaining cost at its high end; US$7.49 (about CA$10.70) covers everything the cap allows. With less, the run stops cleanly at Google's billing refusal (no retry); images already made are kept and skipped when the run resumes after the founder adds credit.

## Execution (one authorization, no founder step until the final review)

Claude manages generation, quality review, permitted regenerations, file naming (the manifest's names), attribution (manifest `generator`: Gemini 3.1 Flash Lite Image, paid API), private storage and progress tracking (register and ledger after each batch). Approved quality standards and the fictional creator disclosures are unchanged.


1. **Free check:** `NODE_USE_ENV_PROXY=1 node scripts/media/sample-media-generate.mjs --check`.
2. **First passes, batch by batch (2, 3, 4, 5)**, into one shared folder holding Marcus's approved picture:
   `NODE_USE_ENV_PROXY=1 node scripts/media/sample-media-generate.mjs --manifest docs/sp-act-001/media/opening-manifest.json --batch <batch> --budget 8.70 --out <shared folder> [--only <names>]`
   The generator refuses a run unless its worst case (three attempts per image at US$0.045) fits the cap, so a run is limited to `floor((8.70 - ledger) / 0.135)` images; larger batches go as consecutive `--only` sub-runs in manifest order (pictures and covers first). `--budget` sits US$0.05 under the cap because the observed cost per request (up to US$0.050) is slightly above the generator's per-request reserve (US$0.045).
3. **Review of every image** against the approved standard: prompt and post match, consistent face from the reference, no text, labels, logos or branding, natural faces and hands, no children's faces, faces hidden where the brief says so, correct shape and size.
4. **Regeneration:** a rejected image is moved to `rejected/` (kept), its prompt revised only in the batch spec (`docs/sp-act-001/media/opening/opening-N.json`, rebuilt with `node scripts/media/image-brief.mjs`, `--check` passes), and sent once. At most two regenerations per image; an image still failing after its third version is held for the founder rather than sent again.
5. **Preservation after each batch:** originals, rejected versions and checksums added to the private artifact, checksums verified against the stored files.
6. **Register and ledger** updated and pushed after each batch (text only).
7. **Final founder review:** the consolidated opening inventory: one contact sheet per batch, the held images if any, the ledger and the estimated actual charge.

## Stop rules (no retry, report to the founder)

* Any quota or billing refusal (HTTP 429 naming quota or billing, or a billing error): stop at once.
* The cap: a run that could pass it is refused before sending; the run stops before the ledger would pass it.
* Quality: more than 35 percent of a batch's first pass rejected (observed 16 percent) means the prompts or the model need review; stop after that batch.
* Any refusal or error that is not a passing rate limit, server error or lost connection (those retry at most twice, by the generator's own rule).

## After Gate 2

Preparation (`sample-media-prepare.mts`), the staging upload and the owner's `apply.sql` belong to Gate 3 and later. Publishing and registration stay paused until those gates are approved.
