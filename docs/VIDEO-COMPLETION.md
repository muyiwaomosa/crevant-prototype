# Qualified video completion (SP-GAM-003)

Migration 20261230000000 (staging only; held for member Production). A
member earns a video completion (3 CP, or 15 CP in a Clique of at least 24
hours, at most 5 a day) once per original video, only after the server has
seen enough real playback.

**Client-reported playback is not proof that anyone watched or paid
attention.** The server can check that the reports are consistent with real
time and real coverage. It can't see a person. Never describe a completion as
proof of human attention, in the UI or anywhere else.

## What existed before

* Video posts store their duration, read by the server from the stored file
  (`social.media_uploads.duration_ms`, 20261213000000).
* The demo player (`src/components/PostCard.tsx`, `src/lib/watch.ts`) tracked
  coverage on the client only and awarded nothing on the server.
* The member app's video player (`src/app/video.tsx`, `media.tsx`) reported
  nothing.
* Ads have their own measurement (`ads.impressions`), which never earns CP.

## The mechanism

### `app_video_session_start(p_post uuid) -> jsonb`

The member starts a session for another member's live video post. The call
returns:

* `{ session: uuid, eligible: true, duration_ms, required_ms, min_seconds }`;
  or
* `{ session: null, eligible: false, reason }`, where `reason` is
  `own_post`, `too_short` (under 10 seconds) or `already_rewarded`.

At most 120 sessions an hour; past that the call fails with `rate_limited`.

### `app_video_session_report(p_session uuid, p_intervals jsonb, p_final boolean default false) -> jsonb`

`p_intervals` is `[[start_ms, end_ms], ...]` on the video's own timeline: the
parts played **while the page was visible** since the last report. Limits: at
most 200 intervals per report and 500 reports per session, and a session
lasts 6 hours.

The server:

1. Checks each interval: `0 <= start < end <= duration + 500 ms`.
2. Adds up the reported play time and **refuses more played time than the
   real time elapsed since the session started** (with 2 seconds of
   tolerance). That catches faster-than-real, scripted or replayed reports.
   The session is then finished as `artificial`, and an `artificial_playback`
   integrity flag is recorded for the founder's review (never a penalty).
3. Merges the intervals. Each part of the timeline counts once, so replaying
   the start never adds up to a completion.
4. When coverage reaches **90% of the server-known duration**, it awards
   once, under source key `video:<member>:<post>`, through `sim.award`. All
   the limits and the Clique rule apply.

The response is `{ status, coverage_pct, points?, clique? }`, where `status`
is one of:

* `recorded`: keep reporting.
* `recognized` or `pending_review`: awarded.
* `limit_reached`: qualified, but a daily limit was reached, so nothing is
  awarded, now or later.
* `not_qualified`: `p_final` was set without 90% coverage.
* `artificial`
* `expired`

### What each case gives

| Case | Result |
|---|---|
| Opening a video, or only pressing play | Nothing (coverage only) |
| Seeking to the end | Nothing (only the played tail is covered) |
| Repeated playback | Counts each part once |
| Background or hidden-tab playback | Not reported by the client (below); the server's real-time check bounds what any client can claim |
| Your own video | No session |
| Ads | Not posts, so no session |
| No audio requirement | Muted playback counts |

## Client work (the member app)

`src/app/videoCompletion.ts` is a minimal, tested tracker. Feed it the
player's time updates with `playing`, `visible` (`document.visibilityState`)
and `seeking`. It records only small forward steps (at most 1.5 seconds)
while the video plays visibly, and `take()` returns the intervals to report.

The player wiring is in `src/app/videoSession.ts` (`useVideoCompletion`,
used by `src/app/video.tsx`):

* `app_video_session_start` is called on the first play of someone else's
  video;
* the tracker's intervals go to `app_video_session_report` every 8 seconds
  and on pause, when the page is hidden, and finally (`p_final`) when the
  video ends or leaves the screen;
* the member sees only the server's result (recognized, waiting for review
  or limit reached), never a client-side guess;
* before the functions exist (member Production while the migration is
  held), nothing is tracked or sent.

## Parameters (`sim.connection_rules`, versioned)

| Parameter | Default | Reasoning |
|---|---|---|
| `video_required_share` | 0.90 | The founder's rule |
| `video_min_seconds` | 10, pending founder approval | A completion should cost real time, and 90% of a shorter clip is trivial to farm. 10 seconds also covers the shortest videos in the pilot |
