# SP-MVP-EXT-001 consolidated MVP implementation plan

Dec 3, 2026. A proposal under delegated authority, not a founder approval.
Effort figures come from `02-REQUIREMENT-ASSESSMENT.md` (section 1.11 and 4.3);
loyalty detail from `06-LOYALTY-REWARDS.md` section 7.

## 1. Revised MVP scope baseline

| Area | Already delivered (built and deployed) | Added by the extension |
|---|---|---|
| Social core | Posting (text, photo, video), Home relationship feed, reposts with dedup, comments, saves, sharing, profiles with Cobalt Signature header (PR #196), Clique, follow lists, blocking, reporting, moderation | Nothing removed; Home is protected by regression tests |
| Onboarding | Account, profile, interests, welcome faces, tour | Focus areas: dimensions, domains, goals, priorities; interest-only path; existing-member opt-in (EXT-WP2) |
| Taxonomy | 17 interests, one optional author topic per post | Human Needs Matrix and content taxonomy, versioned (EXT-WP1) |
| Content intelligence | None | Background AI classification, text only, shadow mode first (EXT-WP3) |
| Discover | Fair rotation; M6 affinity and member controls (built, switch off) | Goal and interest matching, private explanations, dismissals (EXT-WP4) |
| Rewards | gam2-v1 engine, ledger, caps, holds, reversals, My Split, progression (paused on Production) | Loyalty rule version: qualified reading of new Clique posts, cadence-fair tiers, cooldown, anti-farming (EXT-WP5) |
| Founder tools | Control Center, switches, integrity flags, pilot reads | Taxonomy wording, classification queue, demand and supply, loyalty issuance view (EXT-WP6) |
| Out of MVP (unchanged from the source) | | Real redemption, marketplace, gift cards, cash settlement, coaching plans, image analysis, transcription, mock offers |

## 2. Work packages

| WP | Scope | Requirements | Effort (engineer days, full / lean) | Can start before decisions? |
|---|---|---|---|---|
| EXT-WP1 Taxonomy and privacy foundation | Taxonomy tables and versioned seed loader; private focus-areas store (owner-only functions); consent records; G1 and G2 privacy fixes | HM-01, HM-02, PS-01 to PS-04 | 13 / 10 | Yes; seed content waits for D01 |
| EXT-WP2 Onboarding and preferences | Broad-first focus-area selection, optional depth, skip, back, saved progress, interest-only path; Settings > Discover editing, delete all, pause; existing-member opt-in | ON-01 to ON-06 | 12.5 / 12.5 | Yes; copy waits for D01 and D02 |
| EXT-WP3 Content classification | Job table, `classify-posts` Edge Function, structured output validated against the active taxonomy, retries, spend caps, kill switch, review queue, remove-only creator correction, evaluation set | CI-01 to CI-06 | 14.5 / 12 | Yes with a stub provider; live calls wait for D03 |
| EXT-WP4 Goal-based Discover | Goal source inside M6 safeguards, private explanations, dismiss, reset; fair exposure; Home regression suite | DI-01 to DI-06 | 15 / 12.5 | Yes; ranking switch-on waits for FR-01 and D03 evaluation |
| EXT-WP5 Loyalty | Server reading sessions for text and photo, video threshold on existing sessions, loyalty rule version and versioned config, tiers, cooldown and safety exceptions, caps, unrewarded reasons, +N CP feedback reuse, My Split loyalty overview, integrity signals, reversals | LR-01 to LR-08, RI-01 to RI-04, EC-01 to EC-03 | 29.5 / 25 | Yes with illustrative config C; values wait for D04, Rules for D07 |
| EXT-WP6 Intelligence and pilot | Founder demand and supply (dimension level, thresholds), classification monitoring, loyalty issuance and concentration, pilot measures, end-to-end journeys, accessibility, security review, release evidence | Operations, pilot measures, release acceptance | 13 / 9 | Yes |
| **Total** | | | **97.5 / 81 base; about 117 / 97 with 20% contingency** | |

I recommend the **lean variant** (section 4.3 of document 02): it drops
perspective labels, media analysis, the full taxonomy editor and separate
creator recommendations for the first release, without losing any pillar.

## 3. Dependencies and critical path

```
PR #196 merged (main unfrozen)
  ├─ WP1 schema and loader ──┬─ WP2 onboarding ─────────────┐
  │   (seed content: D01)    ├─ WP3 queue + stub ─ D03 ─ eval ─┤
  │                          └─ WP4 goal source ─────────────┤
  └─ WP5 reading sessions ── loyalty engine (config C) ── staging loyalty run (2 to 4 weeks) ── D04 values
                                                                                  │
  D07 policies drafted ── counsel review ── publication (founder) ────────────────┤
                                                                                  ▼
                                         WP6 integrated staging acceptance ── Production (switches off) ── activation ── pilot
```

The critical path is **not engineering**. It is: the loyalty staging run
(needed to set D04 values on evidence), then the combined policy release with
counsel, then your activation decisions. Engineering finishes inside that path
if the decisions in section 7 are taken this week.

## 4. Parallel streams

| Stream | Packages | Notes |
|---|---|---|
| A | WP1, then WP2 | Same schema; one stream avoids migration conflicts |
| B | WP3 | Independent Edge Function and queue |
| C | WP5 | The largest; starts with reading sessions, the engine and a staging demonstration |
| D | WP4, then WP6 | Starts once WP1 schema lands |

Migration discipline stays as today: one migration owner per stream, numbered
after 20261231930000 (messaging, held), every migration Production-compatible
and checked by the static RPC guard and the Production compatibility sweep.

## 5. Schedule (superseded)

Replaced by the three scenarios in `12-DELIVERY-SCENARIOS.md` (recommended: Scenario B). Creator intelligence CR-01 to CR-12 folds into EXT-WP1 (creator profile store), WP2 (intent-led onboarding, creator questions), WP3 (observed creator intelligence), WP4 (creator discovery and cold start) and WP6 (founder supply and demand, CR-11); about +18.5 engineer days full, +14.5 lean (02 section 1.13). The original single schedule is kept below for reference.

| Dates | Milestone |
|---|---|
| Dec 3 to 5 | Assessment delivered; your consolidated decisions (section 7); PR #196 merged after staging check |
| Dec 8 to 19 | Streams A to D: schema, onboarding UI, classification queue with stub, reading sessions and loyalty engine; G1 and G2 privacy fixes as an independent release |
| **About Dec 18** | **First loyalty demonstration on staging** (you and test accounts earning on reading Clique posts, tiers, +N CP, cooldown) |
| Dec 22 to Jan 1 | Holiday period, reduced pace; policy drafts consolidated for counsel |
| Jan 4 to 15 | Discover goal matching, My Split loyalty, founder intelligence; real AI provider and the 200-post evaluation after D03; loyalty staging run with testers (to about Jan 29) |
| Jan 18 to 29 | Integrated staging acceptance; D04 values set from the staging run; counsel review |
| Feb 1 to 5 | Production database and frontend release, every new switch off; you publish the combined policies |
| Feb 8 to 12 | Your Production acceptance, then activation authorizations one switch at a time |
| **About Feb 15, 2027** | **External pilot launch** (60 days to mid-April) |

**Impact on the pilot target:** the December 23 external pilot moves about
eight weeks. Two alternatives were considered:

* **Keep Dec 23 with the current product, extend later.** Rejected as the
  default because pilot members would learn a reward model that is then
  replaced, and you asked not to defer these capabilities.
* **Internal alpha from early January (recommended alongside the Feb 15
  pilot).** You, testers and a few invited creators on staging, seeding real
  content for the taxonomy and the loyalty run. No external registration.

## 6. Existing work that continues independently

* PR #196 acceptance corrections (awaiting your staging check and merge).
* Privacy gaps G1 and G2 (small independent release).
* UX-42 messaging database layer stays parked on its branch (pilot week 3 or 4
  decision unchanged).
* Advertising, follow lists, profile covers, Post Connection Score: remain
  built and switched off; their activation decisions are unchanged except
  FR-03 (defer, see register).
* Post Insights gaps noted in HANDOVER section 5 stay deferred.

## 7. Decisions needed this week to start at full speed

D01 seed direction, D02 naming and defaults, D03 provider and budget, D04
structure (not values), D05, D06, and P1 (sensitive dimensions in the pilot).
Everything else can follow without stopping work. See `10-DECISION-REGISTER.md`.

## 8. Updated acceptance criteria (release level)

Each is demonstrated on staging with screenshots and automated evidence before
Production, and again by you on Production after activation.

1. Multi-dimension registration and interest-only registration both complete in
   under three minutes; skipping every focus-area question still completes.
2. An existing member opts in from Settings without re-registering; edits change
   Discover on the next load; delete all removes every focus-area row.
3. An ordinary post publishes instantly with no tag form; classification arrives
   later; with the provider failing, the post still reaches Home followers.
4. A member seeking promotion sees relevant leadership content without the word
   "promotion"; a birthday post is never labelled as advice.
5. Home is unchanged: chronological, followed creators only, own posts excluded,
   one card per original post, Clique strip intact, for members with and
   without focus areas.
6. A quiet consistent fan earns and advances a tier; a once-a-week creator's
   fans can advance; a duplicate or replayed view never awards twice; a removed
   Clique creator cannot be replaced before the cooldown except for safety
   reasons; points appear immediately and the balance updates without reload.
7. Focus areas are never visible to creators, other members, ads or AI; the
   founder sees only thresholded aggregates.
8. Migration and rollback plan, static RPC guard and Production compatibility
   sweep pass; accessibility (axe) clean at 360 to 1440.

## 9. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Attention farming under per-post rewards | Clique-only, new posts only, per-creator and per-member caps, review signals; per-week alternative kept ready |
| Decisions slip and block the critical path | Build with versioned configuration and stub providers; only values and switch-on wait |
| AI mislabels sensitive advice | Text only, explicit-evidence problems, shadow mode, evaluation gate, review queue |
| Sensitive data exposure | Separate owner-only store, build check forbidding reads by ads, creator insights and AI, thresholds |
| Members re-accept policies twice | One combined policy release |
| Migration conflicts across streams | One migration owner per stream, CI guards |
| Holiday capacity | Front-load streams A to C before Dec 19 |
| Rework of legacy points | No conversion; gam2-v1 rows kept and labelled |

## 10. Activation requirements carried forward from SP-UX-002 (closed Dec 3)

SP-UX-002 is closed. Everything below is built and deployed but switched off,
or still needs a decision. Each one now belongs to this plan, so release
closure loses nothing. None is activated by this plan; each needs your
authorization at the stage shown.

| Item | State on Production | Depends on | Where it lands in this plan |
|---|---|---|---|
| UX-50 profile covers (`profile_covers`) | Implemented, off; header live with default cover | Member Privacy Notice 1.1 approved, published and required, then your activation and functional acceptance | Combined policy release (D07); activate with the pilot policy set |
| UX-48 immediate server-confirmed points | Superseded; requirement mandatory | Loyalty structure (L1), values (L2, L3), Rules (D07) | EXT-WP5, checklist item E3 |
| Rewards pause, M5 cap settings, unified economy | Paused, caps on, economy off | Loyalty engine and Rules; unified economy is a commercial decision (C1) | EXT-WP5; C1 after the pilot |
| `follow_lists_public` (others' follow lists) | Off | FR-08 notice line in Privacy Notice 1.1 | Combined policy release (D07) |
| `profile_reposts` (visitor Reposts tab) | Off | Notice 1.1 | Combined policy release (D07) |
| `discover_affinity` (M6) | Off | FR-01 rules, notice 1.1, P9 default off | EXT-WP4 (goal and creator sources added to the same rules) |
| `post_connection_scores` (M6b) | Off | FR-03, recommended deferred | Group 4 decision FR-03 |
| `ads` with `adsApproved` | Off, not approved | FR-05 policy texts, counsel | Group 5 (C5); unchanged path |
| External registration and pilot access | Closed | Scenario choice (D08), policies, your activation | Group 4 (ACT) |
| `direct_messages` (UX-42) | Not applied (20261231930000 on its own branch) | FR-07 D1 to D11 | After pilot launch, unchanged recommendation |
| Policy items FR-01 to FR-08 and the Rules 1.2 / Privacy Notice 1.1 drafts | Unpublished | Folded into the combined policy release | D07 |
| Post Insights gaps (verified shares and video viewers while paused) | Known gap | Replacing approved M2 functions | Revisit with EXT-WP6 founder and creator insights |
| Privacy gaps G1 and G2 (found in this assessment) | Live today | P7 | Independent small release |

