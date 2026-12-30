# 20 minute videos and simulated video ads: assessment

Founder, Dec 30, 2026: assess original videos up to 20 minutes, simulated pre-roll and mid-roll ads, tracking of completion, skipping and abandonment, and what storage and delivery cost. **Assessment only: nothing here is built, applied or approved.** Kept apart from the feed test ads (pull request 503).

## In short
1. **20 minutes is possible** with the way videos upload today. It needs one migration, one function deploy, one Supabase setting and small app changes.
2. **Delivery cost is the real obstacle.** Today's files cost about US$35 to deliver for 1,000 complete views of a 20 minute video. The revenue target is CA$10 per 1,000 views. Long videos need smaller files or a video delivery service before they open to everyone.
3. **Simulated video ads can reuse the feed test:** its switch, consent check, ad free group and results page. They need their own counting and a new privacy notice (1.9), since 1.8 covers Home only.
4. **We can't see true delivery cost today.** The app records playback links issued and the full size of those files, an upper bound. Measure first.

## 1. Videos up to 20 minutes

Builds on docs/sp-product-007/EXTENDED-VIDEO.md, which planned 15 minutes and lists every place the limit lives.

| What | Today | For 20 minutes |
|---|---|---|
| Length | 5 min | 1,200 s for originals only. Reactions stay at 5 min, which needs its own server check because they share the upload path |
| File size | 110 MB | About 394 MB at today's quality (2.5 Mbps picture, 128 kbps sound), so a limit of about 420 MB |
| Supabase project upload limit | At least 110 MB | At least 420 MB (dashboard setting, founder) |
| Space per member | 1 GB | Two full length videos. Needs a decision |
| Preparing on the phone | Converted in the browser | About four times a 5 minute video. **Not tested**: memory, heat and iPhone Safari stopping the page are the main technical risk |
| Upload | Resumable, must finish in 2 hours | Needs about 0.45 Mbps sustained |
| Playback link | 30 min, renewed after 25 | A 20 minute video with pauses outlives one link: renewing mid play must be tested |
| App limit | Follows the server, never above 900 s | Raise that ceiling to 1,200 |
| Completion points | 90% of the video watched | Unchanged, but would mean 18 minutes of watching. A points question, so left alone |

Suggested opening: a short list of creators first, so length can be limited per account. That is new; today's limit is the same for everyone.

## 2. Cost of storage and delivery

At 2.63 Mbps in all. Supabase Pro, per organization: 100 GB stored, then US$0.0213 per GB a month; 250 GB delivered uncached, then US$0.09 per GB; US$0.03 per GB cached (separate 250 GB). Figures below are after the included amounts, in US dollars, before tax. Signed links are counted as uncached (**to confirm in the usage page**).

| Video | Size | Stored, a month | 1,000 complete views |
|---|---|---|---|
| 1 min | 20 MB | under $0.01 | about $1.77 |
| 5 min | 99 MB | under $0.01 | about $8.87 |
| 20 min | 394 MB | about $0.01 | about $35.48 |

* Storage is cheap; delivery isn't. The 250 GB included is about 630 complete views of a 20 minute video a month, shared with everything else.
* People rarely finish. If viewers watch 30% on average and the browser fetches only that, 1,000 views cost about $10.64: still near or over the whole CA$10 target, before the creators' share.

| Way to bring it down | 1,000 complete 20 min views | Trade off |
|---|---|---|
| Today's files | about $35.48 | Nothing changes |
| Same files, served from cache | about $11.83 | Only if the same file is watched often, and signed links can share a cache |
| Long videos at about 1 Mbps | about $13.50 | Softer picture, no new service |
| Cloudflare Stream | $20.00 (US$1 per 1,000 minutes delivered, US$5 per 1,000 minutes stored) | Adapts to the connection and converts on the server, so phones don't have to. A new provider means a privacy notice change |

Other services (Mux, and storage without delivery fees) weren't priced: no reliable figures found yet.

**Break even, for scale:** at CA$10 per 1,000 views, creators' share aside, delivery has to stay well below that. Two mid-rolls and a pre-roll in a 20 minute video can bring in more per view than one ad in five posts, which is what the simulation should test.

### Measuring it
* Today `ops.video_delivery_daily` counts links issued and the full size of those files: every link counts as a whole view, so it overstates.
* Add: seconds actually watched per video length band (under 1, 1 to 5, 5 to 10, 10 to 20 minutes), times the file's bitrate, for an estimate of delivered GB and dollars per 1,000 views. Totals only. Browsers load ahead, so this runs a little low.
* Check monthly against the Supabase usage page, the only exact figure.

## 3. Simulated video ads

| | Proposal | Why |
|---|---|---|
| Where | Original videos of 5 minutes or more, opened by the member. Never in autoplay on Home, reactions or a member's own video | Short clips and connection stay ad free |
| Pre-roll | One, up to 15 s, skip after 5 s | The usual pattern, easy to understand |
| Mid-roll | From 8 minutes: one about every 6 minutes, never in the last 2 minutes; at most 2 | 20 minutes gives a pre-roll and 2 mid-rolls |
| Ad | Made up, "Test ad" on screen throughout, no link out | Same promise as the feed |
| Ad free group | The same group as the feed test | One clean comparison |
| Frequency | Set in Control Center: skip delay, gap between ads, most per video | Same idea as the feed |

**Counted, once each:** offered, started, a quarter, half and three quarters played, completed, skipped (and at which second), left during the ad (video closed or app gone), carried on after the ad. From those: completion, skip and abandonment rates by position, watch time per video with and without ads, and simulated revenue per 1,000 video views at assumed prices, clearly marked simulated.

**Technical risks**
* iPhone Safari's own full screen player hides anything drawn over the video. The ad must play before entering it or as part of the same player. Prototype this first.
* Sound: an ad must start in the same muted or unmuted state as the video.
* Watched time for points must never include ad seconds. Needs a test against the existing watch tracking, with no change to the points system.
* Ad clips are small and cacheable, but add to delivery.

**Privacy:** a new notice version (1.9) covering test ads in videos and what is recorded. Real advertising stays off.

## 4. Suggested order
1. Measure watch time and estimated delivery on today's videos (small; tells us if long videos are affordable).
2. Try 20 minute preparing and uploading on a real iPhone and Android phone.
3. Decide how long videos are delivered (smaller files or a service).
4. Open 20 minutes to a few creators.
5. Simulated video ads, with notice 1.9.

## 5. Decisions for the founder
* D1. Delivery: smaller files for long videos (cheapest to start), or a video service?
* D2. Which creators try 20 minutes first, and how much space each gets.
* D3. The ad rules in section 3: skip after 5 s, at most 2 mid-rolls.
* D4. Whether step 1, measuring, can start now.

Sources: [Supabase egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [Supabase storage pricing](https://supabase.com/docs/guides/storage/pricing), [Cloudflare plans](https://www.cloudflare.com/plans/developer-platform-pricing/), read Dec 30, 2026 through search results; confirm on the pages before deciding. Views and watch time here are assumptions, not measurements.
