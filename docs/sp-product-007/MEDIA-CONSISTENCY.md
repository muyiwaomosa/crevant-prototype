# SP-PRODUCT-007: photo and video media consistency (Dec 23 amendment, item 5)

Founder request: photo and video posts use identical container widths, margins and corner radii; media proportions are
preserved without distortion; portrait, landscape and square are verified.

## Cause

- `PostVideo` (src/app/video.tsx) sized its frame from the video's own shape: `width: min(100%, 75vh × ratio)`,
  `max-height: 75vh`, shape bounds 0.5 to 2.4. A portrait video was narrower than the card on desktop and short
  screens (at 1280 px: 380 px against the photo's 552 px), and taller than any photo (9:16 against the photo cap of 4:5).
- `PostPhoto` (src/app/media.tsx) always fills the card's width, shape held to 4:5 to 1.91:1, height capped at
  `min(80vh, 680px)` (SP-UX-003 UX-04).
- The reaction card wrapped `PostVideo` in an extra `mt-3`, so a video sat 12 px lower than a photo there.

## Change

- One frame for both, in `src/app/mediaFrame.ts`: full card width, `rounded-media`, the same top margin, shape held to
  4:5 to 1.91:1, height capped at `min(80vh, 680px)`.
- Inside the frame: photos and videos follow the same rule, `object-fit: cover`, centred. The media fills the frame edge
  to edge, with no coloured bands and no stretching; a shape outside the frame's bounds is cropped from the centre in the
  feed only (for a 9:16 clip in a 4:5 frame, some of the top and bottom). The whole original is always one step away: a
  photo opens whole on tap, and a video's full screen shows it uncropped (`object-fit: contain` under `:fullscreen`).
  (Correction of Dec 23, after the first version, #410, showed portrait videos whole with navy side bands.)
- The visible "Video, m:ss" line under the player is gone (the player shows the duration); the same words stay for
  screen readers (`sr-only`, `data-testid="post-video-duration"`).
- Bleed players (the take screen's original, the floating reaction player, the reaction-permanence preview) keep their
  own sizing; they are not feed cards.
- The reaction card's extra margin is removed.

## Superseded behaviour

| Before | Now |
| --- | --- |
| BL-003: a portrait video's frame took the video's own shape (down to 1:2), up to 75vh tall | The frame is the photo frame (4:5 at its tallest); the video shows whole inside it, its own shape kept (`data-ratio`), the frame's shape in `data-frame` |
| A video frame could be narrower than the card | Every feed media frame fills the card's media column |
| #410 (Dec 23): a feed video sat whole inside the frame (`contain`), with navy bands beside portrait clips | A feed video fills the frame (`cover`, centred), like a photo; full screen shows the whole original (`contain`) |
| "Video, m:ss" shown under every feed video | Spoken only (screen readers); the player shows the duration |
| Floating reaction player, take screen original, permanence preview | Unchanged: they keep their own frame and `contain` (the PiP is untouched) |

## Verification

- Unit: `src/app/app.test.tsx`, "SP-PRODUCT-007 media consistency" (portrait, square, landscape, photo and video: same
  frame shape, width rule, radius and height cap; the feed video is fitted with cover and contain under full screen; the
  duration line is screen-reader only); BL-003 still holds (`data-ratio` 0.563).
- Hosted: `e2e/hosted/sp-ux-002-v13.hosted.cjs` journey MW measures every photo and video frame on Home and a profile at
  320, 360, 390 and 430 px (phone) and desktop, light and dark: each fills its column, photo and video share the left
  edge, width and corner radius, and no page scrolls sideways. It measures the visible media itself: the `<video>` or
  `<img>` box equals the frame box, both are fitted with `cover`, and no "Video, m:ss" line is shown. It then photographs
  each video frame and reads the pixels of its left and right edge columns: a column that is one flat band of the
  frame's background colour fails. Full screen is entered for real and must report `contain`. A portrait video is
  saved at 390 px (phone) or desktop, light and dark (`MW portrait-video-light` and `-dark`).

### Hosted MW: settled players and a run-time portrait video (Dec 23)

Hosted run 51444817263 reported "a video is fitted with null, not cover" at 320 and 360 px. A feed video frame renders
its `<video>` only once the post's playback link arrives; until then it shows the loading pulse. MW measured the first
screens before the links had arrived, so it read a frame with no player. MW now waits (up to 15 s) for every video frame
near the screen to have its player or to say the video is unavailable, then measures. A frame still without a player is
a failure with its own reason (still loading, unavailable), never skipped; a video with a player must still be cover.

The same run found no portrait video in the feed. MW now publishes a two second 720x1280 (9:16) test pattern with the
acceptance member at the start of the journey, measures it on its post page at every width and in both themes
(fill, edge columns, screenshots `portrait-video-light` and `portrait-video-dark`), and deletes it at the end. A
published portrait video that is not photographed in both themes, or no edge column sampled, fails the row.

### Floating reaction window (founder request, Dec 24)

The founder's Production screenshot showed the floating "Reaction · <name>" window mostly navy with a thin landscape
strip: the window is 4:5 and the clip was fitted with `contain`. With reaction_identity on, a video in the floating
window is now fitted with `cover` (centred), like feed videos; the main picture keeps `contain`, and full screen shows
both whole (`contain`). A clip without a poster shows its first frame (`#t=0.1`, as the feed's video tiles do) before
Play. Rule: `reactionVideoFit` in src/app/reactionPlayer.tsx; tests: src/app/reactionPip.test.tsx; hosted:
e2e/hosted/sp-product-005.hosted.cjs (reaction-pip). This supersedes "the PiP is untouched" in the table above.
