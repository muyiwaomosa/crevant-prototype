# D4 · Technical impact assessment

SP-UX-002 v1.3. **Revised December 9, 2026 for the founder decisions** ([register](00-DECISION-REGISTER.md)). What each requirement changes in the application, the database, privacy, Connection Points, performance and tests. Every change sits behind its own feature switch (`ops.feature_on`) so it can be turned off without a deployment. No new service, infrastructure or recurring cost is needed anywhere.

## 1. Summary

| Area | App | Database | New switch | Risk |
|---|---|---|---|---|
| Back navigation and kept place | Router helpers, URL state, list cache | None | `ux13_navigation` | Low |
| Post component, view overlay, public tags | `PostItem` rework, retire 3 duplicates | One read function for public post topics | `ux13_post_layout` | Low |
| Topics: 3 per post, across categories | Composer, `MAX_POST_TOPICS` | Replace the label-setting function | `ux13_three_topics` | Medium |
| Taxonomy tx-0.3 | None directly | Load and activate (existing loader) | n/a (version activation) | Low |
| My Interests | New screen replacing Tune For you | New member-only interests table, additive copy | `ux13_my_interests` | Medium |
| Discover sections, See All, unified search | New layout, topic routes | One search function across kinds | `ux13_discover` | Low |
| Home recommendations, coverage and reach | Feed rendering, labels, Follow on suggestions | Feed function tiers, coverage and reach tables, suspension job | `ux13_home_suggestions` | **High (policy)** |
| Header, Clique strip, profile | Layout | None | `ux13_layout` | Low |
| Quick Feedback and status | Header entry, form, My feedback | Extend `ops.feedback` types and statuses | `ux13_feedback` | Low |
| Feedback recognition (50 points) | Status display, Recognized line in My Split (reused) | New non-redeemable point action, award record, caps | `feedback_recognition` | Medium (economic, no redeemable change) |
| Community Champions | My Split page | Period totals, member preference | `community_champions` | **High (privacy)** |
| Metrics | None | Server-side events only | n/a | Low |

## 2. Home recommendations, coverage and reach (3.1, 3.2; decision 1)

**Today.** The Home feed function returns unseen Clique posts (7 days, cap 20), then followed posts newest first, with reposts by followed members placed once. Every eligible followed post reaches every eligible follower by construction, asserted by tests, but not measured in Production.

**Approved order.** The feed is built in four tiers. Tiers 1 to 3 are exactly today's content, now in a fixed priority:

1. Unseen Clique posts.
2. Posts from followed creators, newest first.
3. Reposts by followed members (each original once).
4. Interest-based recommendations.

**Mixing rule.** When a member has enough relationship content (at least 4 eligible posts in tiers 1 to 3 on the page), at most **1 recommendation in every 5 positions**, never inside the unseen Clique block. The cap is a setting (`home_rec_every_n`, default 5), so you can change it without a deployment.

**Cold start.** When a member has fewer than 4 relationship posts, relationship posts still come first, then labelled recommendations below them under a "Picked for you" divider (or "More from your interests" once some relationship content exists), up to one page. The candidates are interest matches first, then popular posts from the last 7 days. Each suggestion has a **Follow** button, so new members build relationships from Home; once they follow, that creator's posts move into tier 2. A short welcome line explains this. Prototype: Tweaks › member = new.

**Candidates.** Posts from the last 7 days whose topics match the member's interests, from creators the member doesn't follow, excluding sample, official and muted accounts, posts already seen, and anything under moderation. The existing emerging-creator rules pick among them: at most 2 per creator per day of feed, at least 1 in 3 from a new creator.

**Labels and controls.** Every recommendation says why ("Suggested for you · because you like Football", or "Popular on Splitpost · suggested while you find people to follow"). High-sensitivity reasons are shown only to the member and never name a problem. Members switch recommendations off in My Interests; "Show fewer posts like this" removes that topic for 30 days.

**No displacement.** Recommendations are added to a page; they never remove, reorder or push out a followed post. The page grows instead. This is what makes 100% coverage achievable.

### Coverage and reach are different measures

| | Distribution coverage | Member reach |
|---|---|---|
| Meaning | Eligible followed posts the feed function served into each eligible follower's Home within 7 days | Eligible followers who viewed the post within 7 days |
| Controlled by | Splitpost | Members |
| Commitment | **100%, unchanged** | None; watched for harm |
| Already defined in | SP-TA-001 technical assessment ("Coverage ... target 100%. Reach ... Always reported separately.") | Same |

**Measurement.** A small server-side table records, per day and per followed post: eligible followers, followers it was served to (written by the feed function as ids only, no extra client calls) and followers who viewed it (from existing view records). The existing nightly cron rolls it up by creator cohort (new, established) for the founder dashboard. It runs for a full week with recommendations off before they are switched on, to set the baseline.

**Automatic suspension** (thresholds for approval, [register §1](00-DECISION-REGISTER.md)):

* **Coverage:** any eligible followed post not served because of the recommendation path switches `ux13_home_suggestions` off for everyone at once and alerts you. Zero tolerance, because by design it cannot happen without a defect.
* **Reach:** during rollout 10% of members keep recommendations off as a comparison group. If 7-day followed-post reach for members with recommendations falls more than 10% (relative) below the comparison group for 3 consecutive days (each day needing at least 500 follower-post pairs per group), recommendations switch off and come to you. More than 5% for 3 days raises a warning only.
* Both thresholds are settings. Turning recommendations back on after a suspension needs your approval.

**Documents:** dated notes now sit in DISCOVERY.md, RELATIONSHIPS.md, CONSTITUTION-DRAFT §3.2, SP-DESIGN-001 and SP-UX-001 (reversal R3). The current-behavior text is rewritten in the same change that ships the feature.

## 3. Post component, views and tags (4.2 to 4.5)

* `PostItem` (`src/app/components.tsx:128`) becomes the only post renderer, with `size="full" | "preview"`. Retire `PostTile` (`src/app/tiles.tsx:49`, unused), move the older `src/pages/*` screens onto it or retire them with their routes, and keep one repost line.
* Order changes to media, then caption, then tags. Purely presentational.
* **Share and Save are reuse, not new work.** They already render only in the bottom bar (`src/app/components.tsx:347`), never over media. The requirement is met by keeping that bar as it is.
* `PostViewsButton` moves from the bar into the bottom-left corner of the media (decision 2); on your own posts it still opens Insights, so creator Insights are preserved. The data source (`app_post_viewer_counts`), the threshold of 5 and the switch `post_viewer_counts` are unchanged. Qualified views remain private.
* Public tags: a read function returns a post's chosen topic ids and labels to any member who can see the post. It reads the creator's label record, returns only topics (never the purpose or private creator fields) and respects post visibility. Labels for high-sensitivity topics are shown on the post (the creator chose them for their own content) but stay excluded from ads and audience analytics.
* Topic pages: new routes `/app/topics/:interest` and `/app/topics/:interest/:topic`, reading posts by topic id (indexed already through the label table; we'll confirm the index in Wave 2 and add one if missing).

## 4. Three topics, across categories (4.6, 5.2)

* `MAX_POST_TOPICS` 2 → 3 in `src/app/api.ts:747` and the message "Choose up to 3 topics."
* A new migration replaces the label-setting function from `20270117000000_creator_post_labels.sql`: cardinality check 2 → 3; the "all topics beneath one subject" rule becomes "each topic active and selectable"; the post's subject becomes the first topic's interest (the primary). Existing posts with 1 or 2 topics stay valid.
* Implied categories are derived, not stored: a topic's parent is always known from the taxonomy, so nothing is double-counted.
* Tests: `supabase/tests-local/650_creator_post_labels.sql` gains cases for 3 topics, cross-category topics and the 4-topic refusal.

## 5. Taxonomy tx-0.3 (5.1, 5.2)

Load and activation use the existing loader and founder SQL (D3). No schema change. New topics are `proposed` in the draft and `active` in the activated copy. `src/app/topicIcons.ts` keys stay on the 22 interests, so icons need no change.

## 6. My Interests (2.1)

* New table, for example `social.member_interest_nodes (member_id, node_id, consented_at, created_at)`, readable and writable only by the member (row-level security), with rate limits like `makeYours.tsx` today.
* One-time additive copy from `social.member_topics` by legacy slug. The old table stays and is still written until every reader has switched; then it is frozen, never dropped in this update.
* High-sensitivity picks require `consented_at`, collected by the one-time prompt. Elevated and high picks are excluded from ads and creator analytics by the same rules as topics.
* Readers that move to the new table: Discover recommendations, Home suggestions, the new search ranking.
* "Tune For you" (`TuneDiscoverPrompt`, `MakeSplitpostYoursPage`) is replaced; focus areas (`focus.*`, `goal_discover`) are untouched and stay off.

## 7. Navigation (2.2)

* A `useBack()` helper: navigate back when the previous entry is in-app, else to the screen's parent route. Replaces every fixed Back link, including Help's wrong "Your profile".
* Discover tabs, filters, search query and profile tab move into the URL with push, not replace.
* Per-location scroll restoration keyed by history entry, and a short-lived cache in `useLoad` so returning shows the last data at once, then refreshes.
* Back buttons added to other members' profiles, every Settings page and Insights.
* End-to-end tests for the four founder journeys plus Settings.
* **Header (decision 3):** Help Shape Splitpost + Create, as specified. Insights and Settings move from the header to the "Only you can see this" owner area on your own profile, beside Saved posts and My Interests.

### Navigation duplication review (decision 3)

Reviewed against the prototype and today's app. The primary navigation (Home, Discover, Create, My Split, Profile) is not changed by this review.

| Duplication | Where | Recommendation |
|---|---|---|
| Create in the header and in the primary nav | Phones and desktop | **Keep both**, as you decided. The header button is the one-tap path from any scroll position. |
| "Creators to Discover" in the desktop right rail and on the Discover page | Desktop, Discover screen | Hide the rail's creators card on Discover only; keep it on Home and elsewhere. Presentation only. |
| "Personalize your feed" in four places (Discover card, Home cold-start line, desktop rail, owner area and Settings) | All | Keep: they all open the same My Interests screen, and each serves a different moment. Drop the Settings row only if you want one fewer path. |
| Send feedback in the desktop sidebar (SP-DESIGN-001) and the header | Desktop | Header only; no sidebar link, so there's one entry. |
| Insights in the header and on your own posts' view count | All | Header copy removed (decision 3). The view count on your own posts and the owner area remain. |



## 8. Feedback and recognition (7.1, 7.2)

**Feedback.** Add types feature, experience, bug, general (mapped from today's problem, improvement, praise for old rows); add statuses accepted, building, verified, recognised and linked (duplicate, with `duplicate_of`); a member-visible read of their own items and statuses; existing rate limits kept; the founder review page gains the new statuses. The test asserting no header feedback link is replaced by one asserting it's present.

**Recognition (decision 8, approved in principle).**

* **Reuses the existing Recognized category.** My Split already separates **Recognized** ("Counts your contribution. Not reward-eligible.") from **Reward-eligible** ("From qualified referrals") in `src/app/split.tsx:786` and `PointsBar` (`src/app/progression.tsx:145`). Feedback recognition is added to Recognized with its own history label, "Feedback recognition", so no new balance, currency or screen is needed.
* A founder-only award record (`sim.recognition_awards`: member, feedback id, amount, approved_by, approved_at, reason) written from the review page. The points job reads this record, never `ops.feedback`, so feedback stays private. Every award is audited.
* A new point action `feedback_recognition` in `sim.point_rules` with `redeemable = false` and amount 50, so the redemption and fan pool calculations skip it by the same rule they already apply. No balance that is or could become reward-eligible changes.
* Caps in settings: 1 per member per calendar month, 3 per member during the pilot; duplicates credited to the first verified submission only; sample, test and team accounts refused by the existing guards.
* Rewards Rules 1.5-interim ([draft for approval](governance/REWARDS-RULES-1.5-interim-DRAFT.md)) adds sections 1A and 1B and amends sections 1, 2, 9 and 11. The switch stays off until that version is published and accepted.
* Recognition points are excluded from Community Champions (proposal in [register §2](00-DECISION-REGISTER.md)).

## 9. Community Champions (7.3; decision 9, reversal R2)

* A member preference (`show_in_champions`, default **false**: opt-in), set from the Champions page in My Split.
* Periods: weekly (Monday to Sunday) and monthly (calendar month) in Toronto time; all-time from the day Champions launches. Points count in the period they were confirmed.
* **Counted categories (for approval, [register §2](00-DECISION-REGISTER.md)):** confirmed Clique points from `sim.loyalty_ledger` (status recognized or approved, including Boost) and approved qualified referral points. Not counted: pending, rejected or reversed rows, own-audience referral points, feedback recognition, legacy points from earlier rule versions, simulated estimates.
* Exclusions: `ops.is_sample`, `ops.is_synthetic`, `ops.is_managed`, `social.is_official`, accounts under review or restricted (`ops.member_standing`), anyone held for fraud review, and anyone not opted in.
* Display name and points only; no profile link for members whose profile is private. No prizes.
* Computed nightly into a small table by the existing cron; the page reads only that table.
* Fraud safeguards: reversed rows drop out at the next refresh; a week above a configurable multiple of the member's median week is held for founder review before appearing.
* Policy: dated notes now sit on the five prohibitions; the Member Privacy Notice needs a short Champions line (listed in the Rewards Rules draft).

## 10. Metrics (section 10)

WACC stays as defined. Most new measures come from data that already exists or is added above: suggestion share and coverage (§2), topic page and tag taps (server-side via the topic read), follows by source (`social.follow_events.source` already records discover and search), interests set per member, posts with 1, 2 or 3 topics, feedback volume and status times. Composer funnel and session measures need a few server-recorded events (composer opened, media attached, published) through the existing `analytics.events` path, written by the publish functions, not a client tracker. No third-party analytics.

## 11. Performance

The feed adds one indexed candidate query per page, bounded to 7 days and the member's interests; the coverage table adds one batched insert per feed page. Discover sections are three small queries instead of one per tab. Leaderboard reads a precomputed table. No change to media processing or storage, so no cost change.

## 12. Privacy summary

Interests stay private and never appear on profiles. Sensitive interests need consent and are never inferred or used for ads. Public view counts show numbers only. Qualified views stay private. Public tags describe posts, not viewers. Feedback stays founder-only; recognition reads only an approved award record. Champions is opt-in with display name and points only.

## 13. What stays exactly as it is

Gate 4 and SP-ACT-001 artifacts, the publishing schedule and cron, sample content, registration, points rules and values other than decision 8, referral handling, the fan pool, settlement, media validation and processing, moderation, and every Production safeguard, CI requirement, deployment approval and rollback provision.
