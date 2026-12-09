# SP-UX-002 v1.3 · Engagement & Experience Update: founder review pack

Status: **for founder review, December 9, 2026.** Planning, assessment and design prototyping only. Nothing here changes the application, the database, Production configuration, economic rules or spending, and nothing in it is scheduled before Gate 4 (SP-ACT-001) closes and the pilot's first week has been reviewed.

One approval covers the whole update. This page lists every decision that needs you, each with a recommendation, so you can approve, change or reject them in one pass rather than one by one.

| # | Deliverable | Where |
|---|---|---|
| D1 | Current-state assessment | [01-CURRENT-STATE-ASSESSMENT.md](01-CURRENT-STATE-ASSESSMENT.md) |
| D2 | Integrated interactive prototype, mobile and desktop | https://claude.ai/artifact/GAbhbLsnhGJKv7pCT5KPe4 (press Play on either prototype), guide in [02-PROTOTYPE.md](02-PROTOTYPE.md) |
| D3 | Complete content taxonomy and its migration | [03-TAXONOMY.md](03-TAXONOMY.md), seed [taxonomy/content-taxonomy.v0.3.json](taxonomy/content-taxonomy.v0.3.json) |
| D4 | Technical impact assessment | [04-TECHNICAL-IMPACT.md](04-TECHNICAL-IMPACT.md) |
| D5 | Consolidated implementation and release plan | [05-IMPLEMENTATION-PLAN.md](05-IMPLEMENTATION-PLAN.md) |

## What we found first

Several requirements are already true in the live app, which makes this update smaller than it looks:

* Home already has one feed with no For You, Following or My Clique tabs (UX-49). It is Clique posts first, then followed posts by time.
* Profiles already have exactly two tabs, Posts and Reposts.
* There is already one composer. The format already follows what you attach.
* Every member can already upload a cover (`profile_covers` has been on since December 5).
* **There are no Share or Save icons on pictures or videos in the member app.** Share and Save appear only in the bottom engagement bar (`src/app/components.tsx:347`). Requirement 4.3 is therefore already met in the code. If you saw them somewhere specific (a screenshot, the public site, an older build), point us to it and we'll remove that copy.

## Decisions for your approval

Each row is one decision. "Recommended" is what the prototype shows and the plan assumes.

| # | Decision | Recommended | Why |
|---|---|---|---|
| **1** | **Home recommendations and the distribution promise.** Today's approved rule is "Home is only people you follow, newest first; Discovery never changes Home" (RELATIONSHIPS.md CON-08, CONSTITUTION-DRAFT §3.2, SP-DESIGN-001). Adding suggested posts changes that promise. | **Approve with safeguards:** suggested posts are always labelled ("Suggested for you · because you like Football"), capped at 1 in every 5 positions, never placed above unseen Clique posts, never displace or reorder followed posts, and can be switched off in My Interests. Followed-post coverage is measured daily and suggestions switch off automatically if coverage falls below 99%. Update the three documents to the new wording. | Meets 3.1 and keeps the creator promise measurable instead of assumed. Details in D4 §2. |
| **2** | **View count placement.** 4.4 puts the eye and count on the media. The bar currently ends with an eye "N viewers" button. Keeping both would show the count twice. | **Move the eye from the bar to the media** (bottom-left; on text posts, bottom-left of the text panel). Like, Comment, Repost, Share and Save stay exactly as they are. Keep today's meaning: unique members, shown from 5 views up. On your own posts the eye opens Insights. | 4.3 says the bar stays "exactly as it is". The eye is the only element that would move, so we're asking rather than assuming. |
| **3** | **Home header.** 3.4 asks for Feedback and Create. Create is already the centre of the 5-item nav, and the header today holds Insights and Settings. | **Feedback + Create, as specified**, with Insights and Settings moving into the Profile owner area (the prototype has both; Tweaks › headerVariant shows the alternative, Feedback + Settings). | Matches the requirement. The alternative avoids two Create buttons on phones; your call. |
| **4** | **Feedback back in the header.** It was removed by your decision on December 1 (commit 835421a) and a test asserts its absence. | **Restore it** as "Help Shape Splitpost" and retire that test. | 7.1 explicitly reverses the earlier decision; recording it keeps the history clear. |
| **5** | **Topics on a post.** Today: one subject, up to 2 tags, all under that one subject. | **Up to 3 subcategories, from any categories.** Each one adds its parent category automatically and free. The first topic stays the post's primary topic. | Real posts cross categories (Gospel is Music and Faith). The database check changes from 2 to 3 and drops the single-subject rule (D4 §4). |
| **6** | **Tags shown publicly.** Creator labels are owner-only today. | **Show the chosen topics publicly on the post** (4.6), but never use high-sensitivity topics for ads or creator-visible audience analytics, as today. | Tags describe the post, not the viewer, so showing them exposes nothing about members. |
| **7** | **Taxonomy tx-0.3.** 166 new subcategories, every existing id kept, 4 relabels to your wording, 3 combined topics retired without rewriting history. | **Approve tx-0.3 as drafted** (D3), with Gospel and Civic life marked elevated, Pregnancy high. | Meets 5.1 to 5.2 with no data migration. |
| **8** | **Feedback recognition (50 Connection Points).** The ledger only accepts approved earning actions, 50 points equals 5 referrals or about 12 qualified views, and Rewards Rules changes need a new version and re-acceptance (§11). | **Approve as non-redeemable recognition points** under Rewards Rules 1.5-interim: shown in the balance as "Recognition", excluded from the fan reward pool and from redemption, founder-approved per award, at most 1 award per member per month and 3 per member in total during the pilot, duplicates credited to the first verified submission only. | Meets 7.2 without a new currency or new financial entitlement. D4 §8 lists the rule changes. |
| **9** | **Community Champions leaderboard.** Leaderboards are currently prohibited in five approved documents (CONNECTION-SCORE-PRIVACY.md:45, REWARDS.md:198, SP-PRG-001.md:37, ACCEPTANCE-CHECKLIST.md:190, DELIVERY-TRACKER.md BL-1). | **Approve an explicit reversal, opt-in by default**: members choose to appear; display name and points only; verified, issued points only; sample, test, team and under-review accounts excluded; no prizes. | 7.3 needs the reversal recorded. Opt-in is the safer privacy default; opt-out (your wording) is possible if you prefer a fuller board from day one. |
| **10** | **Release timing.** | **No member-visible change before the pilot's week-one review.** Wave 0 (invisible groundwork) can start after Gate 4 closes; Waves 1 to 3 follow, each behind its own switch; Wave 4 (points and leaderboard) only after decisions 8 and 9 and the Rewards Rules update. | Keeps Gate 4 and pilot operations independent (§12). |

Smaller choices, each shown in the prototype, that we'll take as approved unless you say otherwise: Clique pictures grow from 40 to 46 px (54 px with the seafoam ring), with the same compact spacing and about 8 px more strip height; profile cover grows from 12:5 to 2:1 on phones and from 3:1 to 5:2 on desktop (existing covers keep their focal point, nobody re-uploads); the profile picture grows from 96 to 108 px and stays inside the cover edge; See All pages keep their filters when you come back.

## What this update will not do

No new paid services, infrastructure or recurring costs. No change to existing rewards, redemption or the fan pool beyond decision 8. No change to Gate 4, the publishing schedule, sample creator content, registration readiness or pilot operations. No implementation starts until you approve this pack.
