# SP-UX-002 v1.3 · Development authorization request

**For presentation after Gate 4 closes. Not yet requested.** Prepared December 9, 2026. Planning is complete, the design is approved and everything is baselined. This page asks for one decision: authorization to start development.

## What is requested

Authorization to build and test SP-UX-002 v1.3 streams S1 to S7 ([05-IMPLEMENTATION-PLAN.md](05-IMPLEMENTATION-PLAN.md)) **in isolation**, from Monday, December 14, 2026 (**granted December 9, 2026, with commencement brought forward to December 9**; see the [implementation register](IMPLEMENTATION-REGISTER.md#development-authorization-december-9-2026)):

* work on feature branches, with pull requests to `main` and all six CI checks;
* migrations written and run only on local and CI databases and the local stand-in;
* rehearsals on the local stand-in, with switches on and off;
* parallel streams where dependencies allow; about 20.5 development days, 8 to 10 working days elapsed.

## What it does not authorize

* Any Production deployment, Production database migration or Production configuration change. The groundwork deployment and Releases 1 to 4 each need their own approval.
* Merging to `main` in a way that changes staging or Production. Merges happen under each release's approval.
* Turning any feature switch on anywhere but local and CI.
* Publishing Rewards Rules 1.5-interim or Privacy Notice 1.4-interim, or member re-acceptance.
* Activating economic rules (recognition points, Champions).
* Any spending, new service or infrastructure.
* Any change to Gate 4, scheduled publishing, registration, sample creator content, reward operations or the pilot launch.

## Preconditions

| Precondition | Status at December 9 |
|---|---|
| Gate 4 (SP-ACT-001) closed: openers published December 10, final acceptance and G4-12 registration December 11 | **Pending.** Gate 4 is the immediate priority |
| Planning baseline complete | **Done** December 9 (register, pack, taxonomy, technical impact, plan, traceability, visual baseline) |
| Explicit founder development authorization | **Requested by this page** |

## What you get back during development

* A progress line per stream against the plan.
* Each release presented with its acceptance evidence against [07-TRACEABILITY.md](07-TRACEABILITY.md) and the [visual baseline](baseline/README.md) at both widths.
* Every request for a deployment approval made separately, with its rollback.

## First approvals that will follow

| When | Approval | For |
|---|---|---|
| From December 15 (was about December 16) | Production deployment approval | Groundwork (invisible; switches off; starts the coverage and reach baseline) |
| December 21 | Release 1 acceptance, the four conditions, deployment approval | Post layout and views, navigation, header, profile, Quick Feedback (December 22) |
| January 4 | Release 2 acceptance and deployment approval | Taxonomy tx-0.3 activation, three topics, My Interests, Discover, publishing (January 5) |
| From January 7 | Release 3 acceptance and deployment approval | Home recommendations |
| Not scheduled | Policy publication and re-acceptance; then Release 4 acceptance and deployment approval | Feedback recognition, Community Champions |

## Risks to note when authorizing

* **December 22 is tight.** Release 1's streams need to be done by about December 18 for testing and the December 21 checks. Anything not accepted moves to January 5 rather than being forced in.
* **Reach automation won't act during a small pilot.** Below 1,000 active members reach shows as "insufficient data" and relies on your weekly review. Coverage protection stays automatic. This is by design.
* **Release 4 depends on policy steps outside development:** publication of the two policy versions and member re-acceptance, and possibly counsel review under the existing legal review process.

## Decision

> I authorize SP-UX-002 v1.3 development in isolation as described above, from ____ (date).  Founder: ____
