# SP-MVP-EXT-001 consolidated founder decision register

Dec 3, 2026 (revised for creator intelligence and your assessment feedback).
Every item is open unless marked **Decided**. Recommendations are mine,
prepared under delegated authority; none is an approval until you record it.
You can answer in bulk, for example "approve all group 1 recommendations except
L1". Evidence for each row is in the document named.

**Already decided by you (Dec 3):** SP-UX-002 correction release closed and main reopened under release governance (UX-49 and UX-51 accepted, UX-50 implemented with activation pending policy approval); UX-48 is superseded by the revised loyalty
strategy (not completed, not abandoned); gam2-v1 is not activated on
Production; Production rewards stay paused; immediate, server-confirmed points
recognition is mandatory in the revised MVP; loyalty values are set after
simulation and controlled testing; you review the loyalty structure before
approving it.

**Your direction of Dec 3 (second message), recorded as you gave it.** Where
you approved "in principle" or "subject to" a condition, the condition still
applies. Full text: `docs/sp-mvp-ext-001/SP-MVP-EXT-001-direction-dec3.md`.

| ID | What you decided | Still open |
|---|---|---|
| Positioning | Splitpost is an intentional social platform, not coaching. New principles: Invisible Intelligence, Familiar Rewards, Predictable Earning. Keep "Don't just post. Get your split." and Cobalt Signature; explore "Discover what matters. Stay connected. Get rewarded." Terminology table adopted as wording direction | Final screen wording |
| D01 | Eight dimensions and relational architecture approved in principle; all layers kept including capabilities; catalogue to be refined (v0.2), intention types overcome, improve, achieve, explore; problem to topic mapping completed; ordinary mappings proposed under delegated authority, high sensitivity mappings need designated human review | v0.2 review; who the designated reviewer is |
| D02, RG1, RG2 | Unified identity and conditional onboarding approved; optional multi select intro; progressive profiling; under two minutes target; no low interest or subject limits; up to three optional priorities; no problem or goal question required | Usability test result |
| Taxonomy | Separation of facets kept; hybrid outcomes and capabilities to be evaluated against derived; replacement proposal workflow direction approved; meaningful content check instead of word count; media interfaces prepared, processing inactive | Purposes for ask, celebrate, inform |
| P16, P17 | Private by default kept until controls exist; creators may explicitly display subjects and purposes; background and intended outcomes private; intents private; background 200 characters unless a constraint justifies 280 | |
| P18 | Explicit opt in before an observed creator summary is used as a creator level signal or shown publicly; review and withdraw | |
| P1, P2 | Conservative pilot boundaries and express consent approved, subject to privacy assessment and legal review; private preferences kept from commercial targeting | Legal review |
| FR-01 | Proceed with stream D under the stated signals and exclusions, behind inactive switches; exact ranking logic to be reviewed before activation | Ranking parameters |
| L1, L2 | Configuration C no longer the preferred structure. Preferred direction for evaluation: uncapped legitimate base earning per eligible new Clique post, bonus limited where economically necessary; compare four alternatives; engine foundations to continue with all values configurable | Final structure and values after simulation and testers |
| L1, L2 clarifications | Higher base earning from frequent creators is an intended benefit. Frequency drives base earning opportunities and consistency drives loyalty benefits. Fans of low frequency creators keep a fair route to loyalty benefits. Safeguards target artificial activity, not legitimate frequency. Rewards and revenue are evaluated together through the content and advertising flywheel on the unchanged 40:20:40 baseline. Ad frequency is not raised to fund points. Text: `SP-MVP-EXT-001-loyalty-clarifications-dec3.md` | Parameters after simulation |
| L1, L2 decisions (Dec 3, later) | One Connection Points currency and one member-facing balance. Separate backend ledgers are allowed, but each award keeps its source, rule version, funding classification and eligibility, with no double counting and no conversion into redeemable value. Reciprocal engagement alone is never enough for a hold; corroborating evidence is required, and awards fall into four categories (legitimate high volume, legitimate reciprocal, suspicious with a temporary review hold, confirmed duplicate or fraud with no points). Emergency controls are earning pauses, distinct from holds, with no indefinite pending obligations, accurate member status and confirmed awards preserved. EB2 remains in validation. Text: `SP-MVP-EXT-001-loyalty-decisions-dec3.md` | Base and bonus values, cooldown, emergency thresholds and activation authority |
| Round 3 direction (Dec 3, consolidated) | Staging deploys independently from a protected `staging` branch (no main merge for staging); EB2 approved in principle for staging validation; three-state progression (Connected, Boost after 1 credited week, Boost Plus after 4) for staging, replacing the six levels in member view with history kept; grace approved in principle; floating valuation approved in principle for future proportional pool settlement; text-only shadow-mode AI evaluation approved in principle, $20 a month and $3 a day acceptable for planning; Ask purpose included; Trust and intimacy and cultural community kept with protections; Feb 1, 2027 kept as provisional pilot target; temporary scope freeze | 14 day cooldown (test first); final economic values; strong signal set; emergency thresholds; mapping approvals; P18 and consent wording; provider activation; Production release (verbatim: SP-MVP-EXT-001-direction-dec3c.md) |
| D05, D06 | No points for AI classified content outside the Clique; classification never a financial eligibility mechanism; legacy gam2-v1 preserved; gam2-v2 and Rules 1.2 drafts not published; 2,500 threshold and levels to be reassessed; 40:20:40 kept; unified economy off; pilot points simulated and not redeemable | Threshold and levels |
| D03, P3 | Stand-in provider continues; real provider prepared behind inactive switches; consolidated package required before authorization | Provider, terms, spend |
| DD-21 | Ratified in principle, subject to consistency with this direction; six migrations stay a coordinated held release | |
| D08 | Feb 1, 2027 external pilot and about Jan 11 internal trial as a provisional planning target, not a commitment | Reassessment against progress |

Identifier note: your new creator requirements are cited CR-01 to CR-12,
because CI-01 to CI-06 already name the content intelligence requirements.

## Group 1. Needed immediately to unblock implementation

Foundations that need no decision are already being built (taxonomy tables,
private preference and creator profile stores, the classification queue with a
stand-in provider, server reading sessions), all behind switches that are off.
These decisions unblock the rest.

| ID | Decision | Recommendation | Rationale | Alternatives | Trade-offs |
|---|---|---|---|---|---|
| L1 | Loyalty **structure** (not values): checklist W8 in 06 | Approve the W8 checklist: qualification by format through server reading sessions; one award per member and new Clique post; consistency judged each week on the creator's latest posts (that week's, or the last 3 for slower creators); two tiers to start; grace and decay; caps always on; 14-day slot cooldown only when replacing, no transfer, tier restarts on rejoin, safety exceptions without cooldown; review-only farming signals; immediate server-confirmed +N CP (E3, mandatory) | The source structure lets 10 coordinated accounts out-earn a genuine fan and gives abusers 27% of points; this structure brings abuse to about 8 to 10% and treats weekly creators fairly (06, W7) | (a) Source structure; (b) four tiers (configuration B); (c) one award per week of consistent engagement instead of per post | Per-post gives instant feedback but invites open-and-scroll farming, bounded by caps; per-week is harder to farm but less immediate |
| D01 | Taxonomy direction and ownership | Approve the draft matrix and taxonomy as the starter set; you own wording and priorities and mark 10 to 12 priority pilot domains; a named reviewer checks high-sensitivity mappings before each version | Content can grow from real demand; structure is versioned | Revised draft first; interests only | Your review time (about 2 hours) |
| D02 | Naming and onboarding defaults | Members see "focus areas" (not "goals", already used for creator qualification); priorities optional and never exclusive; members choose positive outcomes, problems stay internal; interest cap stays 5 | Avoids a naming clash and disclosure of struggles | "Goals"; problem selection | None material |
| RG1 | Reintroduce "What brings you to Splitpost?" (CR-02), partly reversing BL-005 | Yes: multi-select, skippable, changeable, private, grants nothing and is never read by ranking, eligibility or rewards | BL-005 removed a step that boxed members as creator or consumer; this design avoids that | Infer intent from behaviour; no intent step | Existing tests asserting the step is gone will be updated |
| RG2 | Onboarding length | Keep the initial journey under 2 minutes: "About you" and creator background move to Settings and a prompt after a creator's third post (also T7) | Your principle: first meaningful connection, learn the rest progressively | Ask everything at once | Less creator data on day one; declared subjects still solve cold start |
| D03 | AI provider, inputs, budget, thresholds | Claude Haiku 5.5; text, captions and descriptions only; $20 a month hard cap, $3 a day, $25 provider limit; accept 0.85, review 0.70 to 0.85 (provisional); shadow mode until a 200-post evaluation passes; approve the evaluation run (about $2, staging) | Cheapest adequate option, structured output, privacy terms available | OpenAI or Google small models; self-hosted | About $1 for the pilot, $3 a month at 1,000 members, about $240 a month at 100,000 |
| D05 | Points for goal-aligned content outside the Clique | No points; private growth insights later | Would make AI labels a financial decision and invite keyword stuffing | A small award | None material |
| D06 | Legacy transition | Keep gam2-v1 points exactly as earned and labelled; no conversion or reset; do not publish gam2-v2 or the Rules 1.2 draft as written; recalibrate the 2,500 CP target and levels; unified economy off so loyalty points take no fan-pool share in the MVP | No silent conversion; no double funding with a future marketplace; 40:20:40 unchanged | Convert; reset | Qualification target needs a new number later |
| P1 | Sensitive dimensions in the pilot catalogue | Relationships, Finances and Faith with express consent; Health limited to fitness, nutrition and sleep; emotional wellbeing and stress after crisis safeguards are tested | Faith is central to the mission; mental health needs safeguards first | All four; exclude Health and Faith; none | Some members will not find emotional wellbeing at launch |
| P2 | Consent model | Express consent once per sensitive dimension | Clear and lightweight | Notice only; consent per selection | One extra tap per sensitive area |
| D08 | Delivery scenario | Scenario B: controlled external pilot about Feb 1, 2027, internal trial from Jan 11; confirm against progress on Dec 19 | Full lean scope, integration outside the holidays, loyalty values from real testers | A about Jan 18; C about Feb 15 (12) | Two weeks later than A |

## Group 2. Can be finalized during implementation

| ID | Decision | Recommendation | Rationale | Alternatives | Trade-offs |
|---|---|---|---|---|---|
| T1 | Content purposes | Educate, equip, inspire, express, connect, entertain, plus optional "ask"; promotion as a separate commercial flag | Covers ordinary and growth content | Add news, celebrate | Slightly coarser analytics |
| T2 | Facets the AI classifies | Topics, purpose and commercial flag; outcomes and skills derived from topics; no perspective label | Riskiest labels avoided | Classify everything | Less detail in founder analytics |
| T3 | Taxonomy administration | Versioned files loaded by migration; Control Center edits wording, synonyms and on or off; full editor during the pilot | A full editor is weeks of work for a rarely changed catalogue | Full editor now | You need help for structural changes at first |
| T4 | Creator correction of AI labels | Remove-only at launch | Simple, prevents label gaming | Add and replace | Creators cannot add labels themselves |
| T7 | When to ask creator background | Settings plus one prompt after a creator's third post | Keeps onboarding short | In onboarding | Background arrives later |
| T8 | Creator subject cap | Raise from 3 to 5 subjects, up to 10 specific topics | Covers multi-topic creators | Keep 3 | Broader declarations |
| T9 | Creator outcome wording | Approve the "Help people toward ..." pattern; review debt, emotional balance and faith outcomes individually | Positive and non-clinical | Problem wording | Your review time |
| P6 | Free-text "other" for focus areas | None; "Other or not sure" is a choice | Data minimisation | Suggestion box | Less signal about missing domains |
| P16 / RG3 | Default visibility of creator fields | Purposes and subjects public unless hidden; outcomes private in the MVP; background and its description private unless the creator shows them; intent always private | Describes content publicly, protects the person | All private; all public | Fewer public signals for discovery at first |
| P17 | Background free text | 200 characters, private by default, moderated like the bio, never used by AI or ranking | Useful context, low risk | None in MVP | Small moderation load |
| P22 | Background types | Keep your seven types, asked later (T7) | Your requirement; asking later removes the length concern | Three or four types | Longer list in Settings |
| P23 | Existing public "creator, fan or both" field | Retire it; the intent answer stays private | CR-01: one account type | Keep both | Small profile change |
| RG5 | New creator fairness in suggestions | Reserve one in four creator suggestion slots for creators without history (illustrative) | Cold start without boosting scores | Score boost | Some suggestions less proven |
| P9 | Discover activity personalisation default | Off until a member turns it on | Simplest; meets the stricter rule | On by default | Less personalisation at first |
| P7 | Existing gaps G1 (public sensitive interests) and G2 (family not ad-sensitive) | Fix now as a small independent release | Exists today | With this scope | None |

## Group 3. Required before staging activation

Staging activation means switching the new capabilities on for you and testers.

| ID | Decision | Recommendation | Rationale | Alternatives | Trade-offs |
|---|---|---|---|---|---|
| L2 | Provisional loyalty values for staging | Configuration C (illustrative: base 4, x1 then x2 after 4 consistent weeks, 3 rewarded posts per creator per week, 250 CP a week) | Simplest, lowest farming share in simulation | Configuration B | Values will change after the run |
| P3 | AI provider data terms | No training on posts as a hard requirement; retention in writing; DPA recorded; no real post sent before this | Anthropic's documents differ on retention (none vs 30 days) | Standard terms | Short delay to obtain terms |
| P4 | Reporting thresholds | 5 for the 8 dimensions; 10 for anything finer and only from 100 members; complementary suppression | A group of five is close to identifiable in an invited cohort | 5 everywhere | Less detail early |
| P5 / RG6 | Creator content opportunities (CR-11) | Platform-wide demand only, never the creator's own audience; non-sensitive areas; from 100 members; general wording; in the pilot you write the card | Advisory value without exposing audiences | None in MVP; automated card | Less automated at launch |
| P18 | Observed creator summary from AI labels | Computed on read, shown to the creator first, used and shown publicly only if the creator opts in | Treated as profiling under the stricter rule | Opt-out | Fewer observed profiles |
| P19 / RG4 | Impact feedback | "Useful" and "Not for me", totals shown at 10 or more, no points, not used in ranking until the cohort is in the hundreds | Popularity is not quality | Use in ranking now | Slower to surface helpful creators |
| P20 | Declared vs observed reporting | Aggregate only | No per-creator exposure | Per-creator list | Less precise acquisition targeting |
| P21 | Self-declared qualifications in high-risk subjects | Shown as "Self-described", never a ranking boost | No verification in the MVP (CR-12) | Boost them | Genuine experts not advantaged until verification exists |
| P15 | Faith, values and personal experience as creator background | Include, with express consent to store and a separate choice to show | Respects the mission and privacy | Exclude in pilot | One more consent step |
| FR-01 | Discover affinity rules | Approve together with the goal and creator sources | One coherent ranking change | Separately | None |

## Group 4. Required before the external pilot

| ID | Decision | Recommendation | Rationale | Alternatives | Trade-offs |
|---|---|---|---|---|---|
| D07 | Policy release | One combined release: Privacy Notice 1.1 extended (focus areas, creator profiles, AI processing, reading sessions counting for points) and one new Rules version for loyalty replacing the unpublished 1.2 draft; members accept once; you publish | One re-acceptance, consistent texts | Separate versions | Counsel scope sets timing |
| P13 | Legal review scope | Your dated reassessment plus a targeted counsel review of three questions (express consent wording, AI processor transfer, Quebec privacy impact assessment) | Proportionate for an invited, simulated pilot | Full review (Scenario C) | Narrower assurance |
| GEO | First-cohort geography | No Quebec or EU residents unless the privacy impact assessment is done | Quebec Law 25 obligations | Include with assessment | Smaller pool |
| L3 | Pilot loyalty values and change rule | Set from the staging run; Rules state values may change during the pilot with notice | Business validation happens in the pilot | Fix for 60 days | Possible mid-pilot change |
| P11, P12 | Advice labels and crisis wording; retention values | Approve as drafted in 09 | Needed for health, money and relationship content | Amend | None |
| R1 | Proposed retirements (02 section 3.4) | Approve all nine; each keeps its history | Removes conflicting rules before members see them | Keep some | None material |
| FR-03 | Post Connection Score | Defer; its weights mirror gam2-v1 point values | Avoid mixed signals | Approve as is | Feature stays off |
| ACT | Activation of each switch on Production, invitation list, opening the pilot | Your authorizations, one switch at a time after Production acceptance | Reserved to you | None | None |

## Group 5. Required before commercial activation

Not needed for the MVP pilot; listed so nothing is implied.

| ID | Decision | Recommendation |
|---|---|---|
| C1 | Whether loyalty points take a fan-pool share (unified economy) | Decide after the pilot; each point ends either as a pool share or as marketplace spend, never both |
| C2 | Marketplace model, partners, funding, reserves and liability accounting | After the pilot, with counsel and an accountant |
| C3 | Any redemption value or points-plus-cash pricing | Never promised before C2 |
| C4 | Real settlements and payouts | Reserved; separate authorization |
| C5 | Advertising activation and revenue at scale | Unchanged path (FR-05) |
| C6 | Credential verification for high-risk creators | After the MVP (CR-12) |
