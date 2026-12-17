# SP-PRODUCT-004 Phase 3: Add Your Take (B3 written review)

Status: **approved.** The founder approved D1 to D4 (Dec 13) for implementation on Staging. 3.1 and 3.2 need only
switches; 3.3 is built behind `take_sequencing` (20270128300000), described under "As built" below.

## What a take is today (Package C)

A take is an ordinary post written by the member, plus one row in `social.reactions` that points at the original
and credits its creator (`app_create_reaction`). The original is embedded by reference: nothing of it is copied.
These rules stay as they are:

- one take per member per post;
- never a take on your own post or on another take;
- the creator decides who may take (everyone, followers, nobody);
- the 50/50 attribution row is persistent and can't be edited or deleted by members;
- a take earns nothing in the live economy.

Phase 3 keeps all of these. No change touches points, ledgers, awards or the reaction attribution.

## 3.1 Stronger reaction screen (switch `take_v2`, no schema)

- The original sits at the top. If it's a video, it plays there, credited ("Original by Priya"), instead of a
  64px thumbnail.
- "Your take" is clearly its own section below, with a distinct **Publish take** button.
- Same composer, same limits, same validation, same `app_create_reaction` call.
- With the switch off, the screen is exactly as today.

## 3.2 Camera and microphone capture (switch `take_capture`, no schema)

- **Record photo** and **Record video** buttons on the take screen. They use the browser's camera and
  microphone (`getUserMedia` and `MediaRecorder`).
- While recording, the original plays in a small picture-in-picture window, so the member can react to it live.
  This is preview only.
- The finished recording becomes an ordinary photo or video file. It goes through the existing upload pipeline
  with the existing type, size and length checks. No check is relaxed, and no new storage bucket is added.
- If the member refuses permission, or the device has no camera, the screen says so plainly and offers the usual
  file picker. Nothing else breaks.
- Real camera behaviour can't be proven in CI's headless browser. Tests cover the logic with a fake media
  stream. Real device checks on Staging remain **insufficient evidence** until someone runs them on a phone.

**Decision D1 (recommended: separate):** the published take is the member's recording plus the original *by
reference*. The original's video is not burned into the recording. Burning it in would copy the creator's media
into someone else's post, which breaks the "nothing of it is copied" rule and the attribution model. The
alternative (composited picture in picture) would need creator consent and a new attribution rule.

## 3.3 Sequencing and interactive commentary (switch `take_sequencing`, needs this review)

The member arranges short commentary pieces around the original:

- **before**: plays before the original;
- **after**: plays after it;
- **alongside**: plays at the same time, starting at a point in the original;
- **pause**: the original pauses at a point, the comment plays, then the original resumes. Repeatable.

A piece is either a recorded clip or a short line of text.

### Proposed table

```
social.take_segments (
  take_id    uuid  references social.reactions (post_id) on delete cascade,
  position   smallint check (position between 1 and 10),
  placement  text check (placement in ('before', 'after', 'alongside', 'pause')),
  at_ms      integer null,   -- point in the original; required for alongside and pause, null otherwise
  upload_id  uuid null,      -- a recorded clip, from social.media_uploads, owned by the take's author
  body       text null,      -- or a line of text, within the comment length limit
  primary key (take_id, position),
  check (num_nonnulls(upload_id, body) = 1)
)
```

- Written only through one new function, in the same transaction as the take itself, so a take and its pieces
  are stored together or not at all. The same request id rules apply, so a retry is stored once.
- Members can't change pieces after publishing (the same as the attribution row). Deleting the take removes them.
- Each clip uses the existing video checks. The total recorded length across all pieces is capped at the existing
  video length limit, so storage grows no faster than one video take.
- Reading: one function returns the pieces with the take, only for takes the reader can already see.
- If the original is deleted or hidden, the pieces still play and the original's place shows "The original is
  no longer available".
- Ten pieces at most. Pause points must sit inside the original's length and be at least one second apart.

### Decisions (approved)

Approved as recommended: **D1** separate recordings with the original referenced; **D2** ten pieces, all clips
together within the video length limit; **D3** the creator's existing take setting; **D4** text and recorded pieces.
The published take must feel like one seamless video, all five modes are kept (before, after, before and after,
picture in picture, pause and comment), and a member is never made to play the original before recording an intro.

### As built (20270128300000)

- `social.take_segments` as proposed, plus each clip's length (copied from the server's own check of the file).
- `app_create_sequenced_reaction(original, caption, request id, pieces)`: checks every piece first (shape, at most
  ten, text 1 to 280 characters, moments inside a video original, pauses a second apart, each clip the member's
  own stored video upload, used once, clips together at most 300 seconds), then publishes through
  `app_create_reaction`, so every take rule and the attribution row are unchanged, and stores the pieces in the same
  transaction. A take with clips counts as one of the member's 5 video posts a day; clips also count towards the 15
  video uploads a day, the 1 GB quota and the storage cap, as every video does. Text-only sequenced takes work with
  video posts off.
- `app_take_segments` (pieces of live, visible takes; nothing while off) and `app_take_segment_videos` (clip paths,
  only while video playback is on), signed by the post-media function's `video-segment-links`, exactly as post videos.
- Files: deleting a take queues its clips; a hidden take keeps them as evidence until pilot close queues them with the
  other hidden media.
- App: a Quick take / Sequenced take choice on the take screen; the editor (modes, moment picker on the original,
  record, choose a file or write each piece, retake, edit, move, delete, whole-take preview, publish with progress);
  the player (one sequence: intro, original, pauses with the comment over the frozen original, picture in picture,
  closing; pause and skip); the feed shows "Play take" and signs clips only when pressed. The original and the clips
  play in plain video elements, so nothing counts a view or a completion inside a take.
- Tests: local behaviour test 960, Staging check 117, rollback test (16 checks), API, edge, player and app tests.
- Not proven in CI: real playback and recording on phones. Insufficient evidence until checked on devices.

### Decisions for the founder (as asked, kept for the record)

- **D1** Separate recording plus original by reference (recommended), or composited picture in picture.
- **D2** Ten pieces and the existing video length as the total cap. Change either if you'd like.
- **D3** Should the creator's existing "who may take" setting also cover sequenced takes (recommended), or should
  there be a separate setting for interactive ones?
- **D4** Text pieces allowed alongside recorded clips (recommended), or recorded clips only?

### Prepared ahead of approval

The rules above and the playback order live in `src/app/takeSequence.ts`, with tests. Nothing uses it yet and it
touches no data. The D2 and D4 answers only change its constants.

### Rollback

Switch off: takes show as ordinary takes and the pieces are ignored. Full removal drops the table and the two
functions. Nothing else depends on them.

## Intermittent Add Your Take availability (Phase 1 investigation)

The server decides whether a member may add a take (`social.reaction_refusal`), and its answer is fixed for a given
post, member and creator setting: the switch is on, the post is live and visible, it isn't the member's own, it isn't
itself a take, the creator's setting allows this member, and the member hasn't already added one. So "sometimes
there, sometimes not" for the same post comes from the app, not the rules.

**Confirmed defect (fixed on `claude/sp004-takes`).** Cards ask the server about takes in batches. If one of those
reads failed (a dropped connection, a timeout), the cards in it never asked again until the screen was reopened, so
Add your take stayed hidden for no reason. A failed read is now tried again after 1.5, 4 and 10 seconds. A test
reproduces the old behaviour (it fails without the fix) and passes with it.

**Possible causes still open (not confirmed):**

- Answers are kept for a minute. Right after following a creator who allows takes from followers only, or after
  deleting your own take, the button can take up to a minute to appear.
- Rules that look random from outside: a take on a take is never allowed, and a creator can limit takes to
  followers or turn them off.

**Insufficient data.** There is no report of which posts, screens or devices showed the problem on Staging. If it
still happens after this fix reaches Staging, the post id, the screen and the time are enough to check each rule above.
