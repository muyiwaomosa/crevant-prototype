# SP-PRODUCT-004: real-device acceptance checklist

For the founder, on Staging, with one iPhone (Safari) and one Android phone (Chrome). An iPad is useful for the last
section. Use pilot test accounts only. Keep screenshots and recordings private: never in this repository.

Mark each step Pass, Fail (with what you saw) or Not tested. A step not tested is not a pass.

## 0. Before you start

1. In Control, Operational switches, turn on: `design_v2`, `composer_v2`, `reactions`, `video_posts`,
   `video_playback`, then `take_v2`, `take_capture`, `take_sequencing` and `creator_styling`. Give a reason each time.
   `live_camera` is on on Staging (its migration was applied there while it was created on); leave it on. Since the 004A split it is created off anywhere it is applied fresh, member Production included.
2. Make sure photo posts are open and the video storage cap is set (Control shows both).
3. Use two accounts: **A** (the creator, with a few posts including one video) and **B** (who reacts). B must be
   allowed to add takes to A's posts.
4. On each phone, sign in as B. Reset camera and microphone permission for the Staging site first, so you see the
   first-time prompt.

## 1. Home

1. Home shows My Clique, then the Connection Points card right below it: balance or score, "Simulated", progress, today.
2. Tap the card: the detailed sheet opens; close it.
3. Scroll slowly down and up, then fling to the bottom and back. The header never grows, shrinks or flickers, and the
   feed never jumps.
4. Rotate the phone and repeat step 3.

## 2. Live camera on Create Post

1. Create, then Camera. The browser asks for the camera: **Allow**. The live view opens with the **rear** camera.
2. Switch to the front camera and back. The front view is mirrored like a mirror.
3. Photo mode: take a photo. Preview shows it; **Retake**, take another, **Use**. The photo appears in the post.
4. Video mode: the browser asks for the microphone: **Allow**. Record about 10 seconds; the timer counts at the
   bottom left. Stop, preview **with sound**, **Use**. Publish. The video plays in Home with sound.
5. While recording, the switch camera button cannot be used.
6. Cancel and Discard leave the post unchanged and turn the camera light off.
7. Library opens your photos and videos, never the camera.

## 3. Camera permission: first time, denial and retry

Do this on both phones. Start with camera and microphone permission reset for the Staging site (section 0, step 4).

1. Create, then **Capture**. The phone's own permission prompt appears straight away, in the same tap. Behind it you
   see a light "Allow camera access" screen, never a large empty black box.
2. **Allow**. The live camera opens at once, without a second prompt.
3. Switch to video. The phone asks for the microphone (only for video; photos never ask for it). **Allow**.
4. Reset permission again, tap Capture and choose **Don't Allow** (iPhone) or **Block** (Android). The screen says
   "Camera access is off" and shows steps for your phone: on iPhone the **aA** button, then Website Settings; on
   Android the settings icon next to the web address, then Permissions. Library still works.
5. Follow those steps to allow the camera, come back and tap **Try again**. The camera opens without leaving the screen.
6. Allow the camera but deny the microphone, then choose video. The message says the microphone is needed.
7. Open the camera in another app (for example a video call), then try. The message says the camera is in use.
8. Repeat steps 1, 2 and 4 from Add Your Take (front camera first). It behaves the same way.

Optional, once `live_camera` is on Staging: turn `live_camera` off in Control (with a reason) and reload. There is no
Camera button on Create Post and no recording on the reaction screen; Library still adds a photo or video. Turn it back on.

## 4. React to this

1. As B, open A's video post and choose **React to this** (a full-width button below Like, Comment, Repost and
   Share). The original is at the top, playable and credited to A, with "Your reaction" below and a **Share reaction**
   button.
2. Camera opens with the **front** camera this time. Switching works both ways.
3. Record a short video reaction while the original plays in a small window. Preview, retake once, use it, publish.
4. The reaction appears in Home once, credited to A, and plays.

## 5. Sequenced reactions

1. Choose React to this on A's video, then **Sequenced reaction**.
2. Build one reaction with: a clip **before**, a line of text **after**, a clip **alongside** (picture in picture) and a
   **pause** with a comment at a moment in the original. Record at least one clip with the camera and pick one from
   the library.
3. Preview the whole reaction: it plays as one video; the original pauses at your moment, your comment plays, then the
   original carries on from the same moment.
4. Retake one clip, edit the text, move a piece, delete a piece. Preview again.
5. Share it. In Home and on the post page the reaction plays smoothly from start to end, with sound on both clips and the
   original.
6. As A, open the reaction: it plays the same way.

## 6. Creator styling (Aa)

1. Create a text post, tap **Aa**: choose a background, centre the text, make two words bold and one underlined.
   The preview updates as you type.
2. Edit the text before the styled words: the styling stays on the same words.
3. Publish. Home and the post page show the same styling.

## 7. iPad (if available)

1. Add the Staging site to the Home Screen and open it from there. In landscape, the left navigation and the right
   panel start right below the blue header, never under it.

## Before Production (release checklist)

- [ ] **Camera permission header on Production.** Staging and previews now send
  `camera=(self), microphone=(self)` in `Permissions-Policy` (PR 336). The member Production rule for
  app.splitpost.ca still sends `camera=(), microphone=()`, which blocks Capture completely. When SP-PRODUCT-004 is
  promoted, that one rule needs the same change, with founder approval, as part of the Production release.
  The www.splitpost.ca rule stays as it is (the public site has no camera).
- [ ] Section 3 passed on both an iPhone and an Android phone on Staging before that change is approved.

## What to send back

The step numbers that failed, the phone and browser version, and what you saw. That is enough for me to reproduce.
Screenshots stay private.
