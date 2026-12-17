# SP-PRODUCT-004B: the redesigned reaction experience

Status: **built on Staging-bound code only, draft PR, not merged.** It must not be merged into `staging` until the
004A Production release is done. Every part sits behind switches that are **off on Production** (`take_v2`,
`take_capture`, `live_camera`, `take_sequencing`); with any of them off the app behaves exactly as 004A.

Source: the founder's Android test (the recording screen failed usability: too many modes, panels and small buttons,
controls below the fold), the visual concepts of December 15 (layout A recommended) and the founder's decisions of
December 16 (below).

No migration. Recorded and uploaded reactions are stored as ordinary sequenced takes through the existing
`app_create_sequenced_reaction` (social.take_segments: up to 10 pieces, clips 5 minutes in all, every clip through the
ordinary video pipeline, limits and checks); written ones through `app_create_reaction`. Attribution, the one
reaction per member per post rule, the creator's reaction setting and "a reaction earns nothing" are unchanged.

## What was built, by concept screen

| Concept | Built as | Where |
| --- | --- | --- |
| 1. React to this | Unchanged look (004A). With `take_v2` on it is a button named "React to this, <name>'s video" that opens the reaction screen straight away (founder decision, Dec 16: the chooser sheet is removed): Record where it is open (the camera permission is asked in that same tap), otherwise Upload, otherwise Write. Since Dec 17 the repost menu no longer offers React to this (Repost is one tap) | `reactionChooser.tsx` (`ReactToThis`, `useOpenReaction`), `components.tsx`, `content.tsx` |
| 2. Record, Upload, Write | Three compact options in one rounded row (no cards, descriptions or borders), the current one marked (`aria-current`), 44 px each, in a group named "Ways to react". Over the camera they sit under the record button until recording starts (the button then needs no word under it) and go while recording, paused or back from the preview, so nothing recorded is lost by switching; on Upload and Write they sit under the heading. Only open ways are offered (no Record without `take_capture` and `live_camera`, no Upload without video posts); with one way, the row is not shown | `reactionChooser.tsx` (`ReactionModes`), `reactionRecorder.tsx`, `reactionFlow.tsx` |
| 3. Record, layout A | Full-screen camera (front first), the original as a draggable picture in picture with its own play and pause, one 88 px button (Start, Pause, Resume; Stop without `take_sequencing`), close; Ready / Recording (red pill with the time, ring to 5:00) / Paused ("Carry on and it joins this same reaction", Resume, Done, Undo last segment). Close after recording asks "Discard this reaction?" | `reactionRecorder.tsx` (`RecordReaction`) |
| 3. Camera access is off | A light screen: the right heading (camera off, microphone off, camera in use, unavailable), the steps for the member's own phone as a numbered list with the other phone a tab away, Try again, Upload instead, Write instead | `reactionRecorder.tsx` (`CameraHelp`), reusing `enableSteps` and the camera checks of `liveCamera.tsx` |
| 4. Preview | Full screen, no scrolling (down to 360 x 640): the same player as Home, taking the room the controls leave: the original the main picture, playing, pausing and jumping exactly as recorded, and the clips in the small window in the corner chosen while recording, on one timeline (joins don't show); a slider announcing "12 seconds of 27 seconds"; Caption; Share reaction (the only filled button); Retake ("Start over? Your recording will be removed"); Discard (confirmed); Back to the paused camera, recording kept | `reactionFlow.tsx` (`RecordPreview`), `reactionPlayer.tsx` (`ReactionPlayer`) |
| 5a. Just shared | Back where the member started, toast "Reaction shared" with "View your reaction" | `pages.tsx` (`reactionShared`) |
| 5b. In Home | Founder decision, Dec 16 (see below): both videos show before Play. The player named "<reactor>'s reaction to <creator>'s video" has the original as the main picture (credited "Original · <name>"), showing its own frame where the reaction begins, and the reaction in a small window in a corner; one Play; in sync; a tap on the small window swaps them, a drag or its Move menu puts it in another corner, Full screen opens it; "Watch <name>'s original"; "The original is no longer available" when it is gone | `reactionPlayer.tsx` (`RecordedReaction`), `reactions.tsx` |
| 6a. Upload | The picker opens straight away (a "Choose a video" button where the browser needs another tap), then the preview, one "Where should <name>'s video start?" slider (1 second steps, time also as text; default both start together), Caption, Share reaction, Choose a different video; too long says so in plain words | `reactionFlow.tsx` (`UploadReaction`) |
| 6b. Write | The original playable and credited at the top, "Your reaction" (280, counter announced only near the limit), optional "Show at 0:40" (turning it on scrolls the slider into view, clear of Share reaction), Share reaction kept in reach: above the app's floating bar on phones (as Create's toolbar), just above the on-screen keyboard while typing | `reactionFlow.tsx` (`WriteReaction`) |
| 6c. Written, in Home | A written reaction shown at a moment of a video plays in the synced player: the original full frame from the start (its poster; Play over it), seafoam-ringed and credited, with the member's words over it at their moment (4 seconds, on the original's own clock, marked on the timeline); "Watch <name>'s original" | `reactionPlayer.tsx` (`WrittenReaction`), `reactions.tsx` |

## The published reaction (founder decision, December 16, 2026)

The founder could not approve the first published layout: the member's clip filled the frame, the original was a
small corner window, and in Home nothing showed until Play (a line of text and a Play button). That was the code,
not the demo. Now (`reactionPlayer.tsx`, `ReactionPlayer`, `RecordedReaction`, `WrittenReaction`):

- **Original primary.** The original fills the frame (object-contain, never stretched or cropped) and is credited
  "Original · <name>", with "Watch <name>'s original" below. The reaction is a small window: 35% of the frame's
  height, 3:4, at most 40% of its width, so the original keeps over 85% of a 3:4 frame and the window stays clear of
  the centre Play button down to 360 px.
- **Both before Play.** The links are signed when the reaction is shown, as an ordinary video post's are. The
  original shows its own frame at the moment the reaction begins (a `#t=` media fragment with `preload="metadata"`,
  muted and unplayed; its poster when the reaction starts at 0:00); the reaction's first clip shows its poster.
  Nothing plays, nothing beyond posters and headers is read, and no viewing session is opened or reported.
- **In step.** The reactionTimeline logic is unchanged: pauses, resumes, seeking and Watch again replay exactly what
  happened. Both stay on screen throughout; while the original is held it shows its paused frame.
- **The viewer's controls.** One control row under the picture (play and pause, one timeline, Full screen). A tap on
  the small window swaps the two; a drag puts it in the nearest corner, and its Move button (shown on focus or
  hover, reachable by screen readers) opens "Move to top left" and the other corners as a menu; moves are announced.
  Full screen is a dialog; Escape closes it.
- **Safe area.** The credit sits on the side away from the small window and is never wider than the room it leaves;
  the controls are outside the frame; the window is sized clear of the centre Play button from 360 px. Unit tests
  (`reactionFlow.test.tsx`) and the browser journey (`e2e/sp004b-reaction-journey.e2e.cjs`, measured boxes at 360,
  390, 430 and 1280 px, light and dark) check it.
- **Unchanged:** attribution and the 50/50 reaction rule (`sim.shadow_configs.reaction_original_share = 0.5`,
  20270127000000, checked by `supabase/tests/104_pkgb_shadow_engine.sql`; persistent attribution in
  `social.reactions`, `supabase/tests/105_pkgc_reactions.sql`); written reactions keep the original as the picture.

## How a recording is stored and played (reactionTimeline.ts)

Every segment (from Record or Resume to the next pause) is at least one piece, so the last segment can be undone.
The original's own play and pause work at any moment, recording or not, and never touch the recording: while
recording, a change ends the piece and starts the next at once (the camera and the "Recording" state carry on), so
each piece holds one state of the original:

- `alongside` at X: the original played from X during this piece;
- `pause` at X: it was paused at X (it had jumped there, or recording began with it paused);
- `after`: it stayed paused where the previous piece left it (this keeps the server's rule that pause points are a
  second apart; for a photo or text original every piece is `after`).

Playback walks the pieces in order: the original as the main picture, seeked, played or paused to match, and the
member's clip in the small window (or the other way round once the viewer swaps them). A piece that can't be played (link expired) shows a line for its length and the reaction carries on.
Recorded reactions are told from earlier-editor sequences by shape (only clips, no intro, opening at a moment of the
original); see question 6.

Limits come from the existing table: 10 pieces and 5 minutes of clips. At 10 pieces the screen says "This reaction
holds as much as it can. Tap Done to preview it." (Resume, or the original's play/pause while recording, is then
refused with that line); at 5 minutes recording pauses by itself. Each piece is one video upload (the existing 15 a
day), so a reaction with many pauses of the original uses several.

## Progressive controls (the reveal rules)

Always visible, whatever the state: **Close**, the **record button** and the **original's own play/pause**. Nothing
sits below the fold: the screen is a fixed full-height layer with safe-area padding, the bottom row holds at most three
controls, every target is at least 44 px (record 88 px, Done 52 px). Paused, **Undo last segment** sits on its own
line beside the segment bar (never wrapped, well above Resume), so the bottom row is Resume and Done. The original in
a bottom corner sits just above the bottom controls, whatever their measured height, so it never covers them.

Checked (Dec 16) at 360 x 640, 390 x 844 and 430 x 932, light and dark, and at 390 x 844 and 430 x 932 with an
iPhone's safe-area insets emulated (47/34 and 59/34 px), in the demo built from this branch with the app's floating bar
in place: in Ready, Recording, Paused (with Undo, the original in each bottom corner), the Undo confirmation, the
preview (before and while playing; also without `take_sequencing`), Write with "Show at" and the written reaction
playing in Home, every control is inside the screen, nothing covers it, no two controls overlap and Undo is on one line
at least 16 px from the record button; the record and preview screens never scroll (162 checks). The on-screen
keyboard can't be shown there: the preview and Write follow `visualViewport` (unit-tested); real keyboards are in
DEVICE-CHECKLIST.md section 8.

| State | Shown by default | Revealed on a tap on the camera (fades after 4 seconds) |
| --- | --- | --- |
| Ready | Close, Record, original play/pause, status "Reacting to <name>" | Flip, Move, "Drag <name>'s video to any corner", the headphones tip (once ever) |
| Recording | Close, Pause (Stop without `take_sequencing`), original play/pause, red pill with the time | Move, "Tap Pause to pause. You can carry on afterwards." (Flip is never offered while recording) |
| Paused | Close, Resume, original play/pause, Done, Undo last segment, Flip, Move, the segment bar and "Carry on and it joins this same reaction" (all stay; nothing fades) | — |

A hidden control is still reachable by keyboard: focusing it shows it and keeps it shown while focused. Dragging the
original works in every state; "Move to top left/top right/bottom left/bottom right" is in its Move menu for people
who can't drag.

## Accessibility

- Named controls: "Start recording", "Pause recording", "Resume recording", "Done, preview your reaction", "Play/Pause
  <name>'s video", "Move <name>'s video", "Switch to the rear camera", "Close".
- A polite live region says "Recording", then each whole minute ("Recording, 1 minute"), never every second; "Paused at
  27 seconds"; "Last segment removed, 0:27 recorded"; the original being paused or played; a corner move.
- Red is never the only signal: the status words and the button's shape change too.
- The denied screen moves focus to its heading; its steps are a real numbered list; device tabs are real tabs.
- The preview scrubber is a slider with the time as text ("12 seconds of 27 seconds"); captions have visible labels.
- Colours are the semantic tokens only (surface-*, text-*, accent, accent-2, sp-secondary, danger, scrim, on-media),
  so light and dark both work; no raw hex in components.

## Switches (no new switch)

| What | Needs |
| --- | --- |
| React to this straight into the reaction screen, the new screens, the new player in Home | `take_v2` (with `reactions`) |
| Record a reaction | `take_v2`, `take_capture`, `live_camera`, video posts open |
| Upload a reaction | `take_v2`, video posts open |
| Pause and join segments; the original in sync; upload alignment; "Show at" | `take_sequencing` (with `video_posts`, `video_playback`) |

Fall-backs: `take_v2` off: React to this is today's link and `?how=` is ignored. `take_capture` or `live_camera` off:
no Record choice and `?how=record` shows the 004A screen. `take_sequencing` off: Record is one recording (start/stop)
and Upload one video, both published as ordinary video reactions; Write is plain text; recorded reactions in Home use
the earlier view. Tests prove each.

## The six questions (decided by the founder, December 16)

Each is one constant in `src/app/reactionQuestions.ts`; changing the answer is a one-line change there.

| # | Question | Decision (default in code) | Alternative behind the same constant | Constant |
| --- | --- | --- | --- | --- |
| 1 | Recording paused while the original keeps playing | The published reaction replays what really happened: the original jumps at the join | `'pauses_too'`: pausing recording also pauses the original; Resume plays it again | `ORIGINAL_ON_RECORDING_PAUSE = 'keeps_playing'` |
| 2 | Undo on the paused screen | **Included** (Dec 16): "Undo last segment", confirmed, removes only the most recent segment, disabled when nothing is recorded, announced ("Last segment removed, 0:27 recorded"); the original goes back to where that segment began | `false`: no Undo; Retake in the preview only | `UNDO_LAST_SEGMENT = true` |
| 3 | The original's sound while recording | Left to the member, with a one-time headphones tip | `'lowered'`: the original plays at `LOWERED_VOLUME` (0.2) while recording, no tip | `ORIGINAL_SOUND_WHILE_RECORDING = 'member'` |
| 4 | Upload alignment | One "Where should <name>'s video start?" control, default both start together | `false`: always start together, no control | `UPLOAD_ALIGNMENT = true` |
| 5 | "Show at" for written reactions | On (optional) | `false`: plain text only | `WRITE_SHOW_AT = true` |
| 6 | Reactions made with the earlier editor | Keep playing in the earlier player as one continuous video, no conversion | `false`: every all-clip sequence plays in the new layout (no data is converted either way) | `EARLIER_REACTIONS_UNCHANGED = true` |

The founder also decided (Dec 16) that the original's play/pause is independent of the record button at all times and
that the published reaction replays the original's pauses in sync (tested in `reactionRecorder.test.tsx` and
`reactionFlow.test.tsx`), and that recording stays immersive with secondary controls revealed progressively (above).

## Written reactions at a moment (Show at)

Stored as before, no migration: `app_create_sequenced_reaction` with one text piece, `alongside` at the chosen moment,
the words as the post's body too. In Home (with `take_v2` and `take_sequencing`) a take whose only piece is that
(`isWrittenAtMoment` in `reactionTimeline.ts`) plays in the synced player instead of the earlier sequence view: the
original full frame, the words over it from their moment for 4 seconds (`TEXT_SHOW_MS`, as before), read from the
original's own clock, so pausing, scrubbing or buffering can't put them out of step; the moment is marked on the
timeline and the words are announced once. A take from the earlier editor with exactly that one piece means the same and
shows the same; every other text or mixed sequence keeps the earlier player, and with `take_v2` off all do.

## Not built, and why

- **"View your reaction" on the post after reacting.** The card only knows that the member may no longer react
  (`take_allowed`), not which post is their reaction; that needs the server to return it (a function change, so a
  migration). The toast's "View your reaction" works.
- **Upload: the original starting later into the member's video.** The concept's control places the original's start
  inside the uploaded video. The existing pieces can only say where in the original playback starts (`alongside` at a
  moment), so the control built is "Where should <name>'s video start?" (which moment of the original lines up with the
  start of the member's video). A delay inside the member's video needs a stored offset (a migration): reported, not
  written.
- **Caption optional on recorded and uploaded reactions that play in sync.** `app_create_sequenced_reaction` publishes
  the take through `app_create_reaction` without media, which needs words; those screens therefore ask for a caption
  ("A few words are needed..."). Ordinary video reactions (without `take_sequencing`) keep it optional.
- **"Sharing your reaction..." while the member keeps browsing.** Publishing happens on the screen with progress; the
  background publishing used by Create is not wired to sequenced takes.
- **Autoplay of recorded reactions in Home.** They start on Play; muted autoplay belongs with `video_autoplay` and its
  delivery estimate. Since Dec 16 the links are signed when the reaction is shown (as an ordinary video post's are),
  so both pictures show before Play; nothing beyond posters and the original's header is read until Play.
- **A reliable marker for recorded reactions.** Without a column, the shape rule of question 6 decides; an earlier
  picture-in-picture-only take can show in the new layout (same sync, the reaction large).
- **Layout B (split screen)**: not built, as recommended.

## Needs real-device testing (insufficient evidence until then)

See DEVICE-CHECKLIST.md section 8. In particular: the small gap between pieces when the original is played or paused
while recording (a new MediaRecorder starts at once); sync when the original buffers while recording (a stall is not
yet recorded as a pause); iPhone Safari pausing other media when recording starts; the picker opening without a second
tap; dragging the corner; the keyboard never covering Share reaction; MP4 versus WebM recordings through the pipeline.
