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

## 6. Readiness assessment for the combined Releases 1 and 2 (December 10, 2026)

The founder asked for Releases 1 and 2 to be combined, with December 14 to 15 as the target if every release condition is met. This section records where each condition stands. Nothing here authorizes deployment or activation.

### 6.1 Conditions for the Production deployment (every switch off)

| Condition | Status on December 10 | Evidence |
|---|---|---|
| Staging deployment of the full v1.3 code | Done | PRs 278 to 281 merged to `staging`; deploy-db-staging apply run 48553166398 and check run 48555044526 |
| Founder Staging SQL (activation, review seed) | Done, accepted by the founder | 01 and 02 results, Dec 10 |
| Twelve hosted journeys, mobile and desktop | **Done**: all twelve pass at both sizes in run 48599165960 (journey 7's photo step skipped, photos are off on Staging) | 12-FOUNDER-ACCEPTANCE-PACK.md §3 and §7 |
| Visual comparison against the approved baseline | Done, 17 of 17 screens; no material deviation open; remaining differences listed for the founder | 12-FOUNDER-ACCEPTANCE-PACK.md §4; side by side images kept privately |
| Community Champions technical acceptance | **Closed** by the founder on Dec 10 | `830_ux13_champions.sql` (P1 to P7: opt-out, block both ways, deletion, no gaps, stale data, no-store) and the isolated evidence run (80 checks); screenshots kept privately |
| Founder acceptance session on Staging | Pending, next step | 12-FOUNDER-ACCEPTANCE-PACK.md §2 |
| Gate 4 closed (opening posts, acceptance, G4-12 registration) | Pending, Dec 10 to 11 | Gate 4 has priority; nothing here touches member Production |
| One full stable pilot day on Production | Pilot starts Dec 12; first full day Dec 13 | Production monitoring |
| CI green on the pull request to `main` | At deployment | Required checks unchanged |
| Founder's explicit Production authorization | Pending | One consolidated request (§4) |

With the hosted journeys and visual comparison done, the only technical condition left is the founder's session. If it passes, every technical condition is met by December 11, and the remaining conditions are time-based (Gate 4 and one stable pilot day). **December 14 is achievable for the deployment, with December 15 as the fallback.**

### 6.2 What can be released when

| Group | What members get | Can be released | What it waits for |
|---|---|---|---|
| A. Navigation fixes | Back returns to where you were; kept scroll and search | **Immediately after deployment**, once the founder authorizes activation | Nothing beyond acceptance and deployment |
| B. Experience improvements | Post layout, header and profile, Discover, three topics, My Interests (retired interests kept until the member changes them), Quick Feedback without recognition points | **With A**, on the date the founder chooses in §3 (Option 1: about Dec 19, after the week-one review; Option 2: deployment day) | The week-one review condition (Option 1), or the founder changing it (Option 2). Production tx-0.3 load and activation copy (founder SQL, same day) |
| C. Home recommendations | Labelled "Picked for you" suggestions, at most one in five | **After additional monitoring**: one full baseline week of coverage measurement from deployment, about Dec 21 to 22; else Jan 2 | The baseline week and 100% coverage protection |
| D. Recognition points and Community Champions | 50-point non-redeemable recognition; opt-in rankings | **Only after policy publication and member re-acceptance** | Publication of Rewards Rules 1.5-interim and Privacy Notice 1.4-interim, member re-acceptance, then the founder's activation |

No group changes any genuine member's points or rewards. Each switch can be turned off at once.

### 6.3 No condition is waived here

The only open choice about a release condition is still §3 (Option 1 or Option 2 for group B). It will appear once, in the consolidated Production authorization request.

### 6.4 Update after the founder acceptance corrections (December 10, evening)

The founder accepted the build on December 10 subject to FA-01 to FA-04, and added FA-05 (media before the caption, an approved requirement not yet met). All five are built, merged to `staging` with CI green, and verified on hosted Staging (12-FOUNDER-ACCEPTANCE-PACK.md §8). Target unchanged: **December 14 for the combined activation of Groups A and B**, subject to final founder acceptance, Gate 4 completion, pilot stability and explicit Production authorization. Groups C and D stay under their approved monitoring and policy requirements.

| Condition | Status, evening of December 10 |
|---|---|
| FA-01 to FA-04 on Staging | **Done**; hosted checks pass on mobile and desktop (run 48632449527) |
| FA-05 media before the caption | **Done** on Staging: the video case is verified hosted at both sizes; photo by app tests, plus the founder's own photo check (pack §8.2, step 7). On Production it takes effect with `ux13_post_layout` (Group B); until then Production shows the caption first, as today |
| Hosted photo and video composer regression | **Video done** (attach, ready, publish, order, delete, both sizes). **Photo**: Staging photo posting is founder-only, so the hosted accounts can't post one; covered by app tests and the founder's step 7. This Staging restriction is not the Production pilot configuration: genuine member photo and video publishing is approved and on in Production under Gate 4, and nothing in v1.3 changes Production media permissions or safeguards |
| Final founder acceptance of the corrections | **Pending**: pack §8.2 |
| Gate 4, one stable pilot day | Unchanged: Gate 4 has priority; pilot starts Dec 12 |
| Production authorization | Pending, one consolidated request |

**Monitored risk: Home timeouts (57014).** No longer intermittent on desktop only: in the last three hosted runs they hit whichever journeys ran late in the run, at either size, and never in the first half. The Staging diagnostic found no locks or open transactions; the Home query is fast and doesn't grow with posts; one Home load sends about 35 API calls together, almost all from before v1.3. The working explanation is Staging database capacity under sustained automated load. What it means for Production depends on Production's database size and real pilot traffic, which is far lighter and less concentrated than a hosted run. Before activation:

1. Founder: Supabase database report for Staging over the two run windows (CPU, connections, top queries). Read only, no cost.
2. If capacity is confirmed, the Production check is the same report for member Production during the first pilot day, with the Home error rate from monitoring. Activation of A and B proceeds only if Home is stable there; this is the existing "pilot stability" condition, not a new gate.
3. If a single query stands out instead, it is investigated before any infrastructure or application change is proposed. No timeout is raised, no safeguard is weakened and no spending is added to pass acceptance.

PR 284 also removes one way the timeouts surfaced to members: a single failed read of the switches no longer drops the v1.3 layouts for the rest of the session.

### 6.5 Final readiness assessment after the Staging compute upgrade (December 10, late evening)

The founder moved Staging from Nano to Micro, at no extra monthly compute cost. Member Production is already on Micro ([MEMBER-PRODUCTION.md](../../MEMBER-PRODUCTION.md)), so Staging now runs on the same database size as the pilot. Full results are in 12-FOUNDER-ACCEPTANCE-PACK.md §8.4.

**What the re-run shows.** On the same commit and suite as the Nano runs: Home timeouts went from 7 across three Nano runs to none across three Micro runs. The desktop pass went from about 4 minutes to about 80 seconds, mobile and desktop now take the same time, and the Home-heavy desktop journeys run roughly two to six times faster. That confirms the capacity explanation in 6.4 and rules out a slow query or a v1.3 or FA regression. The media cleanup job coincided with at most one Nano timeout and is not a cause. On Micro, a run timed to overlap the 21:45 cleanup ran its Home journeys about a second slower at most, with no timeout. The ~35 calls per full Home load are batched (no per-post calls), mostly app-wide reads a member makes once, and complete comfortably on Micro. No code, timeout, safeguard or spending change was made for performance. The only change was test-only: PR 285, a hosted check that counted the header before the feedback icon had loaded.

| Condition | Status, late evening of December 10 |
|---|---|
| Staging connectivity, switches, media settings, scheduled jobs | **Verified** on Micro (run 48643589446 and the acceptance runs' readiness checks) |
| FA-01 to FA-05 on Staging | **Verified** hosted at both sizes on Micro (final run 48654284877: every row passed); photo order by app tests |
| Video publishing | **Verified** hosted at both sizes on Micro |
| Photo publishing | App tests; hosted accounts can't post photos on Staging (founder-only there, which is not the Production configuration). Founder's own check, pack §8.2 step 7 |
| Home timeouts (6.4 monitored risk) | **Resolved on Staging** by the compute upgrade. It stays on the pilot-day watch list for Production, under the existing pilot stability condition: the Home error rate and the database report for member Production on the first pilot day |
| Final founder acceptance of the corrections | Pending: pack §8.2 |
| Gate 4, one stable pilot day | Unchanged: Gate 4 has priority; pilot starts Dec 12 |
| Production authorization | Pending, one consolidated request |

**Assessment.** No material risk remains open on the engineering side for the combined Groups A and B activation on **December 14**. It is conditional, as approved, on final founder acceptance, Gate 4, one stable pilot day and explicit Production authorization. Groups C and D are unchanged. Production deployment and activation have not been touched.

## 7. Accelerated path after formal acceptance (December 10, night)

The founder accepted the Staging build and asked to bring the release forward where the evidence supports it, without silently overriding any condition. The consolidated request is [13-PRODUCTION-AUTHORIZATION-REQUEST.md](13-PRODUCTION-AUTHORIZATION-REQUEST.md). What changes from §1 to §4:

* **Four migrations, not six.** Group D's two stay held (decision AC-5).
* **Deployment can be today or tomorrow**, switches off, if the founder approves exception E1. §1's "after Gate 4 and one stable pilot day" is the condition being excepted.
* **Groups A and B before the pilot**, if the founder approves exception E2. This replaces §3's two options with a third: the pilot measures one consistent experience from day one. The cost is that there is no pilot baseline of the old experience.
* **Group C's baseline week counts from the pilot start**, so its earliest date is December 19. Its coverage and monitoring conditions are unchanged. **Updated December 11:** the pilot started December 11, 11:32 Toronto, so Group C's earliest date is **December 18, 2026, 11:32**, with the same conditions (`docs/sp-act-001/PILOT-LAUNCH-RECORD.md`).
* **Group D:** unchanged. Policy publication, member re-acceptance and activation stay separately authorized.
* **§4's founder SQL steps 2 and 3 are one file**, `production/01-production-v13-activate-ab.sql`, tested on a database shaped like member Production.
