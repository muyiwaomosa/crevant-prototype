# SP-UX-002 v1.3 · Founder decision register

Decisions given by the founder on **December 9, 2026** on the [review pack](README.md).

**What these decisions authorize.** Revisions to the planning documents, the governance drafts and the prototype, and nothing else. Implementation is not yet authorized. Nothing here changes Production, Gate 4 (SP-ACT-001) or spending.

Status key:

* **Approved:** direction settled; built only once development is authorized.
* **Approved with amendments:** settled, with the founder's changes written in.
* **Approved in principle:** settled, but one artifact still needs founder approval before activation.
* **Pending:** not yet decided.

## Register

| # | Decision | Status | What was decided | Still needed |
|---|---|---|---|---|
| 1 | Home recommendations | **Approved with amendments** | Home order: (1) unseen Clique, (2) followed creators, (3) reposts from followed members, (4) interest-based recommendations. At most 1 recommendation in every 5 positions when there is enough relationship content; a labelled cold start for members without relationships. Recommendations are labelled, never displace eligible followed content and can be switched off. **The 100% eligible distribution coverage commitment stays; it is not reduced to 99%.** Coverage and reach are reported separately. | Approve the suspension thresholds (§1 below) |
| 2 | View count placement | **Approved** | Views move to the bottom left of the media. Like, Comment, Repost, Share and Save stay in the bar. No Share or Save over media. Creator Insights preserved. | None |
| 3 | Home header | **Approved as originally specified** | Header holds Feedback and Create. Settings is not substituted for Create. Insights and Settings move to the owner area of your own profile. Navigation reviewed for duplication without changing the primary navigation on its own. | None (review findings in [04-TECHNICAL-IMPACT.md §7](04-TECHNICAL-IMPACT.md)) |
| 4 | Quick Feedback in the header | **Approved** | "Help Shape Splitpost" returns to the header. **Reversal recorded** (R1 below). | None |
| 5 | Topics per post | **Approved** | Up to 3 subcategories across different categories. Each implies its category without using a slot. | None |
| 6 | Public topic tags | **Approved** | Tags shown publicly and clickable. Sensitive-topic and advertising safeguards unchanged. | None |
| 7 | Taxonomy tx-0.3 | **Pending** | Readable list prepared ([03-TAXONOMY.md](03-TAXONOMY.md)) with existing, new, renamed and deprecated topics and the three deprecations explained. The loader check is evidence of structural validity only. | Your review of the list |
| 8 | Feedback recognition | **Approved in principle** | 50 non-redeemable Connection Points for feedback that ships. Monthly and pilot limits, duplicate controls, founder authorization and audit approved. Shown clearly apart from reward-eligible points. No new currency or financial entitlement. | Approve Rewards Rules 1.5-interim ([draft](governance/REWARDS-RULES-1.5-interim-DRAFT.md)) before activation |
| 9 | Community Champions | **Approved** | **Reversal recorded** (R2 below). Opt-in. Weekly, monthly and all-time. Sample, test, team, fraudulent and under-review accounts excluded. Verified, eligible points only. No prizes. Reached from My Split. | Approve which point categories count (§2 below) |
| 10 | Release timing | **Approved with clarification** | No member-visible change before the pilot week-one review. Development authorization and Production release authorization are separate decisions. Once Gate 4 is closed and the review pack is approved, development may proceed in isolation and in parallel, respecting real technical dependencies. | Development authorization (after Gate 4 close) |

## Recorded reversals

| Ref | Earlier decision | Reversed by | Effect |
|---|---|---|---|
| **R1** | December 1, 2026: feedback removed from the header (commit `835421a`); a test asserts its absence. | Decision 4, December 9, 2026 | "Help Shape Splitpost" returns to the header. The absence test is replaced by a presence test when built. |
| **R2** | November 26, 2026 (BL-1): "There are no leaderboards." Recorded in REWARDS.md, CONNECTION-SCORE-PRIVACY.md, SP-PRG-001.md, ACCEPTANCE-CHECKLIST.md (BL-1) and DELIVERY-TRACKER.md. | Decision 9, December 9, 2026 | An opt-in, prize-free Community Champions board is allowed. Each of those documents now carries a dated note pointing here; the old text stays as history until the feature ships. |
| **R3** | Home is followed posts only; "Discovery never changes Home" (DISCOVERY.md, RELATIONSHIPS.md, CONSTITUTION-DRAFT §3.2, SP-DESIGN-001, SP-UX-001). | Decision 1, December 9, 2026 | Labelled, capped recommendations may appear on Home below the relationship tiers. Coverage stays 100%. Same dated-note treatment. |

## 1. Proposed recommendation suspension thresholds (for approval)

You asked us to keep the 100% commitment and to separate coverage from reach. They measure different things, so they get different thresholds.

| | **Distribution coverage** | **Member reach** |
|---|---|---|
| Question it answers | Did Splitpost make every eligible followed post available in each eligible follower's Home? | Did followers actually see those posts? |
| Who controls it | Splitpost (the feed function) | Members (whether and how far they scroll) |
| Commitment | **100%, unchanged.** A promise. | No promise. Watched for harm. |
| Measured as | Eligible followed posts served in a follower's Home within 7 days ÷ eligible followed posts, per follower, daily | Followers who gave the post a view within 7 days ÷ eligible followers, daily |

**Coverage threshold: zero tolerance.** By design, recommendations can never take a followed post's place (pages grow instead). So any eligible followed post not served because of the recommendation path is a defect, not a trade-off. **One such event suspends recommendations for everyone at once**, automatically, and alerts you. They stay off until the cause is fixed and you approve turning them back on. Shortfalls with other causes (a post on hold under moderation, a block, a deleted account) aren't eligible in the first place, so they don't count.

**Reach threshold: suspend on a sustained drop.** During rollout, 10% of members keep recommendations off as a comparison group. If, for members with recommendations on, the 7-day reach of followed posts falls **more than 10% (relative) below the comparison group for 3 days in a row**, recommendations are suspended automatically and come to you for review. To avoid acting on noise, a day only counts when both groups have at least 500 eligible follower-post pairs. Separately, a drop of more than 5% for 3 days triggers a warning (no suspension).

Why these numbers: zero for coverage, because anything else would quietly turn 100% into less. For reach, 10% over 3 days is large enough to rule out day-to-day noise at pilot size but small enough to catch real crowding-out within a week. The comparison group removes weekday and seasonal swings that a fixed baseline would mistake for harm. Both numbers sit in settings and can be changed by you without a deployment.

## 2. Proposed Community Champions point categories (for approval)

Rankings must use verified, eligible points only. Under Rewards Rules 1.4, points now come from two sources (the older engagement points were retired at the Clique loyalty handover).

| Point category | Counts? | Reason |
|---|---|---|
| Clique points: 4 per qualified view, plus Boost and Boost Plus, once confirmed | **Yes** | The core, server-checked way to earn. |
| Qualified referral points (10), once approved after review | **Yes** | Reviewed and verified. |
| Own-audience referral points (10) | **No** (recommended) | Rewards a creator's existing following, so the board would become a follower-count contest. Already excluded from the fan pool for the same reason. |
| Feedback recognition (50, decision 8) | **No** (recommended) | Founder-awarded, not earned through activity. One award would move someone up a weekly board, and feedback shouldn't become a contest. |
| Points from earlier rule versions (legacy engagement points) | **No** (recommended) | Keeps every period comparable for new and early members. Weekly and monthly boards aren't affected anyway; this only matters for all-time. |
| Points pending review, rejected or reversed | **No** | Not verified. Reversed rows leave at the next nightly refresh. |
| Simulated earnings or reward estimates | **No** | Never shown on the board. |

Periods: weekly (Monday to Sunday) and monthly (calendar month), Toronto time; all-time counts from the day Champions launches. Points count in the period in which they were confirmed.
