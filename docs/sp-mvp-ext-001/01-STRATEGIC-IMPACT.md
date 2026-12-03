# SP-MVP-EXT-001 strategic scope impact assessment

Dec 3, 2026. Prepared under delegated implementation authority. Nothing here is
a founder approval: every value, rule and schedule below is a recommendation
until you decide it in `10-DECISION-REGISTER.md`.

Read this first. It summarises nine supporting documents:

| # | Document | What it answers |
|---|---|---|
| 01 | This page | What the extension means for Splitpost, and the recommended path |
| 02 | `02-REQUIREMENT-ASSESSMENT.md` | Every requirement against the real code: Reuse, Extend, Refactor, Build, Retire, Verify; effort; impact on earlier approvals |
| 03 | `03-HUMAN-NEEDS-MATRIX.md` and `taxonomy/needs-matrix.v0.1.json` | Draft matrix: 8 dimensions, 39 domains, goals, outcomes, shared capabilities |
| 04 | `04-CONTENT-TAXONOMY.md` and `taxonomy/content-taxonomy.v0.1.json` | Draft universal content taxonomy, worked examples, versioning |
| 05 | `05-AI-CONTENT-INTELLIGENCE.md` | Classification architecture, provider, costs at pilot to 100,000 members |
| 06 | `06-LOYALTY-REWARDS.md` and `scripts/loyalty-sim/` | Loyalty model and the eight-persona simulation |
| 07 | `07-MVP-IMPLEMENTATION-PLAN.md` | Revised scope baseline, work packages, schedule, pilot impact |
| 08 | `08-UX-PREVIEWS.md` and `previews/` | Interactive previews and screenshots of the twelve screens |
| 09 | `09-PRIVACY-GOVERNANCE-RISK.md` and `policy-drafts/` | Data inventory, policy redlines (DRAFT), risk register |
| 10 | `10-DECISION-REGISTER.md` | Every decision you need to make, grouped by when it is needed |
| 11 | `11-REGISTRATION-ARCHITECTURE.md` | Intent-led onboarding for consumers and creators, journeys and timings, creator intelligence model |
| 12 | `12-DELIVERY-SCENARIOS.md` | Critical path and three delivery scenarios |

## 1. The headline

The extension is a good evolution, not a rebuild. Most of what it needs
already exists: the points ledger and award engine, server-checked video
sessions, the Discover safeguards built for M6, the relationship Home feed,
Clique history with removal reasons, integrity flags, and the privacy and
deletion plumbing. Roughly 30 engineer days of the work are saved by reuse.

What is genuinely new is a private store of each member's focus areas, a
versioned taxonomy, a background classification job, a goal source for
Discover, server-recorded reading of Clique posts, and loyalty tiers.

Three things need your attention before anything else:

1. **The points model changes what earns.** Today (gam2-v1) members earn for
   saves, comments, reposts and verified shares; a Clique repost earns the most
   (25 CP). The new model earns for consuming a Clique creator's new posts
   consistently, and reposting earns nothing. So resuming today's rules on
   Production to demonstrate points (the UX-48 plan) would show you the model
   you are retiring and create legacy points to explain later. **Recommendation:
   keep Production paused and close UX-48 as "paused by decision". You will
   see the new loyalty model on staging about two weeks into the build.**
2. **The illustrative loyalty numbers in the source do not survive the
   simulation.** Without caps and cadence fairness, a coordinated group of 10
   accounts earns more per account than a genuine loyal fan, a creator posting
   12 times a day is worth about 110 times a weekly creator's Clique slot, and
   abusive accounts take about 27% of all points. Two simpler configurations
   fix most of this (abusive share 8 to 10%). Approve the structure now, set
   the numbers after a staging run.
3. **December 23 cannot hold for the extended MVP.** The extension is about 81
   to 98 engineer days of work (97 to 117 with contingency), plus a loyalty
   staging run and counsel review. The realistic external pilot date is
   **mid-February 2027**, with an internal alpha in January. See section 5.

## 1a. Creator intelligence (added Dec 3)

The intelligence model now covers four sides: **consumer** (focus areas and
interests, private), **creator** (declared purposes, subjects, outcomes and
self-described background), **content** (AI labels on published posts) and
**connection** (qualified reading and loyalty, plus anonymous "useful"
feedback). Declared creator data solves the cold start for new creators;
observed data grows as they publish; impact data stays out of ranking until the
cohort is large. Nothing overwrites a declaration, nothing is inferred about a
person, and popularity is never treated as expertise. There is still one
account type: every member can create and consume, and nothing they answer
limits what they can do. Onboarding opens with "What brings you to Splitpost?"
and stays under two minutes for every journey by moving background questions to
later prompts (11). Added effort: about 18.5 engineer days (14.5 lean), folded
into the existing work packages.

The schedule in section 5 below is superseded by the three scenarios in 12;
I recommend Scenario B (controlled external pilot about Feb 1, 2027).

## 2. Where I challenge the proposal

You asked for a critical partner. These are the places where the source adds
complexity, cost, privacy risk or manipulation risk, with the simpler option
I recommend.

| Proposal in the source | Concern | Recommendation |
|---|---|---|
| One base award per qualified post viewed (LR-02) | Paying per post opened rewards scrolling, not attention. Viewing data never proves a person read anything; under every configuration a member who opens every post of 25 busy creators still earns 2 to 3 times a genuine fan | Keep it, but only for new posts from Clique creators, with a weekly cap per creator and per member, and review-only farming signals. Keep in reserve a simpler alternative: award per week of consistent engagement with a Clique creator, not per post (harder to farm, easier to explain, less instant feedback) |
| Tiers by weeks of consistency counted in raw views (LR-04) | Fans of a once-a-week creator can never advance; members are pushed toward the busiest posters | Measure consistency as the share of a creator's new posts the member consumed over a rolling 4 weeks |
| Four tiers x1, x1.5, x2, x3 | More levels to explain and to farm, little benefit in a 60-day pilot | Start with two tiers (x1, then x2 after 4 consistent weeks), configuration C |
| Problem and outcome labels from AI | The riskiest labels: they imply advice and can invent relevance | AI classifies only topics, purpose and the commercial flag; outcomes and skills are worked out from topics; problems only when the post states them, visible to the author only |
| Content "perspective" facet | Hard to classify honestly, close to inferring beliefs | Drop it from the MVP |
| Image analysis and transcription | Higher cost, more personal data leaving Supabase, little gain for a text-led pilot | Text, captions and descriptions only; media without text is "unknown" |
| Calling the new member data "goals" | The app already uses "goals" for creator qualification | Call it "focus areas" |
| Founder taxonomy editor in the Control Center | A full editor is weeks of work for a catalogue that changes rarely in the pilot | Versioned files loaded by migration, with wording, synonyms and on or off editable in the Control Center; full editor later |
| Health, including emotional wellbeing and stress | Highest safety risk; needs crisis safeguards | Fitness, nutrition and sleep in the pilot; emotional wellbeing after crisis safeguards are tested |
| Founder demand intelligence by domain | With 25 invited members a group of five can be identifiable | Pilot reporting at the 8 broad dimensions only, threshold 5; finer levels only from 100 members at threshold 10 |
| Points for goal-aligned content outside the Clique (D05) | Makes AI labels a financial decision, rewards keyword stuffing, can leak private goals through reward history | No points; private growth insights later. I agree with the source |

## 3. What changes, what stays

**Stays exactly as it is:** one app, five primary destinations, Cobalt
Signature, the chronological relationship Home (DI-04 becomes a regression
test, not a build), recipient-level repost deduplication, the PR #196
corrections, creator distribution rights, 40:20:40 as the economic baseline,
one currency, every existing ledger row.

**Extended:** onboarding (from interests to focus areas plus interests),
Discover (goal matching as one more source inside the M6 safeguards),
Clique (replacement cooldown and safety exceptions on existing history),
My Split (loyalty overview), Control Center (taxonomy, classification queue,
demand and supply).

**Built new:** the private focus-areas store, the versioned taxonomy, the
classification queue and worker, server-recorded reading sessions for text
and photo posts, the loyalty rule version and tiers.

**Proposed to retire, only with your decision:** the gam2-v1 per-action
schedule for future awards, the gam2-v2 / Rules 1.2 drafts as written, the
24-hour x5 multiplier, repost-undo reversal (nothing to reverse), the current
2,500 CP qualification target (calibrated to gam2-v1), and running the
unified economy during the pilot. Full list with reasons:
`02-REQUIREMENT-ASSESSMENT.md` section 3.4. Nothing is retired yet.

## 4. Privacy gaps found in today's product

The privacy assessment found three gaps that exist now, independent of the
extension. Production exposure is small (registration closed, a handful of
accounts), but they should be fixed before the pilot:

* **G1:** members' declared interests, including Health, Faith and Family,
  are visible to every member, and people search can list everyone who chose
  one.
* **G2:** advertising treats faith and wellness as sensitive, but not family.
* **G4:** Discover's activity-based personalisation is designed to default on.
  It is switched off on Production today; Quebec law likely requires it off
  by default when switched on.

Recommendation: fix G1 and G2 as an independent small release, and default G4
to off. Decision P7 and P9.

## 5. Recommended path

1. **Now:** merge PR #196 (Home and Profile corrections) after your staging
   check; it unfreezes main. Keep Production rewards paused.
2. **This week:** make the consolidated decisions in `10-DECISION-REGISTER.md`.
   Only six are needed to start building at full speed (D01 seed direction,
   D02 naming and defaults, D03 provider and budget, D04 structure, D05,
   D06). Values and policies can follow.
3. **Build in four parallel streams** behind switches that stay off on
   Production: (a) taxonomy and focus-area onboarding, (b) classification
   queue with a stub provider, then the real one after D03, (c) reading
   sessions and the loyalty engine, (d) Discover goal matching and founder
   intelligence. Plan: `07-MVP-IMPLEMENTATION-PLAN.md`.
4. **Staging:** loyalty run with you and testers for 2 to 4 weeks from early
   January; AI evaluation on 200 posts (about $2); integrated acceptance.
5. **Policies:** one combined release (Privacy Notice 1.1 extended for focus
   areas and AI, and a single new Rules version for loyalty) so members accept
   once; counsel review in January.
6. **Pilot:** internal alpha in January on staging; external pilot about
   mid-February 2027, subject to your acceptance and counsel.

## 6. Status vocabulary

Throughout these documents a capability is only "complete" when it has passed
all four stages, and each stage is reported separately: **built** (code merged
with tests), **deployed** (on Production, switched off), **activated** (switched
on by your authorization) and **accepted** (you have experienced it and
accepted it). A capability behind an off switch is reported as "not yet
accepted".
