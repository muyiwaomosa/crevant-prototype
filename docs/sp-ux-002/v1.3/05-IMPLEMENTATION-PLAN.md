# D5 · Consolidated implementation and release plan

SP-UX-002 v1.3. Starts only after the founder approves the [review pack](README.md) and Gate 4 (SP-ACT-001) has closed. Nothing member-visible ships before the pilot's week-one review.

## Principles

* **Waves, each behind its own switch.** A wave can be turned off in Production without a deployment, and each wave is useful on its own.
* **The usual gates.** Every wave goes through a pull request to main with all six CI checks (App, Database, Integration, Browser, Public site, Production compatibility), the local stand-in rehearsal, founder acceptance, Production deployment approval, and a written rollback.
* **Additive data changes only.** No table or column is dropped or rewritten in this update. Old structures stay readable until the new ones have run cleanly for a full pilot week.
* **Founder SQL in one statement.** Any SQL the founder runs keeps every check and change inside one `do` block, as learned in G4-8.
* **No spend.** No new services, infrastructure or recurring costs.

## Waves

| Wave | Contents | Work packages | Member-visible | Effort | Earliest start | Gate |
|---|---|---|---|---|---|---|
| **0 · Groundwork** | Load tx-0.3 as draft; feature switches created (all off); coverage measurement running with suggestions off to record the baseline; member interests table and additive copy; public topic read function; feedback type and status extension. | WP2 (3.2), WP3 (4.6 data), WP4, WP1 (2.1 data), WP6 (7.1 data) | No | 3 days | After Gate 4 close-out (from Dec 12) | UX13-0 |
| **1 · Post and navigation** | One post component (media, overlay, caption, tags, unchanged bar); duplicates retired; Back navigation, kept place, URL state; Clique strip size; header Feedback + Create; profile cover, picture and hierarchy. | WP1 (2.2), WP2 (3.3, 3.4), WP3 (4.2 to 4.5), WP5 | Yes | 6 days | After pilot week-one review (about Dec 18) | UX13-1 |
| **2 · Publishing, interests, Discover** | tx-0.3 activated; composer media-first with 3 topics across categories; topic pages; My Interests replacing Tune For you; Discover sections, See All, unified search; quick feedback with My feedback. | WP1 (2.1), WP2 (3.5), WP3 (4.1, 4.6), WP4, WP6 (7.1) | Yes | 8 days | After Wave 1 has run 3 clean days | UX13-2 |
| **3 · Home suggestions** | Suggestions switched on for a small share of members first (10%), then all, with the automatic coverage stop live; document wording updated. | WP2 (3.1, 3.2) | Yes | 4 days | After a full baseline week of coverage data | UX13-3 |
| **4 · Recognition and Champions** | Recognition award record, point action and caps; Rewards Rules 1.5-interim and re-acceptance; Community Champions with preferences and nightly totals; policy documents amended. | WP6 (7.2, 7.3) | Yes | 5 days | After decisions 8 and 9 and the Rewards Rules version are approved | UX13-4 |

Total build effort about 26 working days, plus founder acceptance time per wave. Calendar: Wave 0 in the week of December 14; Waves 1 and 2 across late December and early January, pausing over December 24 to January 1 so no release lands while support is thin; Wave 3 mid January; Wave 4 when the governance changes are ready.

## Gate checklist (every wave)

1. Pull request to main; all six CI checks green; no test skipped or weakened.
2. Rehearsal on the local stand-in matching Production, with the new switches on and off.
3. Founder acceptance against the prototype journeys for that wave.
4. Production deployment approval; migrations applied by the approved path.
5. Switch turned on; diagnostic query confirms the expected state; the wave's measures are watched for 24 hours.
6. Implementation register entry with the evidence.

## Safeguards and rollback

| Wave | If something goes wrong |
|---|---|
| 0 | Switches are off, so nothing is visible. The draft taxonomy is never read until activated. The new tables are unused and can stay. |
| 1 | Turn `ux13_post_layout`, `ux13_navigation` or `ux13_layout` off: the current post card, routes and header return. Revert the app deployment if needed; no data was changed. |
| 2 | Re-activate tx-0.2 (stored). Turn `ux13_three_topics`, `ux13_my_interests`, `ux13_discover` or `ux13_feedback` off. Posts with a third topic keep it but show two; interests saved in the new table stay and the old table is still current. |
| 3 | Turn `ux13_home_suggestions` off (also automatic below 99% coverage): Home returns to followed posts only, immediately. |
| 4 | Turn `feedback_recognition` or `community_champions` off. Issued recognition points are non-redeemable, auditable rows and can be reversed by the normal settlement reversal path with founder approval. |

## Protected throughout

Gate 4 activities and records, the opening posts publishing schedule, sample creator content, registration readiness and the pilot. Existing creator distribution, relationships, published content, Connection Points integrity and economic rules (except decision 8 once approved), media validation and publishing safeguards, and every Production safeguard, CI requirement, deployment approval and rollback provision.

## What we need from you

One approval of the review pack, with any changes to decisions 1 to 10. After that, each wave comes back to you only for its acceptance and deployment approval.
