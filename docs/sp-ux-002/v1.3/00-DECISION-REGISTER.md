# SP-UX-002 v1.3 · Founder decision register

Decisions given by the founder on **December 9, 2026** on the [review pack](README.md), in two rounds: the first decisions, then the **proposed final decisions** the same day. Everything still to approve is in one place: the [final approval pack](06-FINAL-APPROVAL-PACK.md).

**What these decisions authorize.** Revisions to the planning documents, the governance drafts and the prototype, and nothing else. No application implementation, Production change or spending is authorized. No policy version is activated and no member re-acceptance is triggered. Gate 4 (SP-ACT-001) remains the immediate operational priority.

## Formal planning approval, December 9, 2026

**Project status: SP-UX-002 v1.3 · Planning complete. Design approved. Baselined. Awaiting development authorization.**

The founder formally approved all seven items of the [final approval pack](06-FINAL-APPROVAL-PACK.md) on December 9, 2026, concluding the planning and design phase. Decision authority: founder. Implementation authorization: pending Gate 4 close-out and a separate founder authorization ([request](08-DEVELOPMENT-AUTHORIZATION-REQUEST.md)).

| Pack item | Founder decision |
|---|---|
| 1 Final taxonomy | Approved and baselined: 22 categories, 254 selectable subcategories, every existing id kept, 176 new, synonyms instead of duplicates, 4 renames, 3 deprecations, Football (Soccer), existing sensitivity and privacy safeguards, up to 3 subcategories per post across categories with the parent implied free. Existing posts, classifications, member interests and history preserved. Further expansion through change control, informed by member behaviour |
| 2 Monitoring and suspension | Approved in full: 100% coverage; immediate suspension on any recommendation-caused unavailability; suspension if coverage can't be measured for 24 hours; at most 1 in 5; cold start; labels and controls; 5% warning; above 10% for 3 days with statistical confirmation; reliability minimums (2,500 pairs, 100 active followers, 20 creators, 99% completeness, 7 days); under-1,000 rule with weekly founder review; four states. Coverage safeguards active at every size. Reactivation after a suspension needs founder approval |
| 3 Community Champions | Approved, opt-in via My Split; reversal R2 recorded. Counts Clique qualified-view points, Boost, Boost Plus, qualified referral, own-audience referral and issued feedback recognition points. Excludes pending, unverified, reversed, declined, fraudulent and retired engagement points, and sample, Splitpost-owned, test, team, under-review and restricted accounts. Weekly, monthly, all-time, Toronto time, no prizes. Counting never changes financial eligibility or redeemability. **Amendment P1 below** |
| 4 Rewards Rules 1.6-interim (approved as 1.5-interim; renumbered December 16, 2026, SP-PRODUCT-004A Q1) | Draft wording approved, with P1. Not published or activated; no re-acceptance without separate authorization |
| 5 Privacy Notice 1.5-interim (approved as 1.4-interim; renumbered December 16, 2026, SP-PRODUCT-004A Q1) | Draft wording approved, with P1 (immediate restrictions replace "next daily update"; only display name, position and counted points shown). Not published or activated; no re-acceptance without separate authorization |
| 6 Integrated prototype | Visually accepted; the mandatory visual acceptance baseline, preserved in [baseline/](baseline/README.md). Material deviation needs founder approval through change control |
| 7 Schedule | Approved: about 20.5 development days, 8 to 10 working days elapsed; development from December 14 if Gate 4 closes, the planning baseline is complete and development is authorized; Release 1 December 22 on four conditions (else January 5); Release 2 January 5; Release 3 from January 7; Release 4 after separate policy authorization. Dates are conditional targets, not deployment authorizations |

### Amendment P1: immediate privacy enforcement for Community Champions

Ranking totals may be calculated and refreshed daily, but privacy enforcement must not depend on that schedule. When a member opts out, blocks another member, is blocked, or deletes their account, the leaderboard visibility restriction takes effect **immediately** when that action completes. It is enforced **at the data-access level**, not only by hiding things in the app. No previously calculated ranking record, cached response or stale leaderboard data may override a member's current privacy choices.

Incorporated in: [pack §3, §4.5, §5.5 and §5.8](06-FINAL-APPROVAL-PACK.md); [04-TECHNICAL-IMPACT.md §9](04-TECHNICAL-IMPACT.md#9-community-champions-73-decision-9-reversal-r2) (design); [07-TRACEABILITY.md](07-TRACEABILITY.md) acceptance criteria AC-7.3-P1 to P7.

### Approved governance reversals

R1 (feedback in the header), R2 (leaderboard prohibition) and R3 (followed-only Home) below are approved. The dated notes in the affected documents now record them as approved; their current-behaviour text is rewritten when each feature ships.

## Earlier status key

The table below kept its original columns; "Final status" now reflects the formal approval.

## Register

| # | Decision | Final status (Dec 9) | What was decided | Still needed |
|---|---|---|---|---|
| 1 | Home recommendations | **Approved (pack §2)** | Home order: (1) unseen Clique, (2) followed creators, (3) reposts from followed members, (4) interest-based recommendations. At most 1 recommendation in every 5 positions when there is enough relationship content; a labelled cold start for members without relationships. Recommendations are labelled, never displace eligible followed content and can be switched off. **The 100% eligible distribution coverage commitment stays; it is not reduced to 99%.** Coverage and reach are reported separately. **Final round:** the 100% commitment and immediate suspension on any recommendation-caused unavailability are approved; the reach thresholds (warning at 5%, suspension above 10% for 3 days) are approved in principle, subject to minimum sample sizes and reliability requirements, with insufficient data kept apart from confirmed deterioration. | None |
| 2 | View count placement | **Approved** | Views move to the bottom left of the media. Like, Comment, Repost, Share and Save stay in the bar. No Share or Save over media. Creator Insights preserved. | None |
| 3 | Home header | **Approved** | Header holds Feedback and Create. Settings is not substituted for Create. Insights and Settings move to the owner area of your own profile. Navigation reviewed for duplication without changing the primary navigation on its own. **Final round:** removal of the duplicate Creators to Discover card from the desktop right rail where Discover already shows it is approved; primary navigation unchanged. | None |
| 4 | Quick Feedback in the header | **Approved** | "Help Shape Splitpost" returns to the header. **Reversal recorded** (R1 below). | None |
| 5 | Topics per post | **Approved** | Up to 3 subcategories across different categories. Each implies its category without using a slot. | None |
| 6 | Public topic tags | **Approved** | Tags shown publicly and clickable. Sensitive-topic and advertising safeguards unchanged. | None |
| 7 | Taxonomy tx-0.3 | **Approved and baselined (pack §1)** | The 22 categories, every existing id and the three deprecations are accepted in principle. 20 proposed additions were reviewed against existing topics: 10 added, 10 covered by an existing topic with a new synonym. Football renamed "Football (Soccer)". No redundant categories. The loader check is evidence of structural validity only. | None |
| 8 | Feedback recognition | **Draft policy wording approved (pack §4); publication separate** | 50 non-redeemable Connection Points for feedback that ships. Monthly and pilot limits, duplicate controls, founder authorization and audit approved. Shown clearly apart from reward-eligible points. No new currency or financial entitlement. | None |
| 9 | Community Champions | **Approved with P1 (pack §3, §5)** | **Reversal recorded** (R2 below). Opt-in. Weekly, monthly and all-time. Sample, test, team, fraudulent and under-review accounts excluded. Verified, eligible points only. No prizes. Reached from My Split. **Final round:** counts confirmed Clique points, eligible confirmed Boost points, approved referral points and issued feedback recognition points; excludes pending, unverified, reversed and fraudulent points and sample, test and team accounts. Counting recognition points never makes them redeemable. | None |
| 10 | Release timing | **Approved (pack §7)** | No member-visible change before the pilot week-one review. Development authorization and Production release authorization are separate decisions. Once Gate 4 is closed and the review pack is approved, development may proceed in isolation and in parallel, respecting real technical dependencies. **Final round:** about 20.5 development days and 8 to 10 working days elapsed accepted, subject to progress; development targeted for Monday, December 14; first member-visible release targeted for December 22 on four conditions, January 5 as fallback; nothing incomplete forced into December. | None: development authorized December 9 (see below) |

## Recorded reversals

| Ref | Earlier decision | Reversed by | Effect |
|---|---|---|---|
| **R1** | December 1, 2026: feedback removed from the header (commit `835421a`); a test asserts its absence. | Decision 4, December 9, 2026 | "Help Shape Splitpost" returns to the header. The absence test is replaced by a presence test when built. |
| **R2** | November 26, 2026 (BL-1): "There are no leaderboards." Recorded in REWARDS.md, CONNECTION-SCORE-PRIVACY.md, SP-PRG-001.md, ACCEPTANCE-CHECKLIST.md (BL-1) and DELIVERY-TRACKER.md. | Decision 9, December 9, 2026 | An opt-in, prize-free Community Champions board is allowed. Each of those documents now carries a dated note pointing here; the old text stays as history until the feature ships. |
| **R4** | Decision 3, December 9, 2026: the header holds Feedback and Create; Insights and Settings move to the owner area of your own profile. | Founder acceptance findings FA-01 and FA-04, December 10, 2026 | The header holds Insights, Help Shape Splitpost and Settings; Create is in the bottom navigation only. The owner area ("Only you can see this") is removed; Saved posts is in an owner-only menu beside Edit profile. Feedback in the header (R1) stands. |
| **R3** | Home is followed posts only; "Discovery never changes Home" (DISCOVERY.md, RELATIONSHIPS.md, CONSTITUTION-DRAFT §3.2, SP-DESIGN-001, SP-UX-001). | Decision 1, December 9, 2026 | Labelled, capped recommendations may appear on Home below the relationship tiers. Coverage stays 100%. Same dated-note treatment. |

## Earlier proposals, now superseded

The first-round proposals for the suspension thresholds and the Champions point categories are replaced by the founder's proposed final decisions above. The current rules are in the [final approval pack](06-FINAL-APPROVAL-PACK.md): §2 for monitoring and suspension, §3 for Champions. The main differences: reach suspension now needs minimum sample sizes and reliability before it can act (the pilot is too small for a 10% comparison group); and Champions now counts Boost, all approved referral points and issued feedback recognition points.

## Revised development commencement, December 9, 2026

The founder revised decision 10's commencement: there is no need to wait until December 14 when development can safely proceed in isolation. Development of SP-UX-002 v1.3 — Engagement & Experience Update was authorized to begin December 9, subject to six conditions: a dedicated isolated branch; Gate 4 and pilot launch unaffected; no Production changes; no unapproved migrations, feature activations or policy publications; no additional spending; approved scope and visual baseline unchanged. Gate 4 takes priority on any conflict. Development authorization is not Production deployment authorization. The isolation confirmation and the revised calendar are in the [implementation register](IMPLEMENTATION-REGISTER.md#development-authorization-december-9-2026) and [05-IMPLEMENTATION-PLAN.md](05-IMPLEMENTATION-PLAN.md#calendar-toronto). This is the only change to the December 9 baseline (commit 19259aa); scope, taxonomy, prototype, technical requirements, policy drafts and release targets are unchanged. The final approval pack is left as approved; its December 14 start date is superseded by this entry.

## Founder acceptance findings, December 10, 2026

The founder completed the review of SP-UX-002 v1.3 — Engagement & Experience Update on Staging and accepted the build subject to four final corrections. These are the only outstanding founder-requested design changes for this release. FA-05 (added the same day) records an approved requirement that had not been satisfied. They do not reopen any other accepted requirement and add no feature.

| Ref | Finding | Decision | Supersedes |
|---|---|---|---|
| **FA-01** | Profile simplification | Remove the "Only you can see this" panel and the redundant "Add profile picture" button. Keep the camera icons on the picture and cover, and Edit profile. Saved posts moves to a subtle owner-only three-dot menu beside Edit profile. My Interests stays reachable from Settings and Discover. Profile functions, privacy controls, larger cover, circular picture and the Posts and Reposts tabs are unchanged. The profile showcases the person and their content, not settings. | Decision 3 owner area (R4); AC-3.4-2; baseline `m04`, `d04` owner area |
| **FA-02** | Consistent Discover card dimensions | Popular Posts previews: identical widths and heights; one media aspect; proportional cropping without distortion; creator name and picture always in the same place; captions at most two lines; text, photo, video and captionless posts the same size. Discover previews only; Home post cards and their engagement bar are unchanged. | Adds to AC-3.5-1 |
| **FA-03** | Horizontal scrolling | No visible horizontal scrollbars on Discover carousels; swiping, scrolling, keyboard and desktop use kept; no unintended horizontal page overflow. | Adds to AC-3.5-1 |
| **FA-04** | Header navigation | Splitpost logo and wordmark on the left; Insights, Help Shape Splitpost and Settings icons on the right. The duplicate Create (+) is removed from the header; Create stays in the bottom navigation. Cobalt Signature design, consistent icon sizes and spacing, accessible touch targets. | Decision 3 header (R4); AC-3.4-1 |
| **FA-05** | Published post layout: media before the caption | Recorded as an approved requirement not yet satisfied (AC-4.2-1), not a new enhancement. Every full-sized post (Home, Discover, profiles, reposts, Saved, the post page): byline and controls; photo or video, with the public view count in its bottom-left corner; caption; topic tags; the bar, unchanged. No empty caption area for media-only posts; text posts unchanged; Discover preview sizes (FA-02) kept; engagement, playback, view tracking, reading qualification and points unchanged; the composer follows the same media-first order. **Finding:** member Production runs the pre-v1.3 code, which always shows the caption above the media; the media-first order arrives with the ux13_post_layout switch (Group B). On Staging the order was right whenever the switches had loaded, but one failed read of the switches (for example a slow request) was kept for the whole session and put every post back to the earlier order until a reload. Fixed in the shared switch loader, with regression checks for photo and video. | None (completes AC-4.2-1) |

Release target unchanged: December 14 for the combined activation of Groups A and B, subject to final acceptance, Gate 4 completion, pilot stability and explicit Production authorization. Groups C and D stay under their approved monitoring and policy requirements. The intermittent desktop Home error is kept as a monitored risk. This authorizes the final Staging corrections and testing only; Production deployment, feature activation and policy publication remain separately authorized. Implementation and evidence: [implementation register](IMPLEMENTATION-REGISTER.md) and [acceptance pack](12-FOUNDER-ACCEPTANCE-PACK.md) §6.

## Formal founder acceptance and release readiness, December 10, 2026

| Ref | Decision |
|---|---|
| **AC-1** | The founder formally accepted the Staging build (189b3d16, hosted run 48654284877 as technical evidence). All eight founder checks complete; FA-01 to FA-05 accepted. |
| **AC-2** | Scope frozen: no features, design changes, refactoring or performance optimisations unless a material release-blocking defect is found. |
| **AC-3** | Nano to Micro on Staging recorded as done at no extra monthly compute cost. Home stability: resolved for Staging acceptance purposes, with ongoing Production monitoring during the pilot. Not to be represented as proof of Production scalability under concurrent real-user traffic. API consolidation and media cleanup optimisation deferred until pilot data shows a need. |
| **AC-4** | Schedule: close v1.3 Dec 10; Gate 4 Production acceptance Dec 11; pilot Dec 12; first stability assessment Dec 13; A and B target Dec 14, or earlier if the evidence supports it, always on explicit founder authorization. Groups C and D keep their safeguards; they are not accelerated by weakening them. |
| **AC-5** | Release preparation: only four v1.3 migrations go to member Production (20270126000000, 100000, 300000, 600000). The Group D migrations 20270126400000 and 20270126500000 stay held, so no economic rule or Champions table reaches Production before Group D is authorized. |
| **AC-6** | One reviewed hold guard entry (`REVIEWED_VALUE_USES`): the word `feedback_recognition` in 20270126000000 is a switch name, not the held point action. Recorded in docs/sp-mvp-ext-001/17-HELD-RELEASE-PLAN.md §2.1; the guard still raises it without the entry. |
| **Requested** | Exceptions E1 (deploy before Gate 4 closes), E2 (A and B before the pilot, waiving the week-one review) and E3 (fit the steps between Gate 4 activities), and the clarification that Group C's baseline week counts from the pilot start. Pending the founder's answer, in [13-PRODUCTION-AUTHORIZATION-REQUEST.md](13-PRODUCTION-AUTHORIZATION-REQUEST.md) §9. |

Not authorized by the acceptance: Production deployment or migrations, feature activation, registration or publishing schedule changes outside Gate 4, policy publication or member re-acceptance, expenditure or upgrades, and changes to economic rules or governance safeguards.

## Production release and pilot launch, December 11, 2026

| # | Record |
|---|---|
| **PL-1** | Groups A and B released to member Production: PR #286 merged at aae3a0a7; apply run 48776429275 applied the four approved migrations (member checks 0 skipped, 4 held); the founder activated Groups A and B and reported the seven smoke tests passed. |
| **PL-2** | Pilot start **December 11, 2026, 11:32 Toronto** (the December 10 target was not reached; the actual timestamp governs). Group C's baseline week counts from it: earliest Group C activation **December 18, 2026, 11:32**, criteria and founder authorization unchanged. Group D held, unchanged. |
| **PL-3** | Gate 4 exceptions GX-1 to GX-3 and all dependent dates: `docs/sp-act-001/PILOT-LAUNCH-RECORD.md`. No further Production change is authorized. |
