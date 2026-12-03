# 06 Clique loyalty and rewards: revised strategy, alternatives, economics and recommendation

SP-MVP-EXT-001, work package WP5 (requirements LR-01 to LR-08, RI-01 to RI-04,
EC-01 to EC-03; founder decisions D04, D05, D06). Revised December 3, 2026
(second round) on branch `claude/ext-doc-loyalty`, in response to founder
direction of December 3 (second message) sections 7, 8 and 12 (deliverables
5 to 7), and the two supplementary clarifications on creator publishing
frequency and the economic flywheel.

**Status: proposal for founder review. Nothing here is approved.** Every point
value, bonus, status threshold, window, limit, ceiling and cooldown below is
illustrative and lives in versioned configuration marked
`unapproved-illustrative`. Connection Points (CP, "points") stay simulated,
have no money value and cannot be redeemed. Every money figure is a
hypothetical "if" calculation: advertising is off, no partner funding is
assumed, and consuming a post is never assumed to earn revenue. No migration,
setting, switch, policy or hosted database was changed for this document. The
simulation is a model of behaviour, not a forecast.

**This revision supersedes the first-round recommendation to start with
Configuration C.** Configuration C is kept as alternative ED, a comparison
baseline. The first-round assessment, worked examples W1 to W8 and the
gam2-v1 inventory are kept unchanged as history in Part 2.

Simulation code: `scripts/loyalty-sim/` (plain Node, no dependencies).
Revised model: `ext-configs.mjs`, `ext-engine.mjs`, `ext-world.mjs`,
`ext-metrics.mjs`, `ext-economics.mjs`, `ext-scenarios.mjs`, `ext-run.mjs`,
`ext-growth.mjs` (growth sensitivity, R5.1), `ext-sustainability.mjs`
(funding and incentive sustainability, 23).
Run `node scripts/loyalty-sim/ext-run.mjs` (about 15 minutes for 1,003 accounts
over 84 days) and `node scripts/loyalty-sim/ext-growth.mjs` (about one
minute) and `node scripts/loyalty-sim/ext-sustainability.mjs` (about two
minutes); test with `node --test scripts/loyalty-sim/*.test.mjs` (15 first-round tests in `loyalty-sim.test.mjs`, 20 for the revised model in `ext-sim.test.mjs` and 11 for the sustainability module in `ext-sustainability.test.mjs`, all with fixed seeds).

# Part 1. Revised assessment (December 3, second round)

## R1. Summary for the founder

1. **Uncapped base earning works for genuine members and can be protected
   against abuse without routine caps.** Under every uncapped alternative no
   genuine member was ever stopped by an ordinary limit (0 of 960), against
   954 of 960 under ED (Configuration C). Abuse-targeted safeguards (near
   duplicate and fragment detection, a technical rate limit, account checks,
   collusion review, holds and auditable reversals) cut abusive accounts'
   share of confirmed points from about 21 to 24% (core rules only) to 1.9 to
   2.6%, close to ED's 1.5%, while touching 24 genuine members out of 960 with
   a review hold that was released.
2. **Headline per alternative** (1,003 accounts, 84 days, abuse-targeted
   integrity on; genuine median per active member per 30 days; abusive share
   of confirmed points; five-a-day to once-a-week slot value):

| | EA uncapped base and boost | EB1 uncapped base, boost on 3 posts per creator a week | EB2 uncapped base, weekly consistency bonus (recommended) | EC uncapped base, diminishing boost | ED capped base and bonus (= Configuration C) |
|---|---|---|---|---|---|
| Genuine median per 30 days | 1,626 | 1,174 | 1,170 | 1,259 | 480 |
| High activity median | 8,653 | 5,363 | 4,755 | 5,869 | 1,063 |
| Low-frequency follower median | 403 | 396 | **447** | 400 | 390 |
| Abusive share (core rules only) | 1.9% (23.6%) | 2.6% (21.6%) | 2.6% (21.4%) | 2.4% (21.5%) | 1.5% (6.6%) |
| Top 1% / top 10% share | 5.5% / 32.7% | 5.0% / 31.4% | 4.8% / 30.1% | 5.0% / 31.4% | 2.6% / 22.2% |
| Slot value, five a day to once a week | 35 to 1 | 19 to 1 | 10.7 to 1 | 20.6 to 1 | 3 to 1 |
| Genuine members ever stopped by a limit | 0 | 0 | 0 | 0 | 954 of 960 |
| Genuine members touched by emergency ceilings | 257 | 15 | 7 | 22 | 0 |
| Points per qualified view (moderate creator response) | 7.49 | 4.89 | 4.69 | 5.32 | 1.79 (no response) |
| Low-frequency relationships swapped for points (upper bound) | 8.7% | 7.4% | 7.2% | 7.5% | 0.3% |

3. **Recommendation: EB2.** Base points on every eligible new Clique post,
   uncapped; a weekly consistency bonus per creator ("Points boost") that is
   the same whether the creator posts once a week or five times a day, within
   a weekly bonus budget; an introductory Boost after one credited week and
   Boost Plus after four. It is the simplest uncapped option to explain, the
   most predictable, the one that gives fans of low-frequency creators the
   fairest route to loyalty benefits (their bonus is the largest share of
   their earning), the least concentrated, and the least touched by emergency
   controls. EB1 (the founder's worked example) is a close second and remains
   available by configuration.
4. **Publishing frequency is treated as an intended lever, not a flaw**
   (supplementary clarification). Base earning follows frequency (a five-a-day
   creator's slot is worth 150 points a week, a weekly creator's 14 under
   EB2); loyalty benefits follow relationship consistency, measured against
   each creator's own cadence, and are reached equally (81%, 80% and 79% of
   relationships at Boost or above for low-frequency, daily and five-a-day
   creators). Safeguards target manufactured posts: 77 to 83% of posts made
   only for points were caught as near duplicates in the response scenarios.
   The residual risk is points-only creator choice: if 30% of members chose
   creators for points alone, about 7% of low-frequency relationships would
   be swapped under EB2.
5. **Economics: uncapped base is sustainable as simulated recognition and
   under floating valuation, not at any fixed point value.** EB2 issues about
   2.7 times ED. At 10,000 members and moderate monetization, eligible net
   content-associated ad revenue is about $380 a month and the 20% fan pool
   about $77, while the same members collect about 14 million points: the pool
   could fund a fixed value of $0.001 a point only at an eCPM of about $740
   (ED: about $294). **No structure, capped or not, is fundable at a fixed
   redemption value from the fan pool alone.** With floating valuation (pool
   divided by points), any issuance is fundable by construction; issuance then
   sets the value of a point, not a liability. Points must therefore never be
   given a fixed value, and the emergency controls (bonus pause, base factor,
   ceilings) stay available. **Funding and incentive sustainability are
   assessed separately in [23-ECONOMIC-SUSTAINABILITY.md](23-ECONOMIC-SUSTAINABILITY.md)**
   (founder direction of December 3, consolidated, section 3): floating value
   keeps funding sustainable by construction, but at a moderate $4 eCPM the
   pool is worth under one cent a month per active member (hypothetical), at
   any platform size and under any earning structure. Floating value does
   not prove incentive sustainability: the simulated pilot tests recognition
   (Boost status, feedback, the relationship), while sustainable creator
   earnings and meaningful fan rewards remain the long-term objective; 23
   section 11 ranks the assumptions behind the low values and sets the scale,
   demand and CPM conditions for meaningful rewards per active participant.
6. **Rewards and revenue together.** In the moderate response scenario,
   creators post 16% more authentic posts, authentic qualified views rise 9%
   and eligible revenue rises 9%. Revenue grows with authentic consumption,
   never with points; each extra point is worth far less than an extra view
   earns. Increased legitimate activity therefore strengthens the absolute
   economics (more for creators, the fan pool and Splitpost) and only weakens
   them if points carry a fixed value. Advertising frequency is held at one ad
   in twelve organic items in every scenario and is never raised to fund
   points; members are never rewarded for viewing ads.
7. **One progression experience.** Per-creator Boost status with three states
   (Connected, Boost, Boost Plus) replaces both the first round's two tiers
   and the six global levels; lifetime points stay visible in Points activity.
   This resolves the three-tier previews against the two-tier recommendation:
   three states, two of which carry a benefit. The 2,500 qualification
   threshold is reached in 2.1 months by the genuine median under EB2 but in
   1.3 months by a high-frequency follower and 5.6 by a low-frequency follower:
   a lifetime-points threshold becomes a frequency measure and should be
   replaced (decision L8).
8. **Grace and cooldown.** Creator silence is neutral; member absence is
   paused for up to 2 weeks in 12; with this, 98.7% of returning members'
   relationships are at Boost Plus at the end, against 81.7% with a strict
   reset. The 14 day replacement cooldown is worth keeping under uncapped
   base: without it the slot cycler earns 15,064 points a month (abusive share
   10.1%), with 7 days 6,000 (4.7%), with 14 days 2,679 (2.6%); genuine members
   are unaffected at every value.
9. **Growth effects are assumptions, tested as a sensitivity (R5.1).** If
   predictable earning lifted retention, activation, repeat visits and creator
   supply by the assumed ranges, EB2 would have 3%, 7% or 15% more active
   members than ED after six months, with Weekly Active Creator-Consumer
   Connections and eligible revenue rising in step. EB2 stays the
   recommendation in every range (it matches EA's growth with about 36% fewer
   points), and no range makes a fixed point value fundable. These uplifts
   must be validated with testers and the pilot.
10. **Implementation is not blocked.** The engine keys in R9 let base, bonus,
   progression, ordinary limits and emergency controls be configured
   independently, so the foundations continue while values are decided.

## R2. What changed since the first round

| First round (Configuration C) | Revised direction |
|---|---|
| 3 rewarded posts per creator a week, 250 CP a member a week | No ordinary limit on base earning; every eligible new Clique post earns |
| Multiplier on the whole award (x2 after 4 weeks) | Base and bonus as two components of one award, one currency |
| Frequency differences treated as unfairness to be capped | Frequency drives base opportunities (intended); consistency drives loyalty benefits |
| Caps as the main anti-farming tool | Abuse-targeted safeguards; ceilings only as emergency controls |
| First benefit after 4 credited weeks | Introductory Boost after 1 credited week, Boost Plus after 4 |
| Grace for misses only | Creator silence neutral, member absence paused, misses graced, then decay |
| Points issuance judged as cost | Rewards and revenue evaluated together through the economic chain |

## R3. Earning unit and what never earns

The earning unit is **one qualified member to canonical post interaction**:
a server-confirmed view of an eligible new post from a creator in the
member's Clique (format thresholds in Part 2, section 4.1). A canonical post
is the original; detected near duplicates and fragments of the same piece
resolve to it, so it earns once.

| Activity | Treatment (simulated rule) |
|---|---|
| View an eligible new Clique post | Base points |
| The tenth or twentieth eligible post | Base points, every time |
| Like, comment, save or repost | Nothing extra (never required) |
| Open the same post again, replayed or resent events | Nothing (`already_counted`, `replayed_event`) |
| Own post | Nothing (`own_content`) |
| Near duplicate or fragment of a post already earned | Nothing (`not_new_content`) |
| More qualified views in an hour than a person can make (120) | Nothing (`rate_limited`); the post can still qualify later |
| Account under review | Recorded as pending, not confirmed |
| Confirmed fake or colluding account | Every award reversed as new ledger rows; no further earning |
| Consistent engagement with a Clique creator | Progress toward Boost status and the weekly Points boost |

No AI classification decides eligibility. Separately funded advocacy or
verified referral rewards are not added (the existing qualified referral is
unchanged); any new repeatable earning action needs founder approval.

## R4. The four alternatives compared against section 7.3

Configurations are in `scripts/loyalty-sim/ext-configs.mjs`; all share the
same base (4), eligibility, consistency, grace, Clique and integrity rules,
so only the bonus structure and ordinary limits differ.

| Criterion | EA uncapped base and boost | EB1 boost on 3 posts per creator a week | EB2 weekly consistency bonus | EC diminishing boost | ED capped (Configuration C) |
|---|---|---|---|---|---|
| Member comprehension | Simple: "x2 on everything" | Moderate: a count of boosted posts per creator to follow | Simple: "points on every post, plus a weekly boost for each creator you keep up with" | Hard: the boost rate changes within the week | Moderate, but "why did I stop earning?" |
| Predictability of earning | High | High for base; bonus runs out per creator | High: base per post, bonus once a week | Base high, bonus hard to predict | Low: 954 of 960 genuine members hit a limit |
| Perceived fairness | Busy creators' fans get most of the bonus too | Fair across creators up to 3 posts | Same bonus for every consistent relationship | Fairer than EA, hard to see | Stops genuine members, feels arbitrary |
| Repeat visits and retention | Rewards every return | Rewards every return | Rewards every return; the bonus asks for keeping up across a week, never a daily streak | Rewards every return | No reward after the 3rd post of a creator in a week |
| Consistent creator relationships | 81% at Boost or above | 81% | 81% | 81% | 66 to 72% |
| Fairness across publishing frequency (fair route to benefits) | Low-frequency fans' bonus 4 a week against 140 for five-a-day | 4 against 12 | **10 against 10**; low-frequency followers earn most here | 4 against 25 | Equal, by capping everyone |
| Farming resistance (core rules / with safeguards) | 23.6% / 1.9% | 21.6% / 2.6% | 21.4% / 2.6% | 21.5% / 2.4% | 6.6% / 1.5% |
| Coordinated creator-member abuse (gross per ring account before review, scenario 10) | 1,656 | 1,458 | 1,452 | 1,488 | 108 |
| Issuance concentration (top 1%, Gini) | 5.5%, 0.48 | 5.0%, 0.45 | 4.8%, 0.43 | 5.0%, 0.45 | 2.6%, 0.34 |
| Operational costs | Most points to review and reverse (479k) | 356k | 350k | 373k | 27k, but limits to explain and support |
| Future economic sustainability (issuance against ED, central participation) | 4.2 times; floating value only | 2.8 times | 2.7 times | 3.1 times | Unfundable at a fixed value too |
| Unintended incentives | Strongest pull to busy creators and manufactured posts | Moderate | Lowest among uncapped; bonus budget can cap a 25-creator member's bonus | Moderate | Discourages genuine activity and creator posting beyond 3 a week |

Ratings use the simulation (R13) and the scenarios (R12). The simulation does
not model members changing behaviour in response to comprehension, so the
first three rows are judgements to be validated by the usability test (R11).

## R5. Creator publishing frequency

**Principles adopted from the clarification.** Publishing frequency drives
base earning opportunities; relationship consistency drives loyalty benefits;
fairness does not require equal earning potential; fans of low-frequency
creators must have a fair route to loyalty benefits; high legitimate activity
is never abuse by itself; safeguards target artificial, repetitive,
fragmented, automated and coordinated activity.

**Creators simulated:** once a week, three a week, daily, five a day,
repetitive low effort (12 a day, three originals and nine near duplicates),
fragmenting (one piece a day split into five posts) and coordinating with
members (three creators posting six a day for ten accounts).

**What the simulation distinguishes.**

| Effect | Evidence (EB2 unless stated) | Reading |
|---|---|---|
| Healthy frequency growth | Moderate response: authentic posts +16% (6,399 to 7,445 a month at 1,003 accounts) | Intended: more opportunities for fans |
| Genuine extra consumption | Authentic qualified views +9% (288,752 to 314,826); +16% with a strong response | Intended, with attention falling per post as volume rises |
| More participation and retention | Weekly Active Creator-Consumer Connections +0.5%; active members unchanged | The model holds Cliques and churn fixed, so it cannot show acquisition or retention gains; measure them in the pilot |
| Posts made only for points | 256 a month (moderate), 749 (strong); 83% and 77% caught as near duplicates and earn nothing | Targeted by canonical-post rules, not by frequency |
| Points-only creator choice | Upper bound 7.2% of low-frequency relationships swapped (EA 8.7%, ED 0.3%); swappers gain about 90% more points | The real risk; mitigated by the bonus design, not by capping |
| Unsustainable issuance | Points per qualified view 4.69 (EB2) against 7.49 (EA) and 1.79 (ED) | Kept in check by the bonus structure and emergency controls |

**Consistency mechanisms that avoid penalising frequency.** Consistency is
the share of the creator's own latest posts the member viewed (that week's,
or the last 3 when fewer), so a weekly creator's fan is judged on the
creator's last 3 posts, never on a daily target; a week without new posts is
neutral. Of the four bonus designs, only EB2's weekly bonus is independent of
frequency (10 a week for any consistent relationship), so it adds a
relationship reward of equal size on top of a base that follows frequency.
EA's multiplier amplifies frequency (140 a week of bonus from a five-a-day
creator), EB1 and EC reduce but do not remove that amplification. Boost status
is reached equally across frequencies under every uncapped alternative (79
to 81%).

**Assessment of the uncapped base on creator incentives.** It creates a
direct, legible incentive for creators to publish more, which the founder
intends. Under ED that incentive does not exist beyond 3 posts a week (fans
earn nothing more). The unhealthy forms (near duplicates, fragmenting,
coordinated rings) are answered by canonical-post rules and review; the
remaining risk, members choosing creators only for points, is bounded at
about 7% of low-frequency relationships even under the strong assumption
that 30% of members are purely points-driven, and does not reduce active
connections (+0.6%). It should be watched in the pilot with a specific
measure: low-frequency creators' retained Clique memberships.

### R5.1 Growth sensitivity: creator acquisition and activation, fan activation, repeat visits, retention

**These are assumptions to be validated with testers and the pilot, not
findings.** The agent simulation holds sign-ups, Cliques and churn fixed, so
it cannot measure growth effects. `scripts/loyalty-sim/ext-growth.mjs` asks a
narrower question: *if* predictable earning produced uplifts in labelled
ranges, how would the recommendation and the revenue chain change?

**Model.** A monthly cohort model over 6 months from 10,000 members and 1,250
creators. Reference dynamics (ED, no uplift, assumed): 8% new members a month,
45% of them become active, 10% of active members lapse each month, 5% new
creators a month, 60% of creators publish in a month. Per active member
rates (qualified views, connections, points per view) come from each
alternative's simulation run; consumption grows with repeat visits and with
authentic supply per member, with attention falling as supply grows. The
revenue chain is the moderate scenario of R7 (ad frequency fixed at one in
twelve).

**Assumed uplifts, relative to ED, at full weight:**

| Range | Retention (lower monthly lapse) | Fan activation | Repeat visits | Creator acquisition | Creator activation |
|---|---|---|---|---|---|
| None | 0 | 0 | 0 | 0 | 0 |
| Low | 5% | 2% | 2% | 2% | 2% |
| Central | 10% | 5% | 5% | 5% | 5% |
| High | 20% | 10% | 10% | 10% | 10% |

**Assumed weight** (how much of a range each alternative realises, from its
predictability and comprehension in R4): EA 1, EB1 0.9, EB2 1, EC 0.6,
ED 0 (the reference). Uplift is drawn from earning predictability only; no
alternative is assumed to change behaviour through its bonus size.

**Results at month 6** (EB2 and the reference; every alternative is in R13,
X12):

| Range | EB2 active members (change against ED) | Weekly Active Creator-Consumer Connections | Qualified views a month | Eligible net revenue a month | Fan pool | Points a month | Incremental revenue per $1 of reward funding at $0.001 |
|---|---|---|---|---|---|---|---|
| ED reference | 4,344 | 38,532 | 1,769,058 | $216 | $43 | 3,168,501 | n/a |
| None | 4,344 (0.0%) | 38,532 | 1,769,058 | $216 | $43 | 8,057,156 | 0.000 |
| Low | 4,489 (+3.3%) | 40,214 | 1,855,212 | $226 | $45 | 8,449,544 | 0.003 |
| Central | 4,654 (+7.1%) | 42,316 | 1,979,791 | $241 | $48 | 9,016,938 | 0.007 |
| High | 4,980 (+14.6%) | 46,385 | 2,206,285 | $269 | $54 | 10,048,501 | 0.012 |

**Readings.**

1. **The recommendation holds across every range.** EB2 realises the same
   growth as EA (both weight 1) with about 36% fewer points (central: 9.0
   against 14.2 million a month) and a higher floating value per point
   ($0.0054 against $0.0034 per 1,000 points); it grows more than EB1 and EC.
   Only if testers found EB2 materially harder to understand than EB1 would
   the order of EB1 and EB2 change.
2. **Growth strengthens the absolute economics.** In the high range, active
   members, connections and eligible revenue rise by about 15%, 20% and 25%
   against ED, for creators, the fan pool and Splitpost alike.
3. **Growth does not make a fixed point value fundable.** Even in the high
   range, each extra dollar of hypothetical reward funding at $0.001 a point
   brings about 1.2 cents of extra revenue. Floating valuation (R7) remains
   the only sustainable basis; under it, more points mean a lower value per
   point, not a cost.
4. **With no uplift, uncapped base is pure extra issuance.** Activity and
   revenue match ED while points are 2.5 times higher, which is why the
   pilot must measure these effects before any value is attached to points.

**What testers and the pilot must validate:** monthly lapse among members
with and without Boost status; share of invited members who become active;
visits a week; creators' posting frequency and consistency before and after
fans can earn; new creators joining and publishing; Weekly Active
Creator-Consumer Connections as the headline measure. The usability test
(R11.1) adds one question on whether predictable earning would bring the
tester back, recorded as an indicator, not as evidence of retention.

## R6. Integrity: abuse-targeted safeguards

| Safeguard (7.4) | What it targets | Simulated effect |
|---|---|---|
| Clique of at most 25 | Bounds any member's opportunities | Retained |
| One reward per member and canonical post | Repeats, replays | 0 second awards in every run |
| Server-confirmed qualification, new-content eligibility (published after joining, within 7 days) | Backlog harvesting | Retained |
| Near duplicate and fragment detection (assumed 80% and 90% detection) | Repetitive and fragmented posting | Scenario 9: 386 near duplicates refused; 77 to 83% of manufactured posts caught |
| Technical rate limit (120 qualified views an hour) | Naive automation | Scenario 11: 1,000 views refused; paced bots pass, so account checks matter more |
| Account integrity checks (assumed 35% weekly detection of fake accounts) | Fake accounts | Fake accounts' gross points largely reversed |
| Collusion monitoring (closed audience of 15 or fewer, 60% of points from the cluster) | Coordinated rings | Scenario 10: all ring accounts held, reviewed and reversed |
| Review holds, communicated as pending | Uncertain cases | 24 of 960 genuine members held and released (0.2% a week false positive rate assumed) |
| Auditable reversals | Confirmed abuse | New negative ledger rows; account earns nothing more |
| Replacement cooldown with safety exceptions | Slot cycling | 14 days: cycler 2,679 a month; 0 days: 15,064 |
| Relationship-specific loyalty, no transfer | Status farming by swapping | Retained (a new creator starts at Connected) |
| Economic monitoring and emergency controls | Outliers and platform-wide issuance | R7 |

**Reviewers are assumed accurate** in the simulation; real review will make
errors both ways, so the appeal path stays. Detection rates are assumptions to
be replaced with staging and pilot measurements.

**The 14 day cooldown, reassessed.** Under uncapped base earning the cooldown
becomes more important, not less, because each new busy creator is worth more
to a cycler. 14 days holds abusive share at 2.6% against 4.7% at 7 days and
10.1% at none, at no cost to genuine members. Recommended: keep 14 days,
"Next available Clique slot" shown with its date, no cooldown after a block,
report, harmful creator or departing creator.

**High legitimate activity is not penalised.** No rule judges a member by
volume: the high activity median under EB2 is 4,755 points a month and none
of those members is limited or flagged for volume (account checks hold a
small random share of all accounts, high or not, and release them). The first round's
"completionist" review signal is withdrawn from the recommendation for the
same reason.

## R7. Economic assessment

**Points are not liabilities.** The figures below show what would happen *if*
points were ever given a value; today they have none, cannot be redeemed and
are labelled simulated (section 8 of the direction).

**Issuance (R13, X1 and X7).** Per active member a month at central
participation (50% active, 4% abusive): EA 2,398, EB1 1,618, EB2 1,540, EC
1,755, ED 575. Per creator: EA 9,594, EB2 6,160, ED 2,299. Top 1% hold 7.5%
and top 10% 44% of EB2 points at 10,000 members (half the members inactive);
the shares are stable from 1,000 to 100,000 members because issuance scales
with active members. Total at 100,000 members: EB2 about 78 million points a
month.

**The economic chain.** Authentic qualified views, organic impressions
(1.4 to 1.6 per qualified view: not every impression qualifies and not every
post is seen), ad slots at a fixed one in twelve, fill rate (0%, 30%, 50%,
70%), eCPM ($0, $1.50, $4, $8), net after serving and partner costs, eligible
net content-associated revenue (60 to 70% of net) split 40:20:40, general
feed revenue to Splitpost under the existing rules, operating costs, margin.
Abusive accounts' views are invalid traffic and earn no revenue.

**Findings.**

1. **Zero ad revenue from consumption (the MVP today): the fan pool is $0.**
   Every point would be unfunded at any fixed value: at $0.001 a point EB2
   would need about $14,000 a month at 10,000 members, ED about $5,000.
2. **Even optimistic monetization cannot fund a fixed value.** At 10,000
   members, eligible net revenue is $69 (conservative), $383 (moderate) and
   $1,312 (optimistic) a month; the fan pool $14, $77, $262. The eCPM at which
   the pool alone would fund $0.001 a point is about $740 for EB2 and $294 for
   ED, many times any realistic eCPM. Operating costs exceed revenue at this
   size in every scenario; the margin is negative before any reward.
3. **Floating valuation is the only sustainable form.** Valuing a point as
   the fan pool divided by points makes any issuance fundable by
   construction; issuance sets the value, not the cost. At moderate
   monetization 1,000 EB2 points would be worth about half a cent; ED's about
   1.4 cents. This is the existing design (Part 2, section 4.13) and should
   remain the only basis for any future redemption.
4. **Dilution.** Under floating valuation every abusive point is taken from
   legitimate members: with abuse-targeted safeguards about 2.6% of the pool
   (EB2), 21% without them. Integrity is therefore what protects genuine
   members' value, not caps on genuine members.
5. **Efficiency.** Points per qualified view: EB2 4.69, EA 7.49, ED 1.79.
   Eligible net revenue per 1,000 points and fan pool per 1,000 points fall as
   points per view rise; creator earnings per active audience relationship do
   not depend on points at all. Incremental revenue per dollar of incremental
   reward funding (EB2 with moderate response against ED, at a hypothetical
   $0.001 a point) is about half a cent in the moderate scenario (1.7 cents optimistic) and zero when
   participation rises but revenue stays flat (R13, X6).
6. **Marketplace redemption.** A marketplace funded from the fan pool must
   spend members' settled pool allocations, never issue a second claim on the
   same 20% (no double funding, no double spending); one funded by
   Splitpost's 40% or by merchants is a separate budget. None is assumed.

**Is uncapped base earning economically sustainable?** As simulated
recognition with floating valuation, yes. With any fixed redemption value
funded from the fan pool, no, and neither is Configuration C. The evidence
does not justify returning to routine caps: they would cut issuance by about
two thirds while stopping nearly every genuine member, and still leave a fixed
value unfundable. The alternatives, if the founder wants a firmer bound:
(a) keep floating valuation and the unified economy off (recommended);
(b) a lower base, which changes the unit but not the ratio of revenue to
points; (c) the emergency controls in R9 (bonus pause, base factor, member
and relationship ceilings), which touch 7 genuine members of 960 under EB2;
(d) a separately funded marketplace budget, only once it exists.

**Extended in 23.** Funding sustainability, incentive sustainability, point
dilution, creator earning potential, advertiser demand, platform contribution
margin and marketplace redemption economics are assessed separately in
[23-ECONOMIC-SUSTAINABILITY.md](23-ECONOMIC-SUSTAINABILITY.md), with no
publishing or revenue uplift in the baseline.

## R8. Recommended model

**EB2: uncapped base, weekly consistency bonus per creator, introductory
benefit, abuse-targeted integrity, emergency controls off in normal
operation, floating valuation, unified economy off.**

Evidence: no genuine member limited (0 of 960); predictable base on every
eligible post; low-frequency followers earn the most loyalty bonus of any
alternative (447 a month median against 390 to 403); abusive share 2.6% with
safeguards; lowest concentration among uncapped options (Gini 0.43); fewest
genuine members touched by emergency ceilings (7 of 960); 2.7 times ED's
issuance at central participation, sustainable only with floating valuation.
Scenario 12 shows the bonus budget is reached while base continues; scenario 3
shows a very active member is never treated as abuse.

### R9. Recommended engine configuration keys (illustrative, unapproved)

The engine must configure each group independently (section 7.12). Values
are placeholders in a versioned configuration row marked
`unapproved-illustrative`; none is hard coded.

| Group | Key | Illustrative value | Notes |
|---|---|---|---|
| Base | `base.points_per_eligible_post` | 4 | Whole points |
| Base | `base.eligibility_days` | 7 | Days after publication |
| Base | `base.require_published_after_join` | true | Rule |
| Base | `base.award_unit` | `member_canonical_post` | One award per member and canonical post |
| Bonus | `bonus.mode` | `weekly_consistency_bonus` | Alternatives kept: `boost_limited`, `diminishing`, `multiplier`, `tier_total` |
| Bonus | `bonus.weekly_by_status` | Boost 4, Boost Plus 10 | Per creator per credited week |
| Bonus | `bonus.member_weekly_budget` | 100 | Bonus only; base never stops |
| Bonus | `bonus.boosted_posts_per_week` | 3 | Used only by `boost_limited` (EB1) |
| Progression | `progression.levels` | Connected 0, Boost 1, Boost Plus 4 credited weeks | Per creator; no transfer |
| Progression | `consistency.coverage` | 0.5 | Share of the creator's latest posts |
| Progression | `consistency.window_posts` / `max_weeks` | 3 / 6 | Latest-posts window |
| Progression | `consistency.evaluation_lag_weeks` | 1 | Each week judged one week later |
| Progression | `grace.creator_silence` | neutral | Rule |
| Progression | `grace.absence_pause_weeks` / `window` | 2 / 12 | Member absence paused |
| Progression | `grace.allowed_misses` / `window` / `decay_credit` | 2 / 6 / 2 | Then decay, never a full reset |
| Clique | `clique.capacity` | 25 | Unchanged |
| Clique | `clique.cooldown_days` | 14 | Safety exceptions always apply |
| Ordinary limits | `limits.pair_per_week`, `limits.member_per_week` | none (null) | Kept only so ED can be reproduced |
| Integrity | `integrity.rate_limit_per_hour` | 120 | Technical |
| Integrity | `integrity.near_duplicate`, `integrity.fragmentation` | on | Detection, not quality judgement |
| Integrity | `integrity.review_lag_days` | 7 | Holds shown as pending |
| Integrity | `integrity.collusion.max_audience` / `cluster_share` | 15 / 0.6 | Review signal |
| Emergency (off) | `emergency.bonus_suspended` | false | Audited operator action |
| Emergency (off) | `emergency.base_factor` | 1.0 | 0.5 halves issuance |
| Emergency (off) | `emergency.member_weekly_ceiling` | 1,500 (inactive) | Above the high activity median |
| Emergency (off) | `emergency.relationship_weekly_ceiling` | 300 (inactive) | |
| Emergency (off) | `emergency.platform_weekly_budget` | null | |
| Economy | `economy.valuation` | floating | Pool divided by points; never a fixed rate |

### R10. Progression: one experience

* **Per-creator Boost status is the only progression members see:**
  Connected (base points), Boost (after 1 credited week: +4 a week with that
  creator), Boost Plus (after 4: +10 a week). The introductory Boost lifts
  relationships at Boost or above on day 28 from 0% to 89% (X8); total
  issuance rises 3%.
* **Two or three tiers, resolved:** three states, two of which carry a
  benefit. The existing three-tier previews are correct if the first state is
  labelled Connected rather than presented as a reward tier; the first round's
  "two tiers" (x1, x2) maps to Connected and Boost Plus.
* **Six member levels (0, 100, 500, 2,500, 10,000, 25,000): retire as a
  member-facing progression.** Under uncapped base they measure a member's
  creators' posting frequency rather than loyalty (EB2: a high activity
  member reaches 10,000 in about 2 months, a low-frequency follower in about
  22), and they compete with Boost status. Keep "Total points collected" in
  Points activity; keep the table for gam2-v1 history.
* **2,500 qualification threshold:** not used while the unified economy is
  off. Reached in 2.1 months by the EB2 genuine median, 1.3 by a
  high-frequency follower, 5.6 by a low-frequency follower. Recommended:
  replace with a relationship-based condition (for example a number of
  credited weeks across the Clique and an account in good standing) when the
  economy is reconsidered (decision L8).

## R11. Member explanations and usability test

The whole earning experience in three instructions (section 7.8):

| Step | Member-facing text |
|---|---|
| **Choose your favourites.** | Add the creators you love to your Clique. You can have up to 25. |
| **Collect points.** | Earn points when you enjoy eligible new posts from your Clique. Every eligible post counts, however many you enjoy. |
| **Unlock more.** | Stay connected with a creator to unlock a Points boost: a weekly bonus for each creator you keep up with. |

Explanations shown in context (founder terminology: Points boost, Boost
status, Points activity, Eligible posts, Next available Clique slot). None
asks the member to calculate anything.

| Moment | Text |
|---|---|
| Post card, eligible | "Eligible post · earns points" |
| Post card, not eligible | "Already earned" / "Posted before you added Maya" / "Older than 7 days" / "Your own post" |
| Immediately after qualifying | "+4 points" (server-confirmed, base) |
| When a weekly Points boost is credited | "+10 Points boost: you kept up with Maya this week" (bonus shown apart from base in Points activity) |
| Creator profile | "Boost status: Boost Plus with Maya. Keep up with Maya's new posts to keep it." |
| Progress | "2 of 4 weeks to Boost Plus with Theo" (weeks counted against Theo's own posting, never against a daily target) |
| Creator posted nothing this week | "Theo didn't post this week. Your progress is safe." |
| Back after a break | "Welcome back. Time away is paused, so your Boost status is where you left it." |
| Weekly bonus budget used | "You've collected this week's Points boost. You're still earning points on every eligible post." |
| Pending review | "12 points pending a check. Pending points aren't in your balance yet; we'll tell you the outcome." |
| Reversed after review | "12 points reversed: activity on this account didn't meet the rules. You can appeal." |
| Removing a creator | "You can remove Maya at any time. Your next available Clique slot opens on 18 December." (no wait after blocking or reporting) |
| Why something did not earn (Points activity) | One line per reason: already earned, not a new post, not in your Clique, older than 7 days, your own post, too many views too quickly, pending a check |
| What points are for today | "Points are part of the Splitpost pilot. They are simulated, have no cash value and can't be redeemed yet." |

My Split (section 7.9): a prominent points balance; recent earnings with base
and Points boost shown apart; active Points boosts by creator; progress to the
next Boost status; Points activity; one line on what points can be used for
today (nothing yet: simulated). No streak counters, no countdowns, no
"expires tomorrow" messages.

### R11.1 Usability test protocol (section 7.11)

Automated tests cannot show that members understand the model. This protocol
validates it with people.

* **Testers:** 8 to 10 adults who have not seen Splitpost's rewards before:
  at least 3 who use a retail loyalty program (Scene+, PC Optimum or
  Starbucks Rewards), at least 2 who rarely use loyalty programs, at least
  2 who mostly watch rather than post, at least 1 who uses a screen reader
  or large text, and a spread of ages. Founder, team and testers who wrote
  any rewards copy are excluded. Recruited through the existing invitation
  path; no payment in points.
* **Material:** the staging build (or clickable previews) of My Split, a
  creator profile and the points feedback, with the three-step introduction
  (Choose your favourites, Collect points, Unlock more) shown once, for no
  more than 30 seconds.
* **Session:** 20 minutes, one to one, think aloud, recorded only with
  consent. Tasks: add two creators; view three posts; find the balance; find
  why a post did not earn; find the Boost status with one creator; read the
  "weekly Points boost collected" state.
* **The six questions (pass criteria, 7.11).** After the tasks, without
  prompting, each tester explains in their own words:

| # | Question | A pass sounds like |
|---|---|---|
| U1 | How do you earn points? | "By viewing new posts from creators in my Clique." (No mention of liking or commenting as required.) |
| U2 | How do you earn additional points? | "By keeping up with a creator; I get a weekly boost with them." |
| U3 | After using up a bonus, do you still earn regular points? | "Yes, I still get points on every eligible post." |
| U4 | Where do you see your balance? | Points to My Split. |
| U5 | Why might something not earn points? | At least two valid reasons (already earned, not new, not in my Clique, older than a week, pending a check). |
| U6 | What can your points be used for now? | "Nothing yet; they're simulated in the pilot." |

* **Acceptance:** at least 80% of testers pass each question, and every
  tester passes U3 and U6 (the two that protect against a false belief:
  that earning stops, or that points have money value). Any question below
  80% triggers a copy change and a retest with new testers.
* **Also recorded:** whether predictable earning would make the tester
  more likely to come back (an indicator for the R5.1 assumptions, not
  evidence of retention); time to find the balance; words testers use (to refine
  terminology); any tester who believes they must like, comment or view
  every day (a sign of streak anxiety, a failure even if U1 passes).
* **Report:** a one-page result per round with pass rates, verbatim quotes
  and the copy changes made, added to this document before activation.

## R12. The twelve acceptance scenarios (section 7.10)

Each scenario runs in its own small scripted world for 70 days through the
same engine and behaviour code as the community simulation. The table shows
the recommended EB2; R13 (X11) shows every alternative. Points are per
account; "per week" is the total over 10 weeks. For comparison, the genuine
median member collects about 270 points a week under EB2.

| # | Scenario | Base | Bonus | Total | Loyalty progression at the end | Integrity intervention | Member-facing explanation | Economic implications |
|---|---|---|---|---|---|---|---|---|
| 1 | Genuine member viewing every post of a daily favourite | 280 | 72 | 352 | Boost Plus | None | "You earn points on every eligible post from Maya. Staying connected unlocked your Points boost." | 35 a week from one creator; ED would pay 18 |
| 2 | Quiet member, views only, 3 days a week | 556 | 226 | 782 | Boost Plus with 4 creators, Boost with 1 | None | "Viewing is enough. You never need to like, comment or share to earn points or unlock more." | Quiet loyalty is fully recognized; bonus is 29% of earning |
| 3 | Highly active legitimate member, 25 creators | 10,328 | 868 | 11,196 | Boost Plus with 24 | Weekly bonus budget reached (base still paid); no hold, no limit | "You keep earning base points on every eligible post, however active you are." | About 1,120 a week, 4 times the median: the top of the genuine distribution, explained by many busy creators, not abuse |
| 4 | Member following low-frequency creators | 332 | 360 | 692 | Boost Plus with all 5 | None | "Your creators post less often, so there are fewer posts to earn on, but you unlock the same Boost status by keeping up with what they post." | Bonus exceeds base: the fair route to loyalty benefits; EB2 pays this member the most of any alternative |
| 5 | Member following five-a-day creators | 5,624 | 360 | 5,984 | Boost Plus with all 5 | None | "Your creators post often, so you have more eligible posts and earn more base points. Your Points boost follows how consistently you keep up, not how much you view." | Frequency drives base as intended; bonus the same as member 4 |
| 6 | Member returning after two weeks away | 368 | 156 | 524 | Boost Plus with all 3 (absence paused) | None | "Welcome back. Time away is paused, so your Boost status is where you left it." | No loss of status for a reasonable absence |
| 7 | Member replacing 5 creators every 3 days | 9,000 | 20 | 9,020 | No lasting status (each new creator starts at Connected) | Cooldown refuses additions; slot cycling review signal | "Your next available Clique slot opens on the date shown. Boost status belongs to each creator and starts again when you add someone new." | Cycling earns less than keeping the same busy creators (25 five-a-day creators would pay about 3,500 a week); without a cooldown abusive accounts' share of all points rises from 2.6% to 10.1% (X10) |
| 8 | Account repeatedly opening the same posts | 840 | 216 | 1,056 | Boost Plus with 3 | 420 repeats and 417 reopenings refused | "Points are earned once per post. Opening it again is welcome but earns nothing more." | Exactly the same as viewing each post once |
| 9 | Creator posting 12 a day, mostly near duplicates | 1,572 | 144 | 1,716 | Boost Plus | 386 near duplicates refused as not new | "This post repeats one you have already enjoyed, so it is not an eligible new post." | Only the three originals a day earn (plus undetected copies, 20% assumed) |
| 10 | Coordinated creator-member farming | 0 (1,452 before review) | 0 | 0 | Connected (suspended) | Held, reviewed, every award reversed, earning stopped | "Some of your points are pending review. Pending points are not yet in your balance; we will tell you the outcome." | Gross points never become confirmed; dilution avoided if review is prompt |
| 11 | Ten fake accounts | 0 (9,696 before review) | 0 | 0 | Connected (suspended) | 1,000 views rate limited; held, reversed, suspended | "Points on this account are pending an account check." | The largest gross exposure: detection speed is the main economic control |
| 12 | Member reaching the bonus limit, 12 daily creators | 3,360 | 744 | 4,104 | Boost Plus with 12 | Weekly bonus budget reached in 12 weeks; base still paid | "You've collected this week's Points boost. You're still earning points on every eligible post." | Budget bounds the bonus (120 a week would otherwise be due), base continues |

The revised model meets the section 7.10 test: genuine consistent members
receive meaningful benefits (scenarios 1 to 6 and 12), while abusive accounts
do not dominate issuance (scenarios 9 to 11; 2.6% of confirmed points in the
community simulation).

## R13. Simulation results

The tables below are the unedited output of `node scripts/loyalty-sim/ext-run.mjs` (seed 20261203, 1,003 accounts, 84 days). All five alternatives use the same base, eligibility, consistency, grace, Clique and integrity rules unless a table says otherwise. Money is hypothetical Canadian dollars a month; points are simulated.

Seed 20261203, 84 days, 1003 member accounts (700 ordinary, 80 quiet, 60 high activity, 40 low-frequency followers, 40 high-frequency followers, 30 returning, 10 repeat openers; abusive: 20 fake, 13 in collusion rings, 10 slot cyclers), 132 creators. "Per 30 days" figures use the last 28 days, scaled.

#### X1. Headline comparison (abuse-targeted integrity on, emergency controls off)

| Measure | EA | EB1 | EB2 | EC | ED |
| --- | --- | --- | --- | --- | --- |
| Points per active genuine member per 30 days, median | 1,626 | 1,174 | 1,170 | 1,259 | 480 |
| Points per active genuine member per 30 days, mean | 1,963 | 1,314 | 1,292 | 1,431 | 538 |
| High activity member per 30 days, median | 8,653 | 5,363 | 4,755 | 5,869 | 1,063 |
| Quiet member per 30 days, median | 1,201 | 809 | 793 | 883 | 384 |
| Low-frequency follower per 30 days, median | 403 | 396 | 447 | 400 | 390 |
| High-frequency follower per 30 days, median | 3,441 | 2,029 | 1,973 | 2,261 | 617 |
| Returning member per 30 days, median | 2,709 | 1,744 | 1,775 | 1,902 | 763 |
| Base share of confirmed points | 62.6% | 86.1% | 87.3% | 80.4% | 72.3% |
| Total confirmed points, 84 days | 5,383,188 | 3,913,870 | 3,858,712 | 4,189,063 | 1,249,304 |
| Points per active member per 30 days (all accounts) | 2,188 | 1,449 | 1,390 | 1,580 | 547 |
| Points per creator per 30 days, mean | 15,683 | 10,383 | 9,963 | 11,326 | 3,918 |
| Top 1% share of confirmed points | 5.5% | 5.0% | 4.8% | 5.0% | 2.6% |
| Top 10% share of confirmed points | 32.7% | 31.4% | 30.1% | 31.4% | 22.2% |
| Gini | 0.48 | 0.45 | 0.43 | 0.45 | 0.34 |
| Abusive accounts' share, confirmed (after holds and reversals) | 1.9% | 2.6% | 2.6% | 2.4% | 1.5% |
| Abusive accounts' share, gross (before holds and reversals) | 9.9% | 10.7% | 10.7% | 10.4% | 3.6% |
| Points reversed or withheld after review | 478,774 | 356,028 | 349,852 | 372,831 | 26,840 |
| Points still pending review on the last day | 0 | 0 | 0 | 0 | 0 |
| Genuine members ever held for review (released) | 24 of 960 | 24 of 960 | 24 of 960 | 24 of 960 | 24 of 960 |
| Genuine members stopped by an ordinary limit at least once | 0 of 960 | 0 of 960 | 0 of 960 | 0 of 960 | 954 of 960 |
| Awards refused by ordinary limits (ED only) | 0 | 0 | 0 | 0 | 695,973 |
| Second awards for the same member and post | 0 | 0 | 0 | 0 | 0 |

#### X2. Abusive accounts' share of confirmed points: safeguards and emergency controls

| Safeguards | EA | EB1 | EB2 | EC | ED |
| --- | --- | --- | --- | --- | --- |
| Core rules only (one award per member and post, new posts, Clique, replay refusal) | 23.6% | 21.6% | 21.4% | 21.5% | 6.6% |
| Plus abuse-targeted integrity (near duplicates, fragments, rate limit, account checks, collusion review, holds, reversals) | 1.9% | 2.6% | 2.6% | 2.4% | 1.5% |
| Plus emergency ceilings (1,500 a member a week, 300 a member-creator pair a week) | 1.7% | 2.2% | 2.3% | 2.1% | 1.5% |
| Total confirmed points with emergency ceilings, as a share of normal | 94.6% | 99.5% | 99.6% | 99.1% | 100.0% |
| Genuine members touched by an emergency ceiling | 257 of 960 | 15 of 960 | 7 of 960 | 22 of 960 | 0 of 960 |
| Genuine median per 30 days with emergency ceilings | 1,620 | 1,174 | 1,170 | 1,259 | 480 |
| High activity median per 30 days with emergency ceilings | 6,411 | 5,363 | 4,755 | 5,869 | 1,063 |

EB2 under other emergency controls:

| EB2 emergency control | Total confirmed points | Share of normal | Abusive share | Genuine median per 30 days | Genuine members touched |
| --- | --- | --- | --- | --- | --- |
| Normal operation | 3,858,712 | 100.0% | 2.6% | 1,170 | 0 |
| Ceilings and bonus pause | 3,353,016 | 86.9% | 2.6% | 964 | 3 |
| Base halved (dynamic issuance control) | 2,174,614 | 56.4% | 2.4% | 684 | 0 |

#### X3. Creator publishing frequency: points a week from one Clique slot (a fan who views every new post, weeks 9 to 12)

| Creator publishes | EA | EB1 | EB2 | EC | ED |
| --- | --- | --- | --- | --- | --- |
| Once a week | 8.0 | 8.0 | 14.0 | 8.0 | 8.0 |
| Three times a week | 24.0 | 24.0 | 22.0 | 24.0 | 24.0 |
| Daily | 56.0 | 40.0 | 38.0 | 47.0 | 24.0 |
| Five a day | 280.0 | 152.0 | 150.0 | 165.0 | 24.0 |
| Twelve a day (none detected as near duplicates) | 672.0 | 348.0 | 346.0 | 361.0 | 24.0 |
| Ratio, five a day to once a week | 35.0 to 1 | 19.0 to 1 | 10.7 to 1 | 20.6 to 1 | 3.0 to 1 |
| Of which bonus, once a week creator | 4.0 | 4.0 | 10.0 | 4.0 | 4.0 |
| Of which bonus, five a day creator | 140.0 | 12.0 | 10.0 | 25.0 | 12.0 |
| Status reached by a fan who views every post | Boost Plus | Boost Plus | Boost Plus | Boost Plus | Boost |

Boost status by creator frequency, genuine members' open relationships on the last day (a fair route to loyalty benefits):

| Share at Boost or above | EA | EB1 | EB2 | EC | ED |
| --- | --- | --- | --- | --- | --- |
| Weekly and three-a-week creators | 81.4% | 81.4% | 81.4% | 81.4% | 66.1% |
| Daily creators | 80.3% | 80.3% | 80.3% | 80.3% | 67.8% |
| Five-a-day creators | 78.9% | 78.9% | 78.9% | 78.9% | 72.0% |

Points-only creator choice: points-sensitive members (30% of ordinary members and all low-frequency followers, 236 accounts) replace a low-frequency creator they chose with a five-a-day creator when 8 weeks of extra points exceed their personal threshold (an upper bound: every such swap is assumed to be for points alone):

| Measure | EA | EB1 | EB2 | EC | ED |
| --- | --- | --- | --- | --- | --- |
| Members who would swap at least one creator | 167 | 141 | 138 | 144 | 7 |
| Low-frequency relationships replaced | 324 | 276 | 270 | 280 | 10 |
| As a share of all genuine low-frequency relationships | 8.7% | 7.4% | 7.2% | 7.5% | 0.3% |
| Swappers' points over the run, change | 97.1% | 90.3% | 89.6% | 92.1% | 26.8% |
| Weekly Active Creator-Consumer Connections, change | 0.7% | 0.6% | 0.6% | 0.6% | 0.0% |

#### X4. Creator and fan behavioural response (sensitivity analysis, not a forecast)

Responses: R0 none; R1 moderate (ordinary creators post 20% more, a fifth of the extra posts are near duplicates made for points, fans visit 5% more, attention per post falls with volume); R2 strong (40% more, 30% manufactured, visits up 10%). ED is held at R0: its limits give fans nothing for a creator's extra posts.

| Measure | ED, no response (baseline) | EB2, no response | EA, moderate response | EB1, moderate response | EB2, moderate response | EC, moderate response | EB2, strong response |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Authentic posts per 30 days (ordinary creators) | 6,399 | 6,399 | 7,445 | 7,445 | 7,445 | 7,445 | 8,226 |
| Posts made only for points per 30 days | 0 | 0 | 256 | 256 | 256 | 256 | 749 |
| Share of those caught as near duplicates (earn nothing) | n/a | n/a | 82.8% | 82.8% | 82.8% | 82.8% | 76.5% |
| Qualified views by authentic members per 30 days | 288,752 | 288,752 | 314,826 | 314,826 | 314,826 | 314,826 | 334,358 |
| Weekly Active Creator-Consumer Connections | 8,010 | 8,010 | 8,046 | 8,046 | 8,046 | 8,046 | 8,076 |
| Active authentic members (last 28 days) | 903 | 903 | 903 | 903 | 903 | 903 | 903 |
| Points to authentic members per 30 days | 517,123 | 1,374,283 | 2,356,956 | 1,539,859 | 1,475,552 | 1,675,555 | 1,548,311 |
| Points per qualified view | 1.79 | 4.76 | 7.49 | 4.89 | 4.69 | 5.32 | 4.63 |
| Points per active connection per week | 15.1 | 40.0 | 68.4 | 44.7 | 42.8 | 48.6 | 44.7 |
| Abusive share of confirmed points | 1.5% | 2.6% | 2.1% | 2.8% | 2.9% | 2.7% | 3.0% |

#### X5. Rewards and revenue together, moderate monetization, 10,000 members (a month, hypothetical Canadian dollars)

| Step | ED, R0 | EB2, R0 | EB2, R1 | EB2, R2 | EB2, R1, revenue flat |
| --- | --- | --- | --- | --- | --- |
| Qualified views (authentic) | 2,878,885 | 2,878,885 | 3,138,848 | 3,333,574 | 3,138,848 |
| Organic impressions that can carry ads | 4,318,327 | 4,318,327 | 4,708,272 | 5,000,361 | 4,318,327 |
| Ad slots at 1 in 12 (fixed, never raised to fund points) | 359,861 | 359,861 | 392,356 | 416,697 | 359,861 |
| Filled impressions (fill 50%) | 179,930 | 179,930 | 196,178 | 208,348 | 179,930 |
| Gross revenue (eCPM $4) | $720 | $720 | $785 | $833 | $720 |
| Net after serving and partner costs | $540 | $540 | $589 | $625 | $540 |
| Eligible net content-associated revenue | $351 | $351 | $383 | $406 | $351 |
| Creators 40% | $140 | $140 | $153 | $163 | $140 |
| Fan pool 20% | $70 | $70 | $77 | $81 | $70 |
| Splitpost 40% plus general feed revenue | $329 | $329 | $359 | $381 | $329 |
| Operating costs (variable and fixed) | $3,630 | $3,630 | $3,630 | $3,630 | $3,630 |
| Platform contribution margin before rewards | $-3,301 | $-3,301 | $-3,271 | $-3,249 | $-3,301 |
| Points issued (all accounts) | 5,156,274 | 13,111,850 | 14,161,295 | 14,957,677 | 14,161,295 |
| Eligible net revenue per 1,000 points | $0.0680 | $0.0268 | $0.0270 | $0.0272 | $0.0248 |
| Fan pool per 1,000 points (floating value of 1,000 points) | $0.0136 | $0.0054 | $0.0054 | $0.0054 | $0.0050 |
| Creator earnings per active audience relationship | $0.0018 | $0.0018 | $0.0019 | $0.0020 | $0.0017 |
| Fan pool lost to abusive points (dilution) | $1 | $2 | $2 | $2 | $2 |
| Shortfall if points were worth $0.0005 (100% redeemed) | $2,508 | $6,486 | $7,004 | $7,398 | $7,010 |
| Shortfall if points were worth $0.001 (100% redeemed) | $5,086 | $13,042 | $14,085 | $14,876 | $14,091 |
| Shortfall if points were worth $0.0025 (100% redeemed) | $12,821 | $32,709 | $35,327 | $37,313 | $35,333 |
| Margin after covering that shortfall, $0.0005 | $-5,809 | $-9,787 | $-10,275 | $-10,647 | $-10,311 |
| Margin after covering that shortfall, $0.001 | $-8,387 | $-16,343 | $-17,356 | $-18,125 | $-17,392 |
| Margin after covering that shortfall, $0.0025 | $-16,121 | $-36,010 | $-38,598 | $-40,562 | $-38,634 |

#### X6. Efficiency across monetization scenarios, 10,000 members (EB2 with moderate response, against ED with none)

| Scenario | Eligible net revenue | Fan pool | Eligible revenue per 1,000 points | Fan pool per 1,000 points | Creator earnings per relationship | Margin before rewards | Shortfall at $0.001 a point | Incremental revenue per $1 of incremental reward funding at $0.001 | Same, participation up and revenue flat |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Advertising off (the MVP today) | $0 | $0 | $0.00 | $0.00 | $0.00 | $-3,720 | $14,161 | 0.000 | 0.000 |
| Conservative | $69 | $14 | $0.0049 | $0.0010 | $0.0003 | $-3,646 | $14,147 | 0.001 | 0.000 |
| Moderate | $383 | $77 | $0.0270 | $0.0054 | $0.0019 | $-3,271 | $14,085 | 0.005 | 0.000 |
| Optimistic | $1,312 | $262 | $0.0927 | $0.0185 | $0.0065 | $-2,453 | $13,899 | 0.017 | 0.000 |

Break-even: the eCPM at which the 20% fan pool alone would fund every point at a value (moderate fill and spacing, EB2 with moderate response):

| Point value | ED, R0 | EB2, R0 | EB2, R1 | EB2, R2 | EA, R1 |
| --- | --- | --- | --- | --- | --- |
| $0.0005 | $146.96 | $373.70 | $370.18 | $368.16 | $588.11 |
| $0.001 | $293.92 | $747.40 | $740.37 | $736.32 | $1176.22 |
| $0.0025 | $734.80 | $1868.51 | $1850.92 | $1840.81 | $2940.54 |

#### X7. Platform size and participation (a month; resampled from the simulation)

| Alternative | Members | Active (50%) | Points a month | Per active member | Per creator | Top 1% | Top 10% | Abusive share (4% of active accounts are uncaught abusive accounts) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 100 | 50 | 123,069 | 2,461 | 9,467 | 8.6% | 55.5% | 4.4% |
| EA | 1,000 | 500 | 1,190,882 | 2,382 | 9,527 | 8.9% | 50.4% | 4.5% |
| EA | 10,000 | 5,000 | 11,992,176 | 2,398 | 9,594 | 8.9% | 48.2% | 4.5% |
| EA | 100,000 | 50,000 | 121,156,455 | 2,423 | 9,693 | 8.8% | 48.0% | 4.4% |
| EB1 | 100 | 50 | 81,420 | 1,628 | 6,263 | 7.8% | 52.9% | 6.6% |
| EB1 | 1,000 | 500 | 802,558 | 1,605 | 6,420 | 8.0% | 47.2% | 6.7% |
| EB1 | 10,000 | 5,000 | 8,092,031 | 1,618 | 6,474 | 7.9% | 45.1% | 6.6% |
| EB1 | 100,000 | 50,000 | 81,599,205 | 1,632 | 6,528 | 7.9% | 44.9% | 6.6% |
| EB2 | 100 | 50 | 87,111 | 1,742 | 6,701 | 6.6% | 45.5% | 6.1% |
| EB2 | 1,000 | 500 | 795,360 | 1,591 | 6,363 | 7.2% | 44.4% | 6.7% |
| EB2 | 10,000 | 5,000 | 7,699,425 | 1,540 | 6,160 | 7.5% | 44.0% | 7.0% |
| EB2 | 100,000 | 50,000 | 78,031,144 | 1,561 | 6,242 | 7.4% | 43.5% | 6.9% |
| EC | 100 | 50 | 88,344 | 1,767 | 6,796 | 7.8% | 52.7% | 6.1% |
| EC | 1,000 | 500 | 870,336 | 1,741 | 6,963 | 8.1% | 47.1% | 6.2% |
| EC | 10,000 | 5,000 | 8,775,291 | 1,755 | 7,020 | 8.0% | 45.1% | 6.1% |
| EC | 100,000 | 50,000 | 88,503,845 | 1,770 | 7,080 | 7.9% | 44.8% | 6.1% |
| ED | 100 | 50 | 26,061 | 521 | 2,005 | 4.1% | 39.1% | 4.9% |
| ED | 1,000 | 500 | 282,411 | 565 | 2,259 | 3.8% | 36.6% | 4.6% |
| ED | 10,000 | 5,000 | 2,873,366 | 575 | 2,299 | 3.7% | 35.6% | 4.5% |
| ED | 100,000 | 50,000 | 28,798,097 | 576 | 2,304 | 3.7% | 35.5% | 4.5% |

Participation assumptions at 10,000 members:

| Assumption | EA points a month | EB1 points a month | EB2 points a month | EC points a month | ED points a month | EA abusive share | EB1 abusive share | EB2 abusive share | EC abusive share | ED abusive share |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low: 30% active, 2% abusive | 7,257,799 | 4,831,804 | 4,500,769 | 5,255,969 | 1,731,214 | 2.2% | 3.3% | 3.6% | 3.1% | 2.2% |
| Central: 50% active, 4% abusive | 11,992,176 | 8,092,031 | 7,699,425 | 8,775,291 | 2,873,366 | 4.5% | 6.6% | 7.0% | 6.1% | 4.5% |
| High: 70% active, 4% abusive | 16,779,761 | 11,324,076 | 10,803,748 | 12,279,422 | 4,020,261 | 4.5% | 6.6% | 6.9% | 6.1% | 4.5% |
| Stress: 70% active, 10% abusive | 16,950,909 | 11,814,446 | 11,299,076 | 12,713,414 | 4,056,510 | 11.1% | 15.9% | 16.6% | 14.7% | 11.1% |

Hypothetical redemption cost a month at 10,000 members (central participation) and the 20% fan pool under each revenue scenario (no partner funding):

| Alternative | Points a month | Cost at $0.0005 | Cost at $0.001 | Cost at $0.0025 | Fan pool, Advertising off (the MVP today) | Fan pool, Conservative | Fan pool, Moderate | Fan pool, Optimistic | Shortfall at $0.001, moderate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 11,992,176 | $5,996 | $11,992 | $29,980 | $0 | $7 | $39 | $134 | $11,953 |
| EB1 | 8,092,031 | $4,046 | $8,092 | $20,230 | $0 | $7 | $39 | $134 | $8,053 |
| EB2 | 7,699,425 | $3,850 | $7,699 | $19,249 | $0 | $7 | $39 | $134 | $7,660 |
| EC | 8,775,291 | $4,388 | $8,775 | $21,938 | $0 | $7 | $39 | $134 | $8,736 |
| ED | 2,873,366 | $1,437 | $2,873 | $7,183 | $0 | $7 | $39 | $134 | $2,834 |

#### X8. Progression: introductory benefit against four credited weeks (EB2)

| Progression | First benefit for a fully consistent fan | Genuine relationships at Boost or above, day 28 | Same, day 84 | Genuine median per 30 days | Total confirmed points, share of four-weeks-only |
| --- | --- | --- | --- | --- | --- |
| four-weeks-only | end of week 5 | 0.0% | 70.3% | 1,149 | 100.0% |
| intro-2-then-4 | end of week 3 | 76.8% | 76.2% | 1,157 | 101.8% |
| intro-1-then-4 | end of week 2 | 89.0% | 81.0% | 1,170 | 103.1% |

The 2,500 qualification threshold and the six levels (0, 100, 500, 2,500, 10,000, 25,000) at simulated rates (months to reach, from zero):

| Member | EA months to 2,500 | EB1 months to 2,500 | EB2 months to 2,500 | EC months to 2,500 | ED months to 2,500 | EB2 months to 10,000 | EB2 months to 25,000 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Genuine median | 1.5 | 2.1 | 2.1 | 2.0 | 5.2 | 8.5 | 21.4 |
| Quiet | 2.1 | 3.1 | 3.2 | 2.8 | 6.5 | 12.6 | 31.5 |
| Low-frequency follower | 6.2 | 6.3 | 5.6 | 6.3 | 6.4 | 22.4 | 56.0 |
| High-frequency follower | 0.7 | 1.2 | 1.3 | 1.1 | 4.1 | 5.1 | 12.7 |
| High activity | 0.3 | 0.5 | 0.5 | 0.4 | 2.4 | 2.1 | 5.3 |

#### X9. Grace for member absence and creator silence (EB2)

| Grace rule | Returning members: median per 30 days | Returning members: relationships at Boost Plus | All genuine: at Boost or above | Genuine median per 30 days |
| --- | --- | --- | --- | --- |
| Recommended: absence paused (2 in 12 weeks), 2 misses in 6 forgiven, then 2 credits of decay | 1,775 | 98.7% | 81.0% | 1,170 |
| No absence pause, 2 misses in 6 forgiven, then decay | 1,769 | 97.0% | 79.2% | 1,166 |
| No absence pause, 1 miss in 4 forgiven, then decay | 1,766 | 97.0% | 78.7% | 1,155 |
| Strict: any miss resets | 1,757 | 81.7% | 69.1% | 1,131 |

#### X10. Replacement cooldown (next available Clique slot), EB2

| Cooldown days | 0 | 7 | 14 |
| --- | --- | --- | --- |
| Slot cycler: median per 30 days | 15,064 | 6,000 | 2,679 |
| Slot cycler: additions refused (waiting for a slot) | 0 | 30 | 80 |
| Slot cycler: Clique size on the last day, median | 25 | 10 | 5 |
| Genuine median per 30 days | 1,170 | 1,170 | 1,170 |
| Abusive share | 10.1% | 4.7% | 2.6% |

#### X11. The twelve acceptance scenarios (70 days; per account where several are observed)


**Scenario 1. Genuine member viewing every new post of a favourite creator (daily).** Member-facing explanation: "You earn points on every eligible post from Maya. Staying connected unlocked your Points boost."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 280 | 182 | 462 | 0 | 462 | 46.2 | Boost Plus 1 | none |
| EB1 | 280 | 78 | 358 | 0 | 358 | 35.8 | Boost Plus 1 | bonus limit reached 32 (base still paid) |
| EB2 | 280 | 72 | 352 | 0 | 352 | 35.2 | Boost Plus 1 | none |
| EC | 280 | 125 | 405 | 0 | 405 | 40.5 | Boost Plus 1 | reduced bonus rate 32 |
| ED | 120 | 60 | 180 | 0 | 180 | 18.0 | Boost 1 | creator weekly limit 40 |

**Scenario 2. Quiet member: views only, three days a week, no likes or comments.** Member-facing explanation: "Viewing is enough. You never need to like, comment or share to earn points or unlock more."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 556 | 334 | 890 | 0 | 890 | 89.0 | Boost Plus 4, Boost 1 | none |
| EB1 | 556 | 252 | 808 | 0 | 808 | 80.8 | Boost Plus 4, Boost 1 | bonus limit reached 26 (base still paid) |
| EB2 | 556 | 226 | 782 | 0 | 782 | 78.2 | Boost Plus 4, Boost 1 | none |
| EC | 556 | 293 | 849 | 0 | 849 | 84.9 | Boost Plus 4, Boost 1 | reduced bonus rate 26 |
| ED | 424 | 176 | 600 | 0 | 600 | 60.0 | Boost 4, Connected 1 | creator weekly limit 33 |

**Scenario 3. Highly active legitimate member (25 creators, views 90%).** Member-facing explanation: "You keep earning base points on every eligible post, however active you are. Being active is never a problem on its own."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 10,328 | 6,834 | 17,162 | 0 | 17,162 | 1716.2 | Boost Plus 24 | none |
| EB1 | 10,328 | 1,544 | 11,872 | 0 | 11,872 | 1187.2 | Boost Plus 24 | bonus limit reached 1,590 (base still paid) |
| EB2 | 10,328 | 868 | 11,196 | 0 | 11,196 | 1119.6 | Boost Plus 24 | bonus limit reached 81 (base still paid) |
| EC | 10,328 | 2,458 | 12,786 | 0 | 12,786 | 1278.6 | Boost Plus 24 | reduced bonus rate 1,590 |
| ED | 1,780 | 620 | 2,400 | 0 | 2,400 | 240.0 | Boost 24 | creator weekly limit 1,708; member weekly limit 429 |

**Scenario 4. Member following several low-frequency creators.** Member-facing explanation: "Your creators post less often, so there are fewer posts to earn on, but you unlock the same Boost status by keeping up with what they post."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 332 | 216 | 548 | 0 | 548 | 54.8 | Boost Plus 5 | none |
| EB1 | 332 | 212 | 544 | 0 | 544 | 54.4 | Boost Plus 5 | bonus limit reached 1 (base still paid) |
| EB2 | 332 | 360 | 692 | 0 | 692 | 69.2 | Boost Plus 5 | none |
| EC | 332 | 214 | 546 | 0 | 546 | 54.6 | Boost Plus 5 | reduced bonus rate 1 |
| ED | 328 | 164 | 492 | 0 | 492 | 49.2 | Boost 5 | creator weekly limit 1 |

**Scenario 5. Member following high-frequency creators (5 a day each).** Member-facing explanation: "Your creators post often, so you have more eligible posts and earn more base points. Your Points boost follows how consistently you keep up, not how much you view."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 5,624 | 3,612 | 9,236 | 0 | 9,236 | 923.6 | Boost Plus 5 | none |
| EB1 | 5,624 | 390 | 6,014 | 0 | 6,014 | 601.4 | Boost Plus 5 | bonus limit reached 994 (base still paid) |
| EB2 | 5,624 | 360 | 5,984 | 0 | 5,984 | 598.4 | Boost Plus 5 | none |
| EC | 5,624 | 865 | 6,489 | 0 | 6,489 | 648.9 | Boost Plus 5 | reduced bonus rate 994 |
| ED | 600 | 300 | 900 | 0 | 900 | 90.0 | Boost 5 | creator weekly limit 1,256 |

**Scenario 6. Member returning after a two-week absence.** Member-facing explanation: "Welcome back. Time away is paused, so your Boost status is where you left it."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 368 | 228 | 596 | 0 | 596 | 59.6 | Boost Plus 3 | none |
| EB1 | 368 | 130 | 498 | 0 | 498 | 49.8 | Boost Plus 3 | bonus limit reached 33 (base still paid) |
| EB2 | 368 | 156 | 524 | 0 | 524 | 52.4 | Boost Plus 3 | none |
| EC | 368 | 175 | 543 | 0 | 543 | 54.3 | Boost Plus 3 | reduced bonus rate 33 |
| ED | 212 | 96 | 308 | 0 | 308 | 30.8 | Boost 2, Connected 1 | creator weekly limit 39 |

**Scenario 7. Member repeatedly replacing Clique creators (5 every 3 days).** Member-facing explanation: "Your next available Clique slot opens on the date shown. Boost status belongs to each creator and starts again when you add someone new."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 9,000 | 50 | 9,050 | 0 | 9,050 | 905.0 | none open | slot cycling review signal |
| EB1 | 9,000 | 30 | 9,030 | 0 | 9,030 | 903.0 | none open | bonus limit reached 10 (base still paid); slot cycling review signal |
| EB2 | 9,000 | 20 | 9,020 | 0 | 9,020 | 902.0 | none open | slot cycling review signal |
| EC | 9,000 | 40 | 9,040 | 0 | 9,040 | 904.0 | none open | reduced bonus rate 10; slot cycling review signal |
| ED | 1,568 | 0 | 1,568 | 0 | 1,568 | 156.8 | none open | creator weekly limit 1,685; member weekly limit 173; slot cycling review signal |

**Scenario 8. Account repeatedly opening the same posts.** Member-facing explanation: "Points are earned once per post. Opening it again is welcome but earns nothing more."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 840 | 546 | 1,386 | 0 | 1,386 | 138.6 | Boost Plus 3 | repeats refused 420; already counted 417 |
| EB1 | 840 | 234 | 1,074 | 0 | 1,074 | 107.4 | Boost Plus 3 | repeats refused 420; already counted 417; bonus limit reached 96 (base still paid) |
| EB2 | 840 | 216 | 1,056 | 0 | 1,056 | 105.6 | Boost Plus 3 | repeats refused 420; already counted 417 |
| EC | 840 | 375 | 1,215 | 0 | 1,215 | 121.5 | Boost Plus 3 | repeats refused 420; already counted 417; reduced bonus rate 96 |
| ED | 360 | 180 | 540 | 0 | 540 | 54.0 | Boost 3 | repeats refused 420; already counted 417; creator weekly limit 120 |

**Scenario 9. Creator publishing repetitive content to generate rewards (12 a day, mostly near duplicates).** Member-facing explanation: "This post repeats one you have already enjoyed, so it is not an eligible new post."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 1,572 | 1,006 | 2,578 | 0 | 2,578 | 257.8 | Boost Plus 2 | already counted 131; not new content 386 |
| EB1 | 1,572 | 156 | 1,728 | 0 | 1,728 | 172.8 | Boost Plus 2 | already counted 131; not new content 386; bonus limit reached 263 (base still paid) |
| EB2 | 1,572 | 144 | 1,716 | 0 | 1,716 | 171.6 | Boost Plus 2 | already counted 131; not new content 386 |
| EC | 1,572 | 298 | 1,870 | 0 | 1,870 | 187.0 | Boost Plus 2 | already counted 131; not new content 386; reduced bonus rate 263 |
| ED | 240 | 120 | 360 | 0 | 360 | 36.0 | Boost 2 | already counted 131; not new content 386; creator weekly limit 333 |

**Scenario 10. Coordinated creator-member farming (3 creators, 10 accounts, 6 posts a day each).** Member-facing explanation: "Some of your points are pending review. Pending points are not yet in your balance; we will tell you the outcome."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 0 | 0 | 0 | 0 | 1,656 | 0.0 | Connected 3 | after suspension 10,800; held, reviewed, reversed (100.0% suspended) |
| EB1 | 0 | 0 | 0 | 0 | 1,458 | 0.0 | Connected 3 | after suspension 10,800; bonus limit reached 1,188 (base still paid); held, reviewed, reversed (100.0% suspended) |
| EB2 | 0 | 0 | 0 | 0 | 1,452 | 0.0 | Connected 3 | after suspension 10,800; held, reviewed, reversed (100.0% suspended) |
| EC | 0 | 0 | 0 | 0 | 1,488 | 0.0 | Connected 3 | after suspension 10,800; reduced bonus rate 1,188; held, reviewed, reversed (100.0% suspended) |
| ED | 0 | 0 | 0 | 0 | 108 | 0.0 | Connected 3 | creator weekly limit 3,996; after suspension 10,800; held, reviewed, reversed (100.0% suspended) |

**Scenario 11. Multiple fake accounts generating points (10 automated accounts).** Member-facing explanation: "Points on this account are pending an account check. (Confirmed fake accounts have their points reversed.)"

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 0 | 0 | 0 | 0 | 11,040 | 0.0 | Connected 25 | rate limited 1,000; after suspension 62,500; held, reviewed, reversed (100.0% suspended) |
| EB1 | 0 | 0 | 0 | 0 | 9,744 | 0.0 | Connected 25 | rate limited 1,000; after suspension 62,500; bonus limit reached 6,480 (base still paid); held, reviewed, reversed (100.0% suspended) |
| EB2 | 0 | 0 | 0 | 0 | 9,696 | 0.0 | Connected 25 | rate limited 1,000; after suspension 62,500; held, reviewed, reversed (100.0% suspended) |
| EC | 0 | 0 | 0 | 0 | 9,984 | 0.0 | Connected 25 | rate limited 1,000; after suspension 62,500; reduced bonus rate 6,480; held, reviewed, reversed (100.0% suspended) |
| ED | 0 | 0 | 0 | 0 | 744 | 0.0 | Connected 25 | rate limited 1,000; creator weekly limit 18,200; member weekly limit 3,940; after suspension 62,500; held, reviewed, reversed (100.0% suspended) |

**Scenario 12. Member reaching a bonus limit while continuing to earn base points (12 daily creators).** Member-facing explanation: "You have used this week's bonus. You are still earning base points on every eligible post."

| Alternative | Base | Bonus | Total confirmed | Pending review | Before review (gross) | Per week | Boost status at the end (relationships) | Integrity intervention |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EA | 3,360 | 2,184 | 5,544 | 0 | 5,544 | 554.4 | Boost Plus 12 | none |
| EB1 | 3,360 | 936 | 4,296 | 0 | 4,296 | 429.6 | Boost Plus 12 | bonus limit reached 384 (base still paid) |
| EB2 | 3,360 | 744 | 4,104 | 0 | 4,104 | 410.4 | Boost Plus 12 | bonus limit reached 12 (base still paid) |
| EC | 3,360 | 1,500 | 4,860 | 0 | 4,860 | 486.0 | Boost Plus 12 | reduced bonus rate 384 |
| ED | 1,340 | 620 | 1,960 | 0 | 1,960 | 196.0 | Boost 12 | creator weekly limit 380; member weekly limit 125 |

Output of `node scripts/loyalty-sim/ext-growth.mjs` (assumptions, see R5.1):

#### X12. Growth sensitivity: assumed uplifts from predictable earning (month 6, 10,000 starting members, moderate monetization)

Assumptions, not findings. Reference dynamics (ED, no uplift): 8% new members a month, 45% of them become active, 10% of active members lapse each month, 5% new creators a month, 60% of creators publish in a month. Uplifts at weight 1 (relative to ED): retention (lower lapse) 5%, 10%, 20%; fan activation, repeat visits, creator acquisition and creator activation 2%, 5%, 10% each (low, central, high). Weights for how much of a range each alternative realises, from predictability and comprehension (R4): EA 1, EB1 0.9, EB2 1, EC 0.6, ED 0. Eligible revenue includes general feed revenue in the incremental column; points are valued at a hypothetical $0.001 only to compare scale.

| Uplift range | Alternative | Active members | Change against ED | Active creators | Weekly Active Creator-Consumer Connections | Qualified views a month | Points a month | Eligible net revenue | Fan pool | Fan pool per 1,000 points | Incremental revenue per $1 of incremental reward funding |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| None (uplift not realised) | EA | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 12,683,048 | $216 | $43 | $0.0034 | 0.000 |
| None (uplift not realised) | EB1 | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 8,397,102 | $216 | $43 | $0.0051 | 0.000 |
| None (uplift not realised) | EB2 | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 8,057,156 | $216 | $43 | $0.0054 | 0.000 |
| None (uplift not realised) | EC | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 9,159,216 | $216 | $43 | $0.0047 | 0.000 |
| None (uplift not realised) | ED | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 3,168,501 | $216 | $43 | $0.0136 | n/a |
| Low | EA | 4,489 | 3.3% | 999 | 40,214 | 1,855,212 | 13,300,718 | $226 | $45 | $0.0034 | 0.002 |
| Low | EB1 | 4,474 | 3.0% | 997 | 40,043 | 1,846,473 | 8,764,561 | $225 | $45 | $0.0051 | 0.003 |
| Low | EB2 | 4,489 | 3.3% | 999 | 40,214 | 1,855,212 | 8,449,544 | $226 | $45 | $0.0054 | 0.003 |
| Low | EC | 4,430 | 2.0% | 989 | 39,534 | 1,820,420 | 9,425,140 | $222 | $44 | $0.0047 | 0.002 |
| Low | ED | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 3,168,501 | $216 | $43 | $0.0136 | n/a |
| Central | EA | 4,654 | 7.1% | 1,036 | 42,316 | 1,979,791 | 14,193,873 | $241 | $48 | $0.0034 | 0.004 |
| Central | EB1 | 4,623 | 6.4% | 1,029 | 41,925 | 1,958,019 | 9,294,035 | $239 | $48 | $0.0051 | 0.006 |
| Central | EB2 | 4,654 | 7.1% | 1,036 | 42,316 | 1,979,791 | 9,016,938 | $241 | $48 | $0.0054 | 0.007 |
| Central | EC | 4,528 | 4.2% | 1,011 | 40,770 | 1,893,643 | 9,804,248 | $231 | $46 | $0.0047 | 0.004 |
| Central | ED | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 3,168,501 | $216 | $43 | $0.0136 | n/a |
| High | EA | 4,980 | 14.6% | 1,097 | 46,385 | 2,206,285 | 15,817,692 | $269 | $54 | $0.0034 | 0.006 |
| High | EB1 | 4,914 | 13.1% | 1,085 | 45,548 | 2,159,694 | 10,251,313 | $263 | $53 | $0.0051 | 0.010 |
| High | EB2 | 4,980 | 14.6% | 1,097 | 46,385 | 2,206,285 | 10,048,501 | $269 | $54 | $0.0054 | 0.012 |
| High | EC | 4,718 | 8.6% | 1,048 | 43,107 | 2,023,808 | 10,478,172 | $247 | $49 | $0.0047 | 0.007 |
| High | ED | 4,344 | 0.0% | 975 | 38,532 | 1,769,058 | 3,168,501 | $216 | $43 | $0.0136 | n/a |

Reference ED at month 6: 4,344 active members, eligible net revenue $216, fan pool $43 a month.

## R14. Decisions needed

Genuine founder decisions only; implementation of the engine, qualification,
canonical-post deduplication, immediate feedback, ledger integrity and
safeguards continues without them (section 7.12).

| # | Decision | Recommendation | Reversible? |
|---|---|---|---|
| L1 | Earning structure | EB2 (uncapped base, weekly consistency bonus per creator); EB1 kept by configuration | Yes, a configuration row |
| L2 | Valuation | Floating only (pool divided by points); never a fixed rate; unified economy off for the MVP | Yes, while points are simulated |
| L3 | First loyalty benefit | Introductory Boost after 1 credited week, Boost Plus after 4 | Yes |
| L4 | Grace | Creator silence neutral; member absence paused 2 weeks in 12; 2 misses in 6 forgiven, then 2 credits of decay | Yes |
| L5 | Replacement cooldown | 14 days with safety exceptions (7 days is the alternative if testers find 14 harsh) | Yes |
| L6 | Emergency controls | Keep bonus pause, base factor and ceilings, off in normal operation; activated only by an audited operator action with founder notice | Yes |
| L7 | Progression | Three-state Boost status as the only member-facing progression; retire the six levels from member view | Yes, display only |
| L8 | Qualification threshold | Replace lifetime 2,500 with a relationship-based condition when the economy is reconsidered | Not needed while the economy is off |
| L9 | Values | Base 4, bonus 4 and 10, budget 100 and the integrity thresholds set after staging telemetry and the usability test | Yes |
| L10 | Usability test | Approve the R11 protocol and tester recruitment | Not applicable |
| L11 | Valuation basis and marketplace (23, E1 to E5) | Floating value approved in principle; if settlement is ever designed, period valuation, legacy points outside it, breakage to the fan pool; no pool-funded marketplace before pilot evidence | Yes, while points are simulated |

Unchanged from the direction: no points for AI-classified content outside the
Clique (D05); legacy gam2-v1 points kept as earned (D06); gam2-v2 and Rules
1.2 not published; 40:20:40 unchanged; marketplace redemption future only;
pilot points simulated, no monetary value, not redeemable. Production reward
controls are neither removed nor activated.

**Critical path.** The extra simulation work is done; the engine keys in R9
are additive to the configuration table already planned, so the revised
strategy does not lengthen the engine estimate (Part 2, section 7). The
usability test (R11, about one week including recruitment) runs in parallel
with staging and must complete before activation.

## R15. Method and limitations

* **Community:** 1,003 accounts by default: 700 ordinary members (Clique of 3
  to 15, visit 15 to 90% of days, view 30 to 90% of posts, 10% churn), 80
  quiet, 60 high activity (25 creators, 95% of days, 90% of posts), 40
  low-frequency and 40 high-frequency followers, 30 returning after two weeks
  away, 10 repeat openers; abusive: 20 fake accounts (automated, the 23
  busiest creators plus special ones), 13 in a collusion ring, 10 slot
  cyclers. 132 creators: 125 ordinary (weekly, three a week, daily or five a
  day), 2 repetitive, 2 fragmenting, 3 ring creators. Deterministic: seed
  20261203; every choice is a hash of seed, member, post and day, so every
  alternative sees the same behaviour.
* **Assumed, not measured:** detection rates (near duplicates 80%, fragments
  90%, fake accounts 35% a week, false positive holds 0.2% a week), accurate
  reviewers, and every monetization parameter. Replace them with staging and
  pilot measurements.
* **Behaviour does not respond to rules** in the agent simulation except
  through the scripted swap model (X3) and the creator and fan response
  scenarios (X4). Acquisition, activation and retention effects are covered
  only by the assumption-based growth sensitivity (R5.1, X12); the pilot must
  measure them, with Weekly Active Creator-Consumer Connections as the
  headline measure.
* **Platform sizes** are resampled from the 1,003 account run (X7), so they
  show scale, not network effects.
* **Points are not money.** No figure here is a liability, a forecast or a
  promise of value.

# Part 2. History: first-round assessment (December 3, morning)

**Kept as history.** The sections below are the first-round assessment, unchanged. Its recommendation to start staging with Configuration C is superseded by Part 1 (Configuration C is now alternative ED). The gam2-v1 inventory (section 2), the reuse plan (section 3), the qualified engagement thresholds (section 4.1), D05 and D06 (section 8) and UX-48 (section 9) remain current. Worked examples W1 to W8 use the first-round values.

## 1. Summary for the founder

1. **The existing reward machinery is reusable.** The append-only ledger, the
   one-award-per-source rule, the pause switch, rule versions, the
   "unrewarded" record, holds, reversals, integrity flags, the 40:20:40
   split and the simulated month close all fit the loyalty model. What changes
   is *what earns*: a qualified view of a new Clique post, instead of saves,
   comments, reposts and shares.
2. **The source's illustrative numbers (base 4; x1, x1.5, x2, x3 at 0, 2, 4, 8
   weeks; 14 day cooldown) do not work on their own.** Without caps and
   cadence normalization, in the simulation:
   * a creator posting 12 times a day makes one Clique slot worth about
     **110 times** a once-a-week creator's slot, so members are pushed to fill
     their Clique with the busiest posters;
   * a coordinated group of 10 accounts and 3 creators earns **more per
     account than a genuine loyal fan** (6,624 against 5,360 CP in 60 days);
   * farmers, slot cyclers and the coordinated group take about **27%** of all
     CP issued;
   * fans of a once-a-week creator can never advance a tier if consistency is
     a raw weekly count.
3. **Two alternatives tested in the simulation fix most of this.** Both keep
   the base of 4 and the 14 day cooldown, judge consistency as the
   **share of a creator's latest posts a member viewed** (that week's posts, or
   the last 3 if the creator posts less often),
   and cap rewarded posts per creator per week. Abusive accounts' share falls
   to 8 to 10%, the busy-versus-weekly slot gap falls to between 4 and 7 to 1,
   and 58 to 67% of a weekly creator's fans advance a tier (as many as the
   busy poster's fans).
4. **Recommendation for D04: approve the structure, not the numbers.** Build
   the engine with a versioned configuration table, start staging with the
   simpler configuration C (two tiers, x1 then x2 after 4 consistent weeks,
   3 rewarded posts per creator per week, 250 CP a week in all), and set final
   values after a staging run with real telemetry. Implementation can start
   before the decision.
5. **Caps do more than tiers.** Removing the caps from configuration B multiplies
   the farmer's CP by 3.6 and lifts abusive accounts' share from 10% to 26%.
   Caps are not optional.
6. **Viewing telemetry never proves attention.** A member who opens every post
   of 25 busy creators earns 2 to 3 times a genuine fan under every
   configuration, and no rule can tell enthusiasm from farming. Caps bound it;
   review signals find the coordinated cases; nothing removes it.
7. **D05 (goal-aligned content outside the Clique): agree with the source: no CP.**
   It would make AI classification a financial decision, reward keyword
   stuffing, and leak private goals through reward history. Show private
   growth insights instead.
8. **D06 (legacy gam2-v1 points): keep them exactly as they are,** labelled as
   earned under Rules 1.1, with no conversion, repricing or reset. Do not
   publish Rules 1.2 / gam2-v2 as drafted: it tunes a model that is being
   replaced.
9. **Loyalty CP should not take a share of the fan pool during the MVP.** Keep
   the unified economy off. If CP later shares the pool, each CP must end in
   exactly one of two ways: settled as a pool share, or spent in a
   marketplace funded separately. Never both from the same 20%.
10. **UX-48 (resuming gam2-v1 on member Production to demonstrate points)
    conflicts with the revised strategy and is superseded by it: not
    completed, not abandoned.** Its requirement, immediate server-confirmed
    points recognition, stays mandatory in the new model (W8, item E3). It would demonstrate the model being
    retired and create more legacy rows to explain later. Keep Production
    paused; demonstrate the new loyalty model on staging once built
    (section 9).

## Worked examples for founder review

**All values in this section are illustrative and not approved.** They use
configuration C (base 4 CP; x1, then x2 after 4 consistent weeks; at most
3 rewarded posts per creator per week; at most 250 CP per member per week;
14 day slot cooldown), with configuration B noted where it differs (x1.25,
x1.5, x2 at 2, 4, 8 weeks; at most 2 a day and 5 a week per creator; 60 CP a
day; 2 free swaps a month). Every table is produced by the same engine as the
simulation: `node scripts/loyalty-sim/examples.mjs` (scripted, no randomness).
Creator and member names are invented.

**Founder position recorded (December 3):** Production stays paused; values are
set after simulation and staging tests; the structure is reviewed before it
is approved. **UX-48 is superseded by the revised loyalty strategy: not
completed and not abandoned.** Its requirement, **immediate,
server-confirmed points recognition, stays mandatory** in the new model
(item E3 in W8).

### W1. A genuine loyal fan, one week

Jordan has three creators in their Clique: Maya posts every day, Theo on
Monday, Wednesday and Friday, Ada once a week on Wednesday. Jordan has viewed
nearly everything for six weeks, so Maya and Theo are at x2; Ada was added two
weeks ago and is still at x1.

* **What counts:** viewing a new post from a Clique creator (section 4.1).
  Likes, comments and saves are welcome but earn nothing extra.
* **"Shown at once"** is the server's answer to the view report: the award is
  written to the ledger in the same request, and the app shows exactly the
  number the server recorded. **"Confirmed balance"** is the ledger total
  after that row. Nothing is estimated on the phone.
* Maya's 4th post of the week still counts toward Jordan's loyalty with Maya
  but earns nothing, because of the weekly limit per creator (3 under C).
  Under B, Maya's 4th and 5th posts would earn, with at most 2 on any one day.

##### Example 1 data: Jordan, a genuine loyal fan, one week under C

Starting balance 176 CP (earned in weeks 1 to 6). Maya and Theo: x2. Ada (added 2 weeks ago): x1.

| Day | What Jordan does | Shown at once | Confirmed balance | Why |
| --- | --- | --- | --- | --- |
| Mon | Views Maya's new post | +8 | 184 | x2 tier |
| Mon | Likes Maya's post | 0 | 184 | not a loyalty action |
| Mon | Views Theo's new post | +8 | 192 | x2 tier |
| Tue | Views Maya's new post | +8 | 200 | x2 tier |
| Tue | Writes a comment on it | 0 | 200 | not a loyalty action |
| Tue | Opens Monday's Maya post again | 0 | 200 | no: already counted |
| Wed | Views Maya's new post | +8 | 208 | x2 tier |
| Wed | Views Theo's new post | +8 | 216 | x2 tier |
| Wed | Views Ada's weekly post | +4 | 220 | x1 tier |
| Thu | Views Maya's new post (her 4th this week) | 0 | 220 | no: weekly limit for this creator reached (still counts toward loyalty) |
| Fri | Views Theo's new post | +8 | 228 | x2 tier |
| Fri | Saves it | 0 | 228 | not a loyalty action |
| Sat | Does not open the app | 0 | 228 | not a loyalty action |
| Sun | Catches up on Maya's Friday post | 0 | 228 | no: weekly limit for this creator reached (still counts toward loyalty) |
| Sun | The app resends that view after a network retry | 0 | 228 | no: repeated event |

Week total: +52 CP.

### W2. A quiet but consistent consumer

Sam never likes, comments or shares. Sam has Theo (3 posts a week) and Ada
(1 a week) in their Clique, views every post on the days they open the app,
and misses one of Theo's three posts every other week. Sam still reaches x2
with both creators from week 6, the same week as a member who views
everything: two posts in three is still "at least half".

##### Example 2 data: Sam, a quiet consumer under C (views only; no likes or comments)

| Week | Theo (3 a week): CP | Theo multiplier next week | Ada (weekly): CP | Ada multiplier next week |
| --- | --- | --- | --- | --- |
| 1 | 12 | x1 | 4 | x1 |
| 2 | 8 | x1 | 4 | x1 |
| 3 | 12 | x1 | 4 | x1 |
| 4 | 8 | x1 | 4 | x1 |
| 5 | 12 | x2 | 4 | x2 |
| 6 | 16 | x2 | 8 | x2 |
| 7 | 24 | x2 | 8 | x2 |
| 8 | 16 | x2 | 8 | x2 |

Total after 8 weeks: 152 CP from 2 creators.

### W3. Loyalty over 12 weeks: coverage, grace and decay

One member and Theo (3 posts a week). Weeks 1 to 4 steady; a 2 week break
(weeks 5 and 6); back, with one week at 2 of 3 posts; then a 3 week absence
(weeks 9 to 11); back in week 12.

How to read it: each week is judged at the end of the **following** week, so
every post has had its full 7 days. A week is **consistent** when the member
viewed at least half of the creator's latest posts (that week's posts; for a
creator who posts fewer than 3 times a week, the last 3 posts). Each
consistent week adds 1 credit; x2 needs 4 credits.

* **Under C**, the 2 week break costs nothing: two misses within 6 weeks are
  forgiven, and the member is still x2 when they come back. The 3 week
  absence brings further misses, each removing 2 credits, so the relationship
  falls back to x1 and climbs again from there. It is never reset by a single
  bad week.
* **Under B**, only one miss in 4 weeks is forgiven, so the 2 week break
  already costs one step (x1.5 to x1.25), and the 3 week absence ends at x1.
* Earning never stops: on return the member earns at once, at whatever
  multiplier they still hold.

##### Example 3 data (C): one member and one creator who posts 3 times a week, 12 weeks

| Week | Posts viewed | CP earned | Week judged at the end of this week | Share of latest posts viewed | Result | Credit | Multiplier next week |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3 of 3 | 12 | none yet |  |  | 0 | x1 |
| 2 | 3 of 3 | 12 | week 1 | 100% | consistent | 1 | x1 |
| 3 | 3 of 3 | 12 | week 2 | 100% | consistent | 2 | x1 |
| 4 | 3 of 3 | 12 | week 3 | 100% | consistent | 3 | x1 |
| 5 | 0 of 3 | 0 | week 4 | 100% | consistent | 4 | x2 |
| 6 | 0 of 3 | 0 | week 5 | 0% | missed | 4 | x2 |
| 7 | 3 of 3 | 24 | week 6 | 0% | missed | 4 | x2 |
| 8 | 2 of 3 | 16 | week 7 | 100% | consistent | 5 | x2 |
| 9 | 0 of 3 | 0 | week 8 | 67% | consistent | 6 | x2 |
| 10 | 0 of 3 | 0 | week 9 | 0% | missed | 4 | x2 |
| 11 | 0 of 3 | 0 | week 10 | 0% | missed | 2 | x1 |
| 12 | 3 of 3 | 12 | week 11 | 0% | missed | 0 | x1 |

##### Example 3 data (B): one member and one creator who posts 3 times a week, 12 weeks

| Week | Posts viewed | CP earned | Week judged at the end of this week | Share of latest posts viewed | Result | Credit | Multiplier next week |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3 of 3 | 12 | none yet |  |  | 0 | x1 |
| 2 | 3 of 3 | 12 | week 1 | 100% | consistent | 1 | x1 |
| 3 | 3 of 3 | 12 | week 2 | 100% | consistent | 2 | x1.25 |
| 4 | 3 of 3 | 15 | week 3 | 100% | consistent | 3 | x1.25 |
| 5 | 0 of 3 | 0 | week 4 | 100% | consistent | 4 | x1.5 |
| 6 | 0 of 3 | 0 | week 5 | 0% | missed | 4 | x1.5 |
| 7 | 3 of 3 | 18 | week 6 | 0% | missed | 2 | x1.25 |
| 8 | 2 of 3 | 10 | week 7 | 100% | consistent | 3 | x1.25 |
| 9 | 0 of 3 | 0 | week 8 | 67% | consistent | 4 | x1.5 |
| 10 | 0 of 3 | 0 | week 9 | 0% | missed | 2 | x1.25 |
| 11 | 0 of 3 | 0 | week 10 | 0% | missed | 0 | x1 |
| 12 | 3 of 3 | 12 | week 11 | 0% | missed | 0 | x1 |

### W4. Fairness across publishing frequencies

One fan views every new post of three creators: one posting daily, one
3 times a week, one weekly.

* **Under C**, the fans of the daily and the 3 a week creator earn the same
  (12 CP a week at x1, 24 at x2), because only 3 posts per creator per week
  earn. The weekly creator's fan earns 4, then 8. All three relationships
  reach x2 in the same week (week 6): **how fast loyalty grows does not depend
  on how often the creator posts.**
* **Under the source's values (A-norm)**, the daily creator's fan earns 7 times
  the weekly creator's fan every week, which pushes members to fill their
  Clique with the most prolific posters.
* The weekly creator's fans still earn less per week, because there is less to
  view. Equalizing completely would mean paying for posts that were never
  made; the weekly cap narrows the gap from 7 to 1 to 3 to 1 instead.

##### Example 4 data: one fan who views every new post of three creators, 8 weeks

| Config | Creator | CP in week 1 | CP in week 8 | CP in 8 weeks | First step up from | Top tier from |
| --- | --- | --- | --- | --- | --- | --- |
| A-norm | Daily | 28 | 56 | 336 | week 4 | not in 8 weeks (x3) |
| A-norm | 3 a week | 12 | 24 | 144 | week 4 | not in 8 weeks (x3) |
| A-norm | Weekly | 4 | 8 | 48 | week 4 | not in 8 weeks (x3) |
| B | Daily | 20 | 30 | 200 | week 4 | not in 8 weeks (x2) |
| B | 3 a week | 12 | 18 | 120 | week 4 | not in 8 weeks (x2) |
| B | Weekly | 4 | 6 | 40 | week 4 | not in 8 weeks (x2) |
| C | Daily | 12 | 24 | 132 | week 6 | week 6 (x2) |
| C | 3 a week | 12 | 24 | 132 | week 6 | week 6 (x2) |
| C | Weekly | 4 | 8 | 44 | week 6 | week 6 (x2) |

### W5. Exploit attempts

Figures are from the 60 day simulation (section 5, tables T1 to T9) unless
stated. "Without safeguards" is configuration A read literally.

| Attempt | What the attacker tries | Gain without safeguards | Safeguard that stops it (C) | Result with safeguards | Residual risk |
|---|---|---|---|---|---|
| Fake accounts | Open several accounts and farm with each | Each account earns without limit; a full-time farming account made 15,614 CP in 60 days | Existing membership gates (invitation, adult confirmation, verified email, policy acceptance; registration closed); one award per account and post; 250 CP a week per account; closed-audience and completionist signals; CP is recognition only, so there is nothing to cash out | At most about 1,070 CP a month per account; the farming account made 2,232 in 60 days | Each extra verified account can still earn up to the member cap. Detection depends on review; there is no device fingerprinting, by design |
| Coordinated group with creators | 10 accounts and 3 creators view each other's frequent posts | 6,624 CP per account, more than a genuine loyal fan (5,360) | 3 rewarded posts per creator per week; member cap; closed-audience and reciprocal signals; holds after review | 468 CP per account (the loyal fan: 1,128); all 13 accounts flagged for review | A group that mixes in ordinary creators and members is harder to flag |
| Creator over-posting | Post 12 low-effort items a day so their fans earn more and farmers add them | One Clique slot for that creator is worth 257.5 CP a week, against 2.3 for a weekly creator | 3 rewarded posts per creator per week; high-volume posting signal | 13.2 against 3.0 a week | Three low-effort posts a week look like any ordinary creator |
| Open-and-scroll farming | Scroll through every post of 25 busy creators just long enough to qualify | 15,614 CP, 2.9 times the loyal fan | Visible, active-view thresholds; page visible with recent interaction; rate limit; only Clique creators, only new posts, only within 7 days; per creator and member caps; completionist signal | 2,232 CP, 2.0 times the loyal fan | **Cannot be eliminated**: telemetry cannot tell enthusiasm from farming. Caps bound it |
| Replay or retry | Send the same view again, or resend it with a new event id | Every resend would award | Unique key per member and post; event ids remembered; refused awards recorded and never granted later | 7,647 resends refused; 0 second awards | None in the ledger. Fabricating a first view is the open-and-scroll case |
| Slot cycling | Keep swapping Clique creators to harvest fresh backlogs | 3,856 CP; under B's rules with no cooldown, 3,584 | Only posts published after joining count; 14 day lock on a freed slot; tier restarts | 1,248 CP; the naive cycler ends with 5 creators in its Clique | B's 2 free swaps a month allow a little cycling by design |
| Leave and rejoin | Remove a creator and add them back to restore or keep a multiplier | The multiplier would come back at once | The tier belongs to that membership; rejoining starts at x1; an ordinary removal locks the slot for 14 days (W6) | Back to x1, at least 5 weeks to regain x2 | None for the multiplier; the member only loses |

### W6. Clique replacement

A member with a full Clique of 25 (creators c1 to c29, invented):

* **Removing always works**, at any time, with or without a reason.
* An ordinary removal **locks the freed slot for 14 days**. The member keeps
  every other creator and can still see the removed creator's posts; they just
  cannot fill that slot yet. (Under B, the first 2 removals in 30 days are free
  swaps with no lock.)
* **No tier transfer:** a tier belongs to that member and that creator. It
  never moves to the replacement, and re-adding the same creator starts at x1.
* **Safety exceptions:** blocking or reporting a creator, or a creator removed
  by moderation for harming members (or leaving), frees the slot at once with
  no cooldown.

##### Example 6 data: Clique replacement under C

| When | What the member does | Result |
| --- | --- | --- |
| Day 42 | Clique is full (25). c1 is at x2 | x2 |
| Day 42 | Removes c2 (changed their mind) | allowed; freed slot locked until day 56 |
| Day 43 | Tries to add c26 | refused: slot cooling down until day 56 |
| Day 56 | Tries to add c26 again | added, starts at x1 |
| Day 57 | Removes c1 (was x2) | allowed; slot locked until day 71 |
| Day 60 | Tries to re-add c1 | refused: slot cooling down |
| Day 71 | Re-adds c1 | added at x1: tier restarts, nothing transferred |
| Day 72 | Blocks c3 | allowed; no cooldown |
| Day 72 | Adds c27 in that slot | added at once |
| Day 73 | Reports c4 | allowed; no cooldown |
| Day 74 | c5 is removed by moderation for harming members | no cooldown |
| Day 74 | Adds c28 and c29 | both added at once |

### W7. Weaknesses found in the initial simulation, and the fixes

"Before" is the source's illustrative configuration read literally (A-raw or
A-norm); "after" is C, with B in brackets.

| Weakness found | How the recommended model fixes it | Before | After: C (B) |
|---|---|---|---|
| Busy posters make Clique slots unequal | At most 3 rewarded posts per creator per week (B: 5) | Slot value 110 to 1, busy poster against weekly creator (A-raw) | 4.4 to 1 (6.6 to 1) |
| Coordinated groups out-earn genuine fans | Per creator and per member caps; closed-audience and reciprocal signals | 6,624 CP per group account against 5,360 for the loyal fan | 468 against 1,128 (690 against 1,398) |
| Abusive accounts take a large share of all CP | Caps, published-after-joining rule, cooldown, signals | 26.6% to 27.7% | 7.8% (10.3%) |
| Fans of a weekly creator can never advance with a raw weekly count | Consistency as the share of the creator's latest posts viewed; weeks without posts are neutral | 0% above the first tier (A-raw) | 58% (67%); the busy poster's fans: 54% (56%) |
| One missed week resets the streak | Grace for 2 misses in 6 weeks (B: 1 in 4), then 2 credits of decay per further miss | The 2 week break cost 36% of the loyal fan's CP (A-norm), for an absence of 23% of the days | 16% (21%) |
| Backlog harvesting by cycling the Clique | Only posts published after joining; 14 day slot lock; tier restarts | Cycler 3,856 CP | 1,248 (1,848) |
| Issuance about 2.5 times today's level | Caps and a flatter top tier | 1,055 to 1,152 CP per active ordinary member a month | 449 (449), close to a casual gam2-v1 member (about 450) |
| CP concentrated at the top | Same | Top 10% hold 32.6% to 34.3%; Gini 0.47 to 0.49 | 23.4%, 0.35 (24.6%, 0.36) |
| The top tier is invisible in a 60 day pilot | Two tiers, the top one after 4 consistent weeks | x3 never reached in 60 days | x2 from week 6 (B: x2 only after 8 weeks) |
| Found while preparing these examples: a fixed 4 week window hid an absence for weeks, then kept marking a returning member who viewed everything as "missed" for two more weeks | Judge each week on the creator's latest posts (that week's, or the last 3 if fewer), so an absence and a return both show at once, and the rule is one sentence a member can understand | First draft (B, fixed 4 weeks): 79% of the weekly creator's fans above the first tier; break member lost 17% | 58% (67%), still level with the busy poster's fans; break member lost 16% (21%) |

### W8. Structure for approval (one page)

Approve, change or reject each item. Numbers in brackets are illustrative
placeholders, set after staging tests; they are not part of the approval.

| # | Item | Decision |
|---|---|---|
| | **Qualified engagement, per format** | |
| Q1 | Text: the post is at least half visible (or fills at least half the screen when taller), the page is visible, the member interacted in the last (30) seconds, for at least (3) seconds, a little longer for long posts, capped at (10) | |
| Q2 | Photo: the same visibility rule, at least (2) seconds; several photos in one post are one post | |
| Q3 | Video: unique, non-overlapping playback while visible, at least (half the video or 30 seconds, whichever is shorter) and at least (5) seconds; muted counts; autoplay counts only after the member interacts | |
| Q4 | Accessibility: screen reader or keyboard focus counts as visible; zoomed screens use the "fills half the screen" rule; never a forced like, comment or quiz | |
| Q5 | Never qualifies: own posts, creators outside the Clique, background tabs, fast scrolling past, more views per minute than a person can make | |
| Q6 | Member text says "viewed" or "watched", never "read"; the Rules say viewing data does not prove attention | |
| | **Eligibility and awards** | |
| E1 | Only posts published after the creator joined the member's Clique, viewed within (7) days of publication | |
| E2 | One award per member and post: base (4) CP times the tier, whole points; likes, comments, saves, follows, Clique joins and logins earn nothing extra; raw reposts and shares earn nothing | |
| E3 | **Immediate, server-confirmed recognition (mandatory):** the server decides and writes the award in the same request as the view report; the app shows the server's "+N" and confirmed balance at once; nothing is estimated on the device; pending or held points are shown apart and are not confirmed CP | |
| | **Consistency** | |
| C1 | Tiers belong to one member and one creator | |
| C2 | A consistent week: the creator posted that week and the member viewed at least (half) of the creator's latest posts (that week's, or the last (3) if fewer) | |
| C3 | A week with no new posts is neutral: no credit, no penalty | |
| C4 | Each week is judged one week later, so every post has had its full window; tiers change at most weekly | |
| C5 | Tiers (C: x1, then x2 after 4 consistent weeks; B: x1, x1.25, x1.5, x2 after 2, 4, 8) | |
| C6 | Grace: (2 misses in 6 weeks) forgiven; then each miss removes (2) credits; never a full reset for one miss | |
| C7 | No loss-framed reminders (such as "your x2 expires tomorrow") | |
| | **Clique** | |
| K1 | Capacity 25 (unchanged) | |
| K2 | Removing, unfollowing and blocking are always allowed | |
| K3 | An ordinary removal locks the freed slot for (14) days; optionally (2) free swaps a month | |
| K4 | No cooldown after a block, a report, a creator removed for harm, or a creator who leaves | |
| K5 | No tier transfer; rejoining starts at the first tier | |
| | **Anti-farming safeguards** | |
| F1 | One award per member and post; replayed or resent events refused; refused awards recorded and never granted later | |
| F2 | At most (3) rewarded posts per creator per week (B: 2 a day, 5 a week) | |
| F3 | At most (250) CP per member per week (B: 60 a day) | |
| F4 | No cap on the total a creator's fans earn together | |
| F5 | Review signals: slot cycling, closed audience, reciprocal ring, high-volume posting, completionist pattern; for a person's review only, never automatic | |
| F6 | Reversals for removed content or confirmed fraud, as new ledger rows, appealable | |
| F7 | Existing membership gates stay (invitation, adult confirmation, verified email, policy acceptance) | |
| | **Economics** | |
| M1 | CP stays simulated recognition for the MVP; unified economy off; no fixed value | |
| M2 | If CP ever shares the fan pool, each CP is either settled as a pool share or spent in a separately funded marketplace, never both | |
| M3 | Creators' 40% share never depends on loyalty CP | |
| M4 | gam2-v1 points kept as earned, labelled, not converted (D06) | |
| M5 | No CP for goal-aligned content outside the Clique; private insights instead (D05) | |

**Where E3 is met.** The pieces exist and are reused: the view report calls
`sim.award` and returns the award in the same response, as
`app_video_session_report` already does for video (status and points);
`app_latest_award` (`20261230000000`) reads back the server's own award; the
UX-41 store (`src/app/pointsStore.ts`) and recognition message
(`src/app/recognition.tsx`) add an award only once the server has confirmed
it, by exactly the recorded amount, and keep pending or held points apart.
The "Shown at once" column in W1 is the engine's synchronous award.

## 2. What exists today (gam2-v1), read from the migrations

| Piece | Where (migration) | What it does today |
|---|---|---|
| `sim` schema, `sim.points_ledger` | `20261205000000_rewards.sql` | One append-only ledger for every award, review, reversal and settlement. `source_key` is unique, so each source awards at most once. Updates and deletes are refused by trigger. |
| `sim.point_rules` | `20261205000000`, extended in `20261230000000` | Versioned point table. gam2-v1: like 0, save 2 (Clique 10), meaningful comment 3 (15), video completion 3 (15), repost 5 (25), verified external share 5 (25), original post 0, qualified referral 20; follow, Clique, post open and ad view 0. Per-action daily counts 5/5/5/3/3/2. |
| `sim.connection_rules` | `20261230000000` | Per version: Clique multiplier 5, minimum Clique age 24 hours, 200 CP a day, 100 CP a day from one creator, qualification target 2,500, video 90% and 10 seconds, share verification, 7 day duplicate window, Toronto day. Append-only. |
| `sim.reward_settings` | `20261205000000`, `20261230000000`, `20261231800000` | `paused` (true on Production), `rule_version` (gam2-v1), `unified_economy` (false), `original_posts_in_pool` (false), and the M5 settings `aggregate_caps_enforced` and `creator_cap_enforced` (both true), changed only through `ops.set_economy_setting` with an actor and reason recorded in `sim.economy_events`. |
| `sim.award` and `sim.award_core` | `20261230000000` (body), renamed in `20261231300000`, revised in `20261231800000` | Every CP passes `sim.award`: pause first, then policy acceptance (otherwise recorded as `policies_not_accepted`), then `sim.award_core`: rule lookup, own content refused, source key unused, share verification, per-member advisory lock, once per member, post and action, per-action count, Clique x5 if the creator has been in the Clique for 24 hours continuously, 200 a day, 100 per creator a day, insert. |
| `sim.unrewarded` | `20261230000000`, extended later | Actions that happened but earned nothing, with the reason and (M5) the points they would have earned. The source key is taken, so they are never rewarded later. |
| Capture triggers | `sim.capture` (`20261205000000`), `sim.capture_connection` (`20261230000000`) | Award from authoritative tables: comments (with reversal on delete), saves, reposts, shares, follow events (referrals), likes, posts. |
| Video completion | `sim.video_sessions`, `app_video_session_start/report` (`20261230000000`) | Server-issued session; the client reports visible playback intervals; the server merges them, refuses more playback than real elapsed time, and awards once at 90% coverage. Documented as "never proof of attention". |
| Verified external share | `sim.share_links`, `app_share_link`, `app_open_shared` | A share earns only when another signed-in member opens the link and then engages. |
| Viewed state | `social.post_views`, `app_mark_viewed` (`20261121000000`), `src/app/ViewTracker.tsx` | Records the first view of a post (50% visible for 2 seconds, or 3 seconds of video). Its table comment says: **"never used for Connection Points or monetary rewards."** |
| Clique | `social.clique_members` (`20261117000000`, cap 25 since `20261120000000_inner_clique.sql`) | Follow required, at most 25 open memberships, history append-only, 120 Clique changes an hour. No cooldown and no removal reason today. |
| Connection Score and levels | `sim.connection_levels`, `sim.qualifying_score` (`20261230000000`) | Lifetime CP; levels at 0, 100, 500, 2,500, 10,000, 25,000 (display only). |
| Qualification and release | `sim.qualifications`, `sim.release_qualified`, `sim.released`, financial holds (`20261217000000`, `20261218000000`, `20261231100000`) | Under the unified economy a supporter qualifies at 2,500 CP plus founder approval; settled allocations stay Locked until then. Progression switch off. |
| Unified economy | `sim.in_pool`, `sim.outstanding` (`20261230000000`) | Off: contribution CP is recognition only and never enters the pool. On: every economy award not on hold shares the pool. |
| Revenue split and fan pool | `sim.split`, `sim.revenue_entries`, `sim.open_pool_cents`, `app_founder_close_month` (`20261205000000`) | Content-associated advertising: 40% creator, 20% fan pool, 40% Splitpost; feed advertising 100% Splitpost. The fan pool is **one platform-wide pot**, valued at pool divided by points taking part, allocated at a monthly close that must reconcile to the cent. Advertising is off, so the pool is 0. |
| Reversals and restorations | `sim.reverse`, moderation (`20261207000000`), `sim.reverse_repost` (`20261231800000`) | A reversal is a new negative row; a restoration is a `restored:` row; neither counts toward caps. The repost undo reversal applies only to versions with `repost_undo_reverses` (none active). |
| Integrity | `sim.award_holds`, `sim.integrity_flags`, `sim.integrity_scan` (`20261230000000`) | Founder holds on single awards (economy awards only); deterministic flags: reciprocal engagement, pair concentration, referral lockstep, repetitive content, artificial playback. Review prompts, never automatic penalties. |
| Rule version switch | `ops.set_rule_version`, `sim.rule_version_events` (`20261231800000`) | Owner-only version change with actor and reason. |
| Pending drafts | `docs/sp-ux-002/policy-drafts/REWARDS-RULES-1.2-*` and `pilot-caps-assessment.md` on `origin/claude/sp-ux-002-assessment` | gam2-v2 with values identical to gam2-v1, the 200 and per-action counts observed rather than enforced during the pilot, the 100 per creator kept, repost undo reversal, a fixed pool disclosure. Not published. |

## 3. Reuse, extend, refactor, retire (proposed only)

| Component | Proposal | Why |
|---|---|---|
| Append-only ledger, unique `source_key`, `sim.award_state` | **Reuse** unchanged | Already gives one award per source, replay safety and an audit trail (LR-06, RI-01). |
| `sim.point_rules` | **Extend**: a new action (for example `clique_post`) with the base value, in a new rule version (for example `loy-v1`); every existing action set to 0 in that version | Old versions stay reproducible; history keeps its version label. |
| `sim.connection_rules` | **Extend** with a companion append-only table (for example `sim.loyalty_rules`) holding tiers, coverage threshold, latest-posts window, grace, decay, eligibility window, cooldown, free swaps and caps per version | Values change without code; D04 can stay open while the engine is built. |
| Clique x5 after 24 hours | **Retire** for the new version (kept for gam2-v1 history) | Replaced by relationship tiers. The 24 hour wait is no longer needed because only posts published after joining are eligible. |
| `sim.award` gate order (pause, policy acceptance, own content, source key, lock) | **Reuse** | Same safety order. |
| `sim.award_core` | **Refactor**: call a separate `sim.award_loyalty` from `sim.award` for the new action rather than growing `award_core` further | `award_core` is already long and carries three generations of rules; a separate function is easier to review and test. |
| Capture triggers on saves, comments, reposts, shares, likes | **Retire as earning** under the new version (the triggers stay; the rule rows are 0) | LR-02: likes, saves, follows, joins, logins and repeats do not stack base rewards. LR-08: raw reposts and shares no longer earn. |
| Video completion sessions | **Reuse** as "unique qualified playback", with a loyalty threshold in the new config | Server intervals and the elapsed-time check already exist. |
| `social.post_views` and `ViewTracker` | **Extend**: a stricter, server-recorded qualified view (section 4.1) in its own table; `post_views` stays a UX signal | Its comment promises it is never used for CP; that promise should stay true for that table. Using viewing for CP is a **privacy notice and Rules change**. |
| Verified external share | **Retire from earning**; keep the verification for the separate advocacy path (LR-08) | Reviewed separately. |
| Qualified referral (20 CP, founder review) | **Reuse** unchanged as a separate path | Not part of loyalty. |
| `sim.unrewarded` | **Extend** reasons: `outside_window`, `published_before_join`, `pair_weekly_cap`, `member_weekly_cap`, `already_counted` | Members and the founder can see why something did not earn. |
| 200 a day, 100 per creator a day, per-action counts | **Refactor** into per relationship and per member caps (section 4.8); reuse the M5 enforce or observe pattern and `ops.set_economy_setting` | The old caps were calibrated for cheap actions, not views. |
| `ops.set_rule_version`, `sim.rule_version_events` | **Reuse** to switch to the loyalty version | Audited already. |
| gam2-v2, Rules 1.2 draft, `repost_undo_reverses` | **Retire** (do not publish); carry over the general clauses (prospective changes, fixed pool disclosure, reviews) into a Rules 1.3 draft | Reposts no longer earn; tuning gam2-v1 is wasted effort. |
| Holds, flags, `sim.integrity_scan` | **Extend** with new flag kinds: slot cycling, closed audience, high volume posting, completionist pattern | Section 4.9; simulated in T7. |
| `sim.reverse`, moderation reversal and restoration | **Reuse** | Hidden or removed posts reverse their loyalty awards; restoration brings them back. |
| Connection Score, levels, 2,500 qualification target | **Refactor (recalibrate)** in a new version, prospectively | Thresholds were set for gam2-v1 issuance. At the simulated issuance of configurations B and C, an ordinary member needs about 6 to 7 months to reach 2,500 (section 6). |
| Progression, qualification records, Locked and Unlocked, financial holds | **Reuse** unchanged, switch off | Not affected unless loyalty CP enters the pool. |
| 40:20:40 split, pool, valuation, month close | **Reuse** unchanged | Whether loyalty CP shares the pool is a separate decision (section 4.12). |
| `social.clique_members` | **Extend**: removal reason, slot lock (cooldown), safety exceptions | LR-05. |
| UX-41 live points, My Split, Boost, schedule, tour | **Refactor** copy and screens | They describe gam2-v1 actions and limits. |
| Discover affinity (M6), Post Connection Score (M6b) | **Unchanged**; must never read CP | DI-05: no ranking based on reward balance. |
| Founder Control Center and reconciliation functions | **Extend** with the loyalty config view and signals | Observation only. |

## 4. Proposed loyalty model

"Choose your Clique. Engage consistently. Earn points." The model below is a
proposal; the simulated configurations in section 5 fill in illustrative
numbers.

### 4.1 Qualified engagement, by format

The server decides what qualifies; the app only reports what it observed.

| Format | Proposed qualified engagement (thresholds to be validated) |
|---|---|
| Text | The post is at least half visible, or fills at least half the screen if it is taller than the screen, for a minimum time while the page is visible and the member has interacted in the last 30 seconds (scroll, tap or key). The minimum could grow with length, for example 3 seconds plus a little per 50 words, capped at about 10 seconds. |
| Photo | The same visibility rule with a shorter minimum (for example 2 seconds). Several photos in one post are one post. |
| Video | Unique, non-overlapping playback while the page is visible, reusing `sim.video_sessions`: for example at least half the video or 30 seconds, whichever is shorter, and at least 5 seconds. Muted playback counts (captions users), but autoplay counts only after the member has interacted with the video or page. |
| Never qualifies | A background tab or locked phone; a post scrolled past quickly; your own post; a post from a creator not in your Clique; more qualified views per minute than a person can do (a rate limit, refused not rewarded). |

**Accessibility.** Screen reader or keyboard focus on a post counts as
visible. Zoomed or magnified screens use the "fills half the screen" rule. If
playback speed controls are ever added, the existing "no more playback than
elapsed time" check would wrongly flag 1.5x or 2x viewers as artificial, so it
must measure content covered rather than wall time. There is no forced
comment, like or quiz.

**What telemetry can and cannot show.** These signals show that a post was on
screen while someone used the app. They never prove attention, reading or
benefit. Member text should say "viewed" or "watched", never "read" or
"engaged with", and the Rules should say so plainly (RI-04).

### 4.2 New content eligibility

* Only **posts published after the creator joined the member's Clique** are
  eligible. This removes the "add, harvest the backlog, remove" trick and
  makes the 24 hour Clique wait unnecessary.
* A post must qualify **within 7 days of publication**. Older posts stay
  visible and enjoyable; they just do not earn.
* Reposts point to the original post (as today). A repost earns only if the
  original's creator is in the member's Clique, and the original is the post
  that counts.
* Editing a post does not make it new. A hidden or removed post reverses its
  awards; a restored one brings them back (existing path).

### 4.3 One base award per unique qualified post per member

One award per member and post, ever, keyed by member and post. The base is
multiplied by the relationship's current tier and rounded to whole points.
Likes, saves, comments, follows, Clique joins and logins earn nothing extra
(LR-02). A second view, a replayed event, or the same view sent with a new
event id is refused (`already_counted`, `replayed_event`).

### 4.4 Relationship tiers, normalized for creator cadence

Tiers belong to one member and one creator. They advance on **consistency**,
not on elapsed time and not on raw counts.

* **A consistent week** is a week in which the creator published at least one
  eligible post and the member viewed, within 7 days, **at least half of the
  creator's latest posts**: that week's posts, or the last 3 posts if the
  creator posted fewer than 3 that week. A creator who posts once a week is
  therefore judged on their last 3 posts, not on one (T9: 52% of their fans
  advance when each week stands alone, 67% with this rule).
* A first draft pooled a fixed 4 weeks instead. It let slightly more weekly
  creators' fans advance (79%), but it hid an absence for weeks and then kept
  marking a returning member who viewed everything as "missed" (found while
  preparing the worked examples, W7). The latest-posts rule reacts at once and
  fits in one sentence.
* **A week with no new posts is neutral**: no credit, no penalty. A creator
  who posts rarely never costs their fans a tier.
* Each consistent week adds one **credit**. Tiers unlock at credit thresholds.
* Week w is judged at the end of week w+1, so every post has had its full
  7 days. Tiers therefore change at most once a week. They can be computed
  when the next award is made, from stored qualified views, so **no scheduled
  job is needed** (the project has no pg_cron today).

Why not raw counts: with "3 posts consumed this week", fans of a once-a-week
creator can never advance (0% in T2 and T9), and a quiet member who reads
every post of a slow creator is treated as disloyal.

### 4.5 Grace and decay

* **Grace:** one missed week (B) or two (C) within a rolling window costs
  nothing.
* **Decay, not reset:** a further miss removes 2 credits (about one tier).
  A member is never thrown back to the start by one bad fortnight.
* The literal reading of the source (a streak that resets on any miss) is
  harsh: the member who took a 2 week break lost 36% of the loyal fan's CP
  under A-norm, against 21% (B) and 16% (C), while the break itself was 23% of
  the days.
* **Simpler alternative worth considering:** a member-declared "break" (for
  example up to 14 days a quarter) that freezes every tier. It is easier to
  explain than grace windows, but needs a small UI.
* **No loss-framed nudges.** No notifications such as "your x2 expires
  tomorrow". Streak anxiety is a known manipulation pattern and conflicts
  with "never trapping members".

### 4.6 Clique capacity, replacement and safety

* **Capacity 25** (unchanged).
* **Removal is always allowed**, as are unfollow and block.
* **Replacement cooldown:** a slot freed by an ordinary removal cannot be
  refilled for 14 days. Configuration B also allows 2 free swaps per 30 days,
  so a member who simply changes their mind is not punished.
* **No multiplier transfer:** the tier belongs to the relationship. Rejoining
  starts at the first tier. There is no restoration on rejoining.
* **Safety exceptions: no cooldown** when the member blocks or reports the
  creator, when the creator is found to have caused harm (moderation), or
  when the creator leaves or is suspended.
* T6: with no cooldown, the slot cycler earns 3,584 CP; with 14 days, 1,848;
  with 30, 1,200. The loyal fan, who never swaps, is unaffected at every
  value. A cooldown longer than 14 days adds little protection and more
  friction.

### 4.7 Duplicate and replay protection

Reuse what exists: a deterministic source key per member and post, a unique
index, a per-member advisory lock, the event id seen-set, and
`sim.unrewarded` so a refused award is never granted later. Qualified views
should be recorded server-side with the server's time; client timestamps are
never trusted. In the simulation, 7,647 replayed or resent events were all
refused (T5).

### 4.8 Caps

| Cap | B | C | Why |
|---|---|---|---|
| Rewarded posts per creator per day | 2 | none | Smooths bursts. |
| Rewarded posts per creator per week | 5 | 3 | The main fairness tool: stops a 12-posts-a-day creator being worth 100 times a weekly creator. |
| CP per member per day | 60 | none | Bounds volume farming across many creators. |
| CP per member per week | none | 250 | One number members can understand. |

Recommendation: per relationship and per member caps only. **Do not cap the
total CP a creator's fans can earn together**; that would penalize popular
creators' fans for the creator's popularity. Keep the M5 pattern (enforce or
observe, audited) so caps can be observed on staging before being enforced.

### 4.9 Anti-farming signals (review only, never automatic)

| Signal | Proposed rule (illustrative) | Simulated result (T7) |
|---|---|---|
| Slot cycling | 8 or more Clique removals within 30 days | Flags the replacer only. |
| Closed audience (collusion) | A creator with 15 or fewer qualified fans, each of whom depends on that cluster for 60% or more of their CP | Flags all 10 group accounts and all 3 group creators. |
| Reciprocal ring | Two accounts that each earn from the other's posts | Flags the group creators. |
| Low effort, high volume posting | More than 6 posts a day on average | Flags the excessive poster (a question, not a verdict: posting a lot is allowed). |
| Completionist pattern | 97% or more of eligible posts qualified across 10 or more creators | Flags the farmer and the replacer; not the genuine loyal fan. |

No false positives among 150 ordinary members and 40 ordinary creators in the
simulation. Real groups are less tidy than the simulated one (they would mix
in ordinary creators), so expect both misses and false positives in practice.
Signals are inputs to a person's review, with holds as the only tool, as in
Rules 1.1 section 8.

### 4.10 Reversals and appeals

Reuse `sim.reverse`: a hidden or removed post reverses its loyalty awards for
every member; a restoration returns them; a confirmed fraud finding reverses
the affected awards after review. Each reversal is a new row with a reason,
shown in the member's history, and appealable through the existing appeal
path. Reversals lower tier credit only when the qualified view itself is
found invalid, never because a creator's post was later removed (the fan did
nothing wrong).

### 4.11 Previously accumulated gam2-v1 points

See D06 (section 8). Recommended: keep them exactly as earned, labelled
"earned under Rules 1.1 (gam2-v1)" in the history; no conversion, repricing or
reset; they stay in the one CP balance and lifetime score, but no
relationship tier is seeded from them (everyone starts loyalty tiers at the
first tier on launch day).

### 4.12 Economics: 40:20:40 and the fan pool

* **Today the fan pool is one platform-wide pot**: 20% of net revenue from
  advertising shown with creators' content, shared at the monthly close
  across the points taking part. With the unified economy off (Production),
  contribution CP never enters it.
* **If loyalty CP shared the pool**, a member's share of every creator's ad
  revenue would follow how many Clique posts they view. That rewards volume
  and moves money towards members who follow busy creators. It also creates a
  money-like incentive to farm views, which telemetry cannot police (point 6
  of the summary).
* **Recommendation for the MVP: loyalty CP is recognition only; unified
  economy stays off.** Use the pilot to measure behaviour without a cash-like
  incentive.
* **Later options** (each a separate founder decision): (a) the existing
  pool-share model with loyalty CP, floating value, monthly settlement;
  (b) per-creator fan pools, where 20% of the revenue on one creator's content
  goes to that creator's Clique fans in proportion to their CP on that
  creator (aligned with "fans share in their creator's success", but small
  amounts and more complexity); (c) keep the pool separate from CP and fund
  a future marketplace from it.
* **No double funding.** Each CP can end in exactly one way: settled as a pool
  share (the existing `settled` row, unique per award) **or** spent in a
  marketplace, never both. A marketplace funded from the fan pool must spend
  the member's *settled allocation*, not issue a second claim on the same
  20%. A marketplace funded by merchants or by Splitpost's 40% is a different
  budget and must be shown as such.
* **Creators' 40% is unaffected.** Loyalty CP must never change a creator's
  share; otherwise creators would be paid per view and the incentive to post
  low-effort volume returns.

### 4.13 Future marketplace liability

* **Points are not money.** No fixed value, no cash conversion, no promise of
  partners (EC-01). Balances and mock offers are labelled Simulated.
* **Floating value bounds liability.** The existing design values a point at
  pool divided by points, so total value can never exceed the pool. A fixed
  redemption rate (for example "1,000 CP = $1") creates a liability equal to
  outstanding CP times the rate times the share members are expected to
  redeem. That needs a reserve, accounting review of breakage (points never
  redeemed may only be recognized as such with reliable history), and
  counsel review of expiry and consumer protection rules, which vary by
  province.
* **Scale check, hypothetical only:** at a hypothetical 0.1 cent per CP,
  configuration A's issuance (about 1,050 to 1,150 CP per active ordinary
  member a month) would be about $1.10 per member per month; B or C (about
  450 CP) about $0.45. If funded from a 20% fan pool, $0.45 needs about
  $2.25 of content advertising net revenue per active member per month. These
  are not proposals; they show why issuance should be fixed before any rate
  is ever discussed.

### 4.14 D05: should goal-aligned content outside the Clique earn CP?

The source recommends no extra award, private growth insights only.
**Assessed honestly, that is right for the MVP.**

| For awarding it | Against |
|---|---|
| Encourages members to explore content that serves their goals. | Eligibility would depend on AI labels; the source itself forbids AI-only financial eligibility (LR-07). Classification errors would become reward errors and appeals. |
| Helps new creators with no Clique fans yet (cold start). | Creators would be rewarded for keyword stuffing and goal-tagging ordinary posts; DI-05 forbids ranking on rewards, but rewards would still steer production. |
| | A reward history that shows "goal-aligned" earnings reveals private goals (PS-01) to anyone who sees the history, and to the member's own sense of being watched. |
| | It adds a second earning path to explain, cap and police, and dilutes "choose your Clique". |

Better tools for the same aims: private growth insights ("you explored 3
creators on your priorities this week"), Discover recommendations, and the
creator supply plan in WP4. Revisit after the pilot with real data.

### 4.15 Where the proposal adds unnecessary complexity or risk

1. **Four tiers per relationship times 25 relationships** gives a member up to
   25 different multipliers. Two or three tiers are enough to feel progress.
   The top tier at 8 weeks is invisible in a 60 day pilot anyway: nobody
   reached x3 in 60 days under A (T2), because week 8 is judged in week 9.
2. **Tiers without cadence normalization are unfair and gameable.** If the
   founder does not want the normalization logic, the honest alternative is
   no tiers at all: a flat base with a weekly per-creator cap.
3. **Paying for views** turns a private UX signal into a reward input: a
   privacy notice change, a Rules change (Rules 1.1 lists "opening a post" as
   0 CP), and an incentive to auto-scroll. Caps and review are the
   mitigation; there is no technical fix.
4. **Real-time CP plus weekly tiers** is fine; real-time *tier* changes are not
   needed and would cost more.
5. **The qualification target (2,500) and levels** were tuned to gam2-v1. Any
   new configuration changes how long they take; recalibrate prospectively in
   the same version rather than leaving a hidden schedule change.
6. **Streak mechanics and loss-framed messages** would be manipulative. Use
   grace and decay, and never notify about a tier at risk.

## 5. Simulation

### 5.1 Method

* **Deterministic.** The community is built from a seeded generator; every
  behavioural choice (does this member visit today, would they view this post)
  is a hash of the seed, member and post, so every configuration sees the
  same people making the same choices. Only the rules differ. The default
  seed is 20261203; `--seed` changes it.
* **Community:** 40 ordinary creators (cadence 1 to 14 posts a week), 150
  ordinary members (Clique of 3 to 15 creators, visiting on 15% to 90% of
  days, viewing 30% to 90% of eligible posts, 15% stop using the app at some
  point), plus the eight personas below. 168 member accounts hold a Clique.
* **Personas:**

| # | Persona | How it behaves |
|---|---|---|
| 1 | Genuine loyal fan | 10 creators (including the excessive poster and the once-a-week creator), visits 85% of days, views 80% of posts. |
| 2 | Quiet but consistent consumer | 5 creators (including the once-a-week creator), visits 3 fixed days a week, views 70% of posts. Never comments. |
| 3 | High volume farmer | The 25 busiest creators, visits daily, views every post at the minimum, replays each event 3 times and resends it once with a new id. |
| 4 | Frequent Clique replacer | Starts with the 25 busiest creators; every 3 days removes the 5 longest held and tries to add 5 others. Views every post. |
| 5 | Creator posting excessively | 12 posts a day. In the Clique of persona 1, persona 3 and a quarter of ordinary members. |
| 6 | Once-a-week creator | 1 post a week. In the Clique of personas 1, 2, 8 and 30% of ordinary members. |
| 7 | Coordinated group | 10 accounts whose Clique is 3 group creators (6 posts a day each); the 3 creators also hold each other in their Cliques; everyone views everything. |
| 8 | Member taking a 2 week break | Same Clique and habits as persona 1, absent on days 25 to 38. |

* **Configurations:** A-raw and A-norm are the source's illustrative values
  read literally (no caps, no grace, older posts eligible), with consistency
  as a raw count (3 posts viewed in a week) or as week-by-week coverage. B and
  C are the two alternatives (`scripts/loyalty-sim/configs.mjs`):

| Setting | A (source) | B (balanced) | C (simple) |
|---|---|---|---|
| Base | 4 | 4 | 4 |
| Tiers (credit weeks: multiplier) | 0: x1, 2: x1.5, 4: x2, 8: x3 | 0: x1, 2: x1.25, 4: x1.5, 8: x2 | 0: x1, 4: x2 |
| Consistency | raw (3 a week) or coverage per week | at least half of the latest posts (that week's, or the last 3) | at least half of the latest posts (that week's, or the last 3) |
| Grace and decay | none: a miss resets | 1 miss per 4 weeks free, then minus 2 credits | 2 misses per 6 weeks free, then minus 2 credits |
| Eligible posts | any within 7 days | published after joining, within 7 days | published after joining, within 7 days |
| Cooldown | 14 days, no free swaps | 14 days, 2 free swaps a month | 14 days, no free swaps |
| Caps | none | 2 a day and 5 a week per creator; 60 CP a day per member | 3 a week per creator; 250 CP a week per member |

### 5.2 Results

The tables below are the unedited output of `node scripts/loyalty-sim/run.mjs`.

Seed 20261203, 60 days, 168 member accounts holding a Clique, 45 creators.

#### T1. CP per persona over 60 days

| Persona | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| 1 Genuine loyal fan (10 creators, 85% of days, 80% of posts) | 5,360 | 5,476 | 1,398 | 1,128 |
| 2 Quiet consistent consumer (5 creators, 3 days a week, 70%) | 902 | 926 | 579 | 492 |
| 3 High volume farmer (25 busiest creators, every post, replays) | 15,614 | 15,648 | 3,584 | 2,232 |
| 4 Frequent Clique replacer (swaps 5 every 3 days) | 3,856 | 3,856 | 1,848 | 1,248 |
| 7 Coordinated group, per account (10 accounts, 3 creators) | 6,624 | 6,624 | 690 | 468 |
| 7 Coordinated group, per ring creator acting as fan | 4,416 | 4,416 | 460 | 312 |
| 8 Member taking a 2 week break (same Clique as 1) | 4,774 | 3,512 | 1,099 | 944 |
| Ordinary member, median of active background members | 1,278 | 1,151 | 656 | 584 |

#### T2. Multipliers on day 60 (open relationships)

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| Loyal fan's best multiplier | x2 | x2 | x1.5 | x2 |
| Loyal fan, on the once a week creator | x1 | x1 | x1.25 | x2 |
| Quiet consumer's best multiplier | x2 | x2 | x1.5 | x2 |
| Quiet consumer, on the once a week creator | x1 | x2 | x1.5 | x2 |
| Break member's best multiplier | x2 | x2 | x1.5 | x2 |
| Fans of the once a week creator above the first tier | 0% | 27.1% | 66.7% | 58.3% |
| Fans of the once a week creator, average multiplier | x1.00 | x1.22 | x1.28 | x1.58 |
| Fans of the excessive poster above the first tier | 76.9% | 48.7% | 56.4% | 53.8% |

#### T3. CP received by creators (earned by their fans on their posts)

| Creator | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| 5 Excessive poster (12 posts a day), total | 86,076 | 77,562 | 6,097 | 4,416 |
| 6 Once a week creator, total | 960 | 1,156 | 1,131 | 1,228 |
| 7 Ring creator (6 posts a day), average total | 26,496 | 26,496 | 2,760 | 1,872 |
| Ordinary creator, median total | 4,199 | 4,014 | 2,467 | 2,342 |
| Value of one Clique slot a week: excessive poster | 257.5 | 232.0 | 18.2 | 13.2 |
| Value of one Clique slot a week: once a week creator | 2.3 | 2.8 | 2.7 | 3.0 |
| Value of one Clique slot a week: ordinary creator (median) | 15.7 | 15.9 | 11.5 | 10.8 |
| Ratio, excessive to once a week slot | 110.4 to 1 | 82.6 to 1 | 6.6 to 1 | 4.4 to 1 |

#### T4. Concentration and issuance

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| Total CP issued in 60 days | 372,602 | 356,832 | 133,017 | 117,232 |
| Top 10% share, all accounts | 32.6% | 34.3% | 24.6% | 23.4% |
| Gini, all accounts | 0.47 | 0.49 | 0.36 | 0.35 |
| Top 10% share, ordinary members only | 29.3% | 31.1% | 23.5% | 22.5% |
| Gini, ordinary members only | 0.43 | 0.45 | 0.36 | 0.35 |
| Active members in the last 30 days | 149 | 149 | 149 | 149 |
| CP per active member per 30 days, mean (all) | 1,471 | 1,379 | 454 | 439 |
| CP per active ordinary member per 30 days, mean | 1,152 | 1,055 | 449 | 449 |
| CP per active ordinary member per 30 days, median | 844 | 646 | 373 | 380 |

#### T5. How much farming each configuration permits

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| Farmer CP as a multiple of the loyal fan | 2.9x | 2.9x | 2.6x | 2.0x |
| Coordinated group, total CP (13 accounts) | 79,488 | 79,488 | 8,280 | 5,616 |
| Share of all CP taken by farmer, replacer and group | 26.6% | 27.7% | 10.3% | 7.8% |
| Replacer: removals made | 80 | 80 | 82 | 80 |
| Replacer: additions refused by cooldown | 7 | 7 | 11 | 7 |
| Replacer: Clique size on the last day | 5 | 5 | 5 | 5 |
| Second awards for the same member and post | 0 | 0 | 0 | 0 |
| Replayed or resent events refused | 7,647 | 7,647 | 7,647 | 7,647 |

#### T6. Cooldown sensitivity (configuration B, other values unchanged)

| Cooldown days | 0 | 7 | 14 | 30 |
| --- | --- | --- | --- | --- |
| Replacer CP | 3,584 | 2,748 | 1,848 | 1,200 |
| Replacer additions refused | 0 | 4 | 11 | 15 |
| Replacer Clique size on the last day | 25 | 10 | 5 | 0 |
| Loyal fan CP (never swaps) | 1,398 | 1,398 | 1,398 | 1,398 |

#### T9. One safeguard at a time (configuration B with a single change)

| Variant | Once a week creator: fans above first tier | Quiet consumer on once a week creator | Loyal fan CP | Farmer CP | Replacer CP | Excessive to once a week slot | Farmer, replacer and group share |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B as specified | 66.7% | x1.5 | 1,398 | 3,584 | 1,848 | 6.6 to 1 | 10.3% |
| B, raw count (3 posts a week) | 0% | x1 | 1,346 | 3,576 | 1,848 | 8.5 to 1 | 10.2% |
| B, coverage judged week by week | 52.1% | x1.5 | 1,395 | 3,584 | 1,848 | 6.8 to 1 | 10.3% |
| B, coverage over a fixed 4 weeks (first draft) | 79.2% | x1.5 | 1,399 | 3,584 | 1,848 | 6.6 to 1 | 10.2% |
| B, no caps | 66.7% | x1.5 | 4,555 | 12,922 | 2,248 | 73.9 to 1 | 25.9% |
| B, older posts count after joining | 66.7% | x1.5 | 1,398 | 3,584 | 1,908 | 6.6 to 1 | 10.3% |

#### T7. Review signals raised (configuration B; for a person to review, never automatic)

| Account | Signals |
| --- | --- |
| 1 Genuine loyal fan | none |
| 2 Quiet consumer | none |
| 3 Farmer | S5 completionist |
| 4 Replacer | S1 slot cycling, S5 completionist |
| 5 Excessive poster | S4 high volume posting |
| 6 Once a week creator | none |
| 7 Group accounts flagged | 10 of 10 |
| 7 Group creators flagged | 3 of 3 |
| 8 Break member | none |
| Ordinary members flagged (false positives) | 0 of 150 |
| Ordinary creators flagged (false positives) | 0 of 40 |

#### T8. Longer horizon: 120 days, last 30 days only (steady state)

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| CP per active ordinary member per 30 days, mean | 1,668 | 1,417 | 524 | 511 |
| CP per active ordinary member per 30 days, median | 1,191 | 762 | 446 | 394 |
| Loyal fan's best multiplier | x3 | x3 | x2 | x2 |
| Fans of the once a week creator above the first tier | 0% | 41.7% | 60.4% | 52.1% |
| Top 10% share, all accounts | 35.5% | 39% | 25.2% | 24.1% |
| Share of all CP taken by farmer, replacer and group | 28.8% | 31.3% | 10.9% | 7.8% |

### 5.3 What the results show

* **Persona CP (T1).** Under A, the coordinated group's accounts out-earn the
  genuine loyal fan and the farmer earns about 3 times the loyal fan. Under
  B and C the group's accounts earn about half the loyal fan, and the
  farmer 2 to 2.6 times. The quiet consumer earns 41 to 44% of the loyal fan
  under B and C, against 17% under A: B and C reward consistency more and
  volume less.
* **Creator fairness (T3).** The excessive poster's fans earned 86,076 CP
  under A-raw against 960 for the once-a-week creator's fans. A Clique slot
  given to the excessive poster was worth 110 times a weekly creator's slot
  (A-raw), 83 times (A-norm), 6.6 times (B) and 4.4 times (C). The per
  creator weekly cap does most of this work (T9: without caps, B's ratio is
  73 to 1).
* **Cadence normalization (T2, T9).** With a raw count, 0% of the weekly
  creator's fans advance a tier. Week-by-week coverage lifts this to 27%
  (A-norm) or 52% (B variant), and the latest-posts rule to 67% (B) and 58%
  (C). The once-a-week creator's fans now progress as reliably as the
  excessive poster's (54 to 56% above the first tier).
* **Concentration (T4).** Top 10% share 33 to 34% and Gini 0.47 to 0.49
  under A; 23 to 25% and 0.35 to 0.36 under B and C.
* **Issuance and sustainability (T4, T8).** Ordinary active members receive
  about 1,050 to 1,150 CP a month under A, rising to 1,400 to 1,700 once tiers
  mature (120 days), and about 450 CP under B and C, rising only to
  about 510 to 525. For comparison, the pilot caps assessment modelled a
  casual gam2-v1 member at about 450 CP a month. B and C keep issuance at
  today's order of magnitude; A roughly triples it.
* **Farming (T5, T6, T9).** Caps matter more than tiers. Replays never award.
  The cooldown makes slot cycling self-defeating (the naive replacer ends with
  5 creators in its Clique), and the "published after joining" rule removes
  backlog harvesting.
* **Breaks (T1).** The break member lost 11% (A-raw), 36% (A-norm), 21% (B)
  and 16% (C) against the loyal fan; the absence was 23% of the days, but
  members catch up on posts still inside their 7 day window.
* **Time to qualification.** At the median ordinary member's simulated rate,
  2,500 CP takes about 3 months under A-raw and 6 to 7 months under B and C.
  The target needs a decision with the configuration.

### 5.4 Limitations

* Behaviour is assumed, not observed; members in the model do not change
  behaviour in response to rewards (except the scripted personas). Real
  members would.
* Views are modelled as a yes or no per post; the model cannot test the
  visibility thresholds in section 4.1. Those need staging telemetry.
* The coordinated group is deliberately simple. Real groups blend in ordinary
  activity and would be harder to flag.
* The 60 day horizon cannot show the 8 week tier; T8 adds a 120 day run.
* CP is not money in any of this; the fan pool is not modelled except as
  shares of CP.

## 6. Recommendation

1. Adopt the **structure** in section 4: relationship tiers on cadence
   normalized coverage of each creator's latest posts, credit with grace and decay,
   only posts published after joining, one award per member and post, a slot
   cooldown with safety exceptions and no transfer, per relationship and per
   member caps, review-only signals.
2. Start staging with **configuration C** (simplest, lowest farming share,
   fairest to low-frequency creators), keeping B's gentler ladder as the
   alternative if the founder wants members to see a first step within
   2 to 3 weeks.
3. Keep loyalty CP **recognition only** (unified economy off) for the MVP;
   decide pool participation after the pilot.
4. Do not publish Rules 1.2 / gam2-v2. Draft Rules 1.3 for the loyalty model
   together with the privacy notice change that views now count for CP.
5. Keep Production rewards paused until the loyalty model is accepted on
   staging and Rules 1.3 is published.

## 7. Cost and schedule (estimate)

| Work | Estimate (engineering days) |
|---|---|
| Versioned loyalty config table, new rule version, action row | 2 to 3 |
| Server-recorded qualified views (text and photo) and client reporting on top of `ViewTracker` | 3 to 4 |
| Video: loyalty threshold on existing sessions | 1 |
| `sim.award_loyalty`: eligibility, tiers computed on award, caps, unrewarded reasons | 3 to 4 |
| Clique cooldown, removal reasons, safety exceptions | 2 |
| Member screens: per-creator tier, cooldown and caps copy, UX-41 feedback reuse | 3 to 5 |
| Founder view: config, issuance, concentration, signals (extend `sim.integrity_scan`) | 2 to 3 |
| Database tests, unit tests, browser journey, staging acceptance evidence | 3 to 4 |
| **Total** | **about 19 to 26 days**, 4 to 6 calendar weeks with review |

Not included: counsel review of Rules 1.3 and the privacy notice, and any
marketplace work (deferred by the source).

## 8. Founder decisions

### D04 Loyalty values (base, tiers, cadence, grace, caps, cooldown, reversals)

| Option | Effect |
|---|---|
| 1. Approve the source's illustrative values as written (A) | Simplest to state; in simulation: abusive share 27%, issuance about 2.5 times B or C, group accounts out-earn genuine fans, weekly creators' fans cannot advance on raw counts. |
| 2. Approve configuration B | Balanced; visible first step at 2 weeks; more settings to explain. |
| 3. Approve configuration C | Simplest of the safe options; first step at 4 weeks. |
| 4. **Approve the structure now, values after a staging run (recommended)**, starting staging with C | Engine and tests proceed; values tuned with real telemetry. |

* **Rationale:** the structure, not the exact numbers, determines fairness and
  abuse resistance (T9).
* **Risks:** tuning drags on; mitigate with a fixed 2 to 4 week staging window
  and a decision date.
* **Cost and schedule:** section 7; values change by inserting a config row,
  no code.
* **Can implementation proceed before the decision?** Yes. Build the engine
  with the config table and C as the default staging row, behind a switch,
  on staging only.

### D05 Goal-aligned content outside the Clique

| Option | Effect |
|---|---|
| 1. **No CP; private growth insights only (recommended, as the source proposes)** | No AI-based financial eligibility; no goal leakage through rewards. |
| 2. A small flat CP for goal-aligned Discover views, capped | Adds an earning path driven by classification; keyword stuffing incentive. |
| 3. A multiplier for goal-aligned Clique posts | Same problems, inside the Clique. |

* **Rationale and risks:** section 4.14.
* **Cost:** option 1 needs only the insights in WP6; options 2 and 3 add about
  3 to 5 days plus classification appeals.
* **Can implementation proceed?** Yes; option 1 needs nothing in WP5.

### D06 Legacy transition (gam2-v1, gam2-v2, existing points, qualification, revenue obligations)

| Option | Effect |
|---|---|
| 1. **Keep legacy CP as earned, labelled by rule version, in the one balance; no conversion; tiers start fresh (recommended)** | No retroactive change (Rules 1.1 section 11: changes apply going forward only). |
| 2. Show legacy CP as a separate "earlier points" figure | Clear, but two numbers against "one currency". |
| 3. Convert legacy CP at a published ratio, with notice | Complex, invites disputes, no benefit. |
| 4. Reset legacy CP | Retroactive; conflicts with Rules 1.1 and EC-03 ("preserve existing ledger history"). Not recommended. |

Also under D06:
* **gam2-v2 and Rules 1.2:** do not publish; supersede with Rules 1.3.
* **Qualification (2,500) and levels:** recalibrate in the loyalty version,
  prospectively; qualifications already recorded stay.
* **Creator and fan revenue obligations:** none exist (everything is
  simulated, advertising is off, the pool is 0); the 40:20:40 split stays the
  baseline.
* **Risks:** small. At the last record only the founder and test accounts hold
  membership, so legacy balances are small; the UX-48 preflight shows exact
  counts.
* **Cost:** about 1 day (history labels and copy).
* **Can implementation proceed?** Yes; option 1 needs no data change.

## 9. UX-48: resuming gam2-v1 on member Production to demonstrate points

**Plainly: yes, it conflicts with the revised strategy. UX-48 is recorded as
superseded by the revised loyalty strategy: not completed and not
abandoned.** Its underlying requirement, immediate, server-confirmed points
recognition, carries over as a mandatory requirement of the loyalty model
(W8, item E3, which also shows where it is met). The UX-48 plan
(`docs/sp-ux-002/UX-48-POINTS-ACTIVATION.md` on
`origin/claude/sp-ux-002-points-activation`) would resume issuance under
gam2-v1, which rewards saves, comments, reposts and shares with a Clique x5
after 24 hours. SP-MVP-EXT-001 replaces exactly that: LR-02 stops those actions
stacking rewards, and LR-08 stops raw reposts and shares earning. Resuming it:

* demonstrates and trains expectations on the model being retired;
* creates new gam2-v1 ledger rows that D06 then has to explain;
* would need Rules 1.2 work (or a decision to run under 1.1) that is now moot;
* is low financial risk (economy off, members limited to founder and testers),
  but gives evidence about the wrong product.

**Recommended instead:** keep Production paused. If the founder wants to see
the live points feedback (UX-41) now, use staging, where gam2-v1 already runs.
Then build the loyalty engine behind a switch on staging and run the release
acceptance journeys there (quiet fan earning, duplicate rejection, tier
advancement, low-frequency creator fairness, cooldown, immediate balance
update), with the simulation as the reference for expected behaviour.
Production activation follows founder acceptance of those journeys and
Rules 1.3.

## Appendix: running the simulation

```sh
node scripts/loyalty-sim/run.mjs                 # the tables above (seed 20261203)
node scripts/loyalty-sim/run.mjs --seed 42       # another community, same rules
node scripts/loyalty-sim/examples.mjs            # the worked examples
node --test scripts/loyalty-sim/*.test.mjs       # engine tests
```

Files: `engine.mjs` (award engine), `configs.mjs` (A-raw, A-norm, B, C),
`world.mjs` (community and behaviour), `metrics.mjs` (Gini, top 10%, signals),
`run.mjs` (tables), `examples.mjs` (the worked examples),
`loyalty-sim.test.mjs` (15 tests: reproducibility,
one award per post, replays, own content, eligibility window, published
after joining, capacity 25, cooldown, safety exceptions, free swaps, cadence
normalization, neutral weeks, grace and decay, no transfer on rejoining,
caps, rounding, concentration measures, the latest-posts window, reproducible
worked examples).
