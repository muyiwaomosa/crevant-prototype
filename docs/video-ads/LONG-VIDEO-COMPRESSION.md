# Compression for videos of 5 to 20 minutes

December 31, 2026. This covers only the part that runs in the member's browser: checking and converting the video before it is uploaded. The database, storage and the server check are separate work. Nothing here changes for videos up to 5 minutes or for reactions, and nobody can post a longer video until the server says they may.

## In short

1. **Recommended:** videos over 5 minutes are made at 720p, 30 frames a second, with the picture at **1.8 Mbps**, easing down after about 14 minutes so the file stays at or under **200 MB**. A 20 minute video gets about 1.23 Mbps.
2. A 20 minute file is about 199 MB, against 394 MB at today's rate. Delivering 1,000 full views costs about US$17.91 instead of US$35.48. That is still above the CA$10 per 1,000 views target if everyone watches to the end.
3. **Picture quality:** at 1.8 Mbps most filmed test clips stay near our quality target. A 20 minute video with a lot of movement or fine texture will look a little softer than a 5 minute one. Someone talking to the camera will not.
4. **Not proven yet:** everything about real phones. No iPhone or Android phone was tested.

## What was measured

Quality is a VMAF score from 0 to 100, which estimates how close a video looks to its original. About 90 was the target. A gap of about 6 points is usually described as the point where many people notice. The number in brackets is the worst single second of the clip, because an average can hide a bad moment.

### In a real browser

This is the app's own converter, running in Chrome 159 on Linux with Chrome's software encoder. It is the strongest evidence here. The rate is the picture's target rate.

| Clip (about 10 seconds) | 2.5 Mbps | 1.8 Mbps | 1.5 Mbps | 1.33 Mbps |
|---|---|---|---|---|
| Woman facing the camera | 94.5 (93.3) | 94.2 (93.3) | 93.8 (92.5) | 93.6 (92.4) |
| People in a classroom | 92.8 (90.9) | 92.7 (89.4) | 92.0 (89.8) | 91.7 (89.3) |
| Man driving, moving view | 91.6 (89.7) | 89.5 (87.6) | 87.9 (86.1) | 86.7 (84.7) |
| Dog and owner outdoors | 93.0 (90.1) | 90.8 (86.0) | 89.4 (82.1) | 88.4 (80.9) |
| Man juggling a football | 92.0 (84.1) | 90.2 (80.0) | 89.0 (77.6) | 87.9 (75.7) |
| The same with added camera grain | 91.1 (83.6) | 89.3 (79.1) | 87.9 (76.8) | 86.9 (76.1) |
| Hands and cups, knitted top, wood | 89.6 (85.8) | 85.2 (80.2) | 81.7 (75.6) | 78.8 (72.7) |
| Screen: scrolling text and typed code | 95.0 (74.2) | 93.4 (74.6) | 93.2 (74.3) | 92.8 (74.2) |
| Cartoon with fast camera moves | 83.6 (71.7) | 80.0 (67.0) | 77.8 (61.8) | 76.5 (57.8) |

The last column is what a silent 20 minute video gets. With sound the picture gets about 1.23 Mbps, so expect scores slightly lower than that column.

Going from 2.5 to 1.8 Mbps costs 0.1 to 2.2 points on every filmed clip except the cups (4.4). Going to 1.5 Mbps costs up to 3.7, and 7.9 on the cups. That is why 1.8 was chosen and not 1.5.

### In a stand in encoder

Phones use an encoder built into their chip, which can't be run here. This table uses x264 at a fast setting, one pass, baseline profile and no B frames, as a **stand in**. It is a good encoder, so read these as the better end of what a phone may do.

| Clip | 2.5 | 1.8 | 1.5 | 1.2 | 1.0 | 0.8 | 540p 1.0 | 540p 0.8 | 540p 0.6 |
|---|---|---|---|---|---|---|---|---|---|
| Woman facing the camera | 94.9 (94.4) | 94.0 (93.3) | 93.4 (92.5) | 92.5 (91.5) | 91.7 (90.4) | 90.6 (88.1) | 92.3 (91.1) | 91.4 (89.5) | 89.8 (86.7) |
| Classroom | 95.8 (94.9) | 95.2 (93.4) | 94.7 (92.2) | 94.0 (90.4) | 93.3 (88.3) | 92.1 (84.9) | 89.9 (85.9) | 89.0 (83.1) | 87.5 (78.6) |
| Driving | 93.8 (92.2) | 91.8 (89.1) | 90.4 (86.9) | 88.4 (83.7) | 86.3 (80.3) | 83.3 (75.3) | 85.2 (79.5) | 82.7 (75.5) | 78.7 (68.8) |
| Dog | 95.0 (91.6) | 92.8 (87.8) | 91.3 (85.3) | 89.1 (81.4) | 86.8 (77.7) | 83.5 (72.6) | 86.2 (77.7) | 83.5 (73.0) | 78.9 (65.0) |
| Football | 93.7 (91.0) | 91.8 (87.7) | 90.1 (85.4) | 87.7 (82.0) | 85.3 (78.4) | 81.7 (73.3) | 85.4 (78.1) | 82.5 (73.7) | 77.8 (65.8) |
| Football with grain | 91.2 (89.0) | 89.2 (85.4) | 87.8 (82.9) | 85.5 (78.8) | 82.9 (74.6) | 79.2 (69.2) | 83.8 (75.8) | 80.9 (70.3) | 76.4 (63.0) |
| Cups | 93.0 (90.5) | 88.8 (86.2) | 85.9 (83.1) | 81.7 (78.8) | 77.5 (74.5) | 71.7 (68.3) | 78.6 (76.1) | 74.0 (71.6) | 66.6 (64.1) |
| Screen | 98.7 (96.6) | 98.5 (96.5) | 98.3 (96.0) | 97.9 (94.9) | 97.2 (93.4) | 94.9 (90.4) | 82.5 (72.9) | 80.0 (71.9) | 75.4 (68.0) |
| Cartoon | 88.7 (83.0) | 85.4 (77.1) | 83.2 (72.1) | 79.8 (65.2) | 76.3 (58.9) | 71.2 (47.7) | 76.7 (61.3) | 73.1 (54.2) | 67.4 (44.3) |

**540p is not worth it.** At the same rate it is level with 720p or a little worse, and ruins text on screen (82.5 against 97.2 at 1.0 Mbps).

### Encoder settings

| Setting | Finding | Decision |
|---|---|---|
| High profile | About 0.8 points better than baseline at 1.2 Mbps, averaged over the clips | Already used in Chrome, Edge and Firefox. In Safari the library uses baseline on purpose, because Safari's encoder can stall on High. Left alone, so iPhones don't get this gain |
| Variable bitrate, quality over speed | Already the defaults | Nothing to change |
| Key frame every 5 seconds, not 2 | About 0.7 points better on average, with files up to 12% smaller | Used for long videos only. Skipping to a point may take slightly longer |
| Sound at 96 kbps | Saves about 5 MB in 20 minutes against 128 kbps | Used when sound is converted. AAC sound up to 144 kbps is copied untouched. Higher rates are converted only where the browser can make AAC, and copied otherwise, so sound is never lost |
| Newer formats (HEVC, AV1) | Not measured | Not used. H.264 is the format every current phone and browser plays |

## What the app now does with a video over 5 minutes

| | Value | Name in `src/app/videoPrep.ts` |
|---|---|---|
| Longest original | 1,200 seconds, only if the server says so, otherwise 300 | `ORIGINAL_MAX_SECONDS_CEILING` |
| Largest file accepted | 262,144,000 bytes (250 MiB) | `LONG_VIDEO_MAX_OUTPUT_BYTES` |
| Size aimed for | 200,000,000 bytes or less | `LONG_VIDEO_TARGET_BYTES` |
| Picture, at most | 1,800,000 bits per second | `LONG_VIDEO_TARGET_BPS` |
| Sent without converting | Only if 720p H.264 MP4, at most 2,000,000 bits per second in all, and at most 200,000,000 bytes | `LONG_VIDEO_PASS_THROUGH_BPS` |

* The gap between 200 and 250 MiB is room for encoders that overshoot, and lets the rate be raised later without another server change.
* If the server reports a smaller `max_bytes`, the app squeezes the video to fit that. So a member allowed 20 minutes must also get `max_bytes` of 262144000, or their picture will suffer.
* If Storage refuses a long file, the app stops with the existing message (code VIDEO-SIZE-LIMIT). It doesn't squeeze it under 50 MB as it does for short videos, because the picture would be ruined.
* A video that is too long is refused before anything is converted: "That video is longer than 20 minutes. Please trim it and try again." There is no half second of grace on the longer limit, so a video of 20:00.2 is refused at once and not after a long conversion.
* The in app camera still stops at 5 minutes. Longer videos are chosen from the library.

## File sizes and delivery cost

At US$0.09 per GB, with everyone watching to the end, before any included allowance. Sound counted at 96 kbps. Copied sound can be up to 144 kbps (more in browsers that can't make AAC), which adds about 3% to videos under 14 minutes. Longer ones stay at 200 MB and the picture gives way instead.

| Length | Picture rate | File | 1,000 full views | Today's rate, for comparison |
|---|---|---|---|---|
| 6 min | 1.8 Mbps | 85 MB | US$7.68 | 118 MB, US$10.64 |
| 10 min | 1.8 Mbps | 142 MB | US$12.80 | 197 MB, US$17.74 |
| 15 min | 1.67 Mbps | 199 MB | US$17.91 | 296 MB, US$26.61 |
| 20 min | 1.23 Mbps | 199 MB | US$17.91 | 394 MB, US$35.48 |

If cost matters more than picture, 1.5 Mbps would make a 10 minute video 120 MB and US$10.77. It is one number to change.

## Memory on the phone

Before, the finished file was built in one block of memory. For a 20 minute video that would have peaked at roughly 400 to 460 MB (an estimate from how the library grows its block), enough to risk iPhone Safari closing the page. Now a long file is handed to the browser in 4 MB pieces, and the upload reads 6 MB at a time. The page itself should need tens of megabytes plus the video frames being worked on, which are larger for a 4K source.

Where the browser keeps the pieces is its own choice. Chrome can move them to disk. Safari may keep them in memory outside the page, so an iPhone should still be expected to need up to about 200 MB in all for the file. That is a reading of how browsers work, not a measurement.

## What is weak or unproven

* **Phones.** Speed, heat, memory and picture on real iPhones and Android phones are unknown. Hardware encoders are usually worse than x264 at these rates.
* **The clips** are ten seconds each, and there are only nine. The four from Segment Anything were already compressed to between 1.4 and 2.0 Mbps, and the driving clip to 1.0, which makes them easier to compress again than a fresh phone recording. The face clip is a small 12 frames a second video enlarged to 720p, so its high score is the least trustworthy. The grain clip was added to push the other way.
* **The screen clip** is a real page drawn by Chrome, not a phone screen recording. Its worst second in Chrome is just as low at today's rate, so more bits don't fix it.
* **Full length.** The longest conversion run here was 5 minutes 10 seconds, at 640 x 360. It came out at exactly 310.000 seconds, with its index in front, every key frame 5 seconds apart, and the server's own header reader accepted its structure. No 20 minute conversion was run.
* **Sound conversion** to 96 kbps was not run, because this Chrome can't make AAC. The settings are checked by tests only.

## To try on real phones first

1. On one iPhone and one mid range Android phone, convert and upload a 20 minute video of about 1.5 GB from the library, using the Video device test page. Note the time, the heat, and whether the page survives.
2. The same with a 4K source, and with one filmed upright.
3. Lock the screen, take a call and switch apps halfway. Browsers may pause or stop the conversion, and it then starts again from the beginning.
4. Watch the result next to the original on a phone and on a laptop, with fast movement and with small text.
5. Check that sound is there and in step at the end, not only at the start.
6. Skip to 18:00 straight after opening, and on a slow connection.
7. **Source size.** The app refuses originals over 2 GB. Twenty minutes of 1080p from an iPhone is about 1.2 to 1.3 GB in High Efficiency, but about 2.6 GB in Most Compatible, and 4K is larger still. Those are refused today. Raising that limit is a separate decision.

## Clips used

All were used only for measuring and none is stored in this repository. Woman, classroom and driving: Intel IoT sample videos (CC BY 4.0). Dog, cups and football: demo clips in Meta's Segment Anything 2 repository (Apache 2.0 repository). Cartoon: Big Buck Bunny, Blender Foundation (CC BY 3.0). Reproduce with ffmpeg's `libvmaf` (default model) against a lossless 720p30 copy of each clip.
