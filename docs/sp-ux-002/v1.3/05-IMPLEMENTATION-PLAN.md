# D5 · Implementation and release plan (revised)

SP-UX-002 v1.3. **Revised December 9, 2026** for the founder decisions ([register](00-DECISION-REGISTER.md)). Replaces the earlier five-wave, 26-day plan.

## Two separate authorizations (decision 10)

| Authorization | What it allows | When it can be given |
|---|---|---|
| **Development** | Building and testing in isolation (branches, local stand-in, CI). Nothing reaches Production. | Once Gate 4 is closed and this review pack is approved. Earliest Monday, December 14. |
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
* **Four releases instead of five**, with switch-ons inside a release covered by that release's single acceptance, so you approve less often.

## Work streams

Development effort includes the stream's own unit, database and component tests. Testing and acceptance effort is the integrated work on top (end-to-end journeys, local stand-in rehearsal, founder acceptance).

| Stream | Contents | Dev effort (days) | Technical dependencies | Test and acceptance (days) | Production release dependency |
|---|---|---|---|---|---|
| **S1 · Groundwork** (invisible) | Feature switches (all off); coverage and reach measurement; member interests table and additive copy; public topic read function; feedback types and statuses; 3-topic label function behind its switch; recognition award record (off) | 2 | None | 0.5 | Gate 4 closed. Invisible, so it may ship before week one ends. It must ship **at least a week before S5 is released** so the coverage and reach baseline exists |
| **S2 · Post and views** | `PostItem` everywhere; view count bottom left on media; media, then caption, then tags; public clickable tags; duplicates retired | 3 | S1 public topic read | 1 | Week-one review |
| **S3 · Navigation, header, profile** | Back navigation and kept place; Help Shape Splitpost + Create header; Insights and Settings in the owner area; Clique strip; cover and picture sizes; desktop rail tidy from the duplication review | 3 | None (shares the header with S6; done as one change) | 1 | Week-one review |
| **S4 · Topics, My Interests, Discover** | Composer with up to 3 topics across categories; topic pages; My Interests; Discover sections, See All, unified search | 4.5 | S1 (interests table, 3-topic function), S2 (tags). Content needs **decision 7**, but the code can be built against tx-0.2 and switched | 1.5 | Week-one review, and tx-0.3 approved and activated |
| **S5 · Home recommendations** | Feed tiers; 1 in 5 mixing; cold start with Follow; labels; switch-off control; automatic suspension; 10% comparison group | 3.5 | S1 measurement; S4 My Interests (falls back to legacy interests if S4 slips) | 1.5 | A full baseline week from S1, S4 live, thresholds approved |
| **S6 · Feedback and recognition** | Quick Feedback form, My feedback, statuses; recognition awards, caps and audit, shown under Recognized | 2.5 | S1 feedback statuses and award record | 0.5 | Header part ships with S3. Recognition: Rewards Rules 1.5-interim approved, published and accepted |
| **S7 · Community Champions** | Opt-in preference, nightly period totals, page in My Split, fraud hold | 2 | S1; existing ledgers only | 0.5 | Counted categories approved; Rules 1.5 and the Privacy Notice line published |
| **Total** | | **20.5** | | **6.5** | |

### What runs concurrently and what must wait

* **Start together on day 1:** S1, S2 (component work), S3, S6 (form and statuses), S7 (preference and totals). None needs another's finished work.
* **Sequential only where real:** S2's public tags wait for S1's read function (about day 2). S4 waits for S1's interests table and S2's tags. S5's feed change waits for S1's measurement and, ideally, S4's My Interests.
* **Critical path:** S1, then S4, then S5: about 10 development days. Run in parallel in isolated branches, development completes in about **8 to 10 working days** instead of 20.5 in sequence.
* **Not blocking development:** your decisions on the taxonomy, thresholds, Champions categories and the Rules 1.5 draft can be made now, and none of them stops work from starting.

## Releases

Each release is one pull request to main (or a short series), one Production deployment approval and one acceptance. Code ships with switches off; switches go on in the order shown within the release without separate approvals, unless a measure goes red.

| Release | Contents | Member-visible | Target | Founder approvals |
|---|---|---|---|---|
| **R0 · Groundwork** | S1 | No | December 16, after Gate 4 closes | Deployment approval |
| **R1 · Experience** | S2, S3, the S6 feedback part; then S4 three days later if clean | Yes | After the week-one review. **January 5, 2027** (see calendar) | Acceptance, deployment approval |
| **R2 · Home recommendations** | S5: 10% of members for 3 days, then everyone except the 10% comparison group | Yes | After R1 and a full baseline week. **January 7, then 11** | Acceptance, deployment approval |
| **R3 · Recognition and Champions** | S6 recognition, S7 | Yes | After Rules 1.5-interim is published and accepted. **January 12** | Acceptance, deployment approval |

### Calendar (Toronto)

| Dates | What |
|---|---|
| Dec 10 to 11 | Gate 4, unchanged: openers publish, points test, final acceptance, G4-12 registration |
| Dec 14 | Development authorization, if Gate 4 is closed and this pack is approved |
| Dec 14 to 16 | S1 built and tested; R0 deployed Dec 16 (invisible); baseline measurement starts |
| Dec 14 to 23 | S2 to S7 built in parallel; integrated testing and rehearsal Dec 21 to 23 |
| About Dec 18 | Pilot week-one review |
| Dec 24 to Jan 1 | No releases while support is thin. Nothing ships |
| Jan 4 | R1 acceptance |
| Jan 5 | R1 released; S4 switches on Jan 8 if clean |
| Jan 7 to 11 | R2 at 10%, then everyone except the comparison group |
| Jan 12 | R3, if Rules 1.5-interim has been published and accepted |

If you'd prefer R1 before the holidays, it can be accepted and released on December 22, since development and testing finish by then. We recommend January for support reasons, but it's your call.

## Gate checklist (every release, unchanged)

1. Pull request to main; all six CI checks green (App, Database, Integration, Browser, Public site, Production compatibility); no test skipped or weakened.
2. Security review of new functions and row-level security; full regression suite green.
3. Rehearsal on the local stand-in matching Production, with the new switches on and off.
4. Founder acceptance against the prototype journeys for that release.
5. Production deployment approval; migrations applied by the approved path; any founder SQL in one `do` block.
6. Switches turned on in order; a diagnostic query confirms the expected state; the release's measures are watched for 24 hours.
7. Implementation register entry with the evidence.

## Rollback

| Release | If something goes wrong |
|---|---|
| R0 | Switches are off, so nothing is visible. New tables are unused and can stay. |
| R1 | Turn off `ux13_post_layout`, `ux13_navigation`, `ux13_layout`, `ux13_feedback`, `ux13_three_topics`, `ux13_my_interests` or `ux13_discover`: today's card, routes, header and Discover return. Re-activate tx-0.2 if needed (it stays stored). No data is rewritten. |
| R2 | Turn off `ux13_home_suggestions` (also automatic on the coverage or reach thresholds): Home returns to relationship content only, immediately. |
| R3 | Turn off `feedback_recognition` or `community_champions`. Awards are non-redeemable, audited rows that can be reversed by the normal reversal path with founder approval. |

## Protected throughout

Gate 4 activities and records, the opening posts publishing schedule, sample creator content, registration readiness and the pilot. Creator distribution (100% coverage), relationships, published content, Connection Points integrity and economic rules (except decision 8 once Rules 1.5 is in force), media validation and publishing safeguards, and every Production safeguard, CI requirement, deployment approval and rollback provision. No new services, infrastructure or spending.
