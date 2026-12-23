# SP-PRODUCT-007F Porcelain Create: release readiness

This document is a status record, not an approval. Porcelain Create is meant for the intended Production release. Its
switches, `composer_v2` and `live_camera`, are turned on alongside `design_v2` only after the checks below pass and the
founder gives separate Production approval. Nothing in this change sets a switch, and it adds no migration.

## The flow

Quick Picks (founder amendment SP-PRODUCT-007 section 4, Dec 23, Option B) supersedes the earlier "Create, Capture,
Publish" flow, in which a tap on Create asked for the camera at once. The flow is now four deliberate actions from
Home to a published photo: **Create, Photo, Capture, Publish**.

1. **Create.** The member taps Create in the phone bar, the tablet rail or the desk rail. A compact sheet titled
   "Create a post" opens over the page they are on, on a dimmed backdrop: a bottom sheet on phones and a centred
   dialog on wider screens. It has three equal tiles, **Library** (seafoam), **Photo** (apricot) and **Video**
   (lavender), with outline icons on a warm ivory sheet, and a Close button. Escape, Close and a tap on the backdrop
   dismiss it. Focus is trapped inside while it is open and returns to the Create tab afterwards. Nothing else
   happens on this tap: no camera, no permission prompt, no picker. A tile is hidden when its kind is switched off
   (on Staging, photos are off, so the sheet shows Library and Video).
2. **Photo or Video.** The camera permission is requested inside this tap: the rear camera, with no microphone for a
   photo. The full-screen camera opens in that mode, with Photo and Video (no Text), Library and Close inside it. The
   header and navigation are hidden while the camera is open. **Library** instead opens the device picker inside the
   tap, for one photo or video. The chosen file opens straight on its preview, with Change in place of Retake.
3. **Capture.** Take photo goes straight to the preview, with no separate review step. In Video, the timer counts
   against the existing 5:00 limit, and recording stops by itself when it reaches the limit. The preview offers
   Retake (or Change), an optional caption, mentions, topics and Publish. Publish stays above the keyboard.
4. **Publish.** The photo goes through the existing upload, moderation and publish path. The header and navigation
   come back.

How the other paths work:

- **No Text while visual_first is on.** Neither the sheet, Create's choices, the camera nor the camera fallbacks offer a
  text post. Founder decision B1 (Dec 23): with visual_first off (member Production today), the sheet and Create's
  choices add a fourth tile, Text, after Video, and text alone publishes as before (see VISUAL-FIRST.md). The camera
  and its fallbacks never offer Text.
- **No camera, or permission refused.** This covers a desktop without a camera, an unsupported or insecure browser,
  and a member who refuses the permission. After a Photo or Video tap, Create falls back to its choices and explains
  why. It shows the device steps when the permission was refused, Try again where trying again can help, and Choose
  from library. The file picker never opens on its own.
  When the camera couldn't be reached and the browser's answer is uncertain (founder decision, Dec 23), the message
  reads "We couldn't access your camera. Check your camera permissions or choose another way to post." with the
  device steps below it, and Try again and Choose from library. The permission logic is unchanged. A device with no
  camera keeps its own message and leads with Choose from library as the main button (no Try again). Camera access is
  asked for once per tap, never repeatedly, and any caption already typed is kept.
- **Opening /app/new directly** (a link or a reload) shows the same Library, Photo and Video tiles inline. No camera
  is requested without a tap.
- **Closing the camera** returns to Create's choices.
- **Rollback.** With `composer_v2`, `live_camera` or `design_v2` off, Create is exactly what it was before this
  change, and the Create tab is a plain link with no sheet.
- **Unchanged:** reactions, takes, the classic composer, permission handling, the recording limits, moderation and
  upload validation.

### Superseded behaviour (Quick Picks, Dec 23)

These earlier expectations were retired on purpose and the tests that asserted them now assert the new behaviour:

| Before | Now | Tests changed |
|---|---|---|
| A tap on Create asked for the camera and opened it full screen. | A tap on Create opens the Create a post sheet and asks for nothing. The camera is asked for on the Photo or Video tile. | `src/app/app.test.tsx` (Quick Picks tests), sp004b step 7, hosted J7 |
| Create, Capture, Publish: exactly three taps from Home to a published photo. | Create, Photo, Capture, Publish: exactly four taps. | `src/app/app.test.tsx`, sp004b step 7 (390 px) |
| Create's choices: Photo, Video, Text and a separate Choose from library button. | Three tiles: Library, Photo, Video. | `src/app/app.test.tsx`, hosted J7 |
| Text was one tap from the camera (a Text mode). | The camera has Photo and Video only. | `src/app/liveCamera.test.tsx`, sp004b step 7 |
| Camera fallbacks offered Write a text post. | Fallbacks offer Try again (where it helps) and Choose from library only. | `src/app/liveCamera.test.tsx`, `src/app/app.test.tsx`, sp004b step 7, hosted J7 |

Every other assertion (the permission asked once inside the tap, rear camera, no microphone for a photo, the 5:00
limit, the preview, Publish in reach, no picker opening by itself, axe, rollback) is kept.

## Pre-activation checks

These are the founder's checks. For each one, the table lists what the automated suites cover and what a person still
needs to check on a real device.

| Check | Automated coverage | Needs a person on a device |
|---|---|---|
| Real iPhone and Android camera behaviour | The fake camera runs only in CI: Chromium in the local journey (`e2e/sp004b-reaction-journey.e2e.cjs` step 7), which also checks the Create sheet asks for nothing. Unit tests (`src/app/liveCamera.test.tsx`) cover the rear camera with no microphone for a photo, switching between cameras, and the iPhone, Android and desktop enable steps. | **Yes, all of it.** On iPhone Safari (and the installed app) and Android Chrome: the Create sheet opens with no prompt, the permission prompt appears on the Photo or Video tap, the rear camera opens, the shutter and flip work, the front camera is mirrored, and nothing freezes after Retake. |
| Photo and video capture without scrolling | Step 7 checks that the sheet's tiles, Close, the shutter, Library, Stop, Retake and Publish are all within the viewport at 320 x 568, 360 x 640 and 390 x 844. | **Yes.** Check on a small iPhone (SE) and a common Android phone, where real browser bars, notches and home indicators take up space. |
| Automatic preview, Retake and Publish | The Quick Picks unit test (`src/app/app.test.tsx`) counts exactly four taps from the Create tab to a published photo (Create, Photo, Capture, Publish). The other 007F app tests cover photo, video, Retake and Close. Step 7 counts exactly four taps from Home to a published photo at 390 px (with an SQL check for the post), and covers video Stop going to the preview and Retake reopening the camera. | **Yes.** Confirm the four taps, that the sheet dismisses with Close and a tap on the backdrop, and that the preview appears immediately on each device. |
| Gallery selection and denied camera permissions | The app tests prove that a refused camera, no camera, or no camera support falls back to Create's choices with Try again (where it helps) and Choose from library, with no text post, and that the picker opens only when tapped. A Quick Picks test proves Library on the sheet opens the picker inside the tap and lands on the preview. Step 7 covers a refused camera and no camera, with an axe check and a `filechooser` check. Hosted J7 (`e2e/hosted/sp-ux-002-v13.hosted.cjs`) checks on Staging that one tap on Create opens the sheet (no Text, nothing asked for), then the fallback after a camera tile, then attaches and publishes a library photo. | **Yes.** On iPhone and Android: the system photo picker returns one photo or video; refusing the permission, then turning it back on in Settings and tapping Try again, works. |
| Keyboard visibility and caption editing | Step 7 focuses the caption and checks that Publish is still on screen. The preview places Publish above the keyboard using `visualViewport`. | **Yes.** Desktop Chromium has no on-screen keyboard. On iPhone and Android, open the keyboard on the caption, type, and check that Publish and Retake stay visible and that the caption scrolls into view. |
| Successful publishing, playback and media persistence | Step 7 publishes a photo (four taps) and a recorded video through the real upload path, and confirms with SQL that they are stored as published. Hosted J7 publishes a photo on Staging and opens the post. | **Yes.** After a reload and on a second device: the photo shows, the video plays with sound, and both are still there the next day. |
| Existing reaction recording is unaffected | Reactions never use Porcelain Create, and the 007F app test asserts this. The sp004b journey, steps 1 to 6 (a recorded and joined reaction), runs before step 7. The reaction recorder tests are unchanged. | **Yes.** Record and publish one reaction on iPhone and on Android. |
| Rollback to the classic composer works correctly | The rollback app test covers `composer_v2`, `live_camera` and `design_v2` each turned off: no camera is requested, there is no full-screen camera and no Porcelain choices, and today's composer appears. Step 7 turns `live_camera` off, then `composer_v2` off, on the local database and gets the same result, then puts the switches back. | **Yes, on Staging.** The founder turns the switches off, then a member taps Create and sees today's composer. Nothing is lost, because no migration is involved. |

## Independence

- Create depends only on the merged Porcelain foundation (#387). It has no dependency on the Home, Discover, Profile or
  Activity pull requests.
- If camera issues appear on a real device, the rest of Porcelain can still ship with `live_camera` (or
  `composer_v2`) left off. Create then behaves as it does today.
