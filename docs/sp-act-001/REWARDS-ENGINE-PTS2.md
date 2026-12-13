# PTS-2: rewards engine corrections (video attention, session-scoped anomalies, referral automation)

Separate work package from PTS-1 (PR 289, the points UX correction) and IR-1 (PR 288). Development authorized by the
founder on December 11, 2026. **No Production setting changes and no Production deployment until the founder has
reviewed the Production diagnostics and explicitly approved them.** Migration `20270126800000` is held for member
Production (`supabase/members-held-migrations.txt`).

## Founder principles (December 11, 2026)

| Principle | How PTS-2 meets it |
|---|---|
| Legitimate engagement earns points immediately | Video watched at 1.25x to 2x, or after a slow session start, is ordinary viewing and qualifies at once. Nothing new is held. |
| Routine rewards are automated | Unchanged earning path; referral automation is ready to switch on once the Rewards Rules wording is published (below). |
| Suspicious activity is reviewed by exception | Only repeated anomalies (3 sessions in 7 days) flag the member for review, or one anomaly corroborated by independent evidence of another family (once loyalty-eb2-b is approved and in force). |
| A single playback anomaly never penalizes unrelated engagement | One anomalous session earns nothing for that session only. No member flag, so no hold on other Clique awards and no loss of the Discover repost lift. |

## The two confirmed false positives

Both reproduced in a real browser (Chromium, the member app's own tracker, a real 12-second video, the real database
functions in a local throwaway database) on `main` before the change, and both fixed after it:
`scripts/e2e/video-attention-evidence.sh` (and `EXPECT=before` on a checkout without PTS-2).

1. **Playback speed.** The server refused more of the video's timeline than real time (2 s tolerance). At 1.5x the
   member reports 1.5 s of video per real second, so the session was closed as artificial and the member flagged.
2. **Session start.** The app counted from Play, before `app_video_session_start` answered, but the server measures real
   time from the session's start. A start slower than about 2 s did the same.

## What changes

* **Attention time, independent of speed.** Each reported part carries its speed, `[start_ms, end_ms, rate]`. Attention
  is the part divided by its speed: the real time it took. The server checks attention, not timeline, against real time
  since the session started (2 s tolerance, unchanged). Coverage (which parts of the video were seen) still decides
  qualification, so a video watched at 1.5x qualifies exactly as at 1x.
* **Eligible speed.** Up to 2x (the top of the standard browser controls). Faster playback is not counted and is never a
  finding. A part with no speed (an app from before this release still open in a tab) is taken at 2x.
* **Session start.** The app counts only once the server has opened the session, from where the video is at that moment.
* **Session-scoped anomalies.** A session over real time is closed as artificial (earns nothing, as before) with its
  anomaly recorded on the session (`sim.video_sessions.anomaly`). The member-level `artificial_playback` flag (a strong
  kind) is written only on the third such session within 7 days.
* **Corroboration.** `sim.loyalty_integrity` lists the member's anomalous sessions as `playback_anomaly` evidence. Under
  loyalty-eb2-a (in force) it is "not evidence". loyalty-eb2-b (created, **not approved, not in force**) makes it a
  corroborating kind of its own family, so it holds only with independent evidence of another family.
* **Compatibility.** Member Production keeps the old function until the migration is released. The app sends speeds
  and, if the database refuses them (`invalid_request`, before recording anything), sends `[start, end]` for the rest of
  the visit: the behaviour there stays exactly as today until the release.

## Preserved

Server-side validation (timeline bounds, report and interval limits, 6-hour session limit, hourly session limit, the
member's own session only), duplicate prevention (once per member and video, `already_rewarded`), the 50% (5 s to 30 s)
loyalty threshold and the legacy 90% rule, every eligibility rule, the append-only ledger and flags, and every existing
session, flag, hold and award (nothing backfilled, released or reversed). Existing holds end on their own when the
review period ends without a confirmed finding (`sim.loyalty_expire_holds`; the hourly job's status is in the PTS-1
diagnostic).

## Known limit

On a slow start, the seconds that play before the session opens are not counted. For the Clique threshold (half the
video, at most 30 s) this rarely matters; on a very short video it can mean the member needs to watch a little more.
It never produces a finding.

## Tests

* `supabase/tests-local/840_pts2_video_attention.sql` (local database suite): speed, escalation, the 7-day window,
  validation, integrity under eb2-a and eb2-b.
* `supabase/tests/102_pts2_video_attention.sql` (read-only, Staging and member Production checks).
* `supabase/tests-local/400_connection_progression.sql`: one artificial session no longer flags the member.
* `src/app/videoCompletion.test.ts`, `src/app/app.test.tsx` (slow start, speeds), `src/app/api.test.ts` (fallback).
* `scripts/db/rollback-pts2-video-attention-test.sh` (Staging rollback).
* `scripts/e2e/video-attention-evidence.sh` (browser evidence, local only; not part of CI).

## Founder decisions needed (none is taken by this work)

1. Approve the eligible speed (2x) and the escalation (3 anomalous sessions in 7 days).
2. Approve loyalty-eb2-b (corroboration), then put it in force: `select ops.set_loyalty_config('loyalty-eb2-b', 'founder', '<reason>');`
3. Approve the Rewards Rules amendment (`policy-drafts/REFERRAL-AUTO-CONFIRMATION.md`) and the referral activation
   (`REFERRAL-ACTIVATION.md`).
4. Approve the member Production deployment of `20270126800000`, after Staging acceptance.
