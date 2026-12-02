# UX-47: founder advertising creation and management (assessment)

SP-UX-002, read-only assessment, December 2, 2026. Priority P1 (pilot
monetization validation). Baseline: branch `claude/sp-ux-002-assessment`
(`c5ac085`), Production `main` `e302159`, M4 branch `claude/sp-ux-002-m4`
(`7752670`). Nothing was changed: no app code, migration, database or switch.
Line numbers are from these commits.

## 1. Summary

* **The engine is complete; the founder journey has gaps.** The IP-7 engine
  (`ads.*`, 9 tables) already covers advertisers, campaigns, image and MP4
  creatives, categories, rules-based matching, both placements, frequency
  caps, Sponsored labelling, measurement, aggregate reports and simulated
  40/20/40 attribution. The founder page `/app/ads` (Settings → Advertising,
  `src/app/ads.tsx:771`) can already create an advertiser and a campaign,
  activate it, pause it, see its report and attribute revenue, all with no SQL.
* **The gaps are small and mostly frontend.** There is no preview. You can't
  edit a saved campaign, resume it under that name, or end it. The creative
  is uploaded in the Supabase dashboard, not the Control Center. There is no
  total delivery limit: "budget" is only a simulated price, with a cap of 1
  to 3 ads a day per member.
* **Ads go into Home on the client, not the server.** `HomeFeed` renders one
  `<AdSlot surface="feed" />` between the Clique group and the rest
  (`src/app/pages.tsx:310`). The feed functions don't touch ads, so M4's
  `app_home_feed_page` doesn't bypass them. It only has to keep that slot
  when Home switches to the new function (section 3).
* **Policy is the real gate.** Member Privacy Notice 1.0-interim §4 says
  advertising is off and promises a new version before it's turned on. Terms
  §6 lists advertising as "not available". Counsel classification (b) keeps
  advertising off until targeted advice is taken.
* **Recommendation:** build options A and B (section 4, about 4 developer-days)
  for Dec 8 integrated verification, and accept them on staging Dec 17–19.
  Launch Dec 23 with `ads` **off** in Production. The founder switches on one
  controlled campaign after the policy versions are published and accepted.
  The earliest date is pilot week 2 (around Jan 5).

## 2. Founder journey, end to end

| # | Step | Status | Where |
|---|---|---|---|
| 1 | Identify the advertiser (managed onboarding, approval with policy confirmation) | **Works** | `ads.advertisers` (`20261208000000_advertising.sql:94`); `app_founder_save_advertiser` :534, `app_founder_review_advertiser` :570; UI `AdvertiserForm` `ads.tsx:415`, approve with Advertising Policy checkbox `ads.tsx:821-858` |
| 2 | Create campaign: name, headline, description, CTA, https destination | **Works** | `ads.campaigns` `20261208…:114` (length and https checks); `app_founder_save_campaign` `20261209000000_ad_creatives_and_caps.sql:281`; `CampaignForm` `ads.tsx:474` |
| 3 | Image or MP4 creative | **Partial** | Bucket `ad-creatives` (public, 8 MB, JPEG/PNG/WebP/MP4) `20261209…:86`; `ads.creative_ready` :129 blocks activation without the file. The file is uploaded in the **Supabase dashboard** and then picked in the form (`ads.tsx:551-575`). There's no in-app upload |
| 4 | Commercial interest categories | **Works** | 15 reviewed categories `20261208…:64`; sensitive ones refused (`ads.check_targeting` :139; stronger in held `20261226000000`). UI `Picks` `ads.tsx:585` |
| 5 | Approved placement (content / feed / both) | **Works** | `campaigns.placement` check :119; select `ads.tsx:527` |
| 6 | Dates | **Works** | `starts_on`/`ends_on` (`campaigns_dates`); `ads.choose` filters by date |
| 7 | Budget / delivery limits | **Partial** | Only `daily_cap` (1–3 per member a day, `20261209…` constraint) and `price_cents` (a **simulated** fixed price that nothing enforces). There's no total impression or reach limit and no pacing |
| 8 | Preview | **Missing** | No preview. The member card is built inside `AdSlot` (`ads.tsx:37-196`), which records an impression when it loads |
| 9 | Save draft | **Works** | Insert defaults to `status = 'draft'`; the button reads "Save campaign (as draft)" `ads.tsx:604` |
| 10 | Publish | **Works** | "Activate" → `app_founder_set_campaign_status(…, 'active')` `20261209…:320`. It needs an approved advertiser and a ready creative |
| 11 | Pause / resume | **Partial** | Pause `ads.tsx:890`. Resuming means clicking "Activate" again (`ads.tsx:885`), which isn't labelled Resume |
| 12 | End | **Missing (UI)** | `completed` exists in SQL but has no button. Nothing stops `completed → active`. After `ends_on`, delivery stops but the status stays `active` |
| 13 | Edit a saved campaign | **Missing (UI)** | `app_founder_save_campaign` accepts `id`, but the UI only creates. Nothing in SQL prevents editing a live campaign |
| 14 | Review performance | **Works** | `ReportView` `ads.tsx:644`, `app_founder_campaign_report` → `ads.campaign_report` (`20261211000000_unified_onboarding.sql:323`), CSV export |
| 15 | Verified conversions, advertiser satisfaction | **Works (manual)** | `app_founder_record_conversions` (`20261210000000_intelligence.sql`), self-reported conversions kept apart; `ReportView` form |
| 16 | Content attribution → simulated allocation | **Works** | `app_founder_attribute_campaign_revenue` `20261208…:818`. It splits by valid impressions (content vs feed). The content share goes to creators by the valid impressions served with their posts and enters `sim.revenue_entries` → 40/20/40. The feed share goes to Splitpost. Only a **finished, open** month, so December can be attributed from Jan 1 |

### Member-side delivery

| Item | Status | Where |
|---|---|---|
| Switch | **Works** | `ads.choose` serves nothing unless `ops.feature_on('ads')` (`20261212000000_privacy_and_switches.sql:133,144`). Staging seeds it on (:29). Production is **off**, 0 campaigns (`docs/SP-UX-001-PRODUCTION-RELEASE.md:195`) |
| Matching | **Works** | `ads.choose`: a declared preference first, then a non-sensitive post topic (content only), then non-personalized if allowed. Content interests and follows are never read. Fair rotation. Exclusions are respected |
| Frequency | **Works** | 6 a day per member, 3 a day per campaign, one per slot every 20 s, under an advisory lock (`app_ad_for`, `20261214000000_release_hardening.sql:169`) |
| Feed placement | **Works** | One slot on Home, `pages.tsx:310`. It's additive and never removes or reorders a post (test `app.test.tsx:6969`, "Home shows one feed ad between sections without removing posts"). With no Clique group, the ad sits above the first post |
| Content placement | **Works** | `PostPage` only, never on your own post (`pages.tsx:1057`). Not under feed cards |
| Label and controls | **Works** | "Sponsored · shown with {creator}'s post", or the advertiser name. "Why this ad". Relevant, Not relevant, Hide, Hide advertiser, Report. `rel="noopener noreferrer sponsored"` (`ads.tsx:118`) |
| No rewards | **Works** | `ad_view` 0. Ad events never touch the ledger (Rewards Rules 1.1 table) |
| Server regression | **Works** | `supabase/tests-local/280_ad_placement_attribution.sql` (feed and content, switch) |

### Intelligence metrics

| Metric | Status | Source (`ads.campaign_report`) |
|---|---|---|
| Impressions (valid: 50% visible for 1 s) | **Works** | `impressions`. Client rule `ads.tsx:64-99` |
| Unique reach | **Works** | `reach` (distinct viewers; under 10 withheld) |
| Clicks, CTR | **Works** | `clicks` (only after a view), `ctr` |
| Video engagement | **Works** | `video_plays` (3 s), `video_completions` |
| Delivery | **Partial** | `served`, content vs feed, by match. **No** delivery against a limit, no daily trend |
| Interest relevance | **Partial** | `relevant`/`not_relevant`/`hidden`/`reported`, by match. The per-category split is only in held `20261226000000` (not on Production) |
| Content-associated revenue attribution | **Works** | `simulated_revenue_cents`, attribution result `ads.tsx:752-760` |
| Simulated creator and fan allocations | **Partial** | They flow into `sim.split` and creators' My Split. There's no per-campaign creator/fan breakdown on the campaign report |
| Actual vs simulated | **Works** | `kind: 'actual observations'`; money labelled "(simulated)" |
| No fabricated conversions/revenue | **Works** | Conversions are manual (verified, with a note) and self-reported apart. Revenue appears only when the founder records it |

## 3. Home feed integration point (for M4)

Today, `HomePage` renders `<HomeFeed filter="all" withStrip withAd cliqueFirst />`
(`pages.tsx:186`). `HomeFeed` builds `rest = mergeFeed(feed.data, resurfaced.data, groupIds, true)`
(`pages.tsx:216`) and renders:

```
{group (Clique-first posts)}
{(withComposer || withAd) && feed.data && rest.length > 0 && <AdSlot surface="feed" />}   // pages.tsx:310
<PostList posts={feed.data} … loadOlder={(before) => api.feed(before, filter)} />
```

`AdSlot` calls `app_ad_for('feed')` on its own. `app_feed_items_page` and
M4's `app_home_feed_page` return posts only, so **the server never inserts
ads**. M4's commit so far is SQL only (`20261231700000_home_feed_reposts.sql`).
It doesn't touch `app_ad_for` or `ads.*`. `app_features()` keeps the `ads` key
(:81).

What M4's frontend change must do:

1. Change `api.feed` (`api.ts:2613`) to call `app_home_feed_page`, and keep
   the `HomeFeed` JSX slot at `pages.tsx:310` unchanged. The ad stays one
   element **between** sections, outside the post list. It is never a row in
   the page, so it never takes a post's place or shifts the cursor.
2. Keep the condition using the new card list: render the slot only when at
   least one non-Clique card exists (`rest.length > 0` on the new rows).
3. Don't add a slot per page of "load older" or per repost card. That would
   be a new placement, which isn't allowed.
4. Keep `app.test.tsx:6969` passing against the M4 fixtures, and extend it
   with one reposted-card case. No SQL change is needed for ads.

## 4. Smallest implementation

**A. Frontend only, no migration (about 2 days).** This is all in `src/app/ads.tsx`:

* **Lifecycle buttons**, mapped onto the existing statuses. Draft → **Publish**
  (`active`). Live → **Pause** (`paused`). Paused → **Resume** (`active`).
  Draft/live/paused → **End** (`completed`, with a confirmation). Show "Ended
  (dates passed)" when `ends_on < today`. All of these use
  `app_founder_set_campaign_status`.
* **Edit** a draft or paused campaign: reuse `CampaignForm` with `id`
  (`app_founder_save_campaign` already updates).
* **Preview**: split a pure `AdCard` out of `AdSlot` (no `adFor`, no events)
  and render it from the form state. Show both the feed variant and the
  "shown with {creator}'s post" variant, with the Sponsored label and the
  public media URL from `getPublicUrl` (`api.ts:3670`). Nothing is recorded.
* **Performance**: in `ReportView`, add delivery against the limit, a
  plain-language "actual" vs "simulated" legend, and a link to the creator
  and fan allocation in the monthly economics view.

**B. One small migration, independent of held migrations (about 1.5 days
with tests).** Use the next free version after M4 (for example
`20261231800000_ad_pilot_controls`):

* `ads.campaigns.impression_limit integer null check (> 0)`: a total
  served-ad limit that acts as the delivery budget. `app_founder_ads` returns
  it through `to_jsonb(c)`, so nothing else changes.
* Replace `ads.choose` (last defined in `20261212000000`, **not held**) to
  leave out a campaign once `count(served) >= impression_limit`.
* Replace `app_founder_save_campaign` (last in `20261209000000`) to accept
  the limit, and to refuse changes to creative and targeting while
  `status = 'active'` (pause first).
* Replace `app_founder_set_campaign_status` (last in `20261209000000`) with
  allowed transitions: draft→active, active↔paused, any→completed, and
  `completed` final. Publishing must also refuse an `ends_on` in the past.
  Add an append-only `ads.campaign_status_events` (who, when, from, to).
* **Don't touch** `app_ad_for` or `ads.campaign_report`. Their latest
  definitions are in the held `20261226000000`/`20261227000000`, so changing
  them would tie this migration to held work. Delivery against the limit is
  computed on the client from `served` and `impression_limit`.
* Each needs: a local behaviour test, a staging check, a rollback script, a
  checksum, and a `members-independent-migrations.txt` entry.

**C. In-app creative upload (optional, about 1.5 days plus a Production
function deploy).** Add a founder-only "ad creative" mode to the post-media
Edge Function (the service role writes to `ad-creatives`), then upload from
the form. Until then, the founder uploads once in the Supabase dashboard.
That's no SQL, but it happens outside the Control Center.

**Minimum viable alternative (A only, about 2 days).** Image or text creative,
lifecycle and preview from the Control Center. The limit comes from dates, a
per-member cap of 3 a day and manual pausing. Measurement is impressions,
reach, clicks and CTR. It still validates relevance and engagement with real
observations. What it can't support is any statement about delivery against
a budget or price per impression, because nothing caps total spend. Any
simulated revenue the founder records then rests on a negotiated flat price,
not delivered volume.

## 5. Privacy and policy

| Document | Today | Change needed before `ads` is on in Production |
|---|---|---|
| Member Privacy Notice 1.0-interim §4 (and SP-UX-002 1.1 draft §4) | "Advertising is switched off… We will publish a new version of this notice before advertising is turned on." §2: commercial preferences "not used while advertising is off" | **A new version (1.2) with an Advertising section.** Cover: matching from optional commercial preferences, the topic of the post being viewed, or non-personalized ads. Never content interests, follows or sensitive data. Measurement per served ad (served, viewed, clicked, video play and completion, feedback), kept per member in `ads.impressions` for frequency caps and reporting. Advertisers get aggregate reports only, with groups under 10 withheld. Ads are labelled Sponsored and name the creator. No sale of data. State retention and the member controls. The counsel draft `docs/policies/PRIVACY-NOTICE-MEMBER-DRAFT.md` §4 has usable wording, minus "country and language", which isn't implemented |
| Terms of Service 1.0-interim §6 | Advertising is "not available during early access" | Amend: ads may appear, labelled Sponsored, never in place of posts, and earn nothing for viewing. Material, so members re-accept in the app (`20261231200000`) |
| Rewards Rules 1.1-interim | Viewing or clicking ads earns 0. Creators see their simulated ad share | No change ("advertising is off" in the intro needs one line) |
| Community Standards 1.0-interim §12 | Members must disclose paid promotion | No change. Sponsored content comes only from managed campaigns |
| Advertising Policy | DRAFT v0.1, not in force, not in the interim set | Publish an interim 1.0 (founder-approved, labelled not reviewed by counsel) covering prohibited and restricted categories, creative standards, targeting limits, frequency and simulated settlement. The approval checkbox already cites it |
| Counsel classification (b) | External advertising stays off until questions 6–8, 20–22, 24, 25 and 39 are answered (`QUESTION-CLASSIFICATION.md:47`) | **The founder must either get targeted advice or record a decision** that a simulated, founder-managed pilot campaign may proceed on the interim texts |

## 6. Activation dependencies

* **Switch:** `ads` is off in Production. Only the founder changes it, in the
  Control Center (`app_founder_set_switch`, reason recorded).
* **Config:** `config/member-production.json` has **no ads approval**, and
  `supabase/tests-members/001_member_production.sql` doesn't check `ads`.
  Recommended, as a small PR: add `adsApproved: false` with a 001 check that
  fails if the switch is on or a campaign is `active` while it's false.
  Update the key-set assertion in `scripts/members-workflows.test.mjs:175`.
* **Migrations:** `20261208`–`20261214` are on Production. Multi-category
  reporting (`20261226000000`) and official safeguards (`20261227000000`) are
  held. Pilot campaigns work without them (categories are already "any of").
  Option B must stay independent of them.
* **Founder authorizes:** (1) privacy notice 1.2 and the Terms amendment, with
  re-acceptance; (2) interim Advertising Policy 1.0; (3) the counsel
  decision; (4) `adsApproved: true`; (5) the advertiser, campaign and
  simulated price; (6) the switch on, with a reason.
* **Self-service:** `/app/advertise` (`app_request_advertising`) and
  `app_my_campaign_report` already let a member *request* advertising and
  read an approved campaign's aggregate report. That's intake routed to
  founder approval, not campaign creation, but it conflicts with
  "founder-managed only". Hide the route for the pilot, or record it as
  accepted.

**Staging test plan:**
1. Create and approve an advertiser.
2. Create a draft with an image and a feed+content placement. Preview both
   variants.
3. Publish. A matching member sees one feed ad on Home and one under someone
   else's post, labelled Sponsored. Nothing appears on their own post.
4. Check the caps: 3 per campaign, 6 a day, 20 s spacing. Check the
   impression limit stops delivery (B).
5. Pause, then confirm nothing is served. Resume. End, then confirm
   republishing is refused (B).
6. Hide the advertiser, then confirm nothing more is served.
7. Check the report: impressions, reach (under 10 withheld), clicks, CTR,
   and video plays and completions for an MP4.
8. Switch off, then confirm nothing is served.
9. Record a verified conversion. Attribute a closed test month, then check
   the creator's My Split and the 40/20/40 entries.
10. Re-run `e2e/advertising-journey.e2e.cjs`, `e2e/stakeholder-advertiser.e2e.cjs`
    and `280_ad_placement_attribution.sql`. Run M4 Home with the slot.

## 7. Risks

| Risk | Mitigation |
|---|---|
| M4's Home change drops or duplicates the feed slot | Section 3 rules. Keep `app.test.tsx:6969` |
| An ad at the top of Home when there's no Clique group feels like it displaces content | It's additive (no post removed or moved). Founder to confirm, or render only after at least one post |
| Ads switched on before policy texts are published | `adsApproved` guard (section 6) |
| An edited live campaign changes creative mid-flight | Option B edit lock |
| Over-delivery with no total limit | Option B `impression_limit`, or manual pause (minimum alternative) |
| December revenue can't be attributed until Jan 1 | Expected (finished month only). The pilot report shows actual observations first |
| Small pilot: most counts fall under 10 and are withheld | Expected. Report served and impressions in total. Don't present lift claims |

## 8. Acceptance criteria

1. The founder completes advertiser → draft → preview → publish → pause →
   resume → end → report → attribution entirely in the Control Center, with
   no SQL. The only outside step is the dashboard creative upload, unless C
   is done.
2. Members see at most one feed ad on Home and one under someone else's
   post, labelled Sponsored with "Why this ad". The caps hold, no post is
   removed or reordered, and no points are earned.
3. The report shows impressions, reach, clicks, CTR, video plays and
   completions, delivery (and delivery against the limit with B) and
   relevance, labelled actual. Revenue and allocations are labelled
   simulated. No conversion appears without a founder record.
4. With the switch off, nothing is served. Production stays off until all
   six authorizations in section 6 exist.

## 9. Effort and schedule

| Work | Effort | Fits |
|---|---|---|
| A frontend (lifecycle, edit, preview, report) | about 2 days | Dec 3–5, in Dec 8 integrated verification |
| B migration plus tests | about 1.5 days | Dec 4–8 (tight), or the first fix window before Dec 17 |
| M4 slot preservation | under 0.5 day (part of M4's frontend) | Dec 8 |
| Policy texts (notice 1.2, Terms, Advertising Policy 1.0) | about 1 day drafting, plus founder review | Draft by Dec 12, decision at Dec 17–19 acceptance |
| C in-app upload | about 1.5 days plus a function deploy | After launch |

The impact on the schedule is low if A and B start by Dec 4. Neither touches
the held migrations or the economy. **Recommendation:** do A and B before
Dec 8, with policy drafts in parallel. Accept the full journey on staging
Dec 17–19. Launch Dec 23 with ads **off**. Switch on one founder-managed
campaign in pilot week 2 (around Jan 5), once the founder authorizes policy
and approval. If B slips, run the minimum viable alternative (A only), with
a flat simulated price and manual pausing, and say plainly that delivery
against a budget wasn't validated.
