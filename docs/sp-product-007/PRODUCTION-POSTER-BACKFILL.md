# SP-PRODUCT-007: founder-authorised poster backfill on member Production (for review)

Status: **prepared, not authorised to run.** The founder chose a one-off, founder-authorised run (Dec 23) and authorised
preparation only. Nothing here has been deployed or run on member Production. Every step below needs the founder's
separate approval.

## Why

Visual first shows videos as tiles. Existing member Production videos have no poster, so they'd show the placeholder.
Owners' own devices add posters when they open their profile (P1/P2), but quiet members and sample creators may never do
that. This run gives every existing video a real frame, the way Staging run 51444598565 did (8 of 8 posters, every view
and award count unchanged).

## What's built

| Piece | What it does |
|---|---|
| `supabase/functions/post-media` | The poster-backfill route still refuses member Production (404) by default. It opens there only while the founder's temporary function secret `PRODUCTION_POSTER_BACKFILL_KEY` is set. Then each request must also carry the phrase `BACKFILL POSTERS ON brfdqkondnnzsguailcc` (naming the function's own project) and that key in its own header (`x-production-poster-key`). The list and store steps are the Staging ones, unchanged. |
| `.github/workflows/members-poster-backfill.yml` | Modes: `count` (read only), `run`, `closed-check`. Owner only, `main` only, members-production environment, typed project reference, database identity marker. |
| `scripts/media/members-poster-backfill.mjs` | The runner: the Staging loop (one frame per video with ffmpeg), pointed at member Production with the key and phrase; `--closed-check` proves the route is closed. |
| `scripts/db/members-poster-counts.sql` | Read only: video counts, and a fingerprint (rows and an md5 of every row) of every view, session, qualification, award, points, loyalty and money table. |

## Safeguards

GitHub required reviewers are **off** for members-production (founder decision), so no step waits for an approval. Starting
any run authorises all of it. The workflow and the function enforce every stop themselves:

1. **The route is closed by default.** Without `PRODUCTION_POSTER_BACKFILL_KEY` on the function, every call is refused
   (404), whatever it carries. A unit test checks this against the real project references.
2. **A dedicated, temporary credential.**
   - The key is read by the poster route only. No other route accepts it (tested).
   - It must be at least 32 characters, and must differ from the sample media key and the drain key. Otherwise the route
     stays closed, so it can't double as another credential.
   - The GitHub copy lives only in the members-production environment. The workflow refuses to run if it's visible at
     repository or organisation level.
3. **A Staging-style call can never reach Production.**
   - On member Production the sample media key header isn't read at all.
   - A request also needs the exact phrase naming brfdqkondnnzsguailcc. A Staging phrase, or a wrong case, is refused (tested).
4. **Count first, then an exact match.**
   - `run` requires `expected_without` to equal the number of videos without a poster that the database reports at the
     start of that very run. If anything changed since you read the count, it stops before any poster.
   - It also needs the phrase, a limit of 1 to 25, and the reviewed commit.
5. **Existing posters and originals are never touched.**
   - Only videos the database lists as having no poster are offered (`svc_videos_without_poster`).
   - `svc_video_poster_stored` records a poster only while there's none.
   - The original video is only read (one signed 10 minute link, about a second of video), never written.
6. **Views, sessions, points, awards and money are verified unchanged.** Before and after, the workflow fingerprints every
   row of:
   - `social.post_views`
   - every table in `sim`
   - every application table whose name says ledger, award, points, loyalty, qualification, video session, reward,
     redemption, payout, payment, wallet or earning

   Any added, removed or changed row fails the run, as does a lost poster or a lost video. The route itself calls no view,
   session, award or ledger function (static test). Tested locally on PostgreSQL 16: a poster change leaves the
   fingerprint unchanged, while a single points update changes it.
7. **The key and the database URL never share a step**, and nothing prints a link, path, member or key.
8. **Revocation and proof.** You revoke both copies straight after the run, success or failure. `closed-check` then fails
   unless the GitHub secret is gone and the route refuses all three calls without the key (no key, a random key, a
   Staging-style call).

**Production has live members:** if a member watches a video during the run, a view or session row can change and the run
fails. That's conservative by design. Pick a quiet time, and if it fails, the summary shows which table moved.

## Order of the whole release (each step needs your separate approval)

The workflow must be on `main` to be started, and the route needs the poster migrations on member Production. So:

1. **Production release candidate (#418) merges to main.** It carries this workflow, the post-media code and the hold-list
   changes.
2. **Production database release** (`release-db-members-production.yml`). Starting it authorises the whole run (no
   reviewer pause). It applies the migration list in `PRODUCTION-VISUAL-FIRST.md`, including 20270130600000 and
   20270130700000, with `visual_first` created off. Review that list before you start it.
3. **Database check at the new main commit:** `deploy-db-members-production.yml`, mode `check` (read only),
   expected_commit = main's commit. It's needed for the function deploy.
4. **Deploy post-media to member Production** (your computer, from a clean checkout of `origin/main` at that commit):

   ```bash
   git fetch origin main && git checkout --detach origin/main
   ```

   ```bash
   node scripts/functions/deploy.mjs deploy --target member-production --function post-media --commit "$(git rev-parse origin/main)" --operator founder --confirm "DEPLOY post-media TO brfdqkondnnzsguailcc" --db-check-run <step 3 run id>
   ```

   Then run `verify-functions.yml` (target member-production, function post-media).
5. **Baseline closed-check:** run **Video poster backfill on member Production** with mode `closed-check` (expected_commit =
   main's commit, project reference brfdqkondnnzsguailcc). It should pass: the route is closed before any key exists.
6. **Count:** the same workflow, mode `count`. Note "without" (N).
7. **Set the temporary key** (paste the value only into the prompts, never chat):

   ```bash
   openssl rand -hex 32
   ```

   ```bash
   supabase secrets set PRODUCTION_POSTER_BACKFILL_KEY=<value> --project-ref brfdqkondnnzsguailcc
   ```

   ```bash
   gh secret set MEMBERS_POSTER_BACKFILL_KEY --env members-production --repo muyiwaomosa/crevant-prototype
   ```

8. **Run:** mode `run`, limit = N (or 25 if N is more; repeat `count` and `run` for the rest), expected_without = N,
   confirm_phrase `BACKFILL POSTERS ON brfdqkondnnzsguailcc`.
9. **Revoke immediately, whether the run passed or failed:**

   ```bash
   supabase secrets unset PRODUCTION_POSTER_BACKFILL_KEY --project-ref brfdqkondnnzsguailcc
   ```

   ```bash
   gh secret delete MEMBERS_POSTER_BACKFILL_KEY --env members-production --repo muyiwaomosa/crevant-prototype
   ```

10. **Closed-check again:** mode `closed-check`. It must pass. That's the proof the route is inaccessible.
11. **Only then turn on `visual_first`** in Control Center on Production, so Discover opens with real thumbnails.

If the run fails at step 8, do step 9 at once, then step 10, then send the run's summary for review. Posters already
added stay; nothing else needs undoing, because nothing else can have been written by the route.

## Read-only count you can run now (Production SQL editor)

```sql
begin transaction read only;
select count(*) as live_post_videos,
       count(*) filter (where u.feed_bytes is not null) as with_poster,
       count(*) filter (where u.feed_bytes is null) as without_poster
from social.media_uploads u
where u.kind = 'video' and u.status = 'published' and u.purpose = 'post'
  and exists (select 1 from social.post_media m join social.posts s on s.id = m.post_id
              where m.upload_id = u.id and m.kind = 'video' and s.author_id = u.user_id and s.deleted_at is null and s.hidden_at is null);
rollback;
```

## New uploads get posters automatically

New videos already get a poster at upload on member Production as deployed:
- The app makes a frame on the device and sends it to post-media's `video-poster` route. That route is in Production
  post-media v9 (1d3a1f9b), and the call is in the app on main (`uploadVideoPoster`, `src/app/api.ts`).
- This release adds the retry and the frame-presented wait (`videoPrep.test.ts`: "a poster that fails once is tried
  again", "a refused poster upload is sent once more").
- Hosted proof on Staging: the VIDEO row of ux13 (a video published at run time, with a poster on the profile tile).
- On Production, check it with one real upload after step 11. The tile should show a frame, not the placeholder.

## Time

About 35 to 45 minutes of founder-run steps (3 to 10), after the database release and before `visual_first`. No extra CI
cycle if this rides in the release train.

## Rollback

- To turn the route off, unset the function secret (step 9). That's immediate.
- To remove the code path, redeploy the previous post-media (v9) with `deploy.mjs rollback`.
- Posters added are ordinary posters. There's nothing else to undo.
