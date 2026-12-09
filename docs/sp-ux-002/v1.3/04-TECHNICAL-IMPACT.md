# D4 · Technical impact assessment

SP-UX-002 v1.3. What each requirement changes in the application, the database, privacy, Connection Points, performance and tests. Every change sits behind its own feature switch (`ops.feature_on`) so it can be turned off without a deployment. No new service, infrastructure or recurring cost is needed anywhere.

## 1. Summary

| Area | App | Database | New switch | Risk |
|---|---|---|---|---|
| Back navigation and kept place | Router helpers, URL state, list cache | None | `ux13_navigation` | Low |
| Post component, view overlay, public tags | `PostItem` rework, retire 3 duplicates | One read function for public post topics | `ux13_post_layout` | Low |
| Topics: 3 per post, across categories | Composer, `MAX_POST_TOPICS` | Replace the label-setting function | `ux13_three_topics` | Medium |
| Taxonomy tx-0.3 | None directly | Load and activate (existing loader) | n/a (version activation) | Low |
| My Interests | New screen replacing Tune For you | New member-only interests table, additive copy | `ux13_my_interests` | Medium |
| Discover sections, See All, unified search | New layout, topic routes | One search function across kinds | `ux13_discover` | Low |
| Home suggestions and coverage | Feed rendering | Feed function change, coverage table, safeguard job | `ux13_home_suggestions` | **High (policy)** |
| Header, Clique strip, profile | Layout | None | `ux13_layout` | Low |
| Quick Feedback and status | Header entry, form, My feedback | Extend `ops.feedback` types and statuses | `ux13_feedback` | Low |
| Feedback recognition (50 points) | Status display | New point action, award record, caps | `feedback_recognition` | **High (economic)** |
| Community Champions | My Split page | Period totals, member preference | `community_champions` | **High (privacy)** |
| Metrics | None | Server-side events only | n/a | Low |

## 2. Home suggestions and distribution protection (3.1, 3.2)

**Today.** The Home feed function returns unseen Clique posts (7 days, cap 20), then followed posts newest first; reposts by followed members placed once. Coverage (every eligible follower can receive every followed post) is guaranteed by construction and asserted by tests, but not measured in Production.

**Proposed logic.**

1. Build the followed feed exactly as today. Nothing about it changes.
2. Only if the member has suggestions on and has at least one interest: pick candidate posts from the last 7 days whose topics match the member's interests, from creators the member doesn't follow, excluding sample, official and muted accounts, posts the member has seen, and anything under moderation.
3. Insert at most **1 suggestion after every 4 followed posts**, never above or between unseen Clique posts. When the followed posts run out ("You're all caught up"), suggestions may continue below that line, still capped.
4. Choose among candidates with the existing emerging-creator rules: at most 2 posts per creator per day of feed, and at least 1 in 3 suggestions from a new creator.
5. Every suggestion carries its reason ("because you like Football"). High-sensitivity reasons are shown only to the member and never name a problem, as the taxonomy rules already require.

**Safeguards.**

* Followed posts are never removed, reordered or pushed out of a page by suggestions: the page size grows instead.
* Members switch suggestions off in My Interests; "Show fewer posts like this" removes that topic from suggestions for 30 days.
* Automatic stop: if daily coverage (below) is under 99% for any creator cohort, the job turns `ux13_home_suggestions` off and alerts the founder.

**Coverage measurement.** A small server-side table records, per day, for each followed post published that day: eligible followers, followers to whom the feed function served it within 7 days, and followers who viewed it. Coverage = served ÷ eligible. Written by the feed function as ids only (no extra client calls), rolled up nightly by the existing cron, reported by creator cohort (new, established) and shown on the founder dashboard. Before suggestions are switched on, we run the measure for one week with suggestions off to get the baseline.

**Documents to update on approval:** RELATIONSHIPS.md CON-08, CONTENT.md, CONSTITUTION-DRAFT §3.2, SP-TA-001 line 254, SP-DESIGN-001 line 20: "Home always includes every post from the people you follow, newest first. Clearly labelled suggestions from your interests may appear between them, never in their place, and you can turn them off."

## 3. Post component, views and tags (4.2 to 4.5)

* `PostItem` (`src/app/components.tsx:128`) becomes the only post renderer, with `size="full" | "preview"`. Retire `PostTile` (`src/app/tiles.tsx:49`, unused), move the older `src/pages/*` screens onto it or retire them with their routes, and keep one repost line.
* Order changes to media, then caption, then tags. Purely presentational.
* `PostViewsButton` moves from the bar into the media corner (decision 2). The data source (`app_post_viewer_counts`), the threshold of 5 and the switch `post_viewer_counts` are unchanged. Qualified views remain private.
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

## 8. Feedback and recognition (7.1, 7.2)

**Feedback.** Add types feature, experience, bug, general (mapped from today's problem, improvement, praise for old rows); add statuses accepted, building, verified, recognised and linked (duplicate, with `duplicate_of`); a member-visible read of their own items and statuses; existing rate limits kept; the founder review page gains the new statuses. The test asserting no header feedback link is replaced by one asserting it's present.

**Recognition, if decision 8 is approved.**

* A founder-only award record (`sim.recognition_awards`: member, feedback id, amount, approved_by, approved_at, reason) written from the review page. The points job reads this record, never `ops.feedback`, so feedback stays private.
* A new point action `feedback_recognition` in `sim.point_rules`, with the ledger constraint widened for it, amount 50, marked non-redeemable on the rule (the redemption and fan pool calculations skip that action), so no balance that can be cashed changes.
* Caps in settings: 1 per member per calendar month, 3 per member during the pilot; first verified submission only for duplicates; sample, test and team accounts refused by the existing guards.
* Rewards Rules 1.5-interim: a new short section on recognition points, re-acceptance under §11, and the fan pool (§9) and legitimacy (§6) wording updated. Until that version is accepted, the switch stays off.

**Conflicts to note.** 50 points is the value of 5 referrals or about 12 qualified views. Non-redeemable recognition still raises a member's visible balance and leaderboard position; the leaderboard therefore counts recognition points only if you say so (default: excluded).

## 9. Community Champions (7.3)

* A member preference table (`show_in_champions`, default false if decision 9 is opt-in).
* Period totals from issued ledger rows only (not pending referrals, not reversed rows), weekly Monday to Sunday and monthly by calendar month in Toronto time, all-time since launch.
* Exclusions: `ops.is_sample`, `ops.is_synthetic`, `ops.is_managed`, `social.is_official`, accounts under review or restricted (`ops.member_standing`), and anyone not opted in.
* Display name and points only; no profile link for members who keep their profile private.
* Computed nightly into a small table by the existing cron; the page reads that table, so it never scans the ledger on demand.
* Fraud safeguards: rows reversed by settlement drop out at the next refresh; sudden jumps above a configurable multiple of the member's median week are held for founder review before appearing.
* Policy: the five prohibitions are amended in the same change (decision 9).

## 10. Metrics (section 10)

WACC stays as defined. Most new measures come from data that already exists or is added above: suggestion share and coverage (§2), topic page and tag taps (server-side via the topic read), follows by source (`social.follow_events.source` already records discover and search), interests set per member, posts with 1, 2 or 3 topics, feedback volume and status times. Composer funnel and session measures need a few server-recorded events (composer opened, media attached, published) through the existing `analytics.events` path, written by the publish functions, not a client tracker. No third-party analytics.

## 11. Performance

The feed adds one indexed candidate query per page, bounded to 7 days and the member's interests; the coverage table adds one batched insert per feed page. Discover sections are three small queries instead of one per tab. Leaderboard reads a precomputed table. No change to media processing or storage, so no cost change.

## 12. Privacy summary

Interests stay private and never appear on profiles. Sensitive interests need consent and are never inferred or used for ads. Public view counts show numbers only. Qualified views stay private. Public tags describe posts, not viewers. Feedback stays founder-only; recognition reads only an approved award record. Champions is opt-in with display name and points only.

## 13. What stays exactly as it is

Gate 4 and SP-ACT-001 artifacts, the publishing schedule and cron, sample content, registration, points rules and values other than decision 8, referral handling, the fan pool, settlement, media validation and processing, moderation, and every Production safeguard, CI requirement, deployment approval and rollback provision.
