# SP-ACT-001 Member Activation & Content Seeding: founder decisions

Recorded 2026-12-06 from the founder's written decisions of the same day. The assessment these resolve is [docs/member-activation/ASSESSMENT.md](../member-activation/ASSESSMENT.md) (merged in PR #224); the identifier and capacity reconciliation is [RECONCILIATION.md](../member-activation/RECONCILIATION.md).

Context acknowledged: PR #223 (SP-UX-003 Production technical acceptance, incident record, release rule 6) and PR #224 (this assessment) are merged. SP-UX-003 is technically accepted; its outstanding operational validations stay open (external member sign-in recovery, registration after the policy update).

## Decisions

| # | Decision | Notes for implementation |
|---|---|---|
| D1 | Adopt **SP-ACT-001 Member Activation & Content Seeding**. SP-UX-004 keeps its historical scope and its migration release conditions (`supabase/members-held-migrations.txt`). | Nothing in SP-ACT-001 releases a held migration. |
| D2 | Keep the expanded registration capacity (total 103, 50 a day, 25 a day per referrer), subject to the documented risk reassessment, verification of the current registration count and applicable legal obligations. Sample accounts never consume genuine registration capacity. | Recorded in LEGAL-GOVERNANCE section 7 (Dec 6). Risks: one shared link can bring 25 people a day, so referral abuse and integrity flags (`referral_lockstep`) matter more; Production email volume rises with resends. Count verification is pending. |
| D3 | Display name on the registration screen. | Username is suggested from it and editable later. |
| D4 | Separate age eligibility and policy acceptance checkboxes. | As in preview 01. |
| D5 | Genuine members earn normally from sample creator content. Sample creators may accumulate simulated creator earnings. Controlled synthetic fan rewards and settlement testing use the existing economic engine, isolated from genuine members' settlement calculations and organic traction metrics. | Supersedes the assessment's "sample creators earn nothing" for creator earnings only. Synthetic fans never enter the genuine fan pool. |
| D6 | 60 second confirmation resend cooldown, subject to hosted Auth and email provider limits. | |
| D7 | 90 day registration funnel event retention, then aggregation, with access controls. | Founder and service role only. |
| D8 | Superseded by the 45-day simulation requirement below (2,112 posts). Content is replenished progressively. | |
| D9 | AI-assisted drafting with human review. No generic or repetitive content, fabricated credentials or testimonials. | No product AI is used; drafting happens outside the product. Nothing publishes without approval. |
| D10 | 22-topic coverage structure approved. Present the consolidated persona matrix and initial content samples for founder review. | `docs/sp-act-001/content/` |
| D11 | Retire sample creators on genuine content availability, audience engagement and topic coverage, not on a fixed creator-count threshold. | Retirement is a founder decision per creator, with the evidence in the measurement views. |
| D12 | All sample creators are clearly identified as Splitpost-managed fictional accounts. Early access points and earnings are simulated, have no monetary value and cannot be redeemed. Future redemption is subject to eligibility requirements and applicable launch terms. No promise of converting pilot balances. | Exact copy in the UI and the policy drafts. |
| D13 | Draft the policy updates for founder approval before publication, and prevent any recurrence of the published versus required version mismatch. | Permanent safeguard is in Release 1 (BACKLOG "Serve the required policy version"). |
| D14 | Registration fixes first; independent packages run in parallel. | Three releases, below. |

## 45-day live creator ecosystem simulation (founder requirement, Dec 6)

Supersedes the 220-post inventory, the variable weekly cadence and the deferral of scheduled publishing, for managed sample accounts only. Details and the volume assessment: [SIMULATION-45-DAY.md](SIMULATION-45-DAY.md).

* 22 fictional Splitpost-managed creators, one per approved primary topic.
* 6 initial posts each (132), published before the simulation starts.
* Exactly 2 new posts per creator per day for 45 consecutive days: 44 a day, 90 per creator, 1,980 in total. Inventory 2,112.
* Individual, staggered schedules with daily variation and distinct weekday and weekend patterns; genuine timestamps only.
* Distinct 45-day editorial plans with recurring series; AI-assisted drafting with human review; prepared progressively in reviewed batches with a rolling buffer. The pilot does not wait for all 2,112 posts.
* A lean, founder-controlled queue and scheduled worker on existing infrastructure; no public creator scheduling.
* Exercises the existing engines; no new rewards engine and no change to approved parameters.
* Start date set by the founder.

## Delivery and authority

* Three releases: Release 1 member acquisition, Release 2 content and activation, Release 3 economic and business validation. Target 5 to 7 elapsed days. Dedicated publishing console, general scheduling engine and elaborate dashboards are deferred unless shown to be essential.
* Execution under delegated authority, including the standing autonomous merge authorization recorded in `docs/RELEASE-GOVERNANCE.md`.
* Still reserved to the founder: Production deployments and migrations, Production feature activation (including the simulation start), policy publication, material economic, security or privacy changes, new expenditure, destructive or irreversible operations, and material deviations from approved requirements.
* Real payments, redemption, withdrawals, live advertising and paid product AI stay disabled.
