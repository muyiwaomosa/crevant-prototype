# SP-UX-002 v1.3 · Final approval pack

Prepared December 9, 2026 from the founder's proposed final decisions of the same day. **One document, seven items.**

> **Formally approved by the founder, December 9, 2026: all seven items, with the final amendments recorded in the [decision register](00-DECISION-REGISTER.md#formal-planning-approval-december-9-2026).** The most important is the **immediate privacy enforcement amendment (P1)**, which is written into §3, §4 and §5 below. Approval of §4 and §5 is approval of draft wording only: neither policy version is published or activated, and no member re-acceptance is triggered, without separate founder authorization. Planning and design are approved and baselined; implementation awaits Gate 4 close-out and separate development authorization.

**What approval of this pack does not do.** It authorizes no application implementation, no Production change and no spending. It doesn't activate any policy version or ask members to re-accept anything; each of those needs its own explicit authorization later. **Gate 4 remains the immediate operational priority**, and nothing here touches it.

| # | Item | Section |
|---|---|---|
| 1 | Final taxonomy changes | [§1](#1-final-taxonomy-changes) |
| 2 | Recommendation monitoring and suspension rules | [§2](#2-recommendation-monitoring-and-suspension-rules) |
| 3 | Community Champions ranking rules | [§3](#3-community-champions-ranking-rules) |
| 4 | Exact Rewards Rules 1.6-interim amendments | [§4](#4-exact-rewards-rules-16-interim-amendments) |
| 5 | Exact Member Privacy Notice amendment | [§5](#5-exact-member-privacy-notice-amendment) |
| 6 | Final integrated prototype | [§6](#6-final-integrated-prototype) |
| 7 | Revised development and release schedule | [§7](#7-revised-development-and-release-schedule) |
| | Approval record | [Record](#approval-record) |

---

## 1. Final taxonomy changes

Accepted in principle on December 9: the 22 categories, every existing id kept, and the three deprecations. What's left to approve is the final list in [03-TAXONOMY.md](03-TAXONOMY.md). It is summarized here:

| Change | Count | Detail |
|---|---|---|
| Categories | 22 | Unchanged; no new categories |
| Existing subcategories kept as they are | 74 | Same id, same name |
| Renamed | 4 | Entrepreneurship, Investing, Personal finance, Mobility (old names kept as search synonyms) |
| New | 176 | 166 from the first draft, plus **10 from your review**: Business strategy, Content creation, Robotics, Volleyball, Table tennis, Teaching, Recovery (high sensitivity), Preventive health (elevated), Adventure travel, Sculpture |
| Covered instead of added | 10 | Discipline, Motivation, Time management, Business operations, Innovation, Research, Biographies, Culture & experiences, Illustration, Workplace productivity: each is already covered by an existing topic, and the word is now a search synonym of it ([reasons](03-TAXONOMY.md#your-december-9-review-of-proposed-additions)) |
| Deprecated | 3 | Sales & marketing, Photography & crafts, Prayer study & reflection, each split into its parts; old posts keep their labels |
| Label change | 1 | **Football becomes "Football (Soccer)"**, with "football" and "soccer" as synonyms. American Football is unchanged |
| **Subcategories members can choose** | **254** | |

No post, label or member interest is rewritten. The loader check (exit 0, 22 categories, 257 topic records, every relation resolved) shows only that the seed is structurally valid.

**Approved and baselined December 9, 2026.** Further expansion follows actual member behaviour, through change control.

---

## 2. Recommendation monitoring and suspension rules

### 2.1 Distribution coverage (approved)

* **Commitment: 100% of eligible followed posts are available in every eligible follower's Home.** Not reduced to 99%.
* **Suspension:** if recommendations cause any eligible followed post to become unavailable, recommendations are suspended immediately for everyone and you are alerted. They stay off until the cause is fixed and you approve turning them back on.
* This rule applies at **any pilot size**. It doesn't depend on samples, because a single event is a defect, not a statistic.
* **Fail-safe:** if coverage can't be measured for 24 hours (for example, the serving log stops writing), recommendations are also suspended. A 100% promise has to be verifiable.
* Not counted against coverage, because the post isn't eligible: posts on hold under moderation, blocked or muted creators, deleted posts and accounts.

### 2.2 Reach monitoring (thresholds approved in principle)

Reach is the share of eligible followers who actually viewed a followed post within 7 days. Members control it, so it is monitored for harm rather than promised.

**Approved in principle:** a warning at a 5% relative decline, and suspension at a decline of more than 10% for three consecutive days.

**Proposed for approval: when those thresholds may act.** They apply only when the data is reliable enough to tell a real decline from chance.

| Requirement (each group, each daily evaluation) | Minimum | Why |
|---|---|---|
| Eligible follower-post pairs in the rolling 7-day window | **2,500** | About 1,250 pairs per group are needed to detect a 10% relative drop at 95% confidence with 80% power; doubled because one follower's views of different posts are related |
| Distinct active followers (opened Home on at least 3 of the last 7 days) | **100** | So a handful of very active or inactive people can't swing the result |
| Distinct creators with eligible posts | **20** | So one creator's good or bad week can't swing it |
| Data completeness for the window (serving log and view records, from the existing health checks) | **99%** | A data gap must never look like a drop in reach |
| Consecutive days meeting all of the above before automatic action starts | **7** | Avoids acting on the first good day after a quiet spell |

**What the pilot size means.** The first pilot cohort is proposed at 10 to 20 members (ACCEPTANCE-CHECKLIST O6). A 10% comparison group would be one or two people, which can't detect anything and would only deny them the feature. So:

* **While there are fewer than 1,000 active members**, no comparison group is held back. Reach is reported as **insufficient data**, and you review it weekly in a simple before-and-after view: each member's reach in the baseline week compared with since. That view is for judgement only and never suspends anything automatically.
* **From 1,000 active members**, a 10% comparison group is held back, and the automatic reach rules start once the minimums have been met for 7 consecutive days.
* The coverage rule (2.1) is automatic throughout, at any size.

**Four states, always shown on the founder dashboard:**

| State | When | What happens |
|---|---|---|
| **Insufficient data** | Any minimum above not met | No automatic reach action. Shown with the counts that are short, so it is never mistaken for "fine". Weekly founder review |
| **Normal** | Minimums met; decline 5% or less, or not distinguishable from zero | Nothing |
| **Warning** | Minimums met; relative decline above 5% on any day | Alert to you; no suspension |
| **Confirmed deterioration** | Minimums met; on **3 consecutive days** the decline is above 10% **and** statistically confirmed (the one-sided 95% confidence bound, using follower-clustered errors, shows a real decline) | Recommendations suspended automatically; they come back only with your approval |

A decline above 10% that isn't statistically confirmed stays a **Warning** with a founder review. This is how insufficient data and confirmed deterioration are kept apart: a big drop seen in thin or noisy data alerts you, but only a confirmed one switches recommendations off.

Reach is measured on posts whose 7-day window has closed, so the automatic signal lags by about a week. A 48-hour reach figure is shown beside it as an early indicator but never triggers anything. Every number above is a setting you can change without a deployment.

**Approved in full December 9, 2026.** Recommendations suspended for confirmed deterioration or coverage failure need founder approval before reactivation.

---

## 3. Community Champions ranking rules

As decided on December 9. Champions recognizes meaningful contribution, not only financially redeemable activity.

| | Rule |
|---|---|
| **Counts** | Confirmed Clique points from qualified views (4 per view). Eligible confirmed Boost and Boost Plus points. Approved referral points. Verified, issued feedback recognition points (50 per award) |
| **Doesn't count** | Points pending review, unverified, reversed or declined; points reversed or held for fraud; points from earlier rule versions (the retired engagement points), so every period is comparable for new and early members |
| **Never shown** | Sample creators, Splitpost's own and test accounts, team accounts, accounts under review or restricted, and anyone who hasn't opted in |
| **Participation** | Opt-in. Members choose to appear in My Split and can leave at any time |
| **Privacy enforcement (P1)** | Opting out, blocking or being blocked, and account deletion take effect on the ranking **immediately** when the action completes, enforced at the data-access level. Totals may be recalculated daily, but no stored total, cached response or stale record can override a member's current choice ([04 §9](04-TECHNICAL-IMPACT.md#9-community-champions-73-decision-9-reversal-r2)) |
| **Periods** | Weekly (Monday to Sunday) and monthly (calendar month), Toronto time; all-time from the day Champions launches. Points count in the period they were confirmed |
| **Shown** | To other eligible signed-in members: display name, ranking position and counted points only. Never earnings or simulated financial amounts, individual referral activity, viewing signals, private interests or private relationship information |
| **Prizes** | None. No additional financial prize of any kind |
| **Redeemability** | Counting recognition points in Champions **doesn't make them redeemable**. They stay under **Recognized** in My Split, never become reward-eligible and never enter the fan pool |
| **Fraud safeguards** | Reversed points drop out at the next nightly refresh. A week far above a member's usual activity (a configurable multiple of their median week) is held for founder review before appearing |

**Referral reading confirmed (December 9):** both approved referral types count, qualified referrals and own-audience referrals.

**Approved December 9, 2026**, with the immediate privacy enforcement amendment.

---

## 4. Exact Rewards Rules 1.6-interim amendments

> **Renumbered December 16, 2026 (founder decision Q1, SP-PRODUCT-004A):** SP-PRODUCT-004A publishes Rewards Rules 1.5-interim (the 25-creator Clique limit), so this wording becomes **Rewards Rules 1.6-interim**. Only the version numbers in this section changed. The "Current" text quoted below is 1.4-interim, which it was approved against; before publication these passages are applied to the then current text (1.5-interim, `docs/policies/interim-1.0/REWARDS-RULES.md`).

Against the current approved version, [Rewards Rules 1.4-interim](../../policies/interim-1.0/REWARDS-RULES.md) (effective December 8, 2026). Only these passages change; everything else stays word for word, including point values, Boost, slots, the cooldown, qualified views, referrals, pauses, the fan pool and settlement. My Split keeps its two existing categories, **Recognized** and **Reward-eligible**; nothing new is added to it.

**Not activated by approval.** Approving this text doesn't publish version 1.6-interim or ask anyone to re-accept. That waits for your separate, explicit authorization.

### 4.1 Header

| | Text |
|---|---|
| Current | Version: 1.4-interim \| Effective date: December 8, 2026 \| Operator: 1000859123 ONTARIO INC. |
| Proposed | Version: 1.6-interim \| Effective date: [set when you authorize publication] \| Operator: 1000859123 ONTARIO INC. |
| In plain words | New version number. |

### 4.2 "What changed" summary (replaces "What changed in version 1.5"; the 1.5 summary moves to the archive with the 1.5 text)

Proposed:

> ## What changed in version 1.6
>
> * **Feedback recognition:** when something you suggested or reported through Help Shape Splitpost is built and released, Splitpost may recognize it with 50 recognition points (section 1A). Recognition points can't be redeemed and don't take part in simulated rewards.
> * **Community Champions:** an optional ranking you can choose to appear in (section 1B). It has no prizes.
> * **Nothing else changes.** Point values, Boost, referrals, slots, the cooldown, qualified views, limits and calculations are as in version 1.5. Points you already have stay exactly as they are.

### 4.3 Section 1, first bullet

| | Text |
|---|---|
| Current | Your Connection Points total is every point you've earned legitimately and that is confirmed: points earned under earlier versions, Clique points (sections 2 and 3) and referral points (section 7). Points still under review are shown separately until the review ends, and reversed points don't count. Each point counts once. |
| Proposed | Your Connection Points total is every point you've earned legitimately and that is confirmed: points earned under earlier versions, Clique points (sections 2 and 3), referral points (section 7) and recognition points (section 1A). Points still under review are shown separately until the review ends, and reversed points don't count. Each point counts once. |
| In plain words | Recognition points are part of your total. |

### 4.4 New section 1A (inserted after section 1)

> ## 1A. Feedback recognition
>
> * When you send feedback through **Help Shape Splitpost** and Splitpost builds and releases what you suggested, or fixes what you reported, a person at Splitpost may award you **50 recognition points**. Each award is decided by the founder, one at a time, and recorded with a reason. Awards are never automatic, and sending feedback never earns points by itself.
> * **Recognition points count your contribution. They can't be redeemed.** They don't take part in the fan pool or any simulated reward (section 9), and they never become reward-eligible later. In My Split they are shown under **Recognized**, apart from reward-eligible points.
> * **Limits:** at most one award per member per calendar month (Toronto time), and at most three per member during the early access pilot.
> * **Duplicates:** when several members send the same idea, the award goes to the first verified submission. The others are told their feedback was linked to it.
> * Splitpost's own accounts, sample creators, and test and team accounts can't receive awards.
> * Awards can be reviewed and reversed under section 6, like any points.

In plain words: a new, capped, founder-decided way to be recognized, never redeemable.

### 4.5 New section 1B (inserted after section 1A)

> ## 1B. Community Champions
>
> * **Community Champions** is an optional ranking of members by Connection Points for this week, this month and all time. You appear only if you choose to, in My Split, and you can leave at any time. **When you leave, you stop being shown to other members straight away.**
> * Other members see only your display name, your position and the points that count. It never shows your simulated earnings or any other financial amount, your referral activity, your viewing signals, your interests or who you follow.
> * **Blocking works here too, straight away.** If you block someone, or they block you, neither of you sees the other in Community Champions from the moment the block is made. If you delete your account, you are removed straight away.
> * **What counts:** confirmed Clique points (section 2), eligible confirmed Boost and Boost Plus points (section 3), approved referral points (section 7) and recognition points once issued (section 1A). Points count in the week and month they were confirmed.
> * **What doesn't count:** points under review, unverified, reversed or declined; points reversed or held because of suspected fraud; and points from earlier rule versions.
> * Sample creators, Splitpost's own and test accounts, team accounts, and accounts under review or restricted are not shown.
> * **There are no prizes.** A ranking is not a reward, an entitlement or a promise of anything. Recognition points counted here stay non-redeemable.

In plain words: an opt-in, prize-free ranking with the counting rules from §3. Leaving, blocking and deleting your account take effect on it at once, not at the next daily calculation (P1).

### 4.6 Section 2, "What doesn't earn"

| | Text |
|---|---|
| Current | **What doesn't earn:** liking, saving, commenting on, reposting or sharing a post; opening a post without a qualified view; following; joining a Clique; publishing; viewing or clicking an ad; how many followers anyone has. |
| Proposed | **What doesn't earn:** liking, saving, commenting on, reposting or sharing a post; opening a post without a qualified view; following; joining a Clique; publishing; sending feedback (only an award under section 1A does); viewing or clicking an ad; how many followers anyone has; appearing in Community Champions. |
| In plain words | Makes clear that sending feedback and being ranked earn nothing by themselves. |

### 4.7 Section 9, "What takes part in the fan pool"

| | Text |
|---|---|
| Current | **What takes part in the fan pool:** confirmed Clique points (base, Boost and Boost Plus) and qualified referral points, from your first qualifying contribution. Own-audience referral points don't. Points from earlier versions keep the eligibility they had when they were given. |
| Proposed | **What takes part in the fan pool:** confirmed Clique points (base, Boost and Boost Plus) and qualified referral points, from your first qualifying contribution. Own-audience referral points and recognition points don't. Points from earlier versions keep the eligibility they had when they were given. |
| In plain words | Recognition points are kept out of the fan pool. |

### 4.8 Section 11, second bullet

| | Text |
|---|---|
| Current | Changes to point values, Boost, slots, the cooldown, qualified view thresholds, limits or calculations get a new rule version, are announced before they take effect, apply going forward only, and never remove points already confirmed. … |
| Proposed | Changes to point values, Boost, slots, the cooldown, qualified view thresholds, recognition awards and their limits, what counts in Community Champions, limits or calculations get a new rule version, are announced before they take effect, apply going forward only, and never remove points already confirmed. … (rest unchanged) |
| In plain words | Recognition and Champions rules can only change through a new version, like everything else. |

**Draft wording approved December 9, 2026**, including the P1 wording in 4.5. Not published or activated; no re-acceptance until separately authorized.

---

## 5. Exact Member Privacy Notice amendment

> **Renumbered December 16, 2026 (founder decision Q1, SP-PRODUCT-004A):** SP-PRODUCT-004A publishes Member Privacy Notice 1.4-interim (mentions), so this wording becomes **Member Privacy Notice 1.5-interim**. Only the version numbers in this section changed. The "Current" text quoted below is 1.3-interim, which it was approved against; before publication these passages are applied to the then current text (1.4-interim, `docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md`).

Against the current approved version, [Member Privacy Notice 1.3-interim](../../policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md) (effective December 8, 2026). Community Champions is the first place another member can see your points, so the notice must say so. Two small additions for feedback recognition keep the notice accurate about the award record. Not activated by approval: publication of version 1.5-interim and any re-acceptance wait for your explicit authorization.

### 5.1 Header

| | Text |
|---|---|
| Current | Version: 1.3-interim \| Effective date: December 8, 2026 \| … |
| Proposed | Version: 1.5-interim \| Effective date: [set when you authorize publication] \| … (rest unchanged) |

### 5.2 "What changed" summary (replaces "What changed in version 1.4")

> ## What changed in version 1.5
>
> * **Community Champions:** if you choose to appear in Community Champions, other members see your display name and the points that count toward it. If you don't, nothing changes (section 5).
> * **Feedback recognition:** if your feedback is recognized with points, we keep a record of the award (sections 2 and 10).

### 5.3 Section 2, "Optional" (amended)

| | Text |
|---|---|
| Current | **Optional:** Support Intent (no payment details), commercial preferences (not used while advertising is off), and feedback you choose to send. |
| Proposed | **Optional:** Support Intent (no payment details), commercial preferences (not used while advertising is off), feedback you choose to send, and whether you choose to appear in Community Champions. If your feedback is recognized with points, we record the award: the amount, the date, who approved it and why. |

### 5.4 Section 5, Clique points bullet (amended)

| | Text |
|---|---|
| Current | **Your viewing signals, Clique points, Boost and slots** are visible to you and to authorized Splitpost staff, not to other members. Creators don't see who gave them Boost. |
| Proposed | **Your viewing signals, Clique points, Boost and slots** are visible to you and to authorized Splitpost staff, not to other members, except the points total shown in Community Champions if you choose to appear there (below). Creators don't see who gave them Boost. |

### 5.5 Section 5, new bullet (after the Clique points bullet)

> * **Community Champions** is off unless you turn it on. If you choose to appear, other eligible signed-in members can see only your display name, your ranking position and the points that count toward the ranking for this week, this month and all time. They never see your earnings or any simulated financial amount, your individual referral activity, your viewing signals, your private interests or your private relationship information, such as who you follow or who is in your Clique. You can leave at any time in My Split. **Leaving, blocking and deleting your account take effect straight away:** from the moment you leave, no other member sees you there; from the moment you block someone, or someone blocks you, neither of you sees the other there; and if you delete your account, you're removed at once. Our daily ranking calculation never overrides these choices. Splitpost's own, sample, test and team accounts never appear.

### 5.6 Section 5, points bullet (amended)

| | Text |
|---|---|
| Current | Your points, simulated amounts, Support Intent and commercial preferences are visible to you and to authorized Splitpost staff, not to other members. |
| Proposed | Your points, simulated amounts, Support Intent and commercial preferences are visible to you and to authorized Splitpost staff, not to other members. The only exception is the points total shown in Community Champions if you choose to appear there. |

### 5.7 Section 8, "Your choices and rights" (new bullet after "Optional information")

> * **Community Champions:** join or leave at any time in My Split.

### 5.8 Section 10, retention table (new row after "Clique points, awards, progress and reviews")

> | Community Champions choice and the daily ranking totals | Your choice: until you change it or delete your account. Ranking totals: recalculated every day; they never decide who is shown, because leaving, blocks and account deletion apply straight away. On account deletion your ranking records are deleted with your account |

### 5.9 Section 11, "Changes" (new entry)

> **Version 1.5-interim ([date]):** adds Community Champions (sections 2, 5, 8 and 10) and the record of feedback recognition awards (section 2).

**Draft wording approved December 9, 2026**, including the P1 wording in 5.5 and 5.8. Not published or activated; no re-acceptance until separately authorized.

---

## 6. Final integrated prototype

https://claude.ai/artifact/GAbhbLsnhGJKv7pCT5KPe4 (press Play on Mobile or Desktop; guide in [02-PROTOTYPE.md](02-PROTOTYPE.md)). It now reflects every decision in this pack:

* Home in the approved order, at most 1 suggestion in 5, labelled, with Follow on suggestions. **Tweaks › member = new** shows the cold start.
* View count bottom left on media; Like, Comment, Repost, Share and Save in the bar.
* Header with Help Shape Splitpost and Create; Insights and Settings in your profile's owner area.
* Desktop Discover no longer repeats Creators to Discover in the right rail. Home keeps it. The primary navigation is unchanged.
* Topic picker with the 10 taxonomy additions and **Football (Soccer)**.
* Community Champions, opt-in, with "How rankings work" listing the §3 rules; recognition points shown under Recognized in My Split.

It was checked in a real browser at mobile and desktop widths. The automated journey checks pass, but they are not a substitute for that visual review.

**Visually accepted by the founder December 9, 2026, and now the mandatory visual acceptance baseline.** Versioned evidence that doesn't depend on the link: [baseline/](baseline/README.md) (prototype source, journey checks, 17 screenshots and their hashes, artifact version `1796848163-9374`).

---

## 7. Revised development and release schedule

Detail in [05-IMPLEMENTATION-PLAN.md](05-IMPLEMENTATION-PLAN.md).

* **Effort accepted:** about 20.5 development days; about 8 to 10 working days elapsed in parallel, subject to actual progress and dependencies.
* **Development starts Monday, December 14**, if Gate 4 has closed and you authorize development.
* **First member-visible release: December 22**, for the parts that are ready and pass acceptance: the post layout and views, navigation and the header, profile changes and Quick Feedback. It goes ahead only if all of these hold:
  * the pilot week-one review is complete;
  * every acceptance criterion for those parts is met;
  * Production is confirmed stable;
  * support is available.
* **Not forced into December.** Topics, My Interests and Discover depend on groundwork that finishes about December 23, so they can't be accepted in time; they release on **January 5**. If any December condition fails, everything moves to January 5.
* **Recommendations** follow after a full baseline week and My Interests, from about January 7. Pilot-size rules are in §2.
* **Recognition and Champions** wait for your separate authorization to publish Rewards Rules 1.6-interim and Privacy Notice 1.5-interim and to ask for re-acceptance.
* **Development and Production release stay separately authorized.**

**Approved December 9, 2026**, with the founder's release numbering: Release 1 (December 22, conditional), Release 2 (January 5), Release 3 (from January 7), Release 4 (after separate policy authorization). All dates are conditional targets, not deployment authorizations.

---

## Approval record

| # | Item | Founder decision, December 9, 2026 |
|---|---|---|
| 1 | Final taxonomy (§1) | **Approved**, baselined; change control for further expansion |
| 2 | Monitoring and suspension rules (§2) | **Approved in full** |
| 3 | Champions rules (§3) | **Approved**; both referral types count; **P1 immediate privacy enforcement** added |
| 4 | Rewards Rules 1.6-interim text (§4) | **Draft wording approved**, with P1; not published |
| 5 | Privacy Notice 1.5-interim text (§5) | **Draft wording approved**, with P1; not published |
| 6 | Final prototype (§6) | **Visually accepted**; mandatory baseline |
| 7 | Schedule (§7) | **Approved**; dates are conditional targets |

Separate, later authorizations, not given: development (after Gate 4 closes; [request](08-DEVELOPMENT-AUTHORIZATION-REQUEST.md)); each Production release; publication of the two policy versions with member re-acceptance.
