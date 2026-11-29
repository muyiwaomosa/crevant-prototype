# Advertising acceptance on staging (founder journey)

This is a hands-on acceptance of the advertising engine on the existing staging environment. It is written from the code on `main` at `3d5ffcb`; nothing advertising-related changed through `085bab3`.

* Staging app: https://splitpost-app-git-staging-crevant.vercel.app
* Supabase project: `kpudeppgokpjhvaqrprn`. Check the address bar before every SQL Editor query.
* Migrations: everything through `20261227000000` is applied.
* The official `@splitpost` account is set up, and the staging review fixture is seeded.

**What stays unchanged:**
* External access on staging stays **closed**.
* Nothing here touches member Production.
* No money moves. Every amount is simulated: advertiser prices, campaign revenue, creator shares and the supporter pool.

Campaign observations are actual records of what happened on staging: impressions, clicks, feedback and the conversions you type in. They are kept in the `ads` schema. The simulated money is kept in `sim`.

This is a staging test with a test advertiser that you run yourself. It is not an external advertiser, so it doesn't touch checklist item 3.3. That item keeps external campaigns off until the Advertising Policy questions 20 and 21 are answered.

The code behind each step:
* Database: `supabase/migrations/20261208000000_advertising.sql`, `20261209000000_ad_creatives_and_caps.sql`, `20261211000000_unified_onboarding.sql` (advertising requests and the advertiser's own report), `20261214000000_release_hardening.sql`, `20261226000000_ads_multi_category.sql`, `20261227000000_official_refinements.sql` and, for the split and month close, `20261205000000_rewards.sql` and `20261218000000_progression_rules.sql`.
* Screens: `src/app/ads.tsx` (the ad card, ad preferences, the founder's Advertising page), `src/app/account.tsx` (Advertise with Splitpost), `src/app/split.tsx` (Referrals and rewards) and `src/app/insights.tsx` and `src/app/control.tsx` (Control Center).

---

## 0. Before you start

### 0.1 Who plays which part

Staging registration is closed. Only two accounts can sign in for this journey: you, and `@review_fixture_supporter`. The 10 fixture creators (`@review_fixture_c01` to `c10`) and the 5 referred members (`r1` to `r5`) are blocked in Auth and have no password (see `docs/STAGING-REVIEW-FIXTURE.md`).

| Perspective | Account | Why |
|---|---|---|
| **Advertiser** | **Your own account**, through **Profile, Advertise with Splitpost** (`/app/advertise`) | Any member can ask to advertise from their own account (one account, no separate sign-up). The advertiser's own view of their campaigns and reports exists only for an advertiser that was requested from an account (`ads.advertisers.requested_by`). An advertiser you onboard with the **Onboard an advertiser** form has no account and so no advertiser view. |
| **Member** | `@review_fixture_supporter` (password from the check 8 reset) | The only other account that can sign in. It follows all 10 fixture creators, so it sees their 33 posts on Home and can open them. |
| **Splitpost** | Your own account: **Profile, Advertising** (`/app/ads`) and **Control Center** (`/app/control`) | Founder only. |

**No new account is needed, and none should be made.** You could create a user in the Supabase dashboard, as you did for the official account. But it couldn't become a member while external access is closed: the launch gate refuses anyone but you. Getting round that means opening the gate, and this journey doesn't need it.

You approve your own advertising request. That's acceptable here because it is test data, and the business name says "(test)".

### 0.2 Minimum test data

| Item | What | Created by |
|---|---|---|
| 1 advertiser | "Acceptance Pet Supplies (test)", requested from your account. Categories: Pets, Home & kitchen, Books, music & media | You, in the app (A1) |
| Campaign A, content-associated | Placement **With creators' posts (shared revenue)**. Categories **Pets** and **Home & kitchen** (two). No contextual topics, no fallback. Daily cap 3. One image creative | You, in the app (C3) |
| Campaign B, feed | Placement **In the feed (Splitpost revenue)**. Category **Books, music & media**. No fallback. Daily cap 3. Text only | You, in the app (C3) |
| 1 member with commercial interests | `@review_fixture_supporter` marks **Pets** and **Books, music & media** as **Interested** | The member, in the app (B1) |
| 1 image file | A small JPEG, PNG or WebP under 8 MB, named without spaces, for example `acceptance-pets.png` | You, in the Supabase dashboard (C2) |

The data is set this way on purpose:
* **No non-personalized fallback, and no categories you chose yourself.** Your own account is a member too. With the fallback ticked, your own Home would be served campaign B whenever you sign in (sign-in lands on Home). That would change the expected figures.
* **No contextual topics.** The fixture posts have no topic (`app_create_post` is called without one), and only a post's author can set its topic. Contextual matching can't be shown with fixture data. See section 6.
* **SQL writes needed: none.** Everything is created through the normal screens. The SQL in section 4 is read-only.

### 0.3 Timing and order with check 8

Three rules in the code decide the order:

1. **Campaign revenue is attributed to the month the ad was viewed** (`date_trunc('month', viewed_at)`, in UTC). The month must be over (`month_not_over`) and not closed (`already_closed`). Impressions can't be backdated: `impressions_once` refuses any change to their times. So the ads the supporter views now, in **November 2026**, can be attributed only **from December 1, 2026, 00:00 UTC**.
2. **Closing any month allocates the whole open supporter pool**, not only that month's revenue. `sim.open_pool_cents()` is 20% of all simulated content revenue ever recorded, less what earlier closes and corrections allocated. If campaign revenue were attributed before the check 8 close, that close would sweep the campaign's pool share into the fixture's allocation, and check 8's expected amount would change.
3. **Fixture remove deletes the fixture creators.** Their impressions and revenue then name no creator, so the per-creator split can't be checked any more.

**Do them in this order:**

| # | When | What |
|---|---|---|
| 1 | Now | **Check 8 first**, exactly as written: record content revenue for **October 2026** (or September 2026), close that month and approve the supporter. Nothing here changes it: viewing ads earns no points and doesn't touch qualification. |
| 2 | Any time | Part A (A1 and A2) and Part C (C1 to C4): the request, approval, creative and campaigns. |
| 3 | **Before Nov 30, 6:59 pm Toronto time** (Dec 1, 00:00 UTC) | Part B, the member journey. After that time, the views fall in December and attribution waits until January 1, 2027. |
| 4 | Any time after 3 | C5 to C7 (reports, conversions, Control Center health) and the SQL checks S3 to S7. |
| 5 | **On or after Dec 1, 00:00 UTC** | C8: attribute November 2026 for both campaigns, then check the split (S8 to S10). **Use November 2026 for advertising, never October or September.** |
| 6 | After 5 | **Leave November open.** Closing it is optional and not part of this acceptance (see C9). |
| 7 | Last | Fixture **remove**, only after #151 is merged (as check 8 says) and after step 5. |

**The daily limits.** Ads reset at 00:00 UTC, which is 7:00 pm Toronto time.
* A member gets at most **6 ads a day** across all campaigns.
* The same campaign shows at most **its daily cap** a day (3 here).
* Each slot (one post, or the Home feed slot) shows at most one ad every **20 seconds**.

Each page load that shows an ad uses one of those, whether or not the ad is then seen. Part B is written to fit in one UTC day.

### 0.4 Preconditions (SQL Editor, read-only)

Run **S0** and **S2** (section 4). You need:
* `ads_switch_on` true;
* 15 categories and 0 sensitive categories on the list;
* the official account set up, and the official revenue backstop present;
* the `ad-creatives` bucket at 8388608 bytes, with JPEG, PNG, WebP and MP4 allowed.

Also note:
* **Closed months** should show your check 8 month once check 8 is done.
* **Other campaigns:** if S2 lists any other **active** campaign from earlier testing, pause it (**Pause** on its card in `/app/ads`). Write down its name first. Otherwise it competes in matching and the expected figures below won't hold.

---

## 1. Part A: the advertiser

### A1. Ask to advertise (your own account)

1. Sign in as yourself. Go to **Profile**. Under **Only you see this**, choose **Advertise with Splitpost**. The route is `/app/advertise`.
2. **Expect:** the heading **Advertise with Splitpost**, with the subtitle "Reach members who chose to hear about what you offer. Same account, nothing new to sign up for." Then a card, **Tell us about your business**, that says the Splitpost team reviews every request.
3. Fill in the form:

   | Field | Value |
   |---|---|
   | Business name | `Acceptance Pet Supplies (test)` |
   | Website | `https://example.com` |
   | What do you offer? | `Pet food and home supplies (staging test data)` |
   | What problem does it solve? | `Hard to find good supplies quickly` |
   | What do your customers need? | `Pet owners who want reliable supplies` |
   | What outcome do you want for them? | `A well-stocked home with less effort` |
   | Your main goal | **Sales**. The options are More people know about us / Visits to our website / Sign ups / Sales. This is the objective. |
   | What should people do after seeing your ad? | `Place a first order` |
   | What you sell | Tap **Pets**, **Home & kitchen** and **Books, music & media**. Each turns dark when chosen. |
   | Anything we should know? (optional) | Leave empty |

4. **Several categories, and no sensitive ones.** The list shows only the 15 reviewed categories: Home & kitchen, Food & groceries, Tech & gadgets, Software & apps, Courses & skills, Books, music & media, Clothing & accessories, Beauty & personal care, Sports & outdoors gear, Travel & experiences, Events & tickets, Kids & family products, Pets, Creative tools & supplies, Services for small business. The hint says "Sensitive categories are never offered."
   * Health, religion, politics, dating, alcohol, gambling, finance hardship and so on can't be picked.
   * The server also refuses them (`sensitive_ad_category`) if anyone sends one directly. You can prove that with **S1**. It can't be triggered from a screen, because no screen offers them.
5. **Optional, the form's own checks.**
   * Clear a field and choose **Send my request**: "Please answer every question. They help us match your ads to people who want them."
   * Website without `https://`: "Your website starts with https://".
   * No category chosen: "Choose at least one category for what you sell."
6. Choose **Send my request**.
   * **Expect:** "Thanks. Your request is with the Splitpost team. We'll review it and contact you to set up your first campaign. Nothing is charged during the pilot."
   * **Your requests** lists the business with **Waiting for review**.
   * The form is no longer offered: one open request at a time (`request_pending`). A member can send at most 3 requests in 30 days.

**Founder approval is needed.** The request is an `ads.advertisers` row with status `pending`. It grants nothing, and no campaign can be created for it or activated until you approve it (C1).

### A2. After approval: your campaigns and your report

After C1 and C3, sign in as yourself and go to **Profile, Advertise with Splitpost** again.

* **Your requests:** the business shows **Approved** and your review note: "Meets the Advertising Policy (no deceptive financial claims, get-rich-quick schemes, guaranteed returns, predatory or regulated financial products)". The request form is offered again.
* **Your campaigns:** both campaigns, each with "active · {start} to {end}" and a **See report** button.
* **Campaign creation is not self-serve.** The advertiser can't create, edit, pause or upload anything. Splitpost does it for them (managed onboarding, C3).

### A3. Advertiser performance and intelligence (after Part B)

Under **Your campaigns**, choose **See report** on campaign A.

**Expect, with one test member** (every member count under 10 is withheld from the advertiser):

* **The story:** "Your ad has started showing, to fewer than 10 people so far." / "Figures stay hidden until at least 10 people have seen it, to protect their privacy." / "Check back once more members have seen it."
* **These rows read "fewer than 10":**
  * Members who chose your category (Actual)
  * People reached (Actual)
  * Valid impressions (Actual)
  * Clicks to your site (Actual)
  * Shown because members chose your category
  * One row per category, because the campaign has two: **Of those, members who chose Pets** and **Of those, members who chose Home & kitchen**. Even 0 is withheld.
  * Shown next to related posts
  * Not personalized
  * Found it relevant
  * Not relevant, hidden or reported
* **Click-through:** "not yet (needs 10 impressions)".
* **Verified conversions (Actual):** the number you record in C6. It is not withheld.
* **Conversions you reported (not verified):** shown once a self-reported figure is recorded (C6).
* **The footer:** "Totals only. Groups under 10 people are never shown, and nothing identifies a member."

The withholding is the behaviour being accepted here. The real figures appear in your own founder report (C5) and in S4. **The per-category breakdown is visible to the advertiser only at 10 or more per category.** Staging has one member who can sign in, so on staging you see the advertiser's breakdown only as "fewer than 10".

---

## 2. Part B: the member (`@review_fixture_supporter`)

Do this after C4 (both campaigns active), in one sitting, before Dec 1, 00:00 UTC. Sign out of your own account first, then sign in as the fixture supporter.

### B1. Set commercial interests

1. Go to **Profile**, then **Privacy, sharing and ads** (`/app/settings/privacy`), and find the card **Ads and your preferences**.
2. **Expect** the text: "Optional. Tell us what you'd like to see offers for, or never see. Without choices, ads are not personalized. Your content interests, follows and searches are never used for ads, and you keep full access whatever you choose."
3. Each of the 15 categories has a menu: **No preference / Interested / Don't show**. Set **Pets** to **Interested** and **Books, music & media** to **Interested**. Each choice saves at once; there is no save button.
4. These are kept apart from content interests (`ads.preferences`, never `social.member_topics`). You can check with **S3**: it shows what each account would be shown, and serves nothing.

### B2. No content ad on an official post (do this before B3)

1. Open the official welcome post: `/app/post/{welcome_post_id}`. The id comes from **S6**.
2. **Expect:** the post, and **no Sponsored card** under it.

This is the 20261227 safeguard: no content ads on official posts. It proves something only while campaign A is still available to this member, before the cap is reached in B5. S3 shows that A would otherwise be picked for a content slot.

### B3. A content-associated ad on a creator's post

1. From **Home**, open a post by **Review fixture creator 1** (`@review_fixture_c01`). The route is `/app/post/{id}`.
2. **Expect a card under the post:**
   * the header **SPONSORED · SHOWN WITH REVIEW FIXTURE CREATOR 1'S POST**;
   * the image, with your text alternative;
   * the headline and the text;
   * a button with your button label, which opens a new tab.
   * Under it: **Relevant · Not relevant · Hide this ad · Report ad**.
3. Choose **Why this ad**. **Expect:**
   * "You chose "Pets" in your ad preferences."
   * "Ads never use your content interests, follows, searches or anything sensitive. Change what you see in your ad preferences (Profile)."
   * the link **Don't show ads from Acceptance Pet Supplies (test)**. Don't press it yet.

   Pets is named, not Home & kitchen. Pets is the member's chosen category among the campaign's two. That one category is recorded for attribution (`matched_category`).
4. Keep the card on screen for a second: at least half of it visible for 1 second, with the tab in front. That records one **valid impression**.
5. Choose the button (the call to action). It opens example.com in a new tab: one **outbound click**, counted only after the view, and only once.

### B4. Two more, with feedback

1. Open a post by **Review fixture creator 2**. The same campaign shows. Choose **Relevant**. **Expect:** "Thanks. This helps keep ads relevant."
2. Open a post by **Review fixture creator 3**. The same campaign shows. Leave it visible for a second; do nothing else.

### B5. The frequency cap

1. Open a post by **Review fixture creator 4**.
2. **Expect: no Sponsored card.** Campaign A has been served 3 times today, its daily cap. Campaign B is feed-only, so nothing else can fill a slot under a post.
3. Reopening a post within 20 seconds also shows nothing: that is the slot spacing.

### B6. A general feed ad on Home

1. Go to **Home** (`/app`). Scroll past the first group of posts, the unseen posts from the Clique.
2. **Expect one card between that group and the rest of the feed**, with the header **SPONSORED · ACCEPTANCE PET SUPPLIES (TEST)**.
   * There is no creator name: a feed ad isn't associated with anyone's content, and its revenue is Splitpost's.
   * The posts around it are neither removed nor reordered.
3. **Why this ad:** "You chose "Books, music & media" in your ad preferences."
4. Choose **Not relevant**. **Expect:** "Thanks. This helps keep ads relevant."

### B7. Hide, then show again

1. Wait at least 20 seconds and reload Home. Campaign B shows again (its second serve today). Choose **Hide this ad**. The card disappears.
2. Reload Home. **No feed ad**: this campaign is hidden for this member.
3. Go to **Profile, Privacy, sharing and ads**. Under **Ads you hid**, the entry reads "Acceptance Pet Supplies (test): {campaign B headline}". Choose **Show again**.

### B8. Report

1. Wait 20 seconds and reload Home. Campaign B shows (its third serve).
2. Choose **Report ad**. The card disappears, and the campaign is hidden for this member again (it is listed under **Ads you hid**).
   * There is no reason form, and nothing goes to the moderation queue. See section 6.

**The member has now been served 6 ads today**, the per-member cap: A 3 of 3 and B 3 of 3. Nothing more can show today. You can confirm with **S5**.

### B9. Optional, on a later UTC day (still before Dec 1, 00:00 UTC if you want it in November's figures)

* **Excluding one category hides the whole campaign** (decision 1 in section 5). Set **Home & kitchen** to **Don't show**. Pets stays Interested. Run **S3**: campaign A no longer shows for the supporter's content slot. Open a post by Review fixture creator 5: no card. Set Home & kitchen back to **No preference**, wait 20 seconds and reopen the post: campaign A returns.
* **Hiding an advertiser.** On that ad, choose **Why this ad**, then **Don't show ads from Acceptance Pet Supplies (test)**. The card disappears. **Ads you hid** now lists **Acceptance Pet Supplies (test)**, and both campaigns stop for this member. Choose **Show again** to undo it.
* **Remove all ad preferences** clears every choice and every hidden ad. Ads then stop being personalized for this member; nothing else they can do changes.

These add impressions and feedback to the report. Record what you did, so the figures in C5 can be checked.

---

## 3. Part C: Splitpost (Control Center)

Sign in as yourself. You get to the Advertising page (`/app/advertise` is the advertiser's own page) in either of two ways:
* **Profile**, **Only you see this**, **Advertising** (`/app/ads`);
* **Control Center** (`/app/control`), the pill **Advertisers and campaigns**.

### C1. Review and approve the advertiser

1. On **Advertising**, under **Advertisers**, find the card **Acceptance Pet Supplies (test) PENDING**. It shows:
   * **Requested by @{your username} from their account**;
   * "Pet food and home supplies (staging test data). Solves: Hard to find good supplies quickly. Outcome: A well-stocked home with less effort."
2. The card doesn't show the categories, objective, customer needs, conversion action or website. Read them with **S2** before you approve. See section 6.
3. Tick **Meets the Advertising Policy: no deceptive financial claims, get-rich-quick schemes, guaranteed returns or predatory products, and not a regulated financial product (those wait for legal review).** **Approve** stays disabled until it is ticked.
4. Choose **Approve**. **Expect:** the status becomes **APPROVED**, and S2 shows `reviewed_at` and the review note.
5. **Optional, declining.** As the advertiser, send a second request from `/app/advertise`. The form is offered again after approval. Then choose **Decline** on it. **Expect:** it shows **DECLINED**, and the advertiser sees **Not approved** with "Does not meet the Advertising Policy". Declining an advertiser also pauses its active campaigns. Do this with a second request only, never the approved one.

The **Onboard an advertiser** form, further down, is the managed path for a business without an account. The fields are Advertiser name, Website, What they sell, Problem it solves, Desired customer outcome, Customer needs it meets, Campaign objective (Awareness / Website visits / Sign-ups / Sales), Conversion action, Eligibility limits (optional) and Commercial categories, then **Save advertiser**. Such an advertiser has no advertiser view. You don't need it here.

### C2. Upload the creative (Supabase dashboard)

1. Go to the Supabase dashboard, project `kpudeppgokpjhvaqrprn`, then **Storage**, bucket **ad-creatives**, and upload `acceptance-pets.png`.
2. **The limits**, enforced by the bucket (`20261209000000`):
   * JPEG, PNG or WebP images, or MP4 video;
   * at most 8 MB (8388608 bytes);
   * the file name may use letters, digits and `. _ / -` only, start with a letter or digit, and be at most 200 characters (`media_path` check).

   **Optional:** try a GIF, or a file over 8 MB. Storage should refuse it.
3. A video ad works the same way, with an MP4. It never autoplays. It plays muted with controls, and a play counts after 3 seconds of playback, after a valid view. A completion counts once. The report then shows **Video plays (3 s) / completions**.

### C3. Create the two campaigns

On **Advertising**, the **New campaign** form:

| Field | Campaign A | Campaign B |
|---|---|---|
| Advertiser (approved) | Acceptance Pet Supplies (test). Only approved advertisers are listed. | same |
| Campaign name | `Acceptance A: pets with creators' posts` | `Acceptance B: books in the feed` |
| Placement | **With creators' posts (shared revenue)** | **In the feed (Splitpost revenue)** |
| Starts / Ends (YYYY-MM-DD) | Leave the defaults: today (UTC) and 30 days on | same |
| Daily cap per member (1 to 3) | `3` | `3` |
| Simulated price ($) | `90` | `50` |
| Headline | `Supplies your pet will love` | `Books for pet lovers` |
| Text | `Staging test data. No real offer.` | `Staging test data. No real offer.` |
| Button label | `See the range` | `Browse` |
| Landing page | `https://example.com/` | `https://example.com/` |
| Creative | **Image**. Then **File (uploaded to the ad-creatives bucket)**: `acceptance-pets.png`. **Text alternative**: `A dog next to a bag of food` | **Text only** |
| Commercial categories (choose one or more) | Tick **Pets** and **Home & kitchen**. **Expect:** "2 chosen." | Tick **Books, music & media**. **Expect:** "1 chosen." |
| Content topics for contextual ads (never faith or health) | None. Faith & Spirituality and Health & wellness are not offered. | None |
| Allow a non-personalized fallback when nothing matches | Unticked | Unticked |

**Notes on the form:**
* **The simulated price is stored but used for nothing.** The revenue you attribute in C8 is entered separately.
* **There is no objective field on a campaign.** The objective belongs to the advertiser (Sales, from A1), and nothing in delivery or reporting uses it.
* **The categories hint:** "Approved categories only; sensitive ones are never offered. A member sees the ad if they chose any of these, and counts once however many they chose."

Choose **Save campaign (as draft)** for each. **Expect** a card for each:
* "{name} · Acceptance Pet Supplies (test) DRAFT";
* "{headline} · creators' posts · {start} to {end}" ("feed" for B);
* "Categories: Pets, Home & kitchen" (B: "Categories: Books, music & media");
* the buttons **Activate** and **Report**.

**Once saved, a campaign can't be edited from this screen**; save a new one instead. If a field is wrong, the message is the general "Something went wrong. Please try again."

### C4. Activate

1. Choose **Activate** on each card. **Expect:** **ACTIVE**, and the button becomes **Pause**.
2. Activation is refused in two cases: the advertiser isn't approved ("Approve the advertiser before activating a campaign."), or an image or video campaign's file is missing or the wrong type ("Upload the image or video to the ad-creatives bucket first (JPEG, PNG or WebP image, or MP4 video up to 8 MB).").
3. Run **S2**: both campaigns are `active`, and `creative_ready` is true. Then run **S3**: the supporter's content slot would pick A (match `preference`, matched "Pets"), its feed slot would pick B (matched "Books, music & media"), and your own account gets nothing.

Now do Part B.

### C5. The founder report: delivery, impressions, engagement and targeting

On **Advertising**, choose **Report** on campaign A. **Expect:**
* "Actual observations, aggregate only. Groups under 10 are withheld; nothing identifies a member."
* a three-step story;
* **Export report (CSV)**.

Campaign A after B3 to B8:

| Row | Expected |
|---|---|
| Eligible audience (chose a matching category) | fewer than 10 |
| Reach | fewer than 10 |
| Valid impressions | 3 |
| Outbound clicks | 1 |
| Click-through rate | 33.3% |
| Verified conversions | 0 (until C6) |
| Self-reported conversions (not verified) | none recorded (until C6) |
| Relevant / not relevant | 1 / 0 |
| Hidden / reported | 0 / 0 |
| By preference (impressions, clicks) | 3, 1 |
| By context (impressions, clicks) | 0, 0 |
| Not personalized (impressions, clicks) | 0, 0 |
| Chose Pets (impressions, clicks) | 3, 1 |
| Chose Home & kitchen (impressions, clicks) | 0, 0 |
| With creators' posts / in the feed | 3 / 0 |
| Advertiser satisfaction | not recorded (there is no screen to record it; section 6) |
| Revenue recorded (simulated) | $0.00 (until C8) |

* **The story reads:**
  * "3 valid impressions and 1 outbound clicks (33.3% click-through); 0 verified conversions."
  * "Too few impressions yet to compare preference-based and other delivery; treat differences as noise."
  * "Ask the advertiser for their conversion report so it can be verified."
* **The categories add up:** the category rows (3 + 0) equal **By preference** (3). Each served ad is attributed to one category only.

Campaign B:

| Row | Expected |
|---|---|
| Valid impressions | 3 |
| Outbound clicks | 0 |
| Relevant / not relevant | 0 / 1 |
| Hidden / reported | 1 / 1 |
| By preference / Chose Books, music & media | 3, 0 |
| With creators' posts / in the feed | 0 / 3 |

Its story flags negative feedback at more than 5% of impressions: "Review the creative and categories with the advertiser before extending the campaign." It says "3 members found it not relevant, hid it or reported it", but those are 3 feedback events from one member (section 6).

**Check the targeting, the attribution and the caps in SQL. No screen shows them.**
* **S4:** every served ad, with its match, its matched category, the creator it was shown with and its view, click and feedback.
* **S5:** the caps: at most 3 per campaign per member per UTC day, at most 6 per member per day, nothing closer than 20 seconds in one slot, and no click without an earlier view.
* **S6:** no ad on an official post.
* **S7:** ads earn no points.

### C6. Conversions (manual only)

On campaign A's report:

| Field | Value |
|---|---|
| Month | `2026-11` |
| Verified conversions | `1` |
| How they were verified | `Acceptance test: no real conversion (test data)` |
| Self-reported by the advertiser (optional) | `2` |

Choose **Record verified conversions**. **Expect:**
* "Conversions recorded."
* The report shows **Verified conversions 1** and **Self-reported conversions (not verified) 2**. The story's next step becomes "The audience who chose these categories is still small; consider contextual topics or a non-personalized fallback."
* The advertiser (A3) sees **Verified conversions 1** and **Conversions you reported (not verified) 2**.

Recording again for the same month replaces the figures.

**This is the whole conversion feature.** Conversions are numbers you type in after checking them with the advertiser. They are not detected, tracked or attributed by Splitpost (section 6).

### C7. Control Center monitoring

On **Control Center** (`/app/control`):

* **Health, "Ads (7 days)" (Actual):** "{n} impressions", with "{clicks} clicks · {hidden or reported} hidden or reported". After Part B, that's at least 6 impressions, 1 click and 2 hidden or reported, plus any other staging activity.
* **Operations, Operational switches, Advertising:** "Sponsored posts in Home and under posts."
  * **Optional:** enter a Reason, choose **Turn advertising off**, open a creator post as the supporter (no card), then **Turn advertising on**.
  * It takes effect at once, and each change is recorded under **Recent changes**.
  * While advertising is off, no ad is served at all, so nothing counts against the caps.
* **Activation, "Advertisers":** "{activated} of {denominator}". Your test advertiser counts as activated once it is approved and has an active campaign with one viewed impression. Advertiser activation includes test data.
* **Advertising, Commercial demand:** each category shows "fewer than 10" (only one member chose any).

### C8. Attribute the simulated revenue (on or after Dec 1, 00:00 UTC)

1. Run **S8** first to see the valid views by month, surface and creator. You need:
   * campaign A: `2026-11`, `content`, one view each for `review_fixture_c01`, `c02` and `c03`;
   * campaign B: `2026-11`, `feed`, 3 views, no creator.

   If the counts differ (a view that didn't register, or extra views from B9), work out the expected amounts from S8 instead of the table below.
2. Go to **Profile, My Split** and choose **Founder: review referrals and rewards** (`/app/split/review`). Note the five figures in **Reconciliation**: Revenue (net), Creators (content ads), Fan rewards pool, Splitpost (incl. feed ads) and Open pool.
3. On **Advertising**, open the **Report** on campaign A.
   * **Month:** `2026-11` (the default in December is last month).
   * **Simulated net revenue for the month ($):** `90`.
   * Choose **Attribute simulated revenue**.
   * **Expect:** "Attributed: $90.00 to creators' content (shared), $0.00 to the feed (Splitpost). Simulated." **Revenue recorded (simulated)** reads $90.00.
4. Campaign B: Month `2026-11`, amount `50`, **Attribute simulated revenue**. **Expect:** "Attributed: $0.00 to creators' content (shared), $50.00 to the feed (Splitpost). Simulated."
5. **Refusals (harmless: they change nothing):**
   * The same button again on A, November: "That campaign month already has its revenue recorded." Once per campaign and month.
   * Month `2026-12`: "That month is not over yet."
   * Your check 8 month (`2026-10` or `2026-09`): "That month is already closed."
   * Before Dec 1, `2026-11` also gives "That month is not over yet."
6. Back on **Referrals and rewards**, the Reconciliation should have moved by exactly:

   | Figure | Change |
   |---|---|
   | Revenue (net) | +$140.00 |
   | Creators (content ads) | +$36.00 |
   | Fan rewards pool | +$18.00 |
   | Splitpost (incl. feed ads) | +$86.00 |
   | Open pool | +$18.00 |

**How this comes out** (`app_founder_attribute_campaign_revenue` and `sim.split`):

* **Campaign A.** A campaign's net is first split between content and feed in proportion to its valid views. Campaign A had only content views, so all $90.00 is content.
  * The content share goes to each creator in proportion to the valid views of the ad shown with their posts. That's $30.00 each for c01, c02 and c03, recorded as three `content_ad` revenue entries.
  * Each entry splits **40% creator / 20% supporter pool / 40% Splitpost**, in whole cents. The creator and pool round down, and Splitpost takes the remainder. So each $30.00 is $12.00 / $6.00 / $12.00.
* **Campaign B.** Feed views only, so the whole $50.00 is one `feed_ad` entry with no creator, split 0 / 0 / 100%: all Splitpost.
* **Confirm the percentages yourself** with **S9**. It shows `sim.split` on $100.00 of each kind and the function's own definition: 4000 / 2000 / 4000 for content, 0 / 0 / 10000 for feed.
* **Every entry and the whole ledger add up:** run **S9** and **S10**.
* **The supporter pool is only allocated at a month close.** The $18.00 stays in the open pool.
* **No creator or supporter earnings from official content.** No impression names the official account, so no attribution can (S6). As a backstop, `sim.revenue_entries` refuses any entry that names it (`official_not_a_creator`).
  * **Optional, from a screen:** on **Referrals and rewards**, **Simulated revenue and month close**, choose Kind **Content advertising (shared)**, Creator username `splitpost` and Net amount `0.01`, then **Record simulated revenue**. **Expect** a refusal. The message currently reads "Splitpost's official account can't be added to a Clique or supported." (wrong wording; section 6). If it instead says the member wasn't found, rely on S0 and S6. Do this only if S0 shows `official_revenue_backstop` true.
* **The fixture creators can't sign in, so their side can't be seen in the app.** The creator's view would be **My Split, Your simulated creator share**, and **Insights, Monetization**. S9 shows the same: `review_fixture_c01` to `c03` each get $12.00 for November.

### C9. Don't close November as part of this

**Close the month (simulated)** for 2026-11 would allocate the **entire** open pool to whoever then holds approved, unsettled redeemable points. That includes the $18.00 from C8 and anything else still open. If nobody holds such points, the close is recorded with no allocation lines, and the pool carries forward.

Closing also blocks any further attribution for November. Leave November open unless you want to test the allocation on purpose. If you do, run S10 before and after.

---

## 4. SQL Editor queries (read-only)

**Rules for running these:**
* **The project:** run them in the Supabase dashboard, SQL Editor, on project `kpudeppgokpjhvaqrprn` only.
* **Read-only:** every query is a `select`. None writes. They call only functions that are `stable` or `immutable` (`ads.choose`, `ads.campaign_report`, `ads.creative_ready`, `ads.category_is_sensitive`, `sim.split`, `sim.open_pool_cents`, `social.is_official`), and those read but never write.
* **Times:** all in UTC. `show timezone;` should say `UTC`, the Supabase default. The daily caps use the database's day.

**S0. Preconditions**

```sql
select
  (select enabled from ops.feature_switches where feature = 'ads') as ads_switch_on,
  (select count(*) from ads.categories) as categories_expect_15,
  (select count(*) from ads.categories where ads.category_is_sensitive(slug, label)) as sensitive_on_list_expect_0,
  (select count(*) from social.official_account) as official_account_expect_1,
  exists (select 1 from pg_trigger where tgname = 'revenue_entries_not_official' and not tgisinternal) as official_revenue_backstop,
  (select coalesce(string_agg(to_char(month, 'YYYY-MM'), ', ' order by month), 'none') from sim.settlements) as closed_months,
  to_char(date_trunc('month', now() at time zone 'UTC'), 'YYYY-MM') as current_utc_month_not_attributable;

select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'ad-creatives';
```

**S1. Sensitive categories are refused** (the same test the targeting trigger applies)

```sql
select x.slug, ads.category_is_sensitive(x.slug) as refused
from (values ('dating'), ('gambling'), ('health'), ('religion'), ('crypto'), ('alcohol'), ('payday_loans'),
             ('pets'), ('home_kitchen'), ('books_media')) x(slug);

select conname, pg_get_constraintdef(oid) from pg_constraint where conname = 'categories_not_sensitive';
```

**Expect:** `refused` is true for the first seven and false for the last three, and the constraint exists.

**S2. Advertisers and campaigns**

```sql
select a.name, a.status, a.objective, a.categories, a.website, a.customer_needs, a.conversion_action,
       a.eligibility_notes, p.username as requested_by, a.requested_at, a.reviewed_at, a.review_note
from ads.advertisers a left join public.profiles p on p.id = a.requested_by
order by a.created_at desc;

select c.name, a.name as advertiser, c.status, c.placement, c.categories, c.context_topics, c.allow_general,
       c.daily_cap, c.starts_on, c.ends_on, c.price_cents, c.creative_kind, c.media_path, ads.creative_ready(c.id) as creative_ready,
       array(select unnest(c.categories) except select unnest(a.categories)) as categories_outside_onboarding
from ads.campaigns c join ads.advertisers a on a.id = c.advertiser_id
order by c.created_at desc;
```

**S3. Targeting preview: what each account would be shown right now.** It serves and records nothing.

```sql
with m as (
  select p.id, p.username from public.profiles p
  where p.username = 'review_fixture_supporter'
     or p.id = (select founder_user_id from ops.member_launch_settings limit 1))
select m.username, s.surface, c.name as would_show, pick.match, pick.matched
from m
cross join (values ('content'), ('feed')) s(surface)
left join lateral ads.choose(m.id, s.surface, null) pick on true
left join ads.campaigns c on c.id = pick.campaign_id
order by m.username, s.surface;

select p.username, x.category from ads.preferences x join public.profiles p on p.id = x.member_id order by 1, 2;
select p.username, x.kind, x.target from ads.exclusions x join public.profiles p on p.id = x.member_id order by 1, 2;
```

**S4. Every served ad** (delivery, targeting and the attributed category)

```sql
select c.name as campaign, i.surface, i.match, i.matched, i.matched_category,
       cr.username as shown_with_creator, m.username as member,
       to_char(i.served_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') as served_utc,
       i.viewed_at is not null as valid_view, i.clicked_at is not null as clicked,
       i.played_at is not null as video_played, i.feedback
from ads.impressions i
join ads.campaigns c on c.id = i.campaign_id
left join public.profiles cr on cr.id = i.creator_id
left join public.profiles m on m.id = i.member_id
order by i.served_at;
```

**S5. The frequency caps**

```sql
-- Per member, campaign and UTC day: never above the campaign's daily cap (3 here).
select m.username as member, (i.served_at at time zone 'UTC')::date as utc_day, c.name as campaign,
       c.daily_cap, count(*) as served, count(*) <= c.daily_cap as within_campaign_cap
from ads.impressions i join ads.campaigns c on c.id = i.campaign_id left join public.profiles m on m.id = i.member_id
group by 1, 2, 3, 4 order by 2, 1, 3;

-- Per member and UTC day: never above 6.
select m.username as member, (i.served_at at time zone 'UTC')::date as utc_day, count(*) as served, count(*) <= 6 as within_6
from ads.impressions i left join public.profiles m on m.id = i.member_id
group by 1, 2 order by 2, 1;

-- One per slot every 20 seconds, and no click without an earlier view (expect 0 and 0).
select
  (select count(*) from (select i.served_at - lag(i.served_at) over (partition by i.member_id, i.surface, i.post_id order by i.served_at) as gap
                         from ads.impressions i) g where g.gap < interval '20 seconds') as serves_closer_than_20s,
  (select count(*) from ads.impressions i where i.clicked_at is not null and (i.viewed_at is null or i.clicked_at < i.viewed_at)) as clicks_without_view;
```

**S6. Official content: no ads and no earnings**

```sql
select
  (select post_id from social.official_posts where kind = 'welcome' and withdrawn_at is null) as welcome_post_id,
  (select count(*) from ads.impressions i where social.is_official(i.creator_id)) as ads_on_official_posts_expect_0,
  (select count(*) from sim.revenue_entries r where social.is_official(r.creator_id)) as revenue_naming_official_expect_0;
```

**S7. Ads earn no Connection Points**

```sql
select (select points from sim.point_rules r where r.action = 'ad_view' and r.version = (select rule_version from sim.reward_settings)) as ad_view_points_expect_0,
       (select count(*) from sim.points_ledger where action = 'ad_view') as ad_view_entries_expect_0;
```

**S8. Valid views by month, surface and creator** (attribution preview, before C8)

```sql
select c.name as campaign, to_char(date_trunc('month', i.viewed_at at time zone 'UTC'), 'YYYY-MM') as month,
       i.surface, cr.username as creator, count(*) as valid_views
from ads.impressions i join ads.campaigns c on c.id = i.campaign_id left join public.profiles cr on cr.id = i.creator_id
where i.viewed_at is not null
group by 1, 2, 3, 4 order by 1, 2, 3, 4;
```

**S9. The attribution and its 40/20/40 split** (after C8)

```sql
-- The percentages, from the function itself: 4000 / 2000 / 4000 for content, 0 / 0 / 10000 for feed.
select 'content_ad' as kind, s.* from sim.split('content_ad', 10000) s
union all
select 'feed_ad', s.* from sim.split('feed_ad', 10000) s;
select pg_get_functiondef('sim.split(text, bigint)'::regprocedure);

-- One attribution per campaign and month; content plus feed equals the net.
select c.name as campaign, to_char(r.month, 'YYYY-MM') as month, r.net_cents, r.content_cents, r.feed_cents,
       r.content_cents + r.feed_cents = r.net_cents as adds_up
from ads.revenue_attributions r join ads.campaigns c on c.id = r.campaign_id
order by r.recorded_at;

-- The revenue entries the attributions wrote, each split three ways.
select c.name as campaign, to_char(e.month, 'YYYY-MM') as month, e.kind, cr.username as creator, e.net_cents,
       s.creator_cents, s.pool_cents, s.splitpost_cents,
       s.creator_cents + s.pool_cents + s.splitpost_cents = e.net_cents as adds_up
from sim.revenue_entries e
join ads.campaigns c on e.note in ('campaign ' || c.id || ' (content)', 'campaign ' || c.id || ' (feed)')
left join public.profiles cr on cr.id = e.creator_id
cross join lateral sim.split(e.kind, e.net_cents) s
order by e.id;

-- Each creator's content entry against their valid views (the content share follows the views).
select c.name as campaign, to_char(v.month, 'YYYY-MM') as month, cr.username as creator, v.views, e.net_cents as content_entry_cents
from (select campaign_id, creator_id, date_trunc('month', viewed_at at time zone 'UTC')::date as month, count(*) as views
      from ads.impressions where viewed_at is not null and surface = 'content' group by 1, 2, 3) v
join ads.campaigns c on c.id = v.campaign_id
left join public.profiles cr on cr.id = v.creator_id
left join sim.revenue_entries e on e.kind = 'content_ad' and e.creator_id = v.creator_id and e.month = v.month
                                and e.note = 'campaign ' || c.id || ' (content)'
order by 1, 2, 3;
```

**Expect:**
* Campaign A: three `content_ad` rows of 3000 cents, each 1200 / 600 / 1200, for `review_fixture_c01`, `c02` and `c03`.
* Campaign B: one `feed_ad` row of 5000 cents, 0 / 0 / 5000, with no creator.
* Every `adds_up` is true.

**S10. The whole simulated ledger reconciles** (the same figures as the Reconciliation card)

```sql
select sum(e.net_cents) as revenue_cents, sum(s.creator_cents) as creators_cents, sum(s.pool_cents) as pool_cents,
       sum(s.splitpost_cents) as splitpost_cents,
       sum(e.net_cents) = sum(s.creator_cents) + sum(s.pool_cents) + sum(s.splitpost_cents) as adds_up,
       sim.open_pool_cents() as open_pool_cents
from sim.revenue_entries e cross join lateral sim.split(e.kind, e.net_cents) s;

select c.name as campaign, to_char(v.month, 'YYYY-MM') as month, v.verified, v.self_reported, v.note
from ads.conversions v join ads.campaigns c on c.id = v.campaign_id order by 1, 2;
```

---

## 5. Outstanding advertising decisions (carried forward from PR #154)

PR #154 (UX-004-05, several categories per campaign) was merged on Nov 28. Its four founder decisions have no recorded answer in the repository.

| # | Decision | What the code does today | Recommendation |
|---|---|---|---|
| 1 | **Category exclusion.** Should excluding one of a campaign's categories still hide the whole campaign? | Yes. If a member sets any one of the campaign's categories to **Don't show**, the whole campaign is excluded for them (`ads.choose`: `x.target = any (c.categories)`), even if they chose another of its categories. The eligible audience is counted the same way. You can see it in B9. | **Keep it.** It is the protective reading of "Don't show": the member never sees an ad that touches a category they turned down. It is simple to explain in Why this ad. Revisit only if real advertisers show measurable lost reach. |
| 2 | **Retiring a category.** Is a way to retire one wanted? | Approval means being on the reviewed list (`ads.categories`). There is no approval or retired flag, and only a reviewed migration can add a category. Nothing removes one: preferences and impressions (`matched_category`) reference it. | **Not for the pilot.** The 15 categories are fixed and reviewed. If one ever needs retiring, add a `retired_at` in a reviewed migration. That would hide it from new preferences and new campaigns while keeping its history and reports. Decide when there is a real case. |
| 3 | **Campaign categories vs onboarding.** Should a campaign's categories be limited to the advertiser's onboarding categories? | No. The campaign form offers all 15, and the server checks only that each is on the list and isn't sensitive. **S2** shows `categories_outside_onboarding` for each campaign. | **Yes, limit them.** It matches the rule that audiences come from managed onboarding (ADV-02), and it makes your approval of an advertiser cover what its campaigns can target. It is a small server check in `ads.check_targeting`, plus filtering the form to the advertiser's categories. Until then, keep campaigns within the advertiser's categories by hand. In this journey they are. |
| 4 | **Release.** When should `20261226000000` go to member Production? | Held from member Production (`supabase/members-held-migrations.txt`), along with `20261225000000` (official account) and `20261227000000` (official safeguards). `20261227000000` redefines `app_ad_for` on top of `20261226000000` (it writes `matched_category`) and uses `social.is_official` from `20261225000000`. | **Release the three together, in order (25, then 26, then 27), as one UX-004 bundle,** once this acceptance and the SP-UX-004 acceptance pass and you approve UX-004 for member Production. Don't release `20261226000000` alone: `20261227000000`, the official-content safeguard, can't be applied without it. |

---

## 6. Not in the MVP, and other gaps

These are parts of the journey you asked for that the code does not implement, or does only partly. None of them is a step above.

**The advertiser**
* **Self-serve advertising.** An advertiser can send a request and, once approved, see their campaigns and an aggregate report. They cannot create, edit, pause or end a campaign, choose categories for a campaign, upload a creative, set a budget or record conversions. Splitpost does all of that (managed onboarding). `docs/ADVERTISING.md` lists self-serve advertiser accounts as deferred.
* **No notification on approval or decline.** The advertiser sees the status only by opening **Advertise with Splitpost** again. They can't withdraw a pending request.
* **Creative upload in the app.** Creatives are uploaded in the Supabase dashboard (Storage, `ad-creatives`). There is no in-app upload, editing, preview or separate creative review. Activating the campaign is the approval.
* **Objectives don't change anything.** The objective (awareness, traffic, sign-ups, sales) is recorded on the advertiser. Delivery, the reports and the story ignore it, and there is no objective on a campaign.
* **On staging, the advertiser's breakdown can't be seen.** Every advertiser figure under 10 is withheld, including the per-category rows. With one member who can sign in, the advertiser's report reads "fewer than 10" throughout. The per-category rows appear only for a campaign with two or more categories.

**The member**
* **Report ad** records feedback and hides that campaign for the member. It has no reason form, creates no moderation report and doesn't reach the moderation queue. You see it only as a count: the report's **Hidden / reported** row and Control Center's "hidden or reported".
* **Contextual ads can't be shown with fixture data.** Fixture posts have no topic, and the fixture creators can't sign in to set one. Contextual matching and the faith and health exclusion are covered by the automated journey (`e2e/advertising-journey.e2e.cjs`), not by this staging walkthrough.
* **The creator's view can't be seen.** The fixture creators can't sign in, so their **My Split, Your simulated creator share** and **Insights, Monetization** ("Ads shown with your posts") can't be viewed; S9 shows the same figures.

**Splitpost (Control Center)**
* **Conversions.** There is no conversion tracking: no pixel, postback, tagged link or automatic attribution. "Conversions" are the founder's manual entries per campaign and month: verified, plus a self-reported figure kept apart. Clicks are outbound clicks only.
* **Managing campaigns from the screen.** You can't edit a saved campaign, set it to **completed**, or delete it. Activate and Pause are the only status buttons, although the server accepts edits and `completed`. A wrong field gives the general "Something went wrong. Please try again." instead of the server's reason.
* **The advertiser card is incomplete.** It shows the name, the status, who requested it, what they sell, the problem and the outcome. It leaves out the categories, objective, customer needs, conversion action, eligibility notes and website you are approving. Use **S2**.
* **Advertiser satisfaction** (1 to 5) has a database function but no screen. The report always reads "not recorded".
* **Caps and targeting have no screen.** Frequency caps, the per-impression match and matched category, and the 20-second spacing are visible only in SQL (S3 to S5).
* **Revenue is attributed by hand.** It comes only from your manual "simulated net revenue for the month". The campaign's **Simulated price** isn't used, and there are no budgets, pacing, bids, invoices or payments. A month can be attributed only after it ends, and impressions can't be backdated on staging.
* **The story's wording.** "N members found it not relevant, hid it or reported it" counts feedback events, not distinct members.
* **The wrong error message.** The official revenue refusal reads "Splitpost's official account can't be added to a Clique or supported." (`src/app/api.ts`). It should say the official account never receives a creator share.

---

## 7. Record the result

Record in `docs/ACCEPTANCE-CHECKLIST.md`, with the date (UTC) of each part:
* A1 to A3, B1 to B8 and C1 to C8 pass or fail;
* the S0 to S10 results;
* anything that differed, with its S4 row.

Then, in this order:
1. Leave November 2026 open (C9).
2. Pause both test campaigns on **Advertising** if you don't want them serving further.
3. Run the fixture **remove** only after #151 is merged.
