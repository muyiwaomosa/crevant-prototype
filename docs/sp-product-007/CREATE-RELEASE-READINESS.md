# SP-PRODUCT-007F Porcelain Create: release readiness

This document is a status record, not an approval. Porcelain Create is meant for the intended Production release. Its
switches, `composer_v2` and `live_camera`, are turned on alongside `design_v2` only after the checks below pass and the
founder gives separate Production approval. Nothing in this change sets a switch, and it adds no migration.

## The flow

The founder's goal is **Create, Capture, Publish**: three deliberate actions from opening Splitpost to a published photo.

1. **Create.** The member taps Create in the phone bar, the tablet rail or the desk rail. The camera permission is
   requested inside that tap: the rear camera, and no microphone for a photo. Create then opens on the full-screen
   camera in Photo. Photo, Video and Text are inside the camera, along with Library and Close. The header and
   navigation are hidden while the camera is open.
2. **Capture.** Take photo goes straight to the preview, with no separate review step. In Video, the timer counts
   against the existing 5:00 limit, and recording stops by itself when it reaches the limit. The preview offers
   Retake, an optional caption and Publish. Publish stays above the keyboard.
3. **Publish.** The photo goes through the existing upload and publish path. The header and navigation come back.

How the other paths work:

- **Text** is one tap from the camera.
- **No camera, or permission refused.** This covers a desktop without a camera, an unsupported or insecure browser,
  and a member who refuses the permission. Create falls back to its choices screen and explains why. It shows the
  device steps when the permission was refused, Try again where trying again can help, Choose from library and
  Write a text post. The file picker never opens on its own.
  When the camera couldn't be reached and the browser's answer is uncertain (founder decision, Dec 23), the message
  reads "We couldn't access your camera. Check your camera permissions or choose another way to post." with the
  device steps below it, and Try again, Choose from library and Write a text post. The permission logic is
  unchanged. A device with no camera keeps its own message and leads with Choose from library and Write a text post
  (no Try again). Camera access is asked for once per tap, never repeatedly, and any caption already typed is kept.
- **Opening /app/new directly** (a link or a reload) shows Create's choices. No camera is requested without a tap.
- **Closing the camera** returns to Create's choices.
- **Rollback.** With `composer_v2`, `live_camera` or `design_v2` off, Create is exactly what it was before this
  change, and the Create tab is a plain link.
- **Unchanged:** reactions, takes, the classic composer and the recording limits.

## Pre-activation checks

These are the founder's checks. For each one, the table lists what the automated suites cover and what a person still
needs to check on a real device.

| Check | Automated coverage | Needs a person on a device |
|---|---|---|
| Real iPhone and Android camera behaviour | The fake camera runs only in CI: Chromium in the local journey (`e2e/sp004b-reaction-journey.e2e.cjs` step 7). Unit tests (`src/app/liveCamera.test.tsx`) cover the rear camera with no microphone for a photo, switching between cameras, and the iPhone, Android and desktop enable steps. | **Yes, all of it.** On iPhone Safari (and the installed app) and Android Chrome: the permission prompt appears on the Create tap, the rear camera opens, the shutter and flip work, the front camera is mirrored, and nothing freezes after Retake. |
| Photo and video capture without scrolling | Step 7 checks that Close, the shutter, Library, Text, Stop, Retake and Publish are all within the viewport at 320 x 568, 360 x 640 and 390 x 844. | **Yes.** Check on a small iPhone (SE) and a common Android phone, where real browser bars, notches and home indicators take up space. |
| Automatic preview, Retake and Publish | The unit test "Create, Capture, Publish" (`src/app/app.test.tsx`) counts exactly three taps from the Create tab to a published photo. The other 007F app tests cover photo, video, Retake and Close. Step 7 counts exactly three taps from Home to a published photo at 390 px (with an SQL check for the post), and covers video Stop going to the preview and Retake reopening the camera. | **Yes.** Confirm the three taps, and that the preview appears immediately on each device. |
| Gallery selection and denied camera permissions | The app tests prove that a refused camera, no camera, or no camera support falls back to Create's choices with Try again, Choose from library and Write a text post, and that the picker opens only when tapped. Step 7 covers a refused camera and no camera, with an axe check and a `filechooser` check. Hosted J7 (`e2e/hosted/sp-ux-002-v13.hosted.cjs`) checks the fallback on Staging after one tap on Create, then attaches and publishes a library photo. | **Yes.** On iPhone and Android: the system photo picker returns one photo or video; refusing the permission, then turning it back on in Settings and tapping Try again, works. |
| Keyboard visibility and caption editing | Step 7 focuses the caption and checks that Publish is still on screen. The preview places Publish above the keyboard using `visualViewport`. | **Yes.** Desktop Chromium has no on-screen keyboard. On iPhone and Android, open the keyboard on the caption, type, and check that Publish and Retake stay visible and that the caption scrolls into view. |
| Successful publishing, playback and media persistence | Step 7 publishes a photo (three taps) and a recorded video through the real upload path, and confirms with SQL that they are stored as published. Hosted J7 publishes a photo on Staging and opens the post. | **Yes.** After a reload and on a second device: the photo shows, the video plays with sound, and both are still there the next day. |
| Existing reaction recording is unaffected | Reactions never use Porcelain Create, and the 007F app test asserts this. The sp004b journey, steps 1 to 6 (a recorded and joined reaction), runs before step 7. The reaction recorder tests are unchanged. | **Yes.** Record and publish one reaction on iPhone and on Android. |
| Rollback to the classic composer works correctly | The rollback app test covers `composer_v2`, `live_camera` and `design_v2` each turned off: no camera is requested, there is no full-screen camera and no Porcelain choices, and today's composer appears. Step 7 turns `live_camera` off, then `composer_v2` off, on the local database and gets the same result, then puts the switches back. | **Yes, on Staging.** The founder turns the switches off, then a member taps Create and sees today's composer. Nothing is lost, because no migration is involved. |

## Independence

- Create depends only on the merged Porcelain foundation (#387). It has no dependency on the Home, Discover, Profile or
  Activity pull requests.
- If camera issues appear on a real device, the rest of Porcelain can still ship with `live_camera` (or
  `composer_v2`) left off. Create then behaves as it does today.
