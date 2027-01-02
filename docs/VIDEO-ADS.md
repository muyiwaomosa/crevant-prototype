# Test ads in videos

Founder, Dec 31, 2026: simulated ads before and during videos, to learn how people take them and whether they could pay for delivering the videos. Built on Ad campaigns (docs/AD-TEST.md) and the Monetization Lab (docs/VIDEO-MEASUREMENT.md).

**State: on member Production since December 31, 2026** (evidence: `docs/MEMBER-PRODUCTION.md`). Migration `20270205000000_video_ads.sql`, after `20270204000000_ad_campaigns.sql`. Its own switch, **Test ads in videos** (`ad_test_video`), created off and apart from Test ads in the feed and from Ads. No advertiser is billed, nobody is paid, and no points, rewards or views change.

## Where they go
| Length of the video | Before it | During it |
|---|---|---|
| Under 3 minutes | none | none |
| 3 minutes to under 8 | 1 | none |
| 8 minutes to under 15 | 1 | 1, in the middle |
| 15 minutes or more | 1 | 2, a third and two thirds through |

The request said 3 to 7, 8 to 14 and 15 to 20 minutes; the minutes between (7 to 8, 14 to 15) go with the shorter length. Breaks fall on whole minutes. A break comes when playback reaches its minute, not when the member jumps past it. Each place is used once for each video until the app is closed. A slim line at the foot of the video has a yellow mark at each ad still to come; paused, a label gives the times, and the last 5 seconds before an ad count down. A phone's own full screen shows only the video, so the marks aren't there.

Never: in a reaction, in a video Home plays by itself, for a member watching their own video, for anyone who hasn't accepted Privacy Notice 1.9, or for the ad free group of the Ad test. Turning a video's sound on is choosing to watch it, so the ad before it comes then.

## What a member sees
* The video stops, and the ad plays in the same frame, labelled "Test ad" with the time left. Sound follows the video's own sound (pesa's six have none).
* The business's button is there the whole time and opens its website in a new tab, with nothing about the member and no referrer. The ad waits while the page is hidden.
* "Skip in 5" counts down while the ad plays, then "Skip ad". After it, or at its end, the video carries on from the same moment. Full screen is left for the ad and comes back after Skip where the browser allows it.
* "Why am I seeing this?" explains the test and can hide that ad for good, here and between posts.
* An ad that can't play, or hasn't started after 6 seconds, is passed over. The video never waits for the answer about ads.

## Which ads
The ones that are on in Ad campaigns and have a video (MP4, 8 MB at most), in turns, never the same one twice running unless it is the only one. A real business also needs its permission on record. The database checks all of it.

## Founder
* **Monetization Lab, Ads in videos:** in 1 of every 1, 2, 3, 5 or 10 videos that can carry them, and up to 2, 1 or no ads during a video.
* **Preview test ads** (Control Center) shows them to the founder alone, on this device, with the switch off, on their own videos too, and with ads still waiting for permission. Nothing is counted.

### Measured (genuine members only; each place and ad from 10 members)
| Figure | Exactly what it is |
|---|---|
| Shown | The video stopped for an ad |
| Played | The ad started |
| In view for 2 seconds | Viewable: it played that long at least half on screen |
| Members reached, times each | Members an ad played for, and how often for each |
| Watched to the end, Skipped | Out of played |
| Click rate | Clicks out of viewable |
| Left before, during, right after the ad | Out of ads over 30 minutes old: it never played and the video didn't go on; it played, with no end, skip or hide; the video didn't go on for 10 seconds or to its end |

A lost connection can look like leaving. Kept for each ad: the member, which ad, where in the video, the video's whole minutes, and the times above. Never which video.

### Simulated (CA$)
* **What 1,000 plays would make** uses the lengths and places above.
* **The ads people really saw** adds up both kinds of test ad in view this period, at the price for each: what they would have brought in, for 1,000 valid content views next to the CA$10 goal, creators, delivery of every video and of the ads themselves, and what Splitpost would keep.

## Turning it on, each step the founder's
1. Everything in docs/AD-TEST.md, "To start with pesa".
2. Apply `20270205000000` to member Production (done on December 31, 2026, with `20270204000000`).
3. Add the videos to the `ad-creatives` bucket as `pesa/send-home.mp4` and so on.
4. Look at them with Preview test ads.
5. Control Center, Operational switches: Test ads in videos.

## Turning it off
The switch stops them at once; the results stay. Full removal: `scripts/db/staging-rollback-video-ads.sql`, before the one for Ad campaigns.
