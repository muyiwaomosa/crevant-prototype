# 23 Economic sustainability: funding and incentives assessed separately

SP-MVP-EXT-001, answer to the consolidated founder direction of December 3,
section 3 (and section 2 for the loyalty structure it assumes). Branch
`claude/ext-doc-economics`, from `claude/sp-mvp-ext-001` (4b5037f). Extends
06 R7 (economic assessment), R5 and R5.1 (publishing frequency and growth)
and R13 (simulation results); linked from 06 R1.

**Status: assessment for founder review. Nothing here is approved or
activated.** Every money figure is **hypothetical** (Canadian dollars a
month): advertising is off, Connection Points have no money value and cannot
be redeemed, there is no settlement, and no fixed redemption value is assumed,
proposed or promised. The approved 40:20:40 split of eligible net
content-associated advertising revenue (40% creators, 20% fan rewards pool,
40% Splitpost) is unchanged, and general feed revenue stays under the existing
rules. Advertising frequency is held at one ad in twelve organic items in
every row and is never raised to fund points. **The baseline assumes no
publishing, consumption or revenue uplift during the pilot**; uplifts appear
only in rows marked "upside only".

Code: `scripts/loyalty-sim/ext-sustainability.mjs` (new module, uses the
existing chain in `ext-economics.mjs` and calibrates from the agent
simulation in `ext-world.mjs`), tests in `ext-sustainability.test.mjs`
(11 tests, fixed seeds). Run `node scripts/loyalty-sim/ext-sustainability.mjs`
(about two minutes; seed 20261203, 1,000 members, 84 days) to regenerate the
appendix tables S1 to S13.

**Revised December 3 (follow-up, branch `claude/ext-doc-economics-2`).**
Section 11 answers the founder's request in section 4 of the latest
direction: the assumptions behind the low projected rewards ranked by
effect, the chain link by link, sensitivity to publishing, consumption,
demand and direct partnerships, rewards for active Clique participants
rather than an average member, and a restated conclusion. Where sections 1
to 10 read as if recognition replaced financial value, section 11.6
supersedes them: floating valuation does not prove incentive
sustainability, recognition is what the simulated pilot tests, and
sustainable creator earnings and meaningful fan rewards remain the long-term
objective.

## 1. Summary for the founder

1. **Funding is sustainable by construction; that does not show incentives
   are.** Under today's baseline assumptions the money value is small.
   Floating valuation allocates exactly the fan pool and never more, at any
   issuance (S2). But under EB2, at a moderate $4 eCPM, 50% fill and one ad in
   twelve, the pool is worth **under one cent a month per active member**
   ($0.0078). The genuine median member would receive about **$0.006 a
   month**, a high activity member $0.025, a fan of low-frequency creators
   $0.002. A $5 minimum redemption would take the genuine median about 66
   years to reach.
2. **Platform size does not fix this.** Per member value depends only on
   qualified views per member and on eCPM, not on member count: it is the same
   at 1,000, 10,000 and 100,000 members. Size raises the totals (fan pool $4,
   $39 and $390 a month) but not what each member receives. For the genuine
   median to receive $1 a month the eCPM would have to be about **$640**;
   for $5, about $3,200. Realistic eCPMs are $1 to $15.
3. **The earning structure does not change what members receive in money,
   only how it is shared.** Revenue follows authentic views, never points, so
   the pool per member is the same under every alternative. Issuance sets the
   value of a point (EB2 $0.0054 per 1,000 points, EA $0.0034, ED $0.0136)
   and the distribution: the bottom half of active members hold 22.7% of EB2
   points, 18.5% of EA's and 28.2% of ED's. Caps would not make rewards more
   valuable per member.
4. **During the simulated pilot, the incentives to test are non-monetary**:
   predictable feedback in Points activity, Boost and Boost Plus status with
   each creator, and the relationship itself. They do not replace the
   long-term objective of sustainable creator earnings and meaningful fan
   rewards; section 11 sets out what must be true for that (scale, direct
   demand, CPM and consumption thresholds, measured per active participant).
   Points are presented as simulated, never as money, until then.
5. **Dilution is modest and structural, not runaway.** Value per point falls
   as relationships mature and bonuses start: from week 1 to steady state by
   16% under EB2, 18% EB1, 25% EC and ED, 45% EA (S4). Thereafter it is
   stable, because the pool grows with the same members who earn. Abuse is the
   real diluter: every abusive point is taken from genuine members (2.6% of
   the pool under EB2 with safeguards; 16.6% in the 10% abusive stress case).
   If settlement is ever designed, **period valuation** (each month's points
   share that month's pool) protects early members; stock valuation would cost
   month 1 points 10.5% of their value within a year if issuance per member
   grew 2% a month.
6. **Creators.** The 40% share yields about $0.05 per 1,000 qualified views
   at $4 eCPM: about 2 million qualified views a month for $100. The mean
   simulated creator would receive $0.11 a month. Creator incentive in the
   pilot is also audience and connections, not income.
7. **Advertiser demand.** With ads fixed at one in twelve, an active member
   creates about 40 ad slots a month (20 filled at 50%). 100,000 members offer
   about 2 million slots, enough for two direct campaigns of 500,000
   impressions; about 50,000 members are needed for one. Below that,
   inventory sells programmatically at low eCPM and fill.
8. **Platform contribution margin** (Splitpost 40% plus general feed revenue,
   minus infrastructure, AI classification and moderation) is negative at
   every size modelled: about $-3,000 a month at 1,000 and 10,000 members,
   $-4,000 at 100,000 (moderate). Break-even eCPM falls from $662 (1,000
   members) to $72 (10,000) and $13 (100,000). Under floating valuation the
   rewards add nothing to this cost.
9. **Marketplace.** At these values a pool-funded marketplace would be almost
   all breakage: with a $5 minimum and 12 month expiry, neither the genuine
   median nor a high activity member ever redeems, even at a $15 eCPM (S8).
   Liability under floating value is bounded by pools allocated ($468 for a
   year at 10,000 members), against $87,383 for EB2 at a fixed $0.001 a point.
   Meaningful redemption would need partner-funded rewards, which sit outside
   the 40:20:40 split and make no claim on the fan pool.
10. **Upside does not change the conclusion.** The strongest assumed uplift
   (creator response R2, views +16%) raises the genuine median from $0.0063 to
   $0.0073 a month; growth range "high" raises the 10,000 member pool from $39
   to $49. These are shown only as upside.

**Recommendation.** Keep EB2 and floating valuation as approved in principle;
treat funding sustainability as settled by floating valuation and incentive
sustainability as open: tested in the pilot through recognition with
simulated points, and for the longer term through the chain measures of
section 11.7. Do not describe points in money terms. Do not plan a pool-funded
marketplace until pilot measures (section 9) and real advertising data exist;
if a marketplace is pursued, prefer partner-funded rewards, period valuation,
and breakage returned to the fan pool.

## 2. Inputs and assumptions

**From the agent simulation** (S1; seed 20261203, 1,000 members, 84 days, R0
no creator response, abuse-targeted integrity on): per active authentic
member a month, 320 qualified views under every alternative; points (all
confirmed, abusive included) EA 2,293, EB1 1,518, EB2 1,456, EC 1,656, ED 573;
abusive share 1.5 to 2.6%; genuine median EB2 1,170, low-frequency follower
447, high activity 4,755; 51 authentic posts a month per active creator.

**Revenue chain** (moderate scenario of 06 R7, unchanged): 1.5 organic
impressions per qualified view, one ad slot in twelve, 50% fill, $4 eCPM, 25%
serving and partner costs, 65% of net is content-associated (eligible), split
40:20:40; the rest is general feed revenue to Splitpost. Abusive views earn
no revenue.

**Platform size:** 50% of members active in a month (06 X7 central). Note:
06 X5 scaled the whole simulated community, in which most accounts are
active, so its 10,000 member totals are larger than here; per active member
figures are the same.

**Planning thresholds** (assumptions to test, not research): $1 a month is
noticeable, $5 a month is comparable to established consumer reward
programmes, and $5 is the smallest gift card or payout a partner would
process.

**Costs** (hypothetical a month; a decomposition of the single operating cost
used in 06 R7): infrastructure $1,500 plus $0.03 per active member; AI
classification $100 plus $0.001 per authentic post (text only); moderation
and review of holds, reports and appeals $1,400 plus $0.02 per active member.

## 3. Funding sustainability

The question: can the fan pool pay for what points promise?

* **Under floating valuation, always.** A point is worth the period's fan pool
  divided by the period's points, so allocations equal the pool exactly and
  the shortfall is zero at every size, alternative and eCPM (S2). This holds
  even with advertising off: the pool is $0 and so is every point.
* **Under any fixed value, never.** At $0.001 a point the pool covers 0.5% of
  EB2's cost (0.3% EA, 1.4% ED) at every size, because both scale with active
  members. This confirms 06 R7 and is why a fixed value must not be promised.
* **Funding sustainability is therefore settled by design**, and it carries a
  cost the direction anticipates: it moves all the uncertainty to the value
  of a point, which is the incentive question.

## 4. Incentive sustainability

The question: is the value a member receives large enough to influence what
they do?

**Per member value is set by revenue per member, not by points.** Fan pool
per active member a month = qualified views x 1.5 / 12 x fill x eCPM / 1,000
x 0.75 x 0.65 x 0.20. At the simulated 320 views and moderate settings this
is $0.0078. It is independent of platform size and of the earning structure.

| EB2, a month (hypothetical) | eCPM $1 | $2 | $4 | $8 | $15 |
|---|---|---|---|---|---|
| Value of 1,000 points | $0.0013 | $0.0027 | $0.0054 | $0.0107 | $0.0201 |
| Genuine median member | $0.0016 | $0.0031 | $0.0063 | $0.0125 | $0.0235 |
| Fan of low-frequency creators | $0.0006 | $0.0012 | $0.0024 | $0.0048 | $0.0090 |
| High activity member | $0.0064 | $0.0127 | $0.0254 | $0.0509 | $0.0954 |
| Time for the genuine median to reach $5 | over 100 years | over 100 years | 66.5 years | 33.3 years | 17.7 years |

**When it is too small to matter.** Against the planning thresholds, every
plausible combination is two to three orders of magnitude short. To reach $1 a
month for the genuine median, the product of views per member and eCPM would
have to rise about 160 times from the moderate case (for example $15 eCPM and
about 43 times the simulated consumption). No earning structure, cap or
platform size changes this; only revenue per member does, and the direction
rules out raising ad frequency to get it.

**What non-monetary value carries.** With money value negligible, the
incentive rests on what the loyalty design already provides, without new
workstreams:

* **Predictability and feedback:** points shown immediately in Points
  activity for every eligible new Clique post, pending versus confirmed made
  clear. Value here is the sense of progress, not purchasing power.
* **Status with a creator:** Connected, Boost after one credited week, Boost
  Plus after four. Status is relationship-specific, cannot be bought or
  transferred, and is reached equally across creator frequencies (06 R5: 79
  to 81% of relationships).
* **Recognition and the relationship:** the creator's content and the
  member's visible, consistent support. This is the behaviour the flywheel
  depends on and the one points can signal but not pay for.
* **Risk:** if members read points as money, a value of fractions of a cent
  can disappoint and undermine trust. Member wording must continue to present
  points as recognition with no money value.

Whether these carry enough weight is not knowable from simulation; it is the
first thing the pilot must measure (section 9).

**Upside only.** The assumed uplifts of 06 R5 and R5.1 move the genuine median
from $0.0063 to $0.0068 (R1), $0.0073 (R2) or $0.0068 (growth "high") a
month. Live EB2 response runs with the same seed confirm the multipliers (R1:
349 views and 1,573 points per active member; R2: 370 and 1,661; value of
1,000 points unchanged at $0.0054).

## 5. Point dilution and per member fairness

* **Over time.** Weekly value of 1,000 points falls as relationships reach
  Boost and Boost Plus and bonuses begin, then stabilises from about week 7
  (S4): EB2 $0.0061 in week 1 to $0.0051 (-16%), EB1 -18%, EC -25%, ED -25%,
  EA -45% (EA's multiplier compounds with frequency). Growth in members does
  not dilute by itself, because the pool grows with the same members who
  earn. Sustained dilution would come only from issuance per member growing
  faster than views per member, for example more relationships at Boost Plus,
  creator response with more manufactured posts, or new bonus types.
* **Abuse.** Under floating value abusive points are a direct transfer from
  genuine members. EB2 with safeguards: 2.6% of the pool; resampled central
  case 7%; stress with 10% abusive accounts 16.6%; safeguards off 21.4%.
  Integrity, not caps on genuine members, protects member value.
* **Settlement basis.** If issuance per active member grows 2% a month while
  revenue per member does not, period valuation keeps month 1 points at their
  month 1 value; stock valuation (all outstanding points share all pools)
  would cost them 10.5% within 12 months. Period valuation is fairer to early
  and consistent members and should be the basis of any future settlement
  design.
* **Per member fairness across alternatives.** The pool per member is the
  same everywhere; shares differ. Bottom half of active members: EB2 22.7%,
  EB1 21.7%, EC 21.3%, EA 18.5%, ED 28.2%. Top 10%: EB2 28.1%, EA 31.9%, ED
  18.7%. A low-frequency follower receives 38% of the genuine median under
  EB2, 34% EB1, 32% EC, 25% EA and 81% ED. EB2 is the fairest uncapped option,
  which supports the existing recommendation; the remaining difference to ED
  is the intended effect of base earning following publishing frequency.
* **Legacy points** (gam2-v1) are preserved without conversion. If they were
  ever counted in a pool settlement they would dilute new earners; they should
  stay outside any proportional settlement unless the founder decides
  otherwise.

## 6. Creator earning potential (40% share)

* At $4 eCPM a creator earns about **$0.049 per 1,000 qualified views** of
  their posts; $10 needs about 205,000 views a month, $100 about 2.05 million,
  $1,000 about 20.5 million (S5).
* A creator with 100 fans each viewing 40 posts a month would earn $0.20; with
  2,000 such fans, $3.90 ($14.63 at $15 eCPM).
* The mean active creator in the simulated community would earn $0.11 a
  month.
* Creator income becomes meaningful only for creators with audiences in the
  tens of thousands and at higher eCPMs. In the pilot, creators' incentives
  are audience growth, consistent connections and visibility; publishing more
  authentic content raises creator earnings in proportion to views (06 R5),
  never through points.

## 7. Advertiser demand

* **Inventory per active member is fixed by policy:** 320 qualified views x
  1.5 impressions / 12 = about 40 ad slots a month. Inventory grows only with
  members and authentic consumption, never with points.
* **Scale needed.** 1,000 members: 20,000 slots a month; 10,000: 200,000;
  100,000: 2 million. A direct campaign of 500,000 filled impressions a month
  (an assumption) needs about 50,000 members at 50% fill. Below that, demand
  is programmatic, where small, new inventory typically sees low fill and low
  eCPM; the conservative scenario ($1.50 eCPM, 30% fill) is the likely
  starting point.
* **Sensitivity.** Fan pool per active member a month ranges from $0.0004
  (10% fill, $1) to $0.0526 (90% fill, $15) (S6). No combination in the range
  reaches $0.10 a month.
* **What would be needed:** advertiser relevance and intent signals that
  justify premium eCPM (the taxonomy and Discover work), measured results for
  advertisers, and enough members for direct campaigns. Ad frequency stays at
  one in twelve; members are never rewarded for viewing ads.

## 8. Platform contribution margin and marketplace economics

**Contribution margin** (S7, EB2, hypothetical a month):

| Members | Advertising off | Conservative | Moderate | Optimistic | Break-even eCPM (fill 50%) |
|---|---|---|---|---|---|
| 1,000 | $-3,029 | $-3,025 | $-3,010 | $-2,973 | $662 |
| 10,000 | $-3,285 | $-3,248 | $-3,103 | $-2,732 | $72 |
| 100,000 | $-5,854 | $-5,478 | $-4,026 | $-315 | $13 |

Costs are dominated by fixed infrastructure and moderation at pilot scale; AI
classification is small ($104 to $454 a month). Margin is the same for every
alternative because revenue follows views and rewards cost nothing under
floating value. Upside only: R2 creator response improves the 100,000 member
margin from $-4,026 to $-3,733.

**Future marketplace redemption** (S8; one representative member over 24
months, $5 minimum, 12 month expiry, half the balance redeemed when possible,
fees $0.30 plus 5%):

* **Breakage.** At the simulated values no EB2 member type ever reaches the
  minimum, so every allocation older than 12 months lapses: breakage
  approaches 100%. Breakage policy then decides who keeps the fan pool; to
  preserve 40:20:40 it should return to the next period's fan pool, never to
  Splitpost.
* **Redemption rate and fees.** A member receiving $1 a month would redeem 3
  times in 24 months and lose 11% of redeemed value to fees; at $5 a month, 23
  times and 11%. Fixed per redemption fees make small balances uneconomic.
* **Liability under floating value** is bounded by pools already allocated:
  $468 for a year of allocations at 10,000 members, against $87,383 for EB2
  (and $137,553 for EA) if a point were fixed at $0.001.
* **Partner-funded rewards** (merchant offers, sponsored benefits) are the
  only route to rewards members would notice. They must be a separate budget
  outside the 40:20:40 split, make no claim on the fan pool, and never be
  presented as a value of points. None is assumed.

## 9. What the pilot must measure to validate incentive sustainability

All points remain simulated; the pilot cannot measure money incentives, only
whether non-monetary value works and the inputs that set any future money
value.

1. **Behaviour around status:** return rate and next-week consistency of
   relationships just before and just after reaching Boost and Boost Plus,
   compared with matched relationships that did not reach them; lapse after
   losing status.
2. **Attention to points:** share of active members who open Points activity
   or the Boost status view each week, and whether that share holds after
   the first month.
3. **Stated motivation** (usability test 06 R11.1 and a short pilot survey):
   whether points and Boost status are a reason to return; reactions when
   told points have no money value; the monthly amount, if any, that would
   change behaviour (an indicator only).
4. **Revenue drivers per member:** qualified views per active member a month
   (simulated 320), organic impressions per qualified view (assumed 1.5) and
   the content-associated share of impressions (assumed 65%): these set
   inventory and any future value.
5. **Issuance:** points per active member and per qualified view by week,
   abusive share of points, and month on month growth of issuance per member
   (the dilution signal).
6. **Fairness:** points and Boost reach for fans of low-frequency creators
   against daily and five-a-day creators; low-frequency creators' retained
   Clique memberships (06 R5).
7. **Creators:** posting frequency and consistency before and after fans can
   earn, and whether creators value seeing Boost and Boost Plus supporters.
8. **Costs:** actual infrastructure, AI classification and moderation cost
   per active member and per post, and review hours per hold and report.
9. **Headline:** Weekly Active Creator-Consumer Connections, with no uplift
   assumed until measured.

## 10. Decision implications

| # | Implication | Recommendation | Reversible? |
|---|---|---|---|
| E1 | Funding sustainability | Settled by floating valuation; no further work before the pilot | Yes, while points are simulated |
| E2 | Incentive sustainability | Open; test recognition with simulated points in the pilot (section 9) and calibrate the revenue chain (11.7); financial rewards remain the long-term objective (11.6); never describe points in money terms meanwhile | Yes |
| E3 | Earning structure | EB2 unchanged: same pool per member as every alternative, fairest uncapped distribution, smallest dilution ramp | Yes, a configuration row |
| E4 | Future settlement basis | Period valuation (each period's points share that period's pool), not stock valuation; legacy points outside any proportional settlement | Not needed until settlement is considered |
| E5 | Marketplace | Do not plan a pool-funded marketplace until pilot measures and real advertising data exist; if pursued, partner-funded rewards as a separate budget, breakage to the fan pool | Yes |
| E6 | Advertising | One in twelve unchanged; advertiser demand depends on scale (about 50,000 members for one direct campaign) and relevance, not on points | Not applicable |
| E7 | Platform margin | Expect a negative contribution margin at pilot scale with or without rewards; rewards add no cost under floating value | Not applicable |

None of these activates advertising, settlement, redemption or any value; all
remain reserved to the founder.

## 11. Follow-up: why the projected rewards are low, and what must be true

Answer to section 4 of the founder's latest direction. Same model and seed as
sections 1 to 10; new computations in `ext-sustainability.mjs`
(`fullChain`, `tornado`, `participantRewards`, `scenarioOutcome`,
`requiredEffectiveEcpm`; appendix S9 to S13). **Every money figure is
hypothetical**, a month, Canadian dollars. 40:20:40 is unchanged, ads stay at
one in twelve organic items, and no unapproved funding is assumed in the
baseline.

### 11.1 The assumptions behind the low projected rewards, ranked by effect

Effect on fan reward funding per active member a month (base $0.0078, EB2),
each assumption moved across its range with the others at the base (S10):

| Rank | Assumption (base) | Range tested | Fan funding at the low and high end | Effect |
|---|---|---|---|---|
| 1 | No direct-sold or sponsored demand (0% of slots) | 0% to 50% of slots at a $25 direct CPM | $0.0078 to $0.0526 | up to 6.75x |
| 2 | Audience consumption: 320 qualified views per active member a month (simulated, not measured) | 0.5x to 3x | $0.0039 to $0.0234 | 0.5x to 3x |
| 3 | Programmatic eCPM $4 | $1 to $8 | $0.0019 to $0.0156 | 0.25x to 2x |
| 4 | Programmatic fill 50% | 20% to 90% | $0.0031 to $0.0140 | 0.4x to 1.8x |
| 5 | 1.5 organic impressions per qualified view | 1.2 to 2.5 | $0.0062 to $0.0130 | 0.8x to 1.67x |
| 6 | Genuine publishing at simulated volume | 0.5x to 2x posts (views follow with elasticity 0.58, from 06 R5) | $0.0052 to $0.0117 | 0.67x to 1.49x |
| 7 | 65% of net is content-associated (eligible) | 50% to 85% | $0.0060 to $0.0102 | 0.77x to 1.31x |
| 8 | 25% serving and partner costs | 40% to 15% | $0.0062 to $0.0088 | 0.8x to 1.13x |
| 9 | Every filled slot counts as an impression | 70% to 100% | $0.0055 to $0.0078 | 0.7x to 1x |
| 10 | Points issuance (earning structure) | any | $0.0078 | none |

Two further factors are policy, not assumptions, and are not varied: one ad
in twelve organic items, and the 20% fan share. Together with 25% serving
costs and the 65% eligible share they mean about 9.75% of gross advertising
revenue reaches the fan pool. A third, participation (50% of members active),
halves the average over all registered members but not what an active
participant receives (11.4).

The ranges are not equally likely. Rank 1 depends on a sales capability that
does not exist yet; ranks 2 to 6 are what the pilot and early advertising can
measure. Effects multiply: scenario E below combines several and raises
eligible revenue per active member about 50 times.

### 11.2 The chain, link by link (EB2 baseline, per active member a month; S9)

| Link | Baseline | Assumption | Source | Range |
|---|---|---|---|---|
| Advertising inventory (slots) | 40 | 320 qualified views x 1.5 impressions / 12 | Views: agent simulation; impressions: 06 R7; one in twelve: founder policy | 1.2 to 2.5 impressions per view; spacing fixed |
| Actual impressions | 20 | 50% programmatic fill, every filled slot counted | 06 R7 | fill 20% to 90%; counted 70% to 100% |
| Fill rates | 50% | Programmatic only; direct-sold slots fill at 100% of their share | 06 R7; direct: planning assumption | 0% to 50% of slots direct |
| Advertising pricing | $4.00 effective CPM | Programmatic eCPM $4; direct-sold CPM $25 when sold | Planning assumptions, not market research | programmatic $1 to $8; direct $25 (scenario E $30) |
| Eligible net revenue | $0.039 | 25% serving and partner costs, 65% content-associated | 06 R7 | serving 15% to 40%; eligible 50% to 85% |
| Creator earnings (40%) | $0.0156 | 40:20:40 | Approved | fixed |
| Fan reward funding (20%) | $0.0078 | 40:20:40 | Approved | fixed |
| Platform share (40%) plus general feed revenue | $0.0366 | 40:20:40; general feed to Splitpost under existing rules | Approved rules | fixed |
| Platform contribution margin | $-4,026 at 100,000 members | Infrastructure, AI classification and moderation as in section 2 | Hypothetical cost model | see S10 |

### 11.3 Sensitivity: tornado and named scenarios

The tornado in 11.1 (and S10 for platform margin) ranks the links. Named
scenarios combine them (S11, S12). Mechanisms are labelled; only A to C use
the approved ad product as it stands (approved in framework, off today).

| Scenario | What changes from A | Mechanism | Eligible net per active member | Median participant | Top quartile participant (mean) | Creator per 1,000 views | Margin at 100,000 members | Margin at 1,000,000 |
|---|---|---|---|---|---|---|---|---|
| A. Pilot baseline | none | Approved ad product, programmatic (off today) | $0.039 | $0.0062 | $0.0155 | $0.049 | $-4,026 | $-13,256 |
| B. Weak demand | fill 30%, eCPM $1.50, 85% counted | Same | $0.0075 | $0.0012 | $0.0030 | $0.009 | $-5,505 | $-28,046 |
| C. Engaged community | views 2x, genuine posts 1.5x, fill 60% | Same | $0.118 | $0.0188 | $0.0470 | $0.059 | $-479 | $22,210 |
| D. Direct campaigns and sponsored placements | views 1.5x, 30% of slots direct at $25 | Future use of the approved ad product, within one in twelve (not approved) | $0.260 | $0.0414 | $0.1034 | $0.217 | $6,352 | $90,522 |
| E. Mature, direct-led | views 3x, posts 1.5x, 2 impressions per view, fill 70%, eCPM $6, 50% direct at $30, 75% eligible | Same (not approved) | $1.946 | $0.3094 | $0.7732 | $0.641 | $65,308 | $680,081 |

Readings. Publishing and consumption (C) triple the reward but do not make
it meaningful on programmatic prices alone. Direct demand (D, E) is the
largest lever and the only one that turns the platform margin positive at
100,000 members in these scenarios. At A's prices the platform loses more as
it grows, because Splitpost's revenue per active member ($0.037) is below the
variable cost per active member (about $0.058).

### 11.4 Average member against active Clique participants

The pool is shared in proportion to points, so it concentrates on active,
eligible Clique participants rather than spreading across all members. In the
EB2 run (903 active authentic participants), relative to the participant
mean: median 0.82x, 75th percentile 1.29x, top quartile mean 2.04x, top 10%
mean 2.80x. Inactive members (half of all members at 50% participation)
receive nothing.

| Scenario | Per registered member | Mean participant | Median participant | Top quartile (mean) | Top 10% (mean) | Top quartile: time to $5 |
|---|---|---|---|---|---|---|
| A | $0.0038 | $0.0076 | $0.0062 | $0.0155 | $0.0212 | about 27 years |
| C | $0.0115 | $0.0230 | $0.0188 | $0.0470 | $0.0644 | about 9 years |
| D | $0.0253 | $0.0506 | $0.0414 | $0.1034 | $0.1416 | about 4 years |
| E | $0.1894 | $0.3788 | $0.3094 | $0.7732 | $1.0591 | about 6.5 months |

So the right unit for "meaningful" is the active participant, especially the
top quartile, not the average member: in scenario E a top quartile
participant accumulates $5 in about six and a half months and a top 10%
participant in under five, while the per registered member average is $0.19
a month.

### 11.5 Monetization mechanisms: approved and future

| Mechanism | Status | In 40:20:40? | Modelled as |
|---|---|---|---|
| Content-associated advertising, programmatic, at most one in twelve | Approved framework; advertising off | Yes | Scenarios A to C |
| General feed advertising | Existing approved rules | No (to Splitpost) | Platform revenue only |
| Direct campaigns sold into the same one in twelve slots | Plausible future use of the approved ad product; not approved | Yes, if content-associated | Scenarios D, E |
| Sponsored placements within approved ad rules (counted as ads, same spacing) | Plausible future; not approved | Yes, if content-associated | Within the direct share |
| Partner-funded marketplace rewards (merchant offers, sponsored benefits) | Plausible future; not approved | No: a separate budget, no claim on the fan pool | Not modelled as revenue; additive to member value if it exists |

Not assumed anywhere: more than one ad in twelve, a change to 40:20:40,
rewarding members for viewing ads, unapproved funding, or a fixed point value.

### 11.6 Conclusion, restated

* **Floating valuation settles funding, not incentives.** It guarantees the
  fan pool is never overallocated; it says nothing about whether rewards are
  large enough to change behaviour.
* **What the pilot should test:** recognition incentives with simulated
  points (predictable feedback, Boost and Boost Plus status, the creator
  relationship) and their effect on return visits, consistency and
  publishing. These are incentives to test, not a substitute for the
  long-term financial value proposition.
* **The long-term objective remains** sustainable creator earnings and
  meaningful fan rewards. Under baseline assumptions they are not reached;
  they become plausible only when several conditions hold together:
  * **Per participant, not per member:** for the median participant to
    receive $1 a month, eligible net revenue must reach about $6.29 per
    active member a month (161 times the baseline $0.039; about $12.90 gross);
    for the top quartile mean to receive $5, about $12.58 (about $25.80
    gross).
  * **CPM and consumption together** (S13, 50% effective fill): the median
    participant's $1 needs an effective CPM of about $645 at simulated
    consumption, $215 at 3x and $129 at 5x; the top quartile's $5 needs
    $1,291, $430 and $258. Programmatic eCPMs ($1 to $8) cannot meet this;
    direct-sold CPMs and sponsorships are necessary, with consumption well
    above the simulated 320 qualified views a month.
  * **Scale for direct demand:** about 50,000 members for one 500,000
    impression direct campaign a month (section 7); platform margin turns
    positive at 100,000 members only in the direct-led scenarios (D, E).
  * **Partner-funded rewards** as a separate budget are the most likely way
    to make rewards feel meaningful sooner, without touching 40:20:40.
  * **Creators:** $100 a month needs about 2 million qualified views at
    scenario A prices, about 156,000 at scenario E prices.

### 11.7 Metrics the pilot must capture to calibrate the chain

In addition to section 9 (recognition and behaviour):

| Link | Pilot metric | Replaces |
|---|---|---|
| Consumption | Sessions per active member a week; qualified views per session and per active member a month | 320 simulated views |
| Publishing | Authentic posts per active creator a week; change in qualified views when a creator posts more (elasticity) | elasticity 0.58 |
| Inventory | Organic feed impressions per qualified view; the ad slots one in twelve would create (counted, no ads shown) | 1.5 impressions per view |
| Eligibility | Share of those impressions that are content-associated (would be eligible) | 65% |
| Participation | Share of members active a month; share with an open Clique relationship; points distribution percentiles (median, top quartile, top 10%) | 50%; 0.82x, 2.04x, 2.80x |
| Creator audience | Distribution of qualified views per creator a month | simulated audiences |
| Costs | Infrastructure, AI classification and moderation cost per active member and per post | section 2 cost model |

Fill, eCPM, direct CPMs and sponsorship demand cannot be measured while
advertising is off. They need real advertiser data, which only a separate
founder decision on advertising can provide; until then they stay labelled
assumptions.

## Appendix: simulation output (`node scripts/loyalty-sim/ext-sustainability.mjs`)

All money figures hypothetical, Canadian dollars a month.

#### S1. Calibration from the agent simulation (R0, no creator response; per active authentic member a month)

| Alternative | Qualified views | Points (all confirmed) | Points per view | Abusive share | Genuine median | Low-frequency follower median | High activity median | Top 10% share | Bottom half share | Authentic posts per active creator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 320 | 2,293 | 7.2 | 1.9% | 1,626 | 403 | 8,653 | 31.9% | 18.5% | 51 |
| EB1 | 320 | 1,518 | 4.7 | 2.6% | 1,174 | 396 | 5,363 | 30.0% | 21.7% | 51 |
| EB2 | 320 | 1,456 | 4.6 | 2.6% | 1,170 | 447 | 4,755 | 28.1% | 22.7% | 51 |
| EC | 320 | 1,656 | 5.2 | 2.4% | 1,259 | 400 | 5,869 | 30.1% | 21.3% | 51 |
| ED | 320 | 573 | 1.8 | 1.5% | 480 | 390 | 1,063 | 18.7% | 28.2% | 51 |

#### S2. Funding sustainability: fan pool against points, moderate monetization (hypothetical a month)

| Alternative | Members | Points a month | Fan pool (20%) | Allocated under floating value | Shortfall under floating value | Cost if a point were fixed at $0.001 | Pool coverage of that fixed cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 1,000 | 1,146,276 | $4 | $4 | $0 | $1,146 | 0.3% |
| EA | 10,000 | 11,462,755 | $39 | $39 | $0 | $11,463 | 0.3% |
| EA | 100,000 | 114,627,551 | $390 | $390 | $0 | $114,628 | 0.3% |
| EB1 | 1,000 | 758,918 | $4 | $4 | $0 | $759 | 0.5% |
| EB1 | 10,000 | 7,589,179 | $39 | $39 | $0 | $7,589 | 0.5% |
| EB1 | 100,000 | 75,891,789 | $390 | $390 | $0 | $75,892 | 0.5% |
| EB2 | 1,000 | 728,194 | $4 | $4 | $0 | $728 | 0.5% |
| EB2 | 10,000 | 7,281,941 | $39 | $39 | $0 | $7,282 | 0.5% |
| EB2 | 100,000 | 72,819,411 | $390 | $390 | $0 | $72,819 | 0.5% |
| EC | 1,000 | 827,797 | $4 | $4 | $0 | $828 | 0.5% |
| EC | 10,000 | 8,277,966 | $39 | $39 | $0 | $8,278 | 0.5% |
| EC | 100,000 | 82,779,663 | $390 | $390 | $0 | $82,780 | 0.5% |
| ED | 1,000 | 286,364 | $4 | $4 | $0 | $286 | 1.4% |
| ED | 10,000 | 2,863,645 | $39 | $39 | $0 | $2,864 | 1.4% |
| ED | 100,000 | 28,636,450 | $390 | $390 | $0 | $28,636 | 1.4% |

#### S3. Incentive sustainability: what a member would receive a month under floating valuation (hypothetical; fill 50%, ads one in twelve)

The per member value is the same at 1,000, 10,000 and 100,000 members: it depends on views per member and eCPM, not on platform size.

| Alternative | eCPM | Value of 1,000 points | Mean authentic member | Genuine median | Low-frequency follower | High activity member | Genuine median: time to a $5 minimum |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EA | $1.00 | $0.0008 | $0.0019 | $0.0014 | $0.0003 | $0.0074 | over 100 years |
| EA | $2.00 | $0.0017 | $0.0038 | $0.0028 | $0.0007 | $0.0147 | over 100 years |
| EA | $4.00 | $0.0034 | $0.0076 | $0.0055 | $0.0014 | $0.0294 | 75.4 years |
| EA | $8.00 | $0.0068 | $0.0153 | $0.0111 | $0.0027 | $0.0588 | 37.7 years |
| EA | $15.00 | $0.0127 | $0.0287 | $0.0207 | $0.0051 | $0.1103 | 20.1 years |
| EB1 | $1.00 | $0.0013 | $0.0019 | $0.0015 | $0.0005 | $0.0069 | over 100 years |
| EB1 | $2.00 | $0.0026 | $0.0038 | $0.0030 | $0.0010 | $0.0138 | over 100 years |
| EB1 | $4.00 | $0.0051 | $0.0076 | $0.0060 | $0.0020 | $0.0275 | 69.1 years |
| EB1 | $8.00 | $0.0103 | $0.0152 | $0.0121 | $0.0041 | $0.0551 | 34.5 years |
| EB1 | $15.00 | $0.0193 | $0.0285 | $0.0226 | $0.0076 | $0.1033 | 18.4 years |
| EB2 | $1.00 | $0.0013 | $0.0019 | $0.0016 | $0.0006 | $0.0064 | over 100 years |
| EB2 | $2.00 | $0.0027 | $0.0038 | $0.0031 | $0.0012 | $0.0127 | over 100 years |
| EB2 | $4.00 | $0.0054 | $0.0076 | $0.0063 | $0.0024 | $0.0254 | 66.5 years |
| EB2 | $8.00 | $0.0107 | $0.0152 | $0.0125 | $0.0048 | $0.0509 | 33.3 years |
| EB2 | $15.00 | $0.0201 | $0.0285 | $0.0235 | $0.0090 | $0.0954 | 17.7 years |
| EC | $1.00 | $0.0012 | $0.0019 | $0.0015 | $0.0005 | $0.0069 | over 100 years |
| EC | $2.00 | $0.0024 | $0.0038 | $0.0030 | $0.0009 | $0.0138 | over 100 years |
| EC | $4.00 | $0.0047 | $0.0076 | $0.0059 | $0.0019 | $0.0276 | 70.3 years |
| EC | $8.00 | $0.0094 | $0.0152 | $0.0119 | $0.0038 | $0.0553 | 35.2 years |
| EC | $15.00 | $0.0177 | $0.0285 | $0.0222 | $0.0071 | $0.1036 | 18.7 years |
| ED | $1.00 | $0.0034 | $0.0019 | $0.0016 | $0.0013 | $0.0036 | over 100 years |
| ED | $2.00 | $0.0068 | $0.0038 | $0.0033 | $0.0027 | $0.0072 | over 100 years |
| ED | $4.00 | $0.0136 | $0.0077 | $0.0065 | $0.0053 | $0.0145 | 63.8 years |
| ED | $8.00 | $0.0272 | $0.0154 | $0.0131 | $0.0106 | $0.0289 | 31.9 years |
| ED | $15.00 | $0.0510 | $0.0288 | $0.0245 | $0.0199 | $0.0542 | 17.0 years |

Platform totals at the moderate eCPM ($4), EB2 (the per member values above do not change with size):

| Members | Active | Fan pool a month | Creators 40% a month | Splitpost 40% plus general feed |
| --- | --- | --- | --- | --- |
| 1,000 | 500 | $4 | $8 | $18 |
| 10,000 | 5,000 | $39 | $78 | $183 |
| 100,000 | 50,000 | $390 | $779 | $1,829 |

eCPM needed for a member to receive a threshold amount a month (moderate fill 50%):

| Alternative | Genuine median, $1 | Genuine median, $5 | Low-frequency follower, $1 | High activity member, $1 | Mean authentic member, $1 |
| --- | --- | --- | --- | --- | --- |
| EA | $723 | $3,617 | $2,920 | $136 | $523 |
| EB1 | $663 | $3,317 | $1,965 | $145 | $527 |
| EB2 | $639 | $3,194 | $1,673 | $157 | $527 |
| EC | $675 | $3,374 | $2,126 | $145 | $526 |
| ED | $612 | $3,062 | $754 | $277 | $521 |

Upside only (not the baseline): EB2 genuine median a month at a $4 eCPM under assumed uplifts:

| Sensitivity | Value of 1,000 points | Genuine median a month | Mean authentic member a month | Fan pool at 10,000 members |
| --- | --- | --- | --- | --- |
| Baseline: no uplift (pilot assumption) | $0.0054 | $0.0063 | $0.0076 | $39 |
| Creator response R1 (06 R5: views +9%, points +8%) | $0.0054 | $0.0068 | $0.0083 | $42 |
| Creator response R2 (06 R5: views +16%, points +14%) | $0.0054 | $0.0073 | $0.0088 | $45 |
| Growth range "high" (06 R5.1: active +14.6%, views per active +8.8%) | $0.0054 | $0.0068 | $0.0083 | $49 |

Live EB2 response runs (same seed) for cross-checking the R1 and R2 multipliers:

| Run | Qualified views per active | Points per active | Value of 1,000 points at $4 |
| --- | --- | --- | --- |
| R1 | 349 | 1,573 | $0.0054 |
| R2 | 370 | 1,661 | $0.0054 |

#### S4. Point dilution

Value of 1,000 points each simulated week (moderate monetization). Weeks 1 to 4 are a ramp: relationships reach Boost and Boost Plus and bonuses start.

| Alternative | Week 1 | Week 2 | Week 3 | Week 4 | Week 5 | Week 6 | Week 7 | Week 8 | Week 9 | Week 10 | Week 11 | Week 12 | Weeks 5 to 12 against week 1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | $0.0061 | $0.0061 | $0.0043 | $0.0042 | $0.0042 | $0.0034 | $0.0033 | $0.0033 | $0.0032 | $0.0033 | $0.0032 | $0.0032 | -44.5% |
| EB1 | $0.0061 | $0.0061 | $0.0055 | $0.0054 | $0.0054 | $0.0051 | $0.0050 | $0.0049 | $0.0049 | $0.0049 | $0.0049 | $0.0049 | -18.0% |
| EB2 | $0.0061 | $0.0055 | $0.0055 | $0.0055 | $0.0052 | $0.0052 | $0.0051 | $0.0051 | $0.0051 | $0.0051 | $0.0051 | $0.0051 | -15.7% |
| EC | $0.0061 | $0.0061 | $0.0051 | $0.0051 | $0.0050 | $0.0047 | $0.0045 | $0.0045 | $0.0045 | $0.0045 | $0.0045 | $0.0045 | -24.6% |
| ED | $0.0197 | $0.0212 | $0.0211 | $0.0213 | $0.0211 | $0.0159 | $0.0139 | $0.0135 | $0.0136 | $0.0137 | $0.0137 | $0.0135 | -24.8% |

Abuse and issuance stress, EB2 steady state (value lost by authentic members, share of the pool):

| Case | Abusive share of points | Pool lost by authentic members | Value of 1,000 points | Pool per authentic active member a month |
| --- | --- | --- | --- | --- |
| Simulated, safeguards on | 2.6% | 2.6% | $0.0054 | $0.0076 |
| Resampled central, 4% uncaught abusive accounts (X7) | 7.0% | 7.0% | $0.0051 | $0.0072 |
| Stress, 10% abusive accounts (X7) | 16.6% | 16.6% | $0.0046 | $0.0065 |
| Safeguards off, core rules only (X1) | 21.4% | 21.4% | $0.0043 | $0.0061 |
| Abuse-free reference | 0.0% | 0.0% | $0.0055 | $0.0078 |

Settlement fairness when issuance per active member grows 2% a month and revenue does not (EB2):

| Month | Period valuation: value of 1,000 points earned that month | Stock valuation: value of 1,000 outstanding points |
| --- | --- | --- |
| 1 | $0.0054 | $0.0054 |
| 3 | $0.0051 | $0.0052 |
| 6 | $0.0048 | $0.0051 |
| 12 | $0.0043 | $0.0048 |

Under stock valuation a member's month 1 points lose 10.5% of their value by month 12; under period valuation they keep it.

#### S5. Creator earning potential under the 40% creator share (hypothetical a month)

| eCPM | Per 1,000 qualified views of the creator's posts | Views a month for $10 | Views a month for $100 | Views a month for $1,000 | Creator with 100 fans viewing 40 posts a month | Creator with 2,000 fans viewing 40 posts a month |
| --- | --- | --- | --- | --- | --- | --- |
| $1.00 | $0.0122 | 820,513 | 8,205,128 | 82,051,282 | $0.05 | $0.98 |
| $2.00 | $0.0244 | 410,256 | 4,102,564 | 41,025,641 | $0.10 | $1.95 |
| $4.00 | $0.0488 | 205,128 | 2,051,282 | 20,512,821 | $0.20 | $3.90 |
| $8.00 | $0.0975 | 102,564 | 1,025,641 | 10,256,410 | $0.39 | $7.80 |
| $15.00 | $0.1828 | 54,701 | 547,009 | 5,470,085 | $0.73 | $14.63 |

The mean active creator in the simulated community (EB2, $4 eCPM): $0.11 a month.

#### S6. Advertiser demand (ads fixed at one in twelve organic items)

| Members | Ad slots a month | Filled at 50% | Direct campaigns of 500,000 impressions |
| --- | --- | --- | --- |
| 1,000 | 19,986 | 9,993 | 0.0 |
| 10,000 | 199,856 | 99,928 | 0.2 |
| 100,000 | 1,998,561 | 999,281 | 2.0 |

Members needed (at 50% active and 50% fill) to fill one direct campaign a month: 50,036.

Fan pool per active member a month by fill and eCPM (EB2 views; hypothetical):

| Fill | eCPM $1.00 | eCPM $2.00 | eCPM $4.00 | eCPM $8.00 | eCPM $15.00 |
| --- | --- | --- | --- | --- | --- |
| 10.0% | $0.0004 | $0.0008 | $0.0016 | $0.0031 | $0.0058 |
| 30.0% | $0.0012 | $0.0023 | $0.0047 | $0.0094 | $0.0175 |
| 50.0% | $0.0019 | $0.0039 | $0.0078 | $0.0156 | $0.0292 |
| 70.0% | $0.0027 | $0.0055 | $0.0109 | $0.0218 | $0.0409 |
| 90.0% | $0.0035 | $0.0070 | $0.0140 | $0.0281 | $0.0526 |

#### S7. Platform contribution margin (Splitpost 40% plus general feed revenue, minus infrastructure, AI and moderation; hypothetical a month)

| Members | Monetization | Splitpost revenue | Infrastructure | AI classification | Moderation | Contribution margin | Per active member |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | Advertising off (the MVP today) | $0 | $1,515 | $104 | $1,410 | $-3,029 | $-6.06 |
| 1,000 | Conservative | $4 | $1,515 | $104 | $1,410 | $-3,025 | $-6.05 |
| 1,000 | Moderate | $18 | $1,515 | $104 | $1,410 | $-3,010 | $-6.02 |
| 1,000 | Optimistic | $55 | $1,515 | $104 | $1,410 | $-2,973 | $-5.95 |
| 10,000 | Advertising off (the MVP today) | $0 | $1,650 | $135 | $1,500 | $-3,285 | $-0.66 |
| 10,000 | Conservative | $38 | $1,650 | $135 | $1,500 | $-3,248 | $-0.65 |
| 10,000 | Moderate | $183 | $1,650 | $135 | $1,500 | $-3,103 | $-0.62 |
| 10,000 | Optimistic | $554 | $1,650 | $135 | $1,500 | $-2,732 | $-0.55 |
| 100,000 | Advertising off (the MVP today) | $0 | $3,000 | $454 | $2,400 | $-5,854 | $-0.12 |
| 100,000 | Conservative | $376 | $3,000 | $454 | $2,400 | $-5,478 | $-0.11 |
| 100,000 | Moderate | $1,829 | $3,000 | $454 | $2,400 | $-4,026 | $-0.08 |
| 100,000 | Optimistic | $5,539 | $3,000 | $454 | $2,400 | $-315 | $-0.01 |

Break-even eCPM for Splitpost's share to cover its costs (fill 50%):

| Members | EA | EB1 | EB2 | EC | ED |
| --- | --- | --- | --- | --- | --- |
| 1,000 | $662 | $662 | $662 | $662 | $662 |
| 10,000 | $72 | $72 | $72 | $72 | $72 |
| 100,000 | $13 | $13 | $13 | $13 | $13 |

Upside only: EB2 margin at 100,000 members under assumed uplifts (moderate monetization):

| Sensitivity | Contribution margin |
| --- | --- |
| Baseline: no uplift (pilot assumption) | $-4,026 |
| Creator response R1 (06 R5: views +9%, points +8%) | $-3,861 |
| Creator response R2 (06 R5: views +16%, points +14%) | $-3,733 |
| Growth range "high" (06 R5.1: active +14.6%, views per active +8.8%) | $-3,991 |

#### S8. Future marketplace redemption economics (one representative member, 24 months, floating value; hypothetical)

Minimum redemption $5, allocations expire after 12 months, members redeem half their balance when they can, fees $0.30 plus 5% a redemption. Breakage returns to the fan pool.

| Case | Allocated a month | Allocated over 24 months | Redemptions | Redeemed | Fees | Breakage (returned to pool) | Outstanding at month 24 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EB2 genuine median, eCPM $4.00 | $0.0063 | $0.15 | 0 | $0.00 | $0.00 | $0.08 | $0.08 |
| EB2 high activity, eCPM $4.00 | $0.0254 | $0.61 | 0 | $0.00 | $0.00 | $0.31 | $0.31 |
| EB2 genuine median, eCPM $15.00 | $0.0235 | $0.56 | 0 | $0.00 | $0.00 | $0.28 | $0.28 |
| EB2 high activity, eCPM $15.00 | $0.0954 | $2.29 | 0 | $0.00 | $0.00 | $1.15 | $1.15 |
| Reference: a member receiving $1 a month | $1.0000 | $24.00 | 3 | $15.00 | $1.65 | $0.00 | $9.00 |
| Reference: a member receiving $5 a month | $5.0000 | $120.00 | 23 | $115.00 | $12.65 | $0.00 | $5.00 |

Outstanding liability at 10,000 members if a year of allocations were outstanding (moderate monetization):

| Alternative | Points outstanding | Floating value: liability (bounded by pools) | If a point were fixed at $0.001 |
| --- | --- | --- | --- |
| EA | 137,553,061 | $468 | $137,553 |
| EB1 | 91,070,147 | $468 | $91,070 |
| EB2 | 87,383,294 | $468 | $87,383 |
| EC | 99,335,596 | $468 | $99,336 |
| ED | 34,363,740 | $468 | $34,364 |

ED genuine median at $4 for comparison: $0.0065 a month.

#### S9. The chain link by link, EB2 baseline (per active member a month; hypothetical)

| Link | Value | Assumption | Source | Range tested |
| --- | --- | --- | --- | --- |
| Qualified views | 320 | Sessions and views per member | Agent simulation (not measured) | 0.5x to 3x |
| Organic impressions | 480 | 1.5 per qualified view | 06 R7 assumption | 1.2 to 2.5 |
| Advertising inventory (slots) | 40.0 | One ad in twelve organic items | Founder policy (fixed) | not varied |
| Actual impressions | 20.0 | Fill 50.0%, render 100.0%, direct share 0.0% | 06 R7 assumption | fill 20% to 90%; render 70% to 100% |
| Advertising pricing | $4.00 | Programmatic eCPM $4.00; direct CPM $25.00 when sold | Planning assumptions, not market research | programmatic $1 to $8; direct 0% to 50% of slots |
| Gross revenue | $0.0799 | Impressions x price | Derived |  |
| Eligible net revenue | $0.0390 | Net of 25.0% serving; 65.0% content-associated | 06 R7 assumption | serving 15% to 40%; eligible 50% to 85% |
| Creator earnings (40%) | $0.0156 | 40:20:40 | Approved | not varied |
| Fan reward funding (20%) | $0.0078 | 40:20:40 | Approved | not varied |
| Splitpost (40%) plus general feed | $0.0366 | 40:20:40; general feed to Splitpost | Approved rules | not varied |

#### S10. Tornado: fan reward funding per active member a month (EB2; hypothetical), ranked by effect

Base: $0.0078.

| Rank | Link | Low end | High end | Low (x base) | High (x base) |
| --- | --- | --- | --- | --- | --- |
| 1 | Direct partnerships: share of slots sold direct or sponsored at $25 CPM | $0.0078 | $0.0526 | 1.00x | 6.75x |
| 2 | Audience consumption (sessions, views per member) | $0.0039 | $0.0234 | 0.50x | 3.00x |
| 3 | Programmatic eCPM | $0.0019 | $0.0156 | 0.25x | 2.00x |
| 4 | Fill rate (programmatic advertiser demand) | $0.0031 | $0.0140 | 0.40x | 1.80x |
| 5 | Organic impressions per qualified view | $0.0062 | $0.0130 | 0.80x | 1.67x |
| 6 | Genuine publishing (authentic posts) | $0.0052 | $0.0117 | 0.67x | 1.49x |
| 7 | Eligible content-associated share of net | $0.0060 | $0.0102 | 0.77x | 1.31x |
| 8 | Serving and partner costs | $0.0062 | $0.0088 | 0.80x | 1.13x |
| 9 | Actual impressions (render and count) | $0.0055 | $0.0078 | 0.70x | 1.00x |
| 10 | Points issuance (any earning structure) | $0.0078 | $0.0078 | 1.00x | 1.00x |

Same links, platform contribution margin at 100,000 members (a month; hypothetical):

| Rank | Link | Low end | High end |
| --- | --- | --- | --- |
| 1 | Direct partnerships: share of slots sold direct or sponsored at $25 CPM | $-4,026 | $6,489 |
| 2 | Audience consumption (sessions, views per member) | $-4,940 | $-368 |
| 3 | Programmatic eCPM | $-5,397 | $-2,197 |
| 4 | Fill rate (programmatic advertiser demand) | $-5,123 | $-2,563 |
| 5 | Organic impressions per qualified view | $-4,391 | $-2,806 |
| 6 | Genuine publishing (authentic posts) | $-4,454 | $-3,475 |
| 7 | Eligible content-associated share of net | $-3,756 | $-4,385 |
| 8 | Serving and partner costs | $-4,391 | $-3,782 |
| 9 | Actual impressions (render and count) | $-4,574 | $-4,026 |
| 10 | Points issuance (any earning structure) | $-4,026 | $-4,026 |

#### S11. Average member against active Clique participants (EB2 points distribution; hypothetical a month)

Active authentic participants in the run: 903. Relative to the participant mean: median 0.82x, 75th percentile 1.29x, top quartile mean 2.04x, top 10% mean 2.80x.

| Scenario | Mechanism | Per registered member (50% active) | Mean participant | Median participant | 75th percentile | Top quartile mean | Top 10% mean | Median: time to $5 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A. Pilot baseline, programmatic only | Approved ad product (off today) | $0.0038 | $0.0076 | $0.0062 | $0.0098 | $0.0155 | $0.0212 | 67.2 years |
| B. Weak demand | Approved ad product (off today) | $0.0007 | $0.0015 | $0.0012 | $0.0019 | $0.0030 | $0.0041 | over 100 years |
| C. Engaged community, programmatic | Approved ad product (off today) | $0.0115 | $0.0230 | $0.0188 | $0.0297 | $0.0470 | $0.0644 | 22.1 years |
| D. Direct campaigns and sponsored placements | Future use of the approved ad product (not approved) | $0.0253 | $0.0506 | $0.0414 | $0.0653 | $0.1034 | $0.1416 | 10.1 years |
| E. Mature: engaged, direct-led | Future use of the approved ad product (not approved) | $0.1894 | $0.3788 | $0.3094 | $0.4881 | $0.7732 | $1.0591 | 16.2 months |

#### S12. Named scenarios: the whole chain (hypothetical a month)

| Scenario | Views per active member | Counted impressions | Effective CPM | Eligible net per active member | Creator per 1,000 views | Creator with 2,000 fans (40 views each) | Margin at 10,000 members | Margin at 100,000 | Margin at 1,000,000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A. Pilot baseline, programmatic only | 320 | 20.0 | $4.00 | $0.0390 | $0.0488 | $3.90 | $-3,103 | $-4,026 | $-13,256 |
| B. Weak demand | 320 | 10.2 | $1.50 | $0.0075 | $0.0093 | $0.75 | $-3,250 | $-5,505 | $-28,046 |
| C. Engaged community, programmatic | 809 | 60.7 | $4.00 | $0.1183 | $0.0585 | $4.68 | $-2,748 | $-479 | $22,210 |
| D. Direct campaigns and sponsored placements | 480 | 39.0 | $13.69 | $0.2601 | $0.2169 | $17.36 | $-2,065 | $6,352 | $90,522 |
| E. Mature: engaged, direct-led | 1,214 | 171.9 | $20.12 | $1.9456 | $0.6412 | $51.30 | $3,831 | $65,308 | $680,081 |

#### S13. What must be true: effective CPM needed for a participant to receive a monthly amount (50% effective fill; hypothetical)

| Consumption | Median participant $1 | Top quartile mean $1 | Top quartile mean $5 | Top 10% mean $5 |
| --- | --- | --- | --- | --- |
| 1x simulated views (320) | $645 | $258 | $1,291 | $943 |
| 2x simulated views (640) | $323 | $129 | $646 | $471 |
| 3x simulated views (959) | $215 | $86 | $430 | $314 |
| 5x simulated views (1,599) | $129 | $52 | $258 | $189 |

Eligible net revenue per active member a month needed: median participant $1, $6.29; top quartile mean $5, $12.58 (baseline $0.0390).
