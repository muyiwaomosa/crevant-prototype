# Image handover guide: ChatGPT to the sample media pipeline

For the founder, generating the opening images in ChatGPT. The batch briefs hold every prompt; the manifest (`opening-manifest.csv`) tracks where each image goes.

## Before the first image

Decide the profile picture style (see the top of each brief): photorealistic, as in the approved test batch, or illustrated, as PERSONAS.md says. It changes all 22 profile pictures, so settle it before CRV-IMG-001.

## Working in ChatGPT, creator by creator

1. Open a new ChatGPT conversation for each creator. Name it after the creator, for example "media-test-1 rosacooks".
2. Work through that creator's images in the order of the brief: profile picture, then cover, then posts. The image identifiers (CRV-IMG-001, 002, ...) follow the same order.
3. Paste each prompt exactly as written, one per message. Every prompt is complete on its own, with the creator's style and exclusions already included.
4. Where the brief says **attach the profile picture**, attach that creator's approved profile picture with the prompt. This keeps the person the same across images.
5. Once you're happy with an image, download it with ChatGPT's download button. Don't screenshot or copy it, because the download keeps the original size and OpenAI's content credential.
6. Rename the download straight away to the **expected file name** in the brief, then move on to the next prompt.

The same person in a later conversation: when a creator's post photo is generated in a new conversation (photos-only batches), attach their saved profile picture before the prompt.

## File names

* Use exactly the expected file name, all lower case, no spaces: `avatar-<username>`, `cover-<username>`, or the post key (for example `food-s02`).
* `.png` is expected. `.jpg`, `.jpeg` and `.webp` are also accepted. Only the part before the extension has to match.
* Keep one file per name. Delete rejected versions and anything still named "ChatGPT Image ...".
* Don't crop, resize, upscale, filter or edit the image. The pipeline crops and sizes every image itself.

## Check each image before saving it

* There's no text, letters, numbers, logo or brand anywhere, signs and screens included.
* Hands, fingers and faces look natural.
* It shows what the prompt (and the post) describes. Posts marked "already live" must match their published text.
* It fits the creator's visual identity: light, setting, colours. A person shown must match their profile picture.
* People other than the creator are faced away. No child's face appears.

If any check fails, regenerate with the same prompt. If ChatGPT declines a prompt or keeps getting something wrong, skip it, note the identifier, and tell me. I'll rewrite the prompt.

## Handing over a batch

1. Put all of a batch's files in one folder named after the batch (for example `media-test-1`), then zip it.
2. Attach the zip in this conversation. A partial batch is fine: I'll report what is missing.
3. I run the intake check on the folder (`scripts/media/image-brief.mjs --status`): it checks every expected file is present, correctly named, readable, large enough and the right shape, with no duplicates. It also records each original's provenance (ChatGPT, sha256, content credential).
4. I prepare the batch with the existing pipeline and send you the **contact sheet** to approve.

## What does not change

* Nothing is uploaded before you approve the contact sheet. Nothing appears in the app until the owner runs the batch's apply step.
* Sample publishing and registration stay paused.
* No paid API or other purchase: ChatGPT Plus only. The US$15 Gemini test budget stays unused beyond the four refused requests (US$0.14 counted, US$0 billed).

## Tracking

`opening-manifest.csv` has one row per image: identifier, batch, creator, image type, post, destination, size to ask for, expected file name, the full prompt and alt text. Sort or filter it by batch to follow progress.
