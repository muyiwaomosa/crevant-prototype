# Video measurement and the Monetization Lab

Founder, December 30, 2026: measure real watch time and estimated delivery cost first, then compare them with what video ads could
bring in, before longer videos open to everyone. This release measures. It shows no ad, spends nothing and changes no points,
rewards or views.

## Turning it on

Migration `20270202000000_video_measurement.sql` creates the switch **Video measurement** (`video_measurement`) off. It is apart from
every other switch: Ads, Test ads and Video posts are neither read nor changed. Off again: nothing is counted, and the totals so far
stay readable.

## What is counted

`src/app/videoMeasure.ts` listens to the players that show a post's video or a reaction's clip. For each play of a second or more it
reports, every 30 seconds and when playback pauses, ends or leaves the screen:

* how long it played while the page was showing (real time, whatever the speed);
* how much of the file the browser loaded. That is what costs money, and it runs ahead of what was watched;
* whether the member chose it (pressed play, turned the sound on, moved the timeline) or Home played it by itself;
* which whole minutes it played through, so we know who would still be there at an ad break.

The server (`app_video_play`) adds the video's own length and file size and keeps one row in `ops.video_plays`: the day, the length
band, whole minutes, whether it was a reaction, the author's own play, or a play by the founder, a tester or a Splitpost account.
**It keeps no member, no post and no time of day.** Members can read none of it. The founder sees totals.

## Privacy

Member Privacy Notice 1.8 already says that we record which posts you've seen and video completion (section 2), and that we use it
to measure early access in totals and trends, with staff seeing viewing signals only as totals (section 4). This adds nothing that
points to a member, so it does not need a new notice. The 1.9 draft, prepared separately, still says it in plain words,
because simulated ads inside videos do need one.

## The Monetization Lab

Control Center, Monetization Lab (`/app/control/monetization-lab`), founder only. Everything is in Canadian dollars.

* **Measured:** plays, watch time and data used, by video length (under 1 minute, 1 to 5, 5 to 10, over 10).
* **Simulated:** for 1,000 plays of each length: chances to show an ad, what ads would bring in, creators' part, delivery cost, what
  Splitpost keeps after delivery, and the break even CPM (what 1,000 ads must pay for Splitpost's part to cover delivery).
* **This period, added up:** the same for everything played so far. Delivery there includes the founder's and testers' plays,
  because that data is used too.

A length is worked out from its own plays once it has 30. Until then it says "A guess" and uses a typical video of that length, the
share watched that the founder assumes, and the size of the videos already published.

### The assumptions, all editable on the page

| Assumption | Starts at | Where it comes from |
| --- | --- | --- |
| 1,000 video ads pay | CA$6.00 | The same as the Ad test page. Not a quote |
| Chances with an ad | 100% | The best case. Real advertisers fill fewer |
| Creators | 50% | Founder |
| Video watched (guess) | 50% | A guess until there are plays |
| Delivery of 1 GB | US$0.09 | Supabase Pro, uncached egress after 250 GB a month |
| One US dollar | CA$1.4426 | Bank of Canada daily rate, December 30, 2026 |

So 1 GB costs US$0.09 × 1.4426 = CA$0.1298. Every change is kept as a new row with its date.

### Where an ad would go

Counted only on videos of 5 minutes or more by someone else that the member chose to play, never on a reaction or a video Home plays by
itself. One before the video. From 8 minutes, one more at 6 minutes; from 14 minutes, another at 12. None falls in the last 2 minutes.
A break counts only when playback passed it.

From migration `20270205000000` on, the lengths and places follow the test ads in videos instead: under 3 minutes, 3 to 7, 8 to 14, and 15 or
more (docs/VIDEO-ADS.md). Plays from before are read by the new rules too, by their length and the minutes played.

## What it does not know

* Delivery is an estimate from the browser. Pictures, page loads, a video opened again after its link was renewed, and the first
  moments read to draw a video without a poster are not in it. Compare it with the Supabase usage page once a month.
* The full price is shown even while the 250 GB included in the plan cover it, so the real bill can be lower.
* Storing the files is not in it (US$0.0213 for each GB a month after 100 GB).
* A real ad would make some people leave. That is only measured while the test ads in videos run (docs/VIDEO-ADS.md).

## Undoing it

Switch it off. Full removal: `scripts/db/staging-rollback-video-measurement.sql`.
