# SP-UX-002 v1.3 — Engagement & Experience Update: earliest safe Production release

Prepared December 10, 2026 under the founder's Staging Authorization and Expedited Release Directive. This is an assessment and a request for decisions. It authorizes nothing. Production deployment and activation each still need the founder's explicit approval.

## 1. One deployment, then activation by switch

All v1.3 code ships to Production in **one deployment**, with every switch off. That deployment:

* merges the dev branch to `main`, which deploys the member app;
* releases the six held migrations through `deploy-db-members-production`, with the founder's approval.

With every switch off, members see exactly what they see today. The full regression suites prove this, and it is checked again on Staging before acceptance.

Releases 1 and 2 are consolidated, as recommended in 09-DELIVERY-UPDATE.md §4. There is no separate navigation-only deployment. What differs between capabilities is only *when each switch is turned on*.

**Earliest deployment:**
* after the founder's Staging acceptance;
* after Gate 4 closes;
* after Production has been stable for at least one full pilot day (the pilot starts December 12).

Realistically that means **December 14 to 15**. Deploying with the switches off does not touch the pilot baseline.

## 2. Capabilities by release condition

| Group | Switches | Release condition already approved | Earliest activation |
|---|---|---|---|
| A. Navigation fixes | ux13_navigation | Week-one review; the founder approved early release in principle on Dec 10 | Deployment day (about Dec 15) |
| B. Experience: post layout, header and profile, Discover, topics, My Interests, Quick Feedback | ux13_post_layout, ux13_layout, ux13_three_topics, ux13_my_interests, ux13_discover, ux13_feedback | Week-one pilot review (Release 1). Release 2 also needs tx-0.3 activated on Production, which is a founder SQL step | After the week-one review, about **Dec 19**; or deployment day if the founder changes the condition (§3) |
| C. Home recommendations | ux13_home_suggestions | A full baseline week of coverage measurement on Production. Measurement starts at deployment | About **Dec 22 to 23**, if deployment is Dec 15; otherwise Jan 2 (no releases Dec 24 to Jan 1) |
| D. Recognition points and Community Champions | feedback_recognition, community_champions | Publication of Rewards Rules 1.5-interim and Privacy Notice 1.4-interim, then member re-acceptance | Only after policy authorization; no date proposed |

Groups C and D keep their approved conditions unchanged.

## 3. The one remaining decision on release conditions

The founder asked not to create a navigation-only release when the other low-risk improvements can follow within a similar timeframe. Group B is three or four days behind group A. There are two honest ways to close that gap:

* **Option 1 (keeps every approved condition): activate A and B together after the week-one review, about Dec 19.** This means one activation, and the week-one baseline is undisturbed. The cost is that pilot members live with the current Back behaviour for about four more days.
* **Option 2 (changes one condition): activate A and B together on deployment day, about Dec 15.** This waives the week-one review condition for group B only. The cost is that the second half of week one no longer measures the current experience, so the week-one review compares a mixed week.

**Recommendation:** Option 1, unless the founder sees the current Back behaviour as hurting the pilot. The difference is four days, and it keeps the baseline that the review exists to protect. Either way, it is one activation, not a navigation-only release.

## 4. What the founder will be asked to approve, in one request, after Staging acceptance

1. **Production deployment.** Merge to `main` and release the six migrations to member Production, with every switch off.
2. **Production founder SQL on deployment day.** Turn Home measurement on, and schedule the nightly jobs for Home measurement and the daily protection check. These start the baseline week for group C.
3. **Activation of groups A and B together.** The date follows the founder's choice in §3. It includes the tx-0.3 load, activation copy and activation on Production.
4. **Later, each on its own condition:** group C after the baseline week, and group D after policy authorization.

## 5. Safeguards that do not change

These all still apply:
* Visual acceptance against the baseline.
* CI green on the pull request to `main`.
* Held migrations and the Production compatibility check.
* A guarded rollback for every migration.
* Every switch able to be turned off at once.
* P1 privacy for Champions.
* 100% coverage protection before recommendations go on.
* Recognition stays non-redeemable and outside simulated rewards.
* Existing points and rewards untouched.
* No policy publication without authorization.
* No new spending.
