# SP-PRODUCT-007: Extended video support (15 minutes)

The founder asked for original video posts, uploaded from the device or recorded in the app, to go from 5 minutes to
15 minutes (900 seconds). Reaction and sequenced reaction limits stay as they are. This document records the audit,
what changed with app code only, and the server, Edge Function and settings changes that need separate approval.

Audited on staging `79c516a4`. Nothing below has been applied to Staging or Production.

## 1. Findings

### Every place a video's length is limited today

| Layer | Where | Limit |
|---|---|---|
| App, header check | `src/app/videoPrep.ts` `checkVideo` (`MAX_SECONDS = 300`, +0.5 s allowance) | 300 s |
| App, in-app camera | `src/app/liveCamera.tsx:229` stops recording at `MAX_SECONDS`; the timer shows `/ 5:00` | 300 s |
| App, reactions | `src/app/reactionFlow.tsx:572` (single take), `src/app/takeSequence.ts:25` (clips in all) | 300 s |
| App, wording | `api.ts` `video_too_long` ("five minutes"), `media.tsx:1104`, `video.tsx:568`, `takeSequenceEditor.tsx:39` | 5 min |
| Server, status | `app_video_status` returns `max_seconds: 300`, `max_bytes: 115343360` (`20261213000000_video_posts.sql:455`) | 300 s, 110 MB |
| Server, authorise | `app_video_upload_begin` refuses `p_duration_ms > 300000` and `p_bytes > 115343360` (`:489`, `:492`) | 300 s, 110 MB |
| Server, after upload | `svc_video_upload_stored` refuses the same (`:742`, `:745`) | 300 s, 110 MB |
| Server, table | `social.media_uploads.duration_ms between 1 and 300000` (`:69`); `declared_bytes`, `full_bytes` ≤ 115343360 (`:71`, `:78`) | 300 s, 110 MB |
| Storage | bucket `post-videos` `file_size_limit = 115343360` (`:58`) | 110 MB |
| Edge Function | `post-media/video.ts:17-18` `MAX_VIDEO_BYTES = 115_343_360`, `MAX_VIDEO_MS = 300_000`; `handler.ts` `video-begin` refuses over the size | 300 s, 110 MB |
| Sequenced takes | `social.take_segments.at_ms between 0 and 300000` and `duration_ms between 1 and 300000`; clips in all ≤ 300000 (`20270128300000_sp004_take_sequence.sql:63`, `:67`, `:190`) | 300 s |
| Member and project | 1 GB of video per member (`member_cap_bytes`), 5 video posts a day, a pending upload counted at the 110 MB maximum (`ops.video_member_bytes`); a project cap the founder sets (`app_founder_set_video_cap`, 1 to 1000 GB) | 1 GB, 5 a day |

**Confirmed: reactions share the original video's upload path.** A reaction video and every sequenced clip goes
through `app_video_upload_begin` with purpose `post` (`reactionFlow.tsx:81`, `takeSequenceEditor.tsx:187`), and
`app_create_reaction` (`20270127100000_pkgc_reactions.sql:262`) does not check a video's length itself. So raising
the upload limit alone would also let reactions run to 15 minutes. Keeping reactions at 5 minutes needs its own
server check (proposal S2 below).

**Confirmed: a moment in a long original can't be pinned today.** A sequenced take's "alongside" or "pause" piece
records where in the original it belongs (`at_ms`), and the table allows only 0 to 300000. On a 15-minute original,
a moment after 5:00 would be refused. This is not a reaction length limit: it's the original's timeline, so it must
follow the original's limit (proposal S3).

### Size, upload and processing

- **Bitrate.** The browser prepares video to 720p30 H.264 at about 2.5 Mbps with 128 kbps AAC (`videoPrep.ts`). At
  that rate 15 minutes is about 296 MB, so the 110 MB limit has to rise to about 300 MB everywhere it's set.
  Keeping 110 MB would mean about 0.95 Mbps for a 15-minute video, which looks poor at 720p.
- **Upload.** Already resumable (TUS) in 6 MB chunks through a signed upload token, and resumes after a lost connection
  (`api.ts` `tusUpload`, `handler.ts` `VIDEO_CHUNK_BYTES`). A 300 MB file is 50 chunks. The upload must finish within
  2 hours of authorisation (`upload_expired`), which is enough at about 0.35 Mbps or more.
- **Edge Function.** `video-verify` reads only the header, by byte ranges, never the whole file (`video.ts`: box
  headers, then the `moov` box up to 8 MB). A 15-minute 720p30 file's `moov` index is roughly 0.5 to 1 MB, well within
  8 MB. No timeout or memory change is expected. The poster is one frame the browser takes before upload, so the
  Edge Function never decodes video. Length has no effect on poster generation (workstream B owns posters and the
  thumbnail fix; nothing here changes its files).
- **Transcoding.** Only in the browser (WebCodecs, mediabunny, loaded only when a video is chosen). There is no server
  transcoding and none is proposed. A longer video takes about three times longer to convert on the phone. iPhone
  HEVC and MOV are converted where the browser can decode them, as today.
- **Global Storage file size limit.** Supabase applies one project-wide upload size limit on top of each bucket's
  (Free: at most 50 MB; Pro and up: up to 500 GB; source: supabase.com/docs/guides/storage/uploads/file-limits). The
  110 MB bucket works today, so the global setting is already at least 110 MB. It must be at least 300 MB on Staging
  and Production before the bucket is raised. This is a dashboard setting the founder changes.
- **Playback links.** Signed video links last 30 minutes (`handler.ts` `VIDEO_LINK_SECONDS = 1800`), and the app
  renews them after 25 (`video.tsx` `LINK_MS`). Potential risk: a 15-minute video paused for a long time may need its
  link renewed mid-play. To be covered by the playback tests below.

### Storage and bandwidth (rough projection)

Sources: supabase.com/docs/guides/platform/manage-your-usage/storage-size (Pro includes 100 GB, then $0.0213 per GB
per month) and .../egress (Pro and Team include 250 GB, then $0.09 per GB uncached, $0.03 cached). Signed video links
are treated as uncached.

| Scenario | Storage | Egress |
|---|---|---|
| One 15-minute video | about 0.3 GB | about 0.3 GB per full view |
| 100 fifteen-minute videos | about 30 GB (inside the 100 GB included) | 1,000 full views ≈ 296 GB, so about 46 GB over: about $4 |
| 1,000 fifteen-minute videos | about 296 GB: about 196 GB over, so about $4.20 a month | 10,000 full views ≈ 2.96 TB: about $244 |

These are estimates. The project's actual plan, current usage and the founder's project video cap decide the real
figure. Insufficient data on today's usage: nothing here was measured on Staging or Production. The project video cap
(`app_founder_set_video_cap`) remains the hard ceiling whatever the length.

### Points, qualified views and economics

- **No rule depends on who uploaded a long video.** The upload and storage changes don't touch `sim.*`, points,
  attribution or 50/50.
- **Flag: video completion is a share of the duration.** `app_video_session_report` awards `video_completion` when
  watched coverage reaches `video_required_share` (0.90) of the server-known duration
  (`20270126800000_pts2_video_attention.sql:168`; `docs/VIDEO-COMPLETION.md`). The rule doesn't change, but on a
  15-minute video a completion needs about 13.5 minutes of watching, against 4.5 minutes today. Fewer completions
  per minute watched is a side effect of longer videos, not a change to the economics. The loyalty threshold (50%,
  held between 5 and 30 seconds) is capped, so long videos don't change it. Session limits (6 hours, 200 intervals per
  report) are well above 15 minutes. Founder's note recorded: measure watch time and completion rate alongside
  qualified views before the revised economy is final.

## 2. What changed with app code only (this PR)

The server, bucket and Edge Function still refuse anything over 300 seconds and 110 MB. So the app does **not** offer
15 minutes yet: offering it would let a member prepare a long video only for the server to refuse it.

- `videoPrep.ts`: `REACTION_MAX_SECONDS` (300, reactions and sequenced clips in all) is now separate from the original's
  limit. `originalMaxSeconds(server)` reads the server's `max_seconds`, never below 300 or above 900, so the app
  follows the server once the approved changes are applied, without another release. `checkVideo` takes the limit.
- `reactionFlow.tsx` and `takeSequence.ts` use the reaction limit, so raising originals can never raise reactions.
- Tests: 899, 900 and 901 seconds against a 900-second server; 299, 300 and 301 against today's 300; reactions stay at
  300 whatever the original's limit becomes.

Not changed in this PR, and why: the camera's recording cap, the composer, and the wording in `liveCamera.tsx`,
`media.tsx` and `video.tsx` are being reworked by the Quick Picks workstream. They change to read
`originalMaxSeconds(status.maxSeconds)` once both are in, which is a small follow-up. The wording still says 5
minutes, which is true today.

## 3. Proposals needing approval

Apply in this order, Staging first, then member Production only with separate approval.

| # | Kind | Change | Rollback |
|---|---|---|---|
| S0 | Setting (founder, dashboard) | Raise the project's global Storage upload limit to at least 300 MB on Staging (later Production). | Set it back. |
| E1 | Edge Function (founder deploys) | `post-media/video.ts`: `MAX_VIDEO_MS = 900_000`, `MAX_VIDEO_BYTES = 314_572_800` (300 MiB). Header reading unchanged. Deploy **before** S1, since it must accept what the database allows. | Redeploy the previous version. |
| S1 | Migration | Bucket `post-videos` `file_size_limit` to 314572800. `media_uploads` checks: `duration_ms` ≤ 900000, `declared_bytes` and `full_bytes` (video) ≤ 314572800. `app_video_upload_begin`, `svc_video_upload_stored` and `app_video_status` to 900 s and 314572800. `ops.video_member_bytes` counts a pending upload at the new maximum. | One migration restoring the previous function bodies, checks and bucket limit. It must be checked against data: any video longer than 300 s stored in the meantime would violate the old check, so the rollback keeps the wider checks and only restores the functions. |
| S2 | Migration (same file) | Keep reactions at 5 minutes on the server: `app_create_reaction` refuses a video over 300000 ms (`video_too_long`), and sequenced clips keep their 300000 total and per-clip limits. | Part of S1's rollback. |
| S3 | Migration (same file) | `take_segments.at_ms` up to 900000, so a moment after 5:00 in a long original can be chosen. Reaction length is unchanged. | Part of S1's rollback, with the same data caveat. |
| D1 | Decision | The 1 GB per member is about three 15-minute videos, and a pending upload reserves 300 MB. Keep 1 GB, or raise it (for example to 3 GB)? | Change the value back. |
| D2 | Decision | Keep 2.5 Mbps for long videos (about 296 MB each), or lower long videos to about 1.5 Mbps (about 180 MB) to save storage and bandwidth at some quality cost? Recommended: keep 2.5 Mbps for the pilot. | n/a |

No new switch is proposed: the server's `max_seconds` is the switch. Setting it back to 300 turns 15-minute videos off
for new uploads without a deploy, and videos already posted keep playing.

Production compatibility: S1 to S3 change functions and checks already on member Production (`20261213000000`,
`20270127100000`, and `20270128300000` where it is applied). They go through the member Production release record and
the compatibility check like any other migration. The app reads `max_seconds`, so an app deployed before the migration
simply stays at 5 minutes.

## 4. Experience once approved

- The camera's timer and the composer say "up to 15:00"; the camera stops at 15:00 and goes to the preview.
- A video over 15 minutes is refused before anything uploads: "That video is longer than 15 minutes. Please trim it
  and try again." (and 5 minutes for reactions, unchanged).
- Progress for checking, preparing and uploading, already shown, with Cancel; preparing a long video shows how long
  it may take and keeps the screen awake (already the case).
- Interrupted uploads resume (TUS). A failed upload keeps the caption, topics and mentions, and offers Try again.
- Playback: seeking and fullscreen as today; links renewed before they expire, including after a long pause.

## 5. Test plan

| Test | Where |
|---|---|
| 899, 900, 901 s against a 900 s server; 299, 300, 301 against 300; reactions fixed at 300 | Unit (`videoPrep.test.ts`), done |
| `app_video_upload_begin` and `svc_video_upload_stored` accept 899999 and 900000 ms, refuse 900001 ms; size 314572800 accepted, 314572801 refused | SQL tests with S1 |
| `app_create_reaction` refuses a 300001 ms video, accepts 300000; sequenced clips over 300000 in all still refused; `at_ms` 899999 accepted on a 15-minute original | SQL tests with S2, S3 |
| Edge Function header check at 14:59, 15:00, 15:01 (generated MP4 headers, no video files committed) | `post-media/video.test.ts` with E1 |
| Recording stops at 15:00 and previews; library pick of 14:59 and 15:00 publishes; 15:01 refused with the message | Local browser journey (fake camera), then founder on iPhone and Android |
| A 15-minute upload interrupted mid-way resumes and publishes; caption kept after a failure | Founder on a phone (real network) |
| Points, qualified views and attribution unchanged: the existing points and video completion SQL suites pass unchanged | CI |
| Playback, seeking, fullscreen and link renewal after a 30-minute pause | Hosted Staging and founder |
