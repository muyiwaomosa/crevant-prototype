# SP-MVP-EXT-001 critical path and delivery scenarios

Dec 3, 2026. A proposal under delegated authority. You have not approved a
pilot date; this document replaces the single Feb 15 proposal in
`07-MVP-IMPLEMENTATION-PLAN.md` section 5 with three scenarios. No scenario
reduces approved MVP scope, and none relaxes security, privacy, reward
integrity or the essential stakeholder journeys.

## 1. The six readiness stages

| Stage | Means | Evidence |
|---|---|---|
| 1. Technical implementation | Code merged behind switches that are off; database tests, unit tests and guards pass | CI green, migrations applied to staging |
| 2. Integrated testing | Every journey works end to end on staging with all new switches on together | Browser journeys, Home regression suite, privacy checks, screenshots |
| 3. Internal trial readiness | You, testers and a few invited creators use the full experience on staging and it behaves as designed | Your acceptance of each journey; loyalty telemetry; AI evaluation result |
| 4. Controlled external pilot readiness | Policies published, Production release applied, switches authorized, invitations ready | Your Production acceptance; published Rules and notice; activation records |
| 5. Business validation | The 60-day pilot measures real creator and consumer behaviour with simulated points | Pilot measures in 07 section 8 and the source |
| 6. Commercial readiness | Real redemption, marketplace, settlement, advertising at scale | Not part of the MVP; after the pilot |

Business validation happens **during** the pilot. It is not a prerequisite for
starting it: points are simulated and non-redeemable, the loyalty
configuration is versioned, and participation is invitation only, so rule
values can be tuned during the pilot without financial or legal exposure,
provided the Rules say so.

## 2. Effort and capacity

| | Full | Lean |
|---|---|---|
| SP-MVP-EXT-001 base | 97.5 | 81 |
| Creator intelligence CR-01 to CR-12 | +18.5 (up to 24) | +14.5 (up to 15.5) |
| **Total base engineer days** | **116 (up to 121.5)** | **95.5 (up to 96.5)** |
| With 20% contingency | about 139 | about 115 |

The CR range reflects two independent estimates (02 section 1.13, inspected against code, and 11, from the onboarding design); I plan on the code-inspected figure. Lean keeps every pillar and every CR requirement; it defers perspective labels,
media analysis, the full taxonomy editor and some pilot metrics to during the
pilot. CR-11 (creator content opportunities, should-have) is in both.

**Capacity assumption.** Four parallel streams (A taxonomy, onboarding and
creator profiles; B classification; C reading sessions and loyalty; D Discover
and founder intelligence), as laid out in 02 section 1.15 so they never edit
the same migrations or files. Engineer-day estimates are conventional;
throughput in SP-UX-002 was higher in calendar terms, but review, integration
and your acceptance are the real limits. I plan on four streams delivering the
lean scope in about four calendar weeks including integration, and will report
actual progress against this each week. Foundations for streams A, B and C
started Dec 3.

## 3. The critical path

Engineering is not the longest chain. In order:

1. **Immediate decisions** (D01 direction, D02, D03, D05, D06, P1, loyalty
   structure). Without the loyalty structure, stream C cannot build tiers and
   the cooldown; everything else proceeds.
2. **Loyalty engine on staging** with provisional values, then observation with
   real people. This is what moves most between scenarios.
3. **Policies**: one combined Privacy Notice and Rules release covering focus
   areas, creator profiles, AI processing and loyalty, then publication by you.
   Its length depends on counsel's involvement.
4. **Your acceptance** on staging and then Production.
5. **Production release** with switches off, then activation one switch at a
   time.

The holiday period (Dec 24 to Jan 1) is treated as reduced capacity, not zero.

## 4. Scenario A: accelerated

**Internal trial from Jan 4, 2027. Controlled external pilot from about
Jan 18, 2027.**

* **Scope delivered at pilot start:** every must-have in lean form. That means
  intent-led onboarding, focus areas, creator profiles, the taxonomy, AI
  classification (text only, shadow mode until the evaluation passes, then live
  during the pilot), goal and creator Discover with cold-start fairness, the
  loyalty model with provisional configuration C values, immediate +N CP
  feedback, the Clique cooldown and safety exceptions, and founder supply and
  demand at dimension level. Home is unchanged. CR-11 creator opportunities
  arrives in pilot week 2 or 3.
* **Critical path:** loyalty structure decided by Dec 8, then the engine on
  staging Dec 18 and the internal trial Jan 4 to 15. Values are tuned in the
  pilot. Policies are founder-reassessed (P13a) with counsel limited to three
  questions, and published Jan 15.
* **Parallel streams:** A, B, C and D all from Dec 4; integration Dec 21 to
  Jan 8.
* **Effort:** lean, about 95.5 base. Little contingency.
* **Dependencies:** PR #196 merged by Dec 5, the decisions in section 7 group 1
  by Dec 8, and the AI provider terms in writing by Jan 8.
* **Privacy and governance prerequisites:**
  * published combined notice and Rules;
  * express consent screens for sensitive dimensions;
  * fixes for privacy gaps G1 and G2;
  * thresholds in code;
  * no Quebec or EU residents in the first cohort unless the privacy impact
    assessment is done.
* **Technical risks:** integration compressed into the holidays; AI evaluation
  may not pass before launch, leaving labels in shadow mode at pilot start, with
  Discover running on declared data, interests and creator declarations.
* **Business risks:**
  * loyalty values set on two weeks of internal data, so a mid-pilot change is
    likely and must be explained to members;
  * a thin seed taxonomy;
  * counsel review is narrow.
* **Safe during the pilot:**
  * loyalty value tuning (versioned and announced);
  * AI labels from shadow to live;
  * CR-11;
  * taxonomy expansion from real demand;
  * finer founder reporting once 100 members;
  * the full taxonomy editor.

## 5. Scenario B: balanced (recommended)

**Internal trial from Jan 11, 2027. Controlled external pilot from about
Feb 1, 2027.**

* **Scope delivered at pilot start:** everything in A. In addition, the AI
  evaluation is passed and labels are live in Discover, CR-11 is included, and
  loyalty values come from about three weeks of combined staging and internal
  trial data.
* **Critical path:** decisions by Dec 10, then the loyalty engine on staging
  Dec 18 and the tester loyalty run Dec 18 to Jan 22. In parallel, policies go
  to counsel for the targeted review Jan 4 to 22, and you publish them by
  Jan 27. Your acceptance runs Jan 25 to 29.
* **Parallel streams:** as in A, with integration Jan 4 to 15 rather than over
  the holidays.
* **Effort:** lean plus contingency, about 115.
* **Dependencies:** PR #196 merged this week, group 1 decisions by Dec 10, and
  provider terms in writing by Jan 15.
* **Privacy and governance prerequisites:** as A, plus the targeted counsel
  review and a dated founder reassessment.
* **Technical risks:** moderate; integration has its own window.
* **Business risks:** two weeks later than A; values still provisional, but
  based on more evidence.
* **Safe during the pilot:**
  * value tuning if needed;
  * taxonomy expansion;
  * finer reporting at 100 members;
  * deferred lean items (perspective labels, media analysis, full editor);
  * creator acquisition guided by supply and demand gaps.

## 6. Scenario C: conservative

**Internal trial from Jan 11, 2027. Controlled external pilot from about
Feb 15, 2027.**

* **Scope delivered:** the full (not lean) scope, about 139 days with
  contingency, including the full taxonomy editor, perspective labels and
  richer pilot metrics at launch.
* **Additional risk reduction over B:**
  * a four to five week loyalty run, so values are set before launch and are
    less likely to change mid-pilot;
  * a full counsel review of the combined policies;
  * a privacy impact assessment completed, so Quebec residents can be invited
    from day one;
  * two weeks more for your acceptance and a staged Production activation.
* **Critical path:** counsel review and the longer loyalty run.
* **Business risks:** two to four weeks fewer of real behaviour data before the
  spring; the extra validation mostly reduces risks that simulated, invitation
  only participation already contains.

## 7. Comparison

| | A accelerated | B balanced | C conservative |
|---|---|---|---|
| Internal trial | Jan 4 | Jan 11 | Jan 11 |
| External pilot | about Jan 18 | about Feb 1 | about Feb 15 |
| Scope at pilot start | Lean must-haves; CR-11 in week 2 or 3; AI possibly in shadow | Lean must-haves with CR-11 and live AI labels | Full scope |
| Loyalty evidence before launch | About 2 weeks internal | About 3 to 5 weeks tester and internal | About 5 to 7 weeks |
| Policy review | Founder reassessment and 3 counsel questions | Targeted counsel review | Full counsel review |
| Quebec residents at start | No, unless PIA done | No, unless PIA done | Yes |
| Main risk | Compressed integration, mid-pilot value changes | Moderate | Later business evidence |

**Recommendation: Scenario B, Feb 1, 2027.** It keeps the full approved MVP
(lean form), gives integration its own window outside the holidays and bases
loyalty values on real tester behaviour, at two weeks' cost against A. If you
take the immediate decisions by Dec 8 and accept a narrower counsel review,
Scenario A remains possible, and I will tell you by Dec 19 whether the
engineering is on track for it.

## 8. Decisions that drive the date

| Needed by | Decision |
|---|---|
| Dec 8 (A) or Dec 10 (B) | Loyalty structure; D01 direction; D02; D03; D05; D06; P1; P2; CR-02 reintroducing the intent question (partial reversal of BL-005) |
| Dec 19 | Scenario choice confirmed against actual progress |
| Jan 8 to 15 | AI provider data terms in writing; first-cohort geography (Quebec or not) |
| Before publication | Combined policy texts; counsel scope |
| Before pilot | Activation of each switch; loyalty values for the pilot; invitation list |
