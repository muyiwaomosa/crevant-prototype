# SP-UX-002 v1.3 · Requirements traceability and acceptance criteria

**Baselined December 9, 2026** with the founder's formal planning approval. Every approved requirement is traced to its founder decision, implementation stream ([05-IMPLEMENTATION-PLAN.md](05-IMPLEMENTATION-PLAN.md)), release, acceptance criteria, and the baseline evidence it is compared against ([baseline/](baseline/README.md); screenshot ids such as `m01` refer to its files).

Every criterion must be met, with evidence linked in the [implementation register](IMPLEMENTATION-REGISTER.md), before the release that carries it is accepted. Visual criteria are checked against the baseline at mobile and desktop widths. Criteria marked **(DB)** are proved by database tests, (E2E) by browser journeys, and (V) by visual comparison.

**Accepted on Staging December 10, 2026.** The founder formally accepted the Staging build (189b3d16, hosted run 48654284877) against every criterion for Groups A, B and C's groundwork, and FA-01 to FA-05. The Group D criteria (7.2, 7.3) were accepted technically on Staging; they go live only after policy publication and member re-acceptance. Production evidence (AC-R) follows the Production authorization in [13-PRODUCTION-AUTHORIZATION-REQUEST.md](13-PRODUCTION-AUTHORIZATION-REQUEST.md).

## Coverage summary

| Requirement | Decision | Stream | Release | Criteria |
|---|---|---|---|---|
| 2.1 My Interests | 5, 7 | S1, S4 | 2 | AC-2.1-1 to 5 |
| 2.2 Back navigation and kept place | | S3 | 1 | AC-2.2-1 to 4 |
| 3.1 Unified Home feed and order | 1 | S5 (S3 for header and strip) | 3 | AC-3.1-1 to 6 |
| 3.2 Distribution protection | 1 | S1, S5 | Groundwork, 3 | AC-3.2-1 to 7 |
| 3.3 Clique strip | | S3 | 1 | AC-3.3-1 to 2 |
| 3.4 Home header | 3, 4, FA-04 | S3 | 1 | AC-3.4-1 to 3 |
| 3.5 Discover | 3 (duplication review), FA-02, FA-03 | S4 | 2 | AC-3.5-1 to 6 |
| 4.1 Universal composer | 5 | S4 | 2 | AC-4.1-1 to 4 |
| 4.2 Post layout | 2 | S2 | 1 | AC-4.2-1 to 2 |
| 4.3 Share and Save | 2 | S2 (reuse) | 1 | AC-4.3-1 |
| 4.4 Public views | 2 | S2 | 1 | AC-4.4-1 to 3 |
| 4.5 Reusable post component | | S2 | 1 | AC-4.5-1 to 2 |
| 4.6 Topic tags | 5, 6 | S1, S2, S4 | 1 (tags), 2 (three topics) | AC-4.6-1 to 4 |
| 5 Content taxonomy | 7 | S1, S4 | 2 | AC-5-1 to 4 |
| 6 Profile | 3, FA-01 | S3 | 1 | AC-6-1 to 5 |
| 7.1 Quick Feedback | 4 | S1, S6 | 1 | AC-7.1-1 to 4 |
| 7.2 Feedback recognition | 8 | S1, S6 | 4 | AC-7.2-1 to 7 |
| 7.3 Community Champions | 9, P1 | S7 | 4 | AC-7.3-1 to 6, AC-7.3-P1 to P7 |
| 8 Design standards | | all | all | AC-8-1 to 3 |
| 10 Metrics | | S1, S5 | Groundwork onward | AC-10-1 to 3 |
| Release safeguards | 10 | all | all | AC-R-1 to 5 |

Every requirement section of SP-UX-002 v1.3 (2.1 to 10) appears above, and every founder decision (1 to 10 and P1) maps to at least one criterion.

## Acceptance criteria

### 2.1 My Interests

* **AC-2.1-1** (E2E, V): one My Interests screen, reached from Discover › Personalize your feed, Profile › My Interests and Settings, matching `m03` and `m04`.
* **AC-2.1-2** (E2E): choosing a subcategory adds its category for discovery, without the reverse. "All of" a category can be chosen.
* **AC-2.1-3** (DB): interests are readable and writable only by the member (RLS); existing `social.member_topics` rows are copied additively and the old table stays unchanged.
* **AC-2.1-4** (E2E, DB): a sensitive area asks once for consent before use; without consent nothing in it is used.
* **AC-2.1-5** (E2E): "Suggested posts on Home" can be switched off here, and suggestions then disappear from Home.

### 2.2 Back navigation and kept place

* **AC-2.2-1** (E2E): Discover → topic → subcategory → Back → Back returns to Discover at the same scroll position (journey 1).
* **AC-2.2-2** (E2E): Search → profile → Back keeps the query and results (journey 2).
* **AC-2.2-3** (E2E): profile → post → Back returns to the profile, and Settings → My Interests → Back returns to Settings (journeys 3 and 4).
* **AC-2.2-4** (E2E): filters, tabs and the query live in the URL; reload restores them.

### 3.1 Unified Home feed and order

* **AC-3.1-1** (V): one feed, with no For You, Following or My Clique tabs (`m01`, `d01`).
* **AC-3.1-2** (DB): order is unseen Clique, then followed creators, then reposts by followed members (each original once), then recommendations.
* **AC-3.1-3** (DB): with 4 or more relationship posts on a page, at most 1 recommendation in every 5 positions and none inside the unseen Clique block; the cap is a setting.
* **AC-3.1-4** (E2E, V): cold start with fewer than 4 relationship posts: relationship posts first, then a "Picked for you" divider, a welcome line, and Follow on each suggestion (`m09`, `d07`). Following moves that creator's posts above the suggestions (`m10`).
* **AC-3.1-5** (V): every recommendation carries its reason label ("Suggested for you · because you like …" or the popular label) (`m02`, `d02`).
* **AC-3.1-6** (DB): candidates exclude followed, sample, official and muted accounts, seen posts and anything under moderation; emerging-creator rules apply.

### 3.2 Distribution protection

* **AC-3.2-1** (DB): recommendations never remove, reorder or push out an eligible followed post. With recommendations on, every eligible followed post is served within 7 days (100% coverage).
* **AC-3.2-2** (DB): a simulated recommendation-caused displacement suspends `ux13_home_suggestions` for everyone at once and alerts the founder.
* **AC-3.2-3** (DB): if coverage can't be measured for 24 hours, recommendations are suspended (fail-safe).
* **AC-3.2-4** (DB): coverage and reach are recorded per day and per post, rolled up nightly, and reported separately.
* **AC-3.2-5** (DB): the reach evaluation reports exactly one of the four states. With any minimum unmet (2,500 pairs, 100 active followers, 20 creators, 99% completeness, 7 days), the state is "insufficient data" and nothing acts.
* **AC-3.2-6** (DB): confirmed deterioration (above 10%, statistically confirmed, 3 consecutive days, minimums met) suspends recommendations. A decline above 5%, or an unconfirmed one above 10%, only warns.
* **AC-3.2-7** (DB): below 1,000 active members no comparison group is held back. Reactivation after any suspension needs a founder action.

### 3.3 Clique strip

* **AC-3.3-1** (V): compact circles, slightly larger pictures, unseen-count rings and Edit Clique, matching `m01` and `d01`.
* **AC-3.3-2** (V): with an empty Clique, the hint line is shown (`m09`).

### 3.4 Home header

* **AC-3.4-1** (V, E2E): *Revised by FA-04, Dec 10, 2026.* The header holds the Splitpost logo and wordmark on the left and Insights, Help Shape Splitpost and Settings icons on the right, each a 40 px target with the same icon size, on phones and desktop; no Create in the header (Create is in the bottom navigation). Originally: Help Shape Splitpost and Create only (`m01`, `d01`).
* **AC-3.4-2** (V, E2E): *Revised by FA-01, Dec 10, 2026.* Your own profile has no owner area; Saved posts is in an owner-only three-dot menu beside Edit profile (never on someone else's profile), My Interests is reached from Settings and Discover, and the primary navigation is unchanged. Originally: Insights and Settings in the owner area (`m04`, `d04`).
* **AC-3.4-3** (E2E): the test asserting no header feedback link is replaced by one asserting it is present (reversal R1).

### 3.5 Discover

* **AC-3.5-1** (V): horizontal sections Explore Topics, Popular Posts and Creators to Discover, each with See All, and none clipped (`m03`, `d03`).
* **AC-3.5-5** (V, E2E): *FA-02, Dec 10, 2026.* Every Popular Posts preview is the same width and height whatever it holds (text, photo, video, no caption); media one fixed size, cropped proportionally; creator row, two-line caption and topic in fixed places. Home post cards unchanged.
* **AC-3.5-6** (V, E2E): *FA-03, Dec 10, 2026.* Discover carousels show no horizontal scrollbar, still scroll by swipe, wheel, keyboard (focusable row, arrow keys) and desktop arrow buttons, and the page never scrolls sideways.
* **AC-3.5-2** (E2E): one search across creators, topics and posts.
* **AC-3.5-3** (V): on desktop Discover and the creators See All page, the right rail doesn't show Creators to Discover; it does on Home (`d03`, `d01`).
* **AC-3.5-4** (E2E): See All pages keep their filters on Back.

### 4.1 Universal composer

* **AC-4.1-1** (E2E): one composer for everything; the format (text, photo, video) is set automatically from what's attached.
* **AC-4.1-2** (V): media appears above the caption field (`m05`, `d05`).
* **AC-4.1-3** (E2E): up to 3 topics; a 4th is refused with "Choose up to 3 topics."; implied categories are shown.
* **AC-4.1-4** (E2E): media validation and publishing safeguards are unchanged (the existing tests pass unmodified).

### 4.2 Post layout

* **AC-4.2-1** (V, E2E): order is header, media, caption, tags, bar (`m01`, `m02`, PostAnatomy). *FA-05, Dec 10, 2026:* on every full-sized surface (Home, Discover, profiles, reposts, Saved, the post page), for photo and video, on phones and desktop; no empty caption for media-only posts; text posts unchanged; still true after a failed read of the switches (the read is retried, never kept).
* **AC-4.2-2** (V): the repost line credits both people.

### 4.3 Share and Save

* **AC-4.3-1** (V, E2E): no Share or Save icon on media anywhere. Like, Comment, Repost, Share and Save remain in the bottom bar, unchanged (reuse of `components.tsx:347`).

### 4.4 Public views

* **AC-4.4-1** (V): the view count sits inside the bottom-left corner of the media, or of the text panel for text posts.
* **AC-4.4-2** (DB): same source and meaning as today: unique members, shown from 5 views, behind `post_viewer_counts`. Qualified views stay private.
* **AC-4.4-3** (E2E): on your own post the count opens Insights (creator Insights preserved).

### 4.5 Reusable post component

* **AC-4.5-1** (E2E): `PostItem` renders posts on Home, Discover, See All, topic pages, search and profiles, in full and preview sizes.
* **AC-4.5-2**: duplicate renderers are retired or moved onto `PostItem`, with no visual regression on the existing screens.

### 4.6 Topic tags

* **AC-4.6-1** (V, E2E): the chosen topics appear publicly under the caption and open their topic page when tapped.
* **AC-4.6-2** (DB): the public read returns topic ids and labels only, never purpose or private creator fields, and respects post visibility.
* **AC-4.6-3** (DB): the label function accepts up to 3 topics across categories and refuses a 4th; existing 1 and 2 topic posts stay valid; the first topic is primary.
* **AC-4.6-4** (DB): elevated and high topics stay out of ads and creator-visible audience analytics.

### 5 Content taxonomy

* **AC-5-1** (DB): tx-0.3 loads through the existing loader: 22 categories, 257 topic records, 254 selectable, all relations resolved.
* **AC-5-2** (DB): every tx-0.2 id is kept; no post, label or member interest is rewritten; the 3 deprecated topics keep their posts and can't be chosen for new ones.
* **AC-5-3** (E2E): synonyms work in search (for example "soccer" finds Football (Soccer), "motivation" finds Mindset & resilience).
* **AC-5-4**: rollback by re-activating tx-0.2 is rehearsed on the local stand-in.

### 6 Profile

* **AC-6-1** (V): larger cover (2:1 on phones, 5:2 on desktop) with the existing focal point, so nobody re-uploads (`m04`, `d04`).
* **AC-6-2** (V): a circular picture (108 px) embedded within the cover edge.
* **AC-6-3** (V): Posts and Reposts are the only public content tabs.
* **AC-6-4** (V): biography, creator information and Followers, Following and Posts are visible. No Connection Score, earnings or private interests.
* **AC-6-5** (V, E2E): *FA-01, Dec 10, 2026.* No "Only you can see this" panel and no "Add profile picture" button on your own profile; the camera icons on the picture and cover and Edit profile stay.

### 7.1 Quick Feedback

* **AC-7.1-1** (V, E2E): Help Shape Splitpost opens from the header; four types (feature, experience, bug, general) (`m08`).
* **AC-7.1-2** (DB): old rows map to the new types; the existing rate limits are kept; feedback stays founder-only.
* **AC-7.1-3** (E2E): My feedback shows the member's own items and statuses, and duplicates show as linked.
* **AC-7.1-4** (E2E): a too-short message shows the error state.

### 7.2 Feedback recognition

* **AC-7.2-1** (DB): an award needs a founder approval record (who, when, why) and is audited.
* **AC-7.2-2** (DB): `feedback_recognition` is 50 points with `redeemable = false`; redemption and fan pool calculations exclude it.
* **AC-7.2-3** (DB): at most 1 award per member per calendar month (Toronto) and 3 per member during the pilot; a 4th is refused.
* **AC-7.2-4** (DB): duplicate feedback credits only the first verified submission.
* **AC-7.2-5** (DB): sample, Splitpost-owned, test and team accounts can't receive awards.
* **AC-7.2-6** (V): awards appear under Recognized in My Split, never under Reward-eligible (`m06`).
* **AC-7.2-7** (DB): an award can be reversed through the normal reversal path.

### 7.3 Community Champions

* **AC-7.3-1** (E2E): opt-in. The default is off, and it is reached from My Split (`m06`, `m07`).
* **AC-7.3-2** (DB): counts confirmed Clique qualified-view points, Boost, Boost Plus, qualified referral, own-audience referral and issued feedback recognition points.
* **AC-7.3-3** (DB): excludes pending, unverified, reversed, declined, fraudulent and retired engagement points.
* **AC-7.3-4** (DB): excludes sample, Splitpost-owned, test, team, under-review and restricted accounts.
* **AC-7.3-5** (DB): weekly (Monday to Sunday), monthly and all-time periods in Toronto time; points count in the period confirmed.
* **AC-7.3-6** (DB): counting never changes `redeemable` or fan pool participation for any point; no prizes exist.

**Immediate privacy enforcement (P1).** Each is proved on the very next read, with stale totals rows deliberately left in the table and no refresh run:

* **AC-7.3-P1** (DB): after a member opts out, no other member's read returns them.
* **AC-7.3-P2** (DB): after A blocks B, A's read omits B and B's read omits A.
* **AC-7.3-P3** (DB): after an unblock, visibility returns on the next read; it never depends on the refresh.
* **AC-7.3-P4** (DB): after account deletion, the member is never returned, and their preference and ranking rows are gone.
* **AC-7.3-P5** (DB): direct `select` on the totals and preference tables by `anon` or `authenticated` is refused; only the read function returns rows.
* **AC-7.3-P6** (DB): the read function returns only display name, position and counted points; positions are computed over the rows the caller may see, so no gap reveals a hidden member.
* **AC-7.3-P7** (E2E): Champions responses carry `Cache-Control: no-store`, and after opting out or blocking, the app shows the change without a reload.

### 8 Design standards

* **AC-8-1** (V): Cobalt Signature tokens, lucide icons and the five primary destinations, unchanged.
* **AC-8-2** (V, E2E): empty, loading and error states as in the prototype: the Comedy topic (empty), See All and topic pages (loading), short feedback (error), search "zzzz" (no results), Ebere's profile (no posts).
* **AC-8-3** (V): no material deviation from the baseline at mobile and desktop widths without founder approval through change control.

### 10 Metrics

* **AC-10-1** (DB): new measures are recorded server-side through the existing `analytics.events` path; no third-party analytics and no client tracker.
* **AC-10-2** (DB): suggestion share, coverage, reach state, topic and tag taps, follows by source and topics per post are available on the founder dashboard.
* **AC-10-3** (DB): sample and synthetic activity are kept out of the measures, as today.

### Release safeguards (every release)

* **AC-R-1**: all six CI checks are green, with no test skipped or weakened, and security review and regression are complete.
* **AC-R-2**: the rehearsal on the local stand-in passes with switches on and off; rollback is rehearsed.
* **AC-R-3**: no member-visible change before the pilot week-one review; Release 1 only on its four conditions.
* **AC-R-4**: Gate 4 artifacts, the publishing schedule, sample content, registration, reward operations and the pilot are untouched.
* **AC-R-5**: development and Production release are separately authorized; Release 4 also needs separate policy authorization.

## Founder decision traceability

| Decision | Criteria |
|---|---|
| 1 Home recommendations | AC-3.1-2 to 6, AC-3.2-1 to 7 |
| 2 Views | AC-4.3-1, AC-4.4-1 to 3 |
| 3 Header and navigation | AC-3.4-1 and 2, AC-3.5-3 |
| 4 Quick Feedback (R1) | AC-3.4-3, AC-7.1-1 |
| 5 Three topics | AC-4.1-3, AC-4.6-3 |
| 6 Public tags | AC-4.6-1, 2 and 4 |
| 7 Taxonomy | AC-5-1 to 4 |
| 8 Recognition | AC-7.2-1 to 7 |
| 9 Champions (R2) | AC-7.3-1 to 6 |
| P1 Immediate privacy | AC-7.3-P1 to P7 |
| 10 Release timing | AC-R-3 and 5 |
| Prototype baseline | AC-8-3 and every (V) criterion |
