# SP-UX-002: Production experience refinement (consolidated assessment)

Status: **strategic direction approved Dec 1 (D10 to D15); implementation, policy publication, Production deployment, economic activation and pilot launch not yet authorized (section 6c). Nothing is implemented.** Five workstreams: Home and reposts; Discover, tour, photos and sign out; design previews; real-time Connection Points with the uncapped pilot amendment; direct messaging.
Prepared Dec 1, 2026 against Production `main` `e302159` (SP-UX-001 live on
app.splitpost.ca). Supporting detail, with file and line references:

* [Home, reposts and feed deduplication](home-reposts-assessment.md) (workstream 1)
* [Discover, tour, photos, cover and sign-out](discover-tour-media-assessment.md) (workstream 2)
* Design previews (workstream 3): `preview.html` and `shots/` in the founder package
* [Real-time Connection Points](points-feedback-assessment.md) (workstream 4)
* [UX-41 amendment: uncapped pilot accumulation and the M5 design](pilot-caps-assessment.md) (workstream 4, approved in direction Dec 1)
* [UX-42 Private Direct Messaging](direct-messaging-assessment.md) (workstream 5, new capability)
* [Draft Rules 1.2 and privacy notice v1.1](policy-drafts/) (for review; not published)

Guiding direction: **Home is driven by relationships. Discover is driven by
interests.** The Cobalt Signature design stays the visual foundation.

## 1. Executive summary

* **Points not appearing in Production is not a defect.** It is the rewards
  pause (SP-GAM-003 step 11 not yet run): `sim.award_core` returns before
  writing anything while `paused` is true. The app never claims points while
  paused, but it also never says points are paused, which is why it felt
  broken. The 24-hour Clique wait gates **only** the ×5 multiplier; base points
  are always awarded. Real-time feedback (UX-41) needs **no migration**: the
  server already confirms each award, refuses duplicates and exposes every
  balance the UI needs.
* **Home already includes reposts** from people you follow, but has three
  confirmed defects: multi-reposter attribution is lost, undo/redo can push a
  card back to the top, and after 7 days a post jumps back. Fixing them
  properly (one entry per original post per member, "David and 2 others
  reposted", stable position) needs **one migration** with a new Home feed
  function. No held migration, table or reward path is touched.
* **Discover uses only declared interests today.** No observed signal
  personalises For you, exploration disappears when declared interests are
  well stocked, and posts you already engaged with reappear. A bounded,
  rules-based affinity from your own saves, comments and reposts needs the
  same migration and one privacy notice line.
* **Photo cropping is a confirmed defect** (every card forces 4:3 `cover`).
  The fix is CSS only; width and height are already stored.
* **Sign out, the tour, the Reposts view and the default cover are frontend
  only.**
* **Uncapped pilot points (UX-41a, approved in direction):** the daily total and per-action counts move to observation-only through migration M5, with the per-creator limit independently switchable, shadow figures from the existing ledger and founder-only intelligence. Note: while rewards are paused nothing about points is recorded, so points intelligence starts only when rewards are unpaused.
* **Direct messaging (UX-42)** is a new capability: about 13 days, its own migration and notice lines; recommended after launch, in pilot week 3 or 4.
* **Policies:** draft Rules 1.2 (`gam2-v2`, observation-only caps, repost reversal) and notice v1.1 are ready for review, for one combined acceptance round before the pilot.
* **Privacy:** visitors seeing someone's Reposts tab, and interest inference in
  Discover, each need a notice line. Both ship **switched off**, joining covers
  and public view counts in one notice version (v1.1).

## 2. Requirements traceability and classification

Classes: **S** already satisfied, **D** confirmed defect, **F** frontend
refinement, **R** business-rule change, **B** backend or data dependency,
**P** privacy or policy dependency.

| Item | Requirement | Class | Migration | Notes |
|---|---|---|---|---|
| UX-30 | Remove repetitive tour pages 5 to 7 | F | No | Stops 5 to 7 are three practice stops redrawing the same example post; merge into one optional "Like, comment, repost and share" stop. 12 stops become 9. |
| UX-31 | Consistent Back / Next / Finish, separate Exit; Home/Discover/Repost copy; resume and sandbox kept | F | No | Tour version `interactive-2`; a client key map keeps members mid-tour at the right stop (no SQL). |
| UX-32 | Home includes reposts from people you follow or your Clique, attributed, chronological, supplementing originals | S + D + F | With UX-40 | Reposts already in Home (20261202 `app_feed_items_page`). Defects listed under UX-40. Copy: "Added to your Reposts." |
| UX-33 | Reposts tab visible to authorised visitors | B + P | Yes | Today own-only (`app_member_shares_page`). New visitor read respecting visibility, blocks both ways, moderation and suspension; undo removes. Ships behind a `profile_reposts` switch, off until notice v1.1. |
| UX-34 | Reposts view without Insights / Settings / Help / Getting started rows | F | No | Profile-specific rows (`OwnerEntries`), not shared navigation. Each stays reachable from the header or Settings. |
| UX-35 | Photos keep their proportions | D | No | `PostItem` forces `frame="4/3"` with `object-cover`. Use the stored ratio clamped to 4:5 to 1.91:1, max 75vh, letterbox with `object-contain`. Same in reposted cards. Grids keep square thumbnails. |
| UX-36 | Disabled repost on own posts | S | No | No change. |
| UX-37 | Minimal default cover | F | No | Frontend only (`ProfileCover`/`coverFor`). Choose an option from the previews. Custom covers stay off. |
| UX-38 (intelligence) | Declared plus observed interests | R + B + P | Yes | Bounded affinity, exploration floor, exclude already-engaged posts (section 4). |
| UX-38 (presentation) | 3-column grid For you, video and text tiles, scroll restore | F | No | Reuses existing tiles, video thumbnails and pagination. |
| UX-39 | Standalone Sign out in Settings | F | No | Sign-out exists only on `/app/account`. Add at the bottom of Settings, local scope, back to sign-in; clear in-memory caches. Deletion stays in Privacy. |
| UX-40 | One Home entry per original post, consolidated attribution, no repeated resurfacing | D + B | Yes | New `app_home_feed_page` (section 3). |
| UX-41 | Real-time Connection Points and progress | S (server) + F | No | Section 5. Plus decisions on paused wording and a 60-second re-read. |
| UX-43 | Own posts excluded from the viewer's Home; reposts still distribute to the reposter's followers and Clique | D + B | In M4 | Founder-corrected Dec 2: my originals never in my Home (even when reposted); my repost never adds or resurfaces anything in my Home; my reposts still reach my followers and Clique; coverage = every eligible post from relationships exactly once. |
| UX-44 | Clickable Followers / Following lists | F (+ B if no safe list query exists) | Only if needed (into M4) | Avatars, names, usernames, Follow/Following, search and paging; blocks and moderation respected; Clique membership never shown. |
| UX-45 | Post Connection Score and unique meaningful contributors | B + P | Yes (M6b) | [post-connection-score.md](post-connection-score.md). Fixed weights independent of rules, caps, Clique, pause. Author-only in Post Insights at launch; public indicator behind a switch after notice v1.1, from 5 contributors. About 4.5 days. |
| UX-46 | Return to Home after publishing; no Back into a finished composer | D + F | No | In package A. Confirmation with "View post"; no duplicate publish; failed publish keeps content. |
| UX-47 | Founder-managed advertising, full journey | S (mostly) + F + B + **P (gate)** | Small (ads lifecycle) | [founder-advertising-assessment.md](founder-advertising-assessment.md). Most of the journey exists; gaps are preview, edit, resume/end, a total delivery limit, status log, and creative upload from the Control Center. Policy is the real gate. |
| UX-42 | Private direct messaging | **New functional capability** + B + P | Yes (own migration) | Section 5b. Recommended after launch (pilot week 3 or 4). Never earns points, never used for Discover or ads. |
| UX-41a | Uncapped aggregate accumulation for the 60-day pilot, shadow caps, pilot intelligence | **R** (proposed pilot economic rule change) + B + P | Yes (M5) | Section 5a. Needs rule version gam2-v2 and Rules 1.2. |

## 3. Home, reposts and deduplication (UX-32, UX-40)

Against the five scenarios:

| # | Scenario | Today | Proposed |
|---|---|---|---|
| 1 | Several people repost the same post | One row, but "and N others" is lost; only one name | One row, up to two names plus a count, only reposters you may see |
| 2 | Original and repost both eligible | Prevented only by client id dedup | Server dedup by original post id, plus client defence |
| 3 | Resurfacing on another day | Undo/redo jumps to the top; the first reposter undoing re-anchors to the next; after 7 days a followed creator's post drops back | Anchored once per member and post at the earliest first repost by someone you follow (`social.repost_firsts`, append-only, existing), never moved again |
| 4 | Pagination and refresh | Ids deduplicated, positions unstable | Stable anchor, so stable pages |
| 5 | Following vs Clique | No duplication (no tabs today) | Unchanged |

Existing view records can't mark "already introduced into Home" (they record
the first view from any page, and gating on them would break decision D3), so
the anchor uses `repost_firsts`, which needs no new table.

**Migration M4 contents (Home part):** a new `app_home_feed_page` (new name, so
the held 20261225 definition of `app_feed_items_page` is untouched); one row
per original post; attribution fields; Clique first then chronological; every
own and followed post still appears exactly once (coverage commitment, with a
test). Read-only: no award, ledger or D11 change.

**Multi-account acceptance test:** member D follows A, B and C but not creator
X. A, B and C each repost the same post by X.
D sees exactly one card "A and 2 others reposted", with X's identity and
counts, across refresh, every page, and after a fourth person E (followed by
D) reposts: attribution updates, the card does not move. A undoing and
redoing never moves it.

**Decision needed:** your brief says to preserve the Following and My Clique
filters. Home has had no such tabs since your Nov 26 decision (the server still
supports a Clique filter). Either keep Home as one relationship feed (Clique
first) or bring the two filters back.

## 4. Declared and observed interests (UX-38)

| Signal | Exists | Used in For you today |
|---|---|---|
| Declared: interests chosen in setup and edited later (`social.member_topics`, up to 5) | Yes | **Yes, the only ranking signal** (tier 1) |
| Declared: "What I post about" (`social.creator_topics`) | Yes | No (people suggestions and search only) |
| Observed: saves, comments, own reposts, outside shares, likes, views, opens, video watches (all have a topic via `posts.topic`) | Yes | **No** |
| Others' reposts | Yes | Only as the bounded lift (at most 2 places, M2) |

How For you orders today: posts under 30 days with a topic, from creators you
don't follow or mute; tier (declared interests first), then round (every
creator's first post before anyone's second), then a daily rotation, then
recency; at most 2 posts per creator; 30 per page.

**Gaps:** nothing observed refines the feed; tier 2 (outside your interests)
appears only when tier 1 has fewer than 6 posts; posts you already engaged with
reappear for up to 30 days; no cap per topic. Already satisfied: fairness, no
popularity, no score, follower or earnings input.

**Proposed rule (R, in M4):** up to 3 affinity topics outside your declared
interests, each needing at least 2 distinct posts you saved, commented on or
reposted in the last 30 days (never likes, views, opens or watches); affinity
posts join tier 1 after declared ones in each round, at most a third of it;
tier 2 always keeps at least 4 of 30 places; posts you already engaged with are
excluded; a reason line "Because you've engaged with posts about Travel".
Computed on read: no new table, no stored profile, no new tracking. Ships
behind a `discover_affinity` switch, off until the notice line is published.

## 5. Real-time Connection Points (UX-41)

**Contribution-to-reward matrix (gam2-v1, Rules 1.1):**

| Action | CP (general / Clique ×5 after 24 h) | Rewarded per day | Verification | Server returns | Proposed feedback |
|---|---|---|---|---|---|
| Save | 2 / 10 | 5 | Immediate | Read back via `app_latest_award` | "+2 CP" at the button, score and bar update |
| Meaningful comment (20+ characters; same text once in 7 days) | 3 / 15 | 5 | Immediate | Read back | As above |
| Video watch-through (90%, at least 10 s) | 3 / 15 | 5 | Immediate | Returned directly | As above |
| Repost | 5 / 25 | 3 | Immediate | Read back | "Added to your Reposts." plus "+5 CP" |
| Verified external share | 5 / 25 | 3 | Delayed: another member opens and engages | Appears later | "Shared." then "+5 CP" when confirmed (re-read) |
| Qualified referral | 20 | 2 | Delayed: founder review | Pending until approved | "Pending review", not in score or progress |
| Like, original post, follow, Clique add, view | 0 | – | – | – | Normal confirmation, never a CP figure |

Limits: 200 CP a day, 100 CP a day per creator, once per post and action,
never your own content. Duplicates are refused by unique award keys and a
per-member lock, so the UI only ever shows what the ledger confirms. Pending
(referral review, integrity holds) is stored apart and must never enter the
confirmed balance or progress.

**Gaps (all frontend):** a paused state on the chip, sheet, My Split and tour;
the floating "+X CP" at the button; an instant score and bar update from the
confirmed delta; one shared store for Home, My Split and Boost; a "this
session" counter; level and qualification moments; a re-read for delayed
awards; a "×5 starts after 24 hours" hint. Existing recognition toasts
(server-confirmed, deduplicated, motion-safe) are the base.

**To see points in Production** you run SP-GAM-003 step 11 (unpause, then its
verify script); steps 9, 10 and 12 complete that release. That is your
separate decision; UX-41 is proven first on staging with
`app_founder_set_rewards(false)` (staging only) and accounts A, B and C,
including a real 24-hour Clique wait.

## 5a. UX-41 amendment: uncapped pilot accumulation (proposed pilot economic rule change)

**What actually limits earning today** (full inventory in the
[supporting assessment](pilot-caps-assessment.md)):

| Restriction | Value | Category | Pilot recommendation |
|---|---|---|---|
| Overall daily total | 200 CP a day (`sim.award_core`) | Aggregate earning cap | **Observe only** |
| Per-action daily counts | Save 5, comment 5, video 5, repost 3, verified share 3 rewarded a day | Earning caps (the action still happens; only points are withheld). These are what really bind: about 70 CP a day at normal rates | **Observe only** (recommended); your choice |
| Per creator | 100 CP a day from one creator's content | Concentration and ring safeguard | **Keep enforced** (recommended) |
| Hourly action limits | 60 comments, 200 saves, 60 reposts an hour | Abuse-prevention rate limits (block the action) | Keep |
| Referrals | 2 or 5 a day, 20,000 CP monthly referral budget, founder review | Eligibility and budget | Keep |
| Eligibility | Once per post and action, own content, comment length and duplicate text, video watch rules, Clique 24 h for ×5 | Eligibility and integrity | Keep |
| Holds, integrity flags, moderation | As today | Integrity | Keep |

There is **no** weekly, monthly or lifetime CP cap. Private messaging does not
exist, so nothing to exclude. Points restored after an appeal already sit
outside every cap.

**Smallest implementation (migration M5, separate from M4 so the economic
change is approved on its own):** an `aggregate_caps_enforced` setting
(default **on**) in `sim.reward_settings`, changed only through the existing
`ops.set_economy_setting` (actor and reason recorded in `sim.economy_events`);
`sim.award_core` skips the 200 total and the per-action counts when it is off,
keeping every other check and the pause first; the progress, schedule and
Boost reads report no daily limit when off; two founder-only read functions
for shadow caps and pilot metrics. No cap logic is deleted; reinstatement is a
reasoned setting change, prospective only. "Would have been excluded" is
recomputed on read from the existing ledger in the award function's own order,
so no new table and no new tracking. No held migration is touched.

**Rules and members:** Rules 1.1 states the limits and its section 11 requires a
new rule version for any limit change. Recommended: `gam2-v2` with identical
point values, published as **Rules 1.2 together with D11** (share reversal) in
one required acceptance round **before the pilot starts** (members who haven't
accepted earn nothing). Member-facing limit text ("left today" in Boost, the
tour, the score sheet, My Split and five copy-register lines) changes to
per-action eligibility explanations.

**Financial:** with the unified economy off (as now) contribution points never
enter the simulated pool, so uncapping changes no simulated money. With it on,
the pool stays fixed, so no unfunded obligation is possible, but shares shift:
in an illustrative 50-member model with a $100 pool, the top 10% go from 39% to
52% of the pool, value per point falls from 0.21¢ to 0.12¢ and a casual
member's share from $0.96 to $0.55. Members also reach the 2,500 qualification
target sooner, which raises your review load.

**Abuse gap:** the daily counts were the only check on high-volume earning
spread across many creators (for example mass saving). Proposed: an
abnormal-volume indicator in founder intelligence, for your review, never
automatic.

**Pilot intelligence:** every metric you listed (daily and weekly accumulation,
median and mean, points per session, contribution mix, shadow exceedance and
engagement after crossing, retention relationship, creator distribution,
concentration, abnormal patterns, pool dilution) is derivable from the ledger,
the event log and the existing North Star reads with no new tracking. Sessions
are estimated from 30-minute activity gaps and labelled as estimates; points
versus retention is reported as correlation, never causation. Engagement,
points issued and simulated money are reported separately.

**Acceptance criteria:** your eight, each mapped to a staging check in the
supporting document (section 8).

## 5b. UX-42 Private Direct Messaging (workstream 5, new functional capability)

Detail: [direct-messaging-assessment.md](direct-messaging-assessment.md);
previews in the design package (marked "Proposal: not yet approved"). The
founder's original detailed messaging requirements never reached this
session, so this scope is a **proposal to reconcile** with them.

* **New capability:** no messaging tables or functions exist; reports accept
  only posts, profiles and comments; the notice lists no messages.
* **Proposed MVP:** 1:1 text between adult members, up to 2,000 characters;
  mutual follows and Clique go straight to the inbox, anyone else to Message
  requests (suits creators bringing communities); a "Who can message me"
  setting (Everyone / mutual and Clique / No one); links as plain text, none in
  a first request; delete for me, or unsend for both within 15 minutes; blocks
  stop messaging both ways; mute; report a message (snapshot plus up to 10
  earlier messages into the existing moderation queue); in-app unread badge
  only. No media, groups, read receipts, typing indicators, email or push.
* **Security and privacy:** a private `msg` schema, RLS on, access only through
  `app_dm_*` functions; encrypted at rest by the platform, **not end-to-end**,
  and members told so; moderators see messages only through a report, every
  viewing logged; spam and new-account limits; removed on account deletion
  (deletion register); reported copies follow the 90-day purge and legal hold;
  included in privacy exports.
* **Hard exclusions (tested in the catalog):** no triggers on messaging tables;
  points, Discover, advertising and analytics functions never read messages.
  Recommended: no message counts collected during the pilot.
* **Build:** one migration with a `direct_messages` switch (off); inbox,
  thread, request, report and setting screens; a message icon in the header
  and a Message button on profiles; polling (5 s in a thread, 15 s inbox, 60 s
  badge), no realtime. **About 13 engineering days.**
* **Schedule:** starting now finishes around Dec 18, inside the Dec 17 to 19
  acceptance and after the last migration gate. **Recommendation: not in the
  Dec 23 launch.** Build Dec 29 to Jan 15 and switch on in pilot week 3 or 4;
  optionally include its notice lines in v1.1 now so members accept once.

## 5c. UX-45 Post Connection Score (for approval)

Score = for each distinct eligible member other than the author, the fixed
weight of each action they currently have on the post (save 2, meaningful
comment 3, qualified watch 3, repost 5, verified share 5), counted once per
member per action, over the post's lifetime; likes 0 (still shown as the like
count); reposts at any depth credit the original; no self-engagement; suspended,
inactive or blocked-with-author contributors excluded. Repeated actions:
save/unsave/save = 2, several comments = 3, repost/undo/repost = 5, several
watches = 3; at most 18 from one member. Computed from the social tables, not
the points ledger, so it works while rewards are paused and is independent of
rule versions, caps, Clique multipliers and financial eligibility.
**Unique meaningful contributors** (members with at least one qualifying
contribution) shown to the author in Post Insights under the 5-person
threshold, no identities. Build: batch read function, two indexes,
`post_connection_scores` switch (off), its own migration M6b; about 4.5 days;
approval by about Dec 4 to make Dec 17 to 19. Two existing gaps it found: Post
Insights shows 0 verified shares while paused, and viewer counts miss watches
completed while paused.

## 5d. UX-47 Founder-managed advertising (for approval)

Works today in the Control Center (`/app/ads`) without SQL: advertiser
onboarding and approval, campaign create (headline, text, button, https link,
categories, placement, dates), draft, publish ("Activate"), pause, report,
conversions and simulated revenue attribution. Delivery and measurement work:
interest matching, both placements, frequency caps (6 a day per member, 3 per
campaign, 20 s spacing), the Sponsored label, impressions, reach, clicks, CTR,
video plays and completions; creator attribution (simulated, for a finished
month). M4 keeps the client-side Home ad slot (`pages.tsx:310`) and its rules.

Gaps and the smallest build: **A** (about 2 days, frontend) preview, edit,
Resume and End, report additions; **B** (about 1.5 days, small migration) total
delivery limit, edit lock on live campaigns, allowed status transitions and a
status log, avoiding the two held-migration functions; **C** (optional) creative
upload from the Control Center. Fallback: A only (flat simulated price, manual
pausing; budget delivery not validated).

**Policy is the gate:** the notice and Terms say advertising is off and promise a
new notice version first; the Advertising Policy is an unapproved draft; counsel
classification keeps ads off pending advice; add `adsApproved: false` to the
Production config with a check; retire or hide the member advertising request
page (founder-managed only). Recommendation: build A and B by Dec 8, draft the
policy text in parallel, accept the full journey on staging Dec 17 to 19
(creation, relevant delivery to a matching test member, frequency, no
displacement of originals, measured impressions and clicks, attribution and a
simulated allocation that reconciles), launch Dec 23 with ads off, switch on one
founder-managed campaign around Jan 5 after your sign-off.

## 6. Decision register

### 6a. Founder-approved strategic direction (Dec 1)

| Ref | Decision |
|---|---|
| D10 | The 200 CP daily total **and** the per-action daily earning counts move to **observation-only** for the 60-day pilot; logic and configuration preserved; eligibility, duplicate prevention, verification and genuine rate limits stay enforced. |
| D11 | The 100 CP per-creator daily limit stays **enforced** initially, **independently configurable**; the number and value of contributions it restricts are captured; intelligence separates concentrated fan engagement from suspicious patterns. Concentration on a favourite creator is not treated as suspicious. |
| D12 | `gam2-v2` and consolidation into Rules 1.2 approved **in principle**; point values, the 2,500 threshold and Clique rules unchanged; exact wording to be reviewed before publication; one combined member acceptance round where practical. |
| D13 | An **observation-only** abnormal-volume indicator for founder review; no automated penalties, restrictions or withholding. |
| D14 | **Review thresholds, never automatic reinstatement.** Monitor concentration (top 10% over 60% of pool points as an initial review indicator), pool dilution, suspicious patterns, engagement restricted by the per-creator limit, qualification review workload, operational cost, and cohort engagement and retention. Any change needs a documented founder decision, prospective application and member communication. |
| D15 | Intention to run the **unified economy during the pilot**, simulated fan rewards only, within the approved pool, dynamic valuation and eligibility rules. It stays **off**, and Production rewards stay **paused**, until implementation, staging acceptance, policy requirements and a separate activation authorization are complete. |
| Also | 2,500 threshold kept, time-to-qualify monitored; engagement measured independently of points (`analytics.events` records every action whether or not points are awarded); pilot week 1 as the labelled baseline (almost no early-access data); cohort trends reported as correlation, never causation. |

### 6b. Decisions still open

1. **Home filters:** one relationship feed (Clique first), or restore Following and My Clique.
2. **Discover rule change** (section 4): affinity at most a third of tier 1, at least 4 in 30 outside your interests, engaged posts excluded.
3. **Repost copy** until visitor Reposts are on: "It's listed on your profile".
4. **UX-41 wording and refresh:** "Points are paused right now"; a 60-second re-read for delayed awards.
5. **Tour:** the 9-stop list. **Default cover:** option A, B or C.
6. **Points data while paused (from the M5 design):** while rewards are paused, `sim.award_core` writes nothing, so there are no points, shadow-cap or per-creator figures, only engagement. Decide whether the pilot runs unpaused from day 1 (needed for points intelligence) as part of the D15 activation.
7. **Rules 1.2 and notice v1.1 drafts** (`policy-drafts/`): approve or amend the wording, with counsel. Open points the drafts raise: a definition of "points already confirmed"; the pilot dates; no Discover opt-out; a retention line for reposts; Terms and Community Standards can stay 1.0-interim (changes listed, not drafted). Note: public viewer counts are **not** live in Production (`post_viewer_counts` is off since M3), so the notice is not behind the product.
8. **UX-45:** approve the calculation in 5c and the author-only launch with the public indicator after notice v1.1.
9. **UX-47:** approve builds A and B (and optionally C), the policy drafting, and the target of one campaign around Jan 5 after sign-off.
10. **UX-42:** reconcile the MVP with your original requirements; who may message whom; the 15-minute unsend window; whether any message counts are collected; whether its notice lines go into v1.1 now; launch timing (recommended pilot week 3 or 4).
11. **Unchanged:** likes stay at 0; the 24-hour rule needs no change.

### 6c. Authorization levels (each separate)

| Level | What it covers | Status |
|---|---|---|
| 1. Strategic direction | D10 to D15 and the direction in this document | **Approved Dec 1** |
| 2. Implementation | Building packages A, B (M4), B2 (M5) and, later, UX-42 on branches and staging | Not yet authorized |
| 3. Policy publication | Publishing Rules 1.2 (gam2-v2) and notice v1.1 and requiring acceptance | Not yet authorized (drafts only) |
| 4. Production deployment | Frontend releases and applying M4 / M5 to member Production through the gated workflows | Not yet authorized |
| 5. Economic activation | Unpausing rewards, enabling the unified economy, setting caps to observe-only, switching on covers / view counts / visitor Reposts / Discover affinity | Not yet authorized |
| 6. External pilot launch | Raising registration, invitations, the pilot baseline start | Not yet authorized |

## 7. Implementation sequence (once level 2 is authorized)

1. **Package A, frontend only, no migration:** UX-35 photos, UX-39 sign out, UX-34 Reposts view, UX-30/31 tour, UX-37 cover, Discover grid, UX-41 live feedback and paused state, repost copy, client dedup. Staging, then Production under level 4.
2. **Package B, migration M4:** Home dedup and attribution, visitor Reposts read (`profile_reposts` off), Discover affinity rules (`discover_affinity` off).
3. **Package B2, migration M5 (separately reviewable economic change):** `aggregate_caps_enforced` and `creator_cap_enforced` (both default **enforce**), the pause check first, per-creator would-be points captured, eight founder-only read functions (shadow caps, per-creator restriction, concentration, time to qualify, engagement vs issuance, cohorts, abnormal patterns, pool dilution). About 6 engineering days. Tested on staging with rewards unpaused there only.
4. **Policy round (level 3):** Rules 1.2 (gam2-v2) and notice v1.1 (covers, view counts, visitor Reposts, Discover affinity, pilot evaluation, optionally messaging) published together, one acceptance round, before the pilot.
5. **Activation (level 5):** after acceptance, switch on the approved features and, with your authorization, set caps to observe-only, enable the unified economy and unpause rewards, each with a recorded reason.
6. **External pilot launch (level 6).**
7. **UX-42 direct messaging:** build Dec 29 to Jan 15, switch on in pilot week 3 or 4 (its own levels 2 to 5).

**Schedule fit:** packages A, B and B2 plus the policy round fit before Dec 17 to 19 acceptance only if implementation is authorized within the next few days; the policy round must complete before the pilot start because members who haven't accepted earn nothing.

## 8. Regression risks

* Home order changes (no 7-day fallback, no bump on undo/redo); the coverage commitment needs an explicit test; query cost per page needs an `EXPLAIN` check.
* Pinned tests to update: pgTAP 018, 041, 051, 052; tests-local 140, 360, 440, 450; `app.test.tsx` (reposted-by, owner rows, Shared/Reposts tab, mergeFeed, tour "of 12"); `journey.test.ts`; content and tour journeys.
* Discover: filter bubbles (guarded by the exploration floor); sparse pilot data making affinity look random; check 052's order assertions; a new check that Discover never reads likes, views, opens or `sim.*`.
* Tour: the sandbox allow-list; mid-tour members (key map).
* Photos: layout shift if width and height are missing (fallback to 4:3).
* Sign out: caches from a previous account in the same tab.
* UX-41a: dilution for casual members (economy on); farming across many creators; higher qualification review load; members missing Rules 1.2 acceptance earn nothing; reinstating mid-pilot could read as a take-back (prospective only, with notice).
* UX-41: showing CP while paused or before confirmation (the store must use only the confirmed delta); animation with reduced motion.

## 9. Acceptance criteria

Per-item criteria are in the three supporting documents (home section 6,
discover sections A to F, points section 7). The cross-cutting ones:

* Home: one card per original post per member; "A and 2 others reposted";
  never moves after it's introduced; every own and followed post appears
  exactly once; the three-reposter test above passes.
* Discover: declared interests first; affinity at most a third of tier 1; at
  least 4 of 30 outside your interests; never a post you already engaged with;
  unchanged for a member with no engagement; 3-column grid with scroll restore.
* Photos: portrait, landscape and square shown whole in cards and reposts;
  full-image viewer unchanged.
* Sign out: visible at the bottom of Settings, separate from deletion; back to
  sign-in; `/app/*` inaccessible after; signing back in works.
* Tour: 9 stops, the same three controls on every stop, Exit and Escape,
  resume from an old step, no writes.
* UX-41a: the founder's eight criteria (legitimate earning beyond the old cap, accurate immediate feedback, duplicates and fraud ineligible, accurate shadow figures, financially eligible points distinct, pools within budget, prospective reinstatement, pause still effective), each mapped in the caps document.
* UX-41a additions (M5): the per-creator limit independently switchable and its restricted contributions captured with their would-be points; reinstating enforcement is prospective and recorded; the pause check runs first.
* UX-42: the 11 criteria in the messaging assessment (participants only, blocks both ways, requests, report snapshot, deletion, no points / Discover / ads reads).
* UX-41: the founder's twelve criteria, each mapped to a staging check in the
  points document, including "paused mode never indicates an award".
