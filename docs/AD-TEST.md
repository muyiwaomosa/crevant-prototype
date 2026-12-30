# Test ads in the feed

Founder, Dec 30, 2026: placeholder ads instead of Google ads, tracking impressions and click rate to predict what real ads would do ("Build feed ads first"). Mockups approved the same day.

**State: built, switched off, not applied to member Production.** Migration `20270201000000_ad_test.sql`, switch `ad_test` (created off).

## What a member sees
* On Home, one test ad after every 5 posts (`src/app/testAds.ts`, `src/app/v8/testAdCard.tsx`). The Clique's new posts at the top count towards the 5 but are never split by an ad. Never after the last post. No post is removed or reordered. An ad already reached stays where it is when posts above it fold away.
* Always labelled "Test ad", on a soft blue no post has. Four made up businesses; the same for everyone, and a different one first each visit.
* A tap opens a sheet that says it was a test and nothing is for sale. No link leaves Splitpost.
* Hide: that ad goes at once and isn't shown to them again.

## What is counted (`ops.ad_test_views`)
Seen (half of the ad on screen for a second, page visible), clicked, scrolled on past (left over the top after being seen), hidden. Each once per ad shown, at most 200 ads a day per member. No points, no ledger, no money. Deleted with the account.

## The founder's results
Control Center, Ad test (`/app/control/ad-test`, `app_founder_ad_test`). Totals only, genuine members only (never the founder, testers or Splitpost's own accounts), each ad only from 10 members.

*Ads per 1,000 views* = ads seen ÷ post views since the first test ad (first views, one per person and post) × 1,000. *1,000 views bring in* = price per 1,000 ads × ads per view. The creators' half is 50%. The price that reaches $10 per 1,000 views = $10 ÷ ads per view. Prices shown are examples; nothing is earned, charged or paid, and the 40/20/40 split in the Rewards Rules is unchanged.

Give it at least 30 days and about 1,000 ads seen before going by it. People tap a made up ad out of curiosity, and nobody can buy anything, so the click rate is a guide to real ads, not a promise.

## Turning it on, in this order (each step is the founder's)
1. Approve and publish Privacy Notice 1.8 (`docs/privacy-notice-1.8-draft.md`): the one in force says no ads are shown.
2. Apply the migration to member Production.
3. Require 1.8.
4. Control Center, Operational switches: Test ads in the feed.

The database shows a test ad only to someone who accepted 1.8 or later, even if the switch is turned on early.

## Turning it off
The switch stops showing and counting at once; the results stay readable. Full removal: `scripts/db/staging-rollback-ad-test.sql`.

This is apart from real, managed advertising (docs/ADVERTISING.md, switch `ads`), which stays off and unchanged.
