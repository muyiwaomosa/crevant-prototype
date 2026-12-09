# D5 · Implementation and release plan (revised)

SP-UX-002 v1.3. **Approved and baselined December 9, 2026** (founder's formal planning approval). All dates are conditional targets, not deployment authorizations. Built from the founder decisions and proposed final decisions ([register](00-DECISION-REGISTER.md), [final approval pack §7](06-FINAL-APPROVAL-PACK.md#7-revised-development-and-release-schedule)). Replaces the earlier five-wave, 26-day plan. The estimate of about 20.5 development days and 8 to 10 working days elapsed is accepted, subject to actual progress and dependencies. **Gate 4 remains the immediate operational priority.**

## Two separate authorizations (decision 10)

| Authorization | What it allows | When it can be given |
|---|---|---|
| **Development** | Building and testing in isolation (branches, local stand-in, CI). Nothing reaches Production. | **Granted December 9, 2026** (founder's revised commencement decision): development began December 9 in the dedicated branch `claude/sp-ux-002-v1.3-dev`, on the six isolation conditions in the [implementation register](IMPLEMENTATION-REGISTER.md#development-authorization-december-9-2026). Gate 4 takes priority over any conflicting development activity. |
| **Production release** | Deploying a release and turning its switches on. One approval per release below. | Per release, after its acceptance. **No member-visible change before the pilot week-one review.** |

## What changed from the earlier plan

* **Effort down from about 26 to about 20.5 development days**, by reusing what already exists instead of rebuilding it:

  | Reused | Instead of |
  |---|---|
  | Share and Save already sit only in the bar (`components.tsx:347`) | Any Share/Save work (0 days) |
  | My Split's existing Recognized line | A new recognition balance or screen |
  | `PostItem` as the single post renderer | A new post component |
  | Existing feature switches (`ops.feature_on`), nightly cron, taxonomy loader, emerging-creator rules, feedback table and review page | New infrastructure of any kind |
  | SP-TA-001's existing coverage and reach definitions | New measurement design |

* **Work runs in parallel streams**, ordered only by real technical dependencies, instead of strict waves.
* **Releases grouped by readiness** (groundwork deployment, then Releases 1 to 4), with switch-ons inside a release covered by that release's single acceptance, so you approve less often and nothing waits on an unrelated part.

## Work streams

Development effort includes the stream's own unit, database and component tests. Testing and acceptance effort is the integrated work on top (end-to-end journeys, local stand-in rehearsal, founder acceptance).

| Stream | Contents | Dev effort (days) | Technical dependencies | Test and acceptance (days) | Production release dependency |
|---|---|---|---|---|---|
| **S1 · Groundwork** (invisible) | Feature switches (all off); coverage and reach measurement; member interests table and additive copy; public topic read function; feedback types and statuses; 3-topic label function behind its switch; recognition award record (off) | 2 | None | 0.5 | Gate 4 closed. Invisible, so it may ship before week one ends. It must ship **at least a week before S5 is released** so the coverage and reach baseline exists |
| **S2 · Post and views** | `PostItem` everywhere; view count bottom left on media; media, then caption, then tags; public clickable tags; duplicates retired | 3 | S1 public topic read | 1 | Week-one review |
| **S3 · Navigation, header, profile** | Back navigation and kept place; Help Shape Splitpost + Create header; Insights and Settings in the owner area; Clique strip; cover and picture sizes; desktop rail tidy from the duplication review | 3 | None (shares the header with S6; done as one change) | 1 | Week-one review |
| **S4 · Topics, My Interests, Discover** | Composer with up to 3 topics across categories; topic pages; My Interests; Discover sections, See All, unified search | 4.5 | S1 (interests table, 3-topic function), S2 (tags). Content needs **decision 7**, but the code can be built against tx-0.2 and switched | 1.5 | Week-one review, and tx-0.3 approved and activated |
| **S5 · Home recommendations** | Feed tiers; 1 in 5 mixing; cold start with Follow; labels; switch-off control; coverage suspension and fail-safe; four-state reach evaluation with reliability minimums; comparison group from 1,000 active members | 3.5 | S1 measurement; S4 My Interests (falls back to legacy interests if S4 slips) | 1.5 | A full baseline week from S1, S4 live, thresholds approved |
| **S6 · Feedback and recognition** | Quick Feedback form, My feedback, statuses; recognition awards, caps and audit, shown under Recognized | 2.5 | S1 feedback statuses and award record | 0.5 | Header part ships with S3. Recognition: Rewards Rules 1.5-interim approved, published and accepted |
| **S7 · Community Champions** | Opt-in preference, nightly period totals, page in My Split, fraud hold | 2 | S1; existing ledgers only | 0.5 | Counted categories approved; Rules 1.5 and the Privacy Notice line published |
| **Total** | | **20.5** | | **6.5** | |

### What runs concurrently and what must wait

* **Start together on day 1:** S1, S2 (component work), S3, S6 (form and statuses), S7 (preference and totals). None needs another's finished work.
* **Sequential only where real:** S2's public tags wait for S1's read function (about day 2). S4 waits for S1's interests table and S2's tags. S5's feed change waits for S1's measurement and, ideally, S4's My Interests.
* **Critical path:** S1, then S4, then S5: about 10 development days. Run in parallel in isolated branches, development completes in about **8 to 10 working days** instead of 20.5 in sequence.
* **Not blocking development:** your decisions on the taxonomy, thresholds, Champions categories and the Rules 1.5 draft can be made now, and none of them stops work from starting.

## Releases

Each release is one pull request to main (or a short series), one Production deployment approval and one acceptance. Code ships with switches off; switches go on in the order shown within the release without separate approvals, unless a measure goes red. **Nothing incomplete is forced into a release:** a part that isn't accepted simply waits for the next one.

| Release | Contents | Member-visible | Target | Founder approvals |
|---|---|---|---|---|
| **Groundwork deployment** (invisible) | S1 | No | From December 15, after Gate 4 closes (was December 16) | Deployment approval |
| **Release 1 · Experience** | S2 post layout and views, S3 navigation, header and profile, S6 Quick Feedback | Yes | **December 22**, only if the four conditions below hold; otherwise January 5 | Acceptance, deployment approval |
| **Release 2 · Topics, interests and publishing** | S4: three topics, taxonomy tx-0.3, topic pages, My Interests, Discover | Yes | **January 5, 2027** (its groundwork finishes about December 23, too late for December acceptance) | Acceptance, deployment approval |
| **Release 3 · Home recommendations** | S5. During the pilot (under 1,000 active members): on for everyone, coverage rules automatic, reach reviewed weekly. Comparison group from 1,000 active members | Yes | After Release 2 and a full baseline week: **from January 7** | Acceptance, deployment approval |
| **Release 4 · Recognition and Champions** | S6 recognition, S7 | Yes | Only after you separately authorize publication of Rewards Rules 1.5-interim and Privacy Notice 1.4-interim and members have accepted them. No date set: follows separate approval of policy publication, member re-acceptance arrangements and Production readiness | Policy authorization, acceptance, deployment approval |

**December 22 conditions** (all four, checked on December 21):

1. The pilot week-one review is complete.
2. Every acceptance criterion for Release 1 is met.
3. Production stability is confirmed (no open Gate 4 or pilot incident, error rates normal).
4. Operational support is available over the following days.

If any one fails, Release 1 moves to January 5 with Release 2.

### Calendar (Toronto)

Revised December 9 for the earlier start. Release targets are unchanged; the earlier start adds margin before them, it does not pull any release forward.

| Dates | What |
|---|---|
| Dec 9 | Development starts in the dedicated, isolated branch (isolation confirmed first). S1, S2, S3, S6 Quick Feedback and S7 groundwork begin in parallel |
| Dec 10 to 11 | **Gate 4, unchanged and first priority:** openers publish, points test, final acceptance, G4-12 registration. Development continues only where it cannot touch Gate 4, and pauses whenever Gate 4 needs attention |
| Dec 9 to 14 | S1 built and tested locally and in CI |
| From Dec 15 | Groundwork deployed (invisible; with its own deployment approval, only after Gate 4 has closed); baseline measurement starts |
| Dec 9 to 16 | S2, S3 and S6 Quick Feedback built in parallel |
| Dec 9 to 18 | S4, S5, S6 recognition and S7 built (was Dec 14 to 23) |
| About Dec 18 | Pilot week-one review |
| Dec 16 to 21 | Release 1 integrated testing and rehearsal; acceptance and the four checks Dec 21 |
| Dec 22 | Release 1 released, if all four conditions hold |
| Dec 18 to 23 | Integrated testing of Releases 2 and 3 |
| Dec 24 to Jan 1 | No releases |
| Jan 4 | Release 2 acceptance (and Release 1, if it moved) |
| Jan 5 | Release 2 released |
| From Jan 7 | Release 3, after the baseline week |
| After separate policy authorization | Release 4, only after policy publication, re-acceptance arrangements and Production readiness are approved |

Development is expected to complete in about 8 to 10 working days, so around December 18 to 22, allowing for reduced capacity on December 10 and 11.

## Gate checklist (every release, unchanged)

1. Pull request to main; all six CI checks green (App, Database, Integration, Browser, Public site, Production compatibility); no test skipped or weakened.
2. Security review of new functions and row-level security; full regression suite green.
3. Rehearsal on the local stand-in matching Production, with the new switches on and off.
4. Founder acceptance against the prototype journeys for that release, and a side-by-side visual comparison with the approved baseline ([baseline/](baseline/README.md)) at mobile and desktop widths. Any material deviation goes to the founder through change control.
5. Traceability: every acceptance criterion for the release in [07-TRACEABILITY.md](07-TRACEABILITY.md) is met, with its evidence linked.
6. Production deployment approval; migrations applied by the approved path; any founder SQL in one `do` block.
7. Switches turned on in order; a diagnostic query confirms the expected state; the release's measures are watched for 24 hours.
8. [Implementation register](IMPLEMENTATION-REGISTER.md) entry with the evidence.

## Rollback

| Release | If something goes wrong |
|---|---|
| Groundwork | Switches are off, so nothing is visible. New tables are unused and can stay. |
| Release 1 | Turn off `ux13_post_layout`, `ux13_navigation`, `ux13_layout` or `ux13_feedback`: today's card, routes and header return. No data is rewritten. |
| Release 2 | Turn off `ux13_three_topics`, `ux13_my_interests` or `ux13_discover`; re-activate tx-0.2 if needed (it stays stored). No data is rewritten. |
| Release 3 | Turn off `ux13_home_suggestions` (also automatic on coverage, the coverage fail-safe or confirmed reach deterioration): Home returns to relationship content only, immediately. |
| Release 4 | Turn off `feedback_recognition` or `community_champions`. Awards are non-redeemable, audited rows that can be reversed by the normal reversal path with founder approval. |

## Protected throughout

Gate 4 activities and records, the opening posts publishing schedule, sample creator content, registration readiness and the pilot. Creator distribution (100% coverage), relationships, published content, Connection Points integrity and economic rules (except decision 8 once Rules 1.5 is in force), media validation and publishing safeguards, and every Production safeguard, CI requirement, deployment approval and rollback provision. No new services, infrastructure or spending.
