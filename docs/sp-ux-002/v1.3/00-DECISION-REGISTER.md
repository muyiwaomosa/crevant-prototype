# SP-UX-002 v1.3 · Founder decision register

Decisions given by the founder on **December 9, 2026** on the [review pack](README.md), in two rounds: the first decisions, then the **proposed final decisions** the same day. Everything still to approve is in one place: the [final approval pack](06-FINAL-APPROVAL-PACK.md).

**What these decisions authorize.** Revisions to the planning documents, the governance drafts and the prototype, and nothing else. No application implementation, Production change or spending is authorized. No policy version is activated and no member re-acceptance is triggered. Gate 4 (SP-ACT-001) remains the immediate operational priority.

Status key:

* **Approved:** direction settled; built only once development is authorized.
* **Approved with amendments:** settled, with the founder's changes written in.
* **Approved in principle:** settled, but one artifact still needs founder approval before activation.
* **Pending:** not yet decided.

## Register

| # | Decision | Status | What was decided | Still needed |
|---|---|---|---|---|
| 1 | Home recommendations | **Approved with amendments** | Home order: (1) unseen Clique, (2) followed creators, (3) reposts from followed members, (4) interest-based recommendations. At most 1 recommendation in every 5 positions when there is enough relationship content; a labelled cold start for members without relationships. Recommendations are labelled, never displace eligible followed content and can be switched off. **The 100% eligible distribution coverage commitment stays; it is not reduced to 99%.** Coverage and reach are reported separately. **Final round:** the 100% commitment and immediate suspension on any recommendation-caused unavailability are approved; the reach thresholds (warning at 5%, suspension above 10% for 3 days) are approved in principle, subject to minimum sample sizes and reliability requirements, with insufficient data kept apart from confirmed deterioration. | Reliability minimums and the under-1,000 rule ([pack §2](06-FINAL-APPROVAL-PACK.md#2-recommendation-monitoring-and-suspension-rules)) |
| 2 | View count placement | **Approved** | Views move to the bottom left of the media. Like, Comment, Repost, Share and Save stay in the bar. No Share or Save over media. Creator Insights preserved. | None |
| 3 | Home header | **Approved as originally specified** | Header holds Feedback and Create. Settings is not substituted for Create. Insights and Settings move to the owner area of your own profile. Navigation reviewed for duplication without changing the primary navigation on its own. **Final round:** removal of the duplicate Creators to Discover card from the desktop right rail where Discover already shows it is approved; primary navigation unchanged. | None |
| 4 | Quick Feedback in the header | **Approved** | "Help Shape Splitpost" returns to the header. **Reversal recorded** (R1 below). | None |
| 5 | Topics per post | **Approved** | Up to 3 subcategories across different categories. Each implies its category without using a slot. | None |
| 6 | Public topic tags | **Approved** | Tags shown publicly and clickable. Sensitive-topic and advertising safeguards unchanged. | None |
| 7 | Taxonomy tx-0.3 | **Accepted in principle** | The 22 categories, every existing id and the three deprecations are accepted in principle. 20 proposed additions were reviewed against existing topics: 10 added, 10 covered by an existing topic with a new synonym. Football renamed "Football (Soccer)". No redundant categories. The loader check is evidence of structural validity only. | Final list ([pack §1](06-FINAL-APPROVAL-PACK.md#1-final-taxonomy-changes)) |
| 8 | Feedback recognition | **Approved in principle** | 50 non-redeemable Connection Points for feedback that ships. Monthly and pilot limits, duplicate controls, founder authorization and audit approved. Shown clearly apart from reward-eligible points. No new currency or financial entitlement. | Exact Rewards Rules 1.5-interim text ([pack §4](06-FINAL-APPROVAL-PACK.md#4-exact-rewards-rules-15-interim-amendments)); publication and re-acceptance need separate authorization |
| 9 | Community Champions | **Approved** | **Reversal recorded** (R2 below). Opt-in. Weekly, monthly and all-time. Sample, test, team, fraudulent and under-review accounts excluded. Verified, eligible points only. No prizes. Reached from My Split. **Final round:** counts confirmed Clique points, eligible confirmed Boost points, approved referral points and issued feedback recognition points; excludes pending, unverified, reversed and fraudulent points and sample, test and team accounts. Counting recognition points never makes them redeemable. | Confirm the referral reading; exact Privacy Notice text ([pack §3 and §5](06-FINAL-APPROVAL-PACK.md#3-community-champions-ranking-rules)) |
| 10 | Release timing | **Approved with clarification** | No member-visible change before the pilot week-one review. Development authorization and Production release authorization are separate decisions. Once Gate 4 is closed and the review pack is approved, development may proceed in isolation and in parallel, respecting real technical dependencies. **Final round:** about 20.5 development days and 8 to 10 working days elapsed accepted, subject to progress; development targeted for Monday, December 14; first member-visible release targeted for December 22 on four conditions, January 5 as fallback; nothing incomplete forced into December. | Development authorization (after Gate 4 close); schedule ([pack §7](06-FINAL-APPROVAL-PACK.md#7-revised-development-and-release-schedule)) |

## Recorded reversals

| Ref | Earlier decision | Reversed by | Effect |
|---|---|---|---|
| **R1** | December 1, 2026: feedback removed from the header (commit `835421a`); a test asserts its absence. | Decision 4, December 9, 2026 | "Help Shape Splitpost" returns to the header. The absence test is replaced by a presence test when built. |
| **R2** | November 26, 2026 (BL-1): "There are no leaderboards." Recorded in REWARDS.md, CONNECTION-SCORE-PRIVACY.md, SP-PRG-001.md, ACCEPTANCE-CHECKLIST.md (BL-1) and DELIVERY-TRACKER.md. | Decision 9, December 9, 2026 | An opt-in, prize-free Community Champions board is allowed. Each of those documents now carries a dated note pointing here; the old text stays as history until the feature ships. |
| **R3** | Home is followed posts only; "Discovery never changes Home" (DISCOVERY.md, RELATIONSHIPS.md, CONSTITUTION-DRAFT §3.2, SP-DESIGN-001, SP-UX-001). | Decision 1, December 9, 2026 | Labelled, capped recommendations may appear on Home below the relationship tiers. Coverage stays 100%. Same dated-note treatment. |

## Earlier proposals, now superseded

The first-round proposals for the suspension thresholds and the Champions point categories are replaced by the founder's proposed final decisions above. The current rules are in the [final approval pack](06-FINAL-APPROVAL-PACK.md): §2 for monitoring and suspension, §3 for Champions. The main differences: reach suspension now needs minimum sample sizes and reliability before it can act (the pilot is too small for a 10% comparison group); and Champions now counts Boost, all approved referral points and issued feedback recognition points.
