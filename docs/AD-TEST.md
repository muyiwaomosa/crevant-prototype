# Test ads in the feed

Founder, Dec 30, 2026: placeholder ads instead of Google ads, tracking impressions and click rate to predict what real ads would do ("Build feed ads first"). Mockups approved the same day.

**State: on member Production since December 30, 2026** (evidence: `docs/MEMBER-PRODUCTION.md`), and Privacy Notice 1.8 is required there. Migration `20270201000000_ad_test.sql`, switch `ad_test` (created off; the founder turns it on and off in Control Center).

## What a member sees
* On Home, one test ad after every few posts (`src/app/testAds.ts`, `src/app/v8/testAdCard.tsx`): 5 unless the founder changes it. The Clique's new posts at the top count towards that but are never split by an ad. Never after the last post. No post is removed or reordered. An ad already reached stays where it is when posts above it fold away.
* Always labelled "Test ad", on a soft blue no post has. Four made up businesses; nothing about the member chooses them, and a different one comes first each visit.
* A tap opens a sheet that says it was a test and nothing is for sale. No link leaves Splitpost.
* Hide: that ad goes at once and isn't shown to them again.

## The founder's preview (Control Center, Preview test ads)
Shows the founder the same ads in the same places on their own Home (`src/app/v8/testAdPreview.ts`), before the notice is required and whatever the switch says. On this device and for this account only.
* It works only while the database says the account is the founder, and Home reads the frequency through `app_founder_ad_test`, which refuses everyone else.
* It sends nothing: no impression, view, click, hide or visit (the founder's activity was already left out of every total).
* It changes nothing for anyone else: a member still needs the switch on and 1.8 accepted. No migration, switch or policy change.
* Hiding an ad in the preview lasts until Home is opened again.

## The founder's page: Control Center, Ad test (`/app/control/ad-test`)
Every card says **Measured** (what members did) or **Simulated** (worked out from assumptions). Genuine members only: never the founder, testers or Splitpost's own accounts. Each ad, and each group, only from 10 members.

| Figure | Exactly what it is |
|---|---|
| Impressions | A test ad came on screen, any part of it. At most 200 a day per member |
| Viewable impressions | At least half of it on screen for a second, page visible |
| Members reached | Members with at least one viewable impression |
| Ads per member | Viewable impressions ÷ members reached, over the period chosen |
| CTR | Clicks ÷ viewable impressions, in all and for each ad |
| Hide rate | Hidden ÷ viewable impressions |
| Left Splitpost at the ad | Viewable impressions after which nothing more happened within 30 minutes (no scrolling on or back, tap, hide or other screen), out of those over 30 minutes old. A lost connection can look like leaving |
| Valid content views | `social.post_views`: the first time a member sees a post by someone else (half on screen or played, as today), during a visit counted by the test. Seeing a post again isn't a new one, so ads per 1,000 views can run above one in every N posts |

### Simulation (CA$)
The target is CA$10 per 1,000 valid content views. The founder sets an assumed price per 1,000 viewable ads (CPM), a price per click (CPC), and the creators' and fan pool shares (Splitpost gets the rest). The page starts at CA$6.00, CA$0.50 and 50/0: examples, not offers and not a decision about the split.

* CPM: brings in = viewable ads per 1,000 content views × CPM ÷ 1,000. Price needed = 10 × 1,000 ÷ viewable ads per 1,000 content views.
* CPC: brings in = clicks per 1,000 content views × CPC. Price needed = 10 ÷ clicks per 1,000 content views.
* Two separate ways to be paid, never added up. Only content views of members who are shown ads are used.

None of this touches points, the Rewards Rules (still 40/20/40, simulated), advertisers or payouts.

### Ad free group (optional, off to start: 0%)
* Set from 1% to 50% and each member is put in a group by chance on their next visit, and stays there. The ad free group sees no test ads. The founder and testers aren't in either.
* Changing the size starts a new comparison: everyone is drawn again. 0% ends it.
* Compared for each group: visits per member, average visit (seconds Splitpost was open on screen; a new visit starts after 30 minutes away), content views, likes, comments, reposts and saves per member, back the next day (24 to 48 hours after joining the comparison) and back in week two (days 7 to 14).
* The page gives no verdict on whether a gap is real. With a few dozen members it can easily be luck.

### How often
From 3 to 30 posts between ads. The app picks it up the next time it opens. Results before and after a change add up together, so give each setting its own period.

Settings are kept as history (`ops.ad_test_settings`); saving them never turns the test on.

## Reading it
Give it at least 30 days and about 1,000 ads seen before going by it. People tap a made up ad out of curiosity, and nobody can buy anything, so the click rate is a guide to real ads, not a promise.

## Turning it on, in this order (each step is the founder's; 1 to 3 done on December 30, 2026)
1. Approve and publish Privacy Notice 1.8 (complete text: `docs/privacy-notice-1.8-interim.md`; what differs: `docs/privacy-notice-1.8-draft.md`): the one in force says no ads are shown.
2. Apply the migration to member Production.
3. Require 1.8.
4. Control Center, Operational switches: Test ads in the feed.

The database shows a test ad only to someone who accepted 1.8 or later, even if the switch is turned on early.

## Campaigns, real businesses and Discover (founder, Dec 31, 2026)
**State: on member Production since December 31, 2026** (evidence: `docs/MEMBER-PRODUCTION.md`). No ad for a real business can show until its permission is recorded and Privacy Notice 1.9 is accepted. Migration `20270204000000_ad_campaigns.sql`. It adds no switch: `ad_test` stays the one for test ads in the feed, and everything new starts off. It builds on pull request 511 (the pesa cards behind a check in the app) and replaces that check with one in the database.

* **Control Center, Ad campaigns** (`/app/control/ad-campaigns`, `src/app/adCampaigns.tsx`): the advertisers, made up or real, and each ad's words, picture, button, address, and whether it is on. The four made up ads are there as they were, on. pesa's six are there, off.
* **A real business** needs its permission on record (who agreed, when, to what) before any of its ads can be turned on; clearing it turns them all off. Members are shown its ads only after accepting Privacy Notice 1.9. The database checks both, not only the app. Every one says "Test ad" and "Independent test ad. Not sponsored or endorsed by …".
* **A tap** opens the business's website in a new tab, so Splitpost stays where it was. The address can hold nothing after ? or #, it is the same for everyone, and the browser is told to send no referrer. Nothing about the member goes to the business.
* **Files:** pictures and videos are in the public `ad-creatives` bucket (20261209000000). The founder uploads them in the ad's form (`post-media/ad-file`: the database says who is the founder, the function names the file and never overwrites one) or in the Supabase dashboard; 1600 by 1000 fits the card. Replacing one is uploading another and saving; the old file stays in the bucket until it is deleted in the dashboard. An ad can't be turned on until its picture is there. A file in the bucket can be opened by anyone who has its exact address.
* **Turns:** the ads that are on take turns in order, starting after the last one seen, so the same ad never comes twice running unless it is the only one on.
* **Discover:** off until the founder turns on "Also on Discover". One after full rows of the For you grid, at least as many posts apart as on Home (6 when that is 5), never next to Creators you may like. Only for members on 1.9.
* **Results:** each ad on Home and on Discover, from 10 members each: in view, members and how often each, clicks, click rate, hide rate. Best click rate first. Ad test keeps the totals of both places.
* **Preview test ads** shows the founder the ads that are on, and a real business's whose picture is there but which wait for permission, on Home and Discover. Nothing is counted.

To start with pesa, in this order, each the founder's: approve the creatives; get pesa's permission; publish and require 1.9; upload each ad's picture in its form (or all at once in the Supabase dashboard, in a folder called `pesa`, as `send-home.webp` and so on); record the permission; turn on the ads (and turn off the made up ones, if only pesa's should show).

Test ads before and during videos have their own switch, migration and page: docs/VIDEO-ADS.md.

## Turning it off
The switch stops showing and counting at once; the results stay readable. One ad, or Discover, can be turned off by itself in Ad campaigns. Full removal: `scripts/db/staging-rollback-ad-campaigns.sql`, then `scripts/db/staging-rollback-ad-test.sql`.

This is apart from real, managed advertising (docs/ADVERTISING.md, switch `ads`), which stays off and unchanged.
