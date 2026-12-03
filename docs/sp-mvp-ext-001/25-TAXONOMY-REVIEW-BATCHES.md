# 25. Taxonomy review batches (tx-0.2)

SP-MVP-EXT-001 round 3, stream T, with the follow-up on direction section 5:
which of the 149 pending mappings a meaningful pilot actually needs. This is a
review package only. It approves nothing and changes no database object.

The machine-readable file is `taxonomy-review/review-batches.tx-0.2.json`. It
is generated from the seeds and the pilot cohort model
(`taxonomy-review/pilot-cohort.json`) by
`node scripts/taxonomy/review-batches.mjs --write`, and checked by:

* `--check`;
* `scripts/taxonomy-review-batches.test.mjs`;
* `scripts/taxonomy-coverage.test.mjs`, which covers the coverage computation;
* `scripts/db/taxonomy-review-test.sh`, which checks it against the database
  after the real seeds are loaded.

**No mapping has been approved.** All 149 stay `pending_human_review`, and
pending mappings are never served. That holds for `taxonomy.usable_mappings`,
`app_taxonomy`, Discover's targets and the classifier snapshot (tests 078 and 590).

**The founder accepted this prioritisation, not the mappings.** The 15 launch
dependencies are set out for decision one by one in doc 30
(`30-PRIORITY-MAPPINGS-REVIEW.md`). The remaining 134 are deferred unless
actual pilot demand establishes a need.

**The cohort is modelled supply, not confirmed recruitment.** The eight
archetypes below are assumptions for planning, not creators who have agreed to
join. The pilot target is 20 to 30 creators, introduced in phases. Later
recruitment should target the supply gaps: relationships, marriage, parenting,
health, fitness, emotional wellbeing, lifestyle and community. Every coverage
figure here must be recalculated once the actual cohort is confirmed. Update
`taxonomy-review/pilot-cohort.json`, then run:

```
node scripts/taxonomy/review-batches.mjs --write
node --test scripts/taxonomy-coverage.test.mjs scripts/taxonomy-review-batches.test.mjs
```

The tests pin today's figures, so they will fail until those figures are
updated to the new cohort. The same note is in the batch file
(`pilot_plan.cohort.note`) and the cohort file (`recruitment_note`).

## 1. The answer in brief

* **The minimum set is 15 mappings, which is 10% of the 149.** With those 15,
  every aspiration the modelled pilot cohort can serve gets at least one
  relevant route. The other 134 add nothing to that.
* **Coverage (95 member priorities):**

  | Mappings in use | At least 1 route | At least 2 routes (headline) | At least 3 routes |
  | --- | --- | --- | --- |
  | Served today (587) | 23 (24%) | 17 (18%) | 6 (6%) |
  | Plus the minimum set (15) | 63 (66%) | 44 (46%) | 24 (25%) |
  | Plus the depth set (7 more) | 63 (66%) | 50 (53%) | 24 (25%) |
  | Plus all 149 | 63 (66%) | 50 (53%) | 28 (29%) |

  The minimum set gives everything the 149 can give at one route. With the
  depth set (22 mappings in all), it gives everything the 149 can give at two
  routes. The other 127 add a third route for 4 aspirations and nothing else.
* **Tiers.** 15 mappings are launch dependencies. 41 can follow during the
  pilot, and 7 of those (the depth set) come first. 93 can wait, because
  nothing reads them today.
* **What goes to the founder first:** package P-L1, one mapping,
  `dim.relationships explores top.family_life`. It is worth 12 aspirations at
  one route. Then P-L2 money (5 mappings) and P-L3 faith (7 mappings).

## 2. Method

### 2.1 The pilot cohort (a model, with assumptions)

Eight creator archetypes, one per seeded or planned creator subject. They stand
for wave 1 ("pilot creator wave 1", docs/PILOT-ACCESS.md) and are not real
people. Each is given the taxonomy topics its source names:

| Archetype | Source | Topics |
| --- | --- | --- |
| Faith and spiritual growth | Landing use case "Faith & Spirituality" | faith, prayer and study, purpose and values, character, wisdom |
| Personal development | Landing use case "Personal Development" | habits, confidence, mindset, reflection, decision-making, gifts |
| Business and entrepreneurship | Landing use case "Business & Entrepreneurship" | starting a business, sales, running a business, side income, leadership |
| Money and careers | Previews: Chris, plus the Budgeting and Investing specialties | personal finance, budgeting, paying off debt, saving, investing basics, money and family, career growth, job search |
| Family life | Previews: Noor, plus the Family life specialties | family life, parenting, blended families, celebrations, home living |
| Everyday cooking | Previews: Priya | food and cooking, nutrition |
| Everyday comedy | Previews: Eli | comedy, personal stories |
| Practical career skills | The integrated journey's creator | career growth, learning, leadership, working with others |

Assumptions:

* A subject given at interest level is narrowed to the topics its source
  names. A whole interest is never assumed.
* Sensitive subjects are included where a source names them.
* Changing the cohort file changes every number here. The tests pin the current
  ones.

### 2.2 Coverage

* **A priority** is any active aspiration a member can choose: 95 of them,
  leaving out the "Other or not sure" domains. Where an aspiration needs
  consent, the consent is taken as given.
* **A relevant route** is a Discover aspiration route to a topic at least one
  pilot creator publishes on. The route runs leads_to, then needs, then maps_to,
  and must land inside the life area's `explores` context, exactly as in
  `discover.member_targets` (including the consent gate integration 3 added).
  I cross-checked this on a local database with the real seeds loaded. The
  same joins over `taxonomy.mappings` give exactly the 103 aspiration and topic
  pairs the model computes from the 587 served mappings, and
  `taxonomy.usable_mappings()` returns 587.
* **Not counted as relevant routes:**
  * Routes that leave the context. Discover counts them only when a post also
    carries the life area's anchor (the context rule).
  * Problem routes. Discover does not read them (D-8).
  * `in_dimension`, `relates_to` and `typical_purpose`. No code in Discover or
    classification reads them; I checked the migrations.
* **Coverage** is the share of priorities with at least N relevant routes. I
  report N = 1, 2 and 3, and use N = 2 as the headline.

### 2.3 Minimum set, depth set and ranking

* **The minimum set** is the smallest irreducible set that gives every
  aspiration the cohort can serve its first relevant route. It is found by
  removing mappings one at a time, most sensitive first. Among equals, a
  mapping into a topic no pilot creator covers goes first, so a less sensitive
  or better supplied alternative is kept where one exists. The test removes
  each of the 15 in turn and shows an aspiration losing its only route.
* **The depth set** is the smallest further set that brings those aspirations
  to two routes.
* **Review effort per mapping** is the route weight multiplied by a
  sensitivity factor:
  * Route weights: founder batch 0.5, founder individual 1, founder with
    counsel 2, delegate 0.25.
  * Sensitivity factors: standard 1, elevated 1.5, high 2.
  * These weights are assumptions. They are in the JSON file.
* **Ranking.** Packages are taken in tier order. Within a tier, they are
  ranked greedily by gain per effort: the gain is the number of priorities
  newly covered at N = 1, 2 and 3 combined, counted after the packages ranked
  before.

## 3. Launch dependencies (15 mappings, all high, founder)

Each one below:

* **Technical requirement.** Discover counts an aspiration's topics only
  inside its life area's context, and only an `explores` mapping sets that
  context. Without the mapping, the only path from the aspiration to a topic
  the cohort covers is broken. Without context, Discover falls back to the
  life area's own topics for that member.
* **Business requirement.** The named aspirations get no relevant route,
  although a pilot creator publishes on their topics. The JSON file names the
  topics and creators for each mapping.
* **Privacy requirement.** None of the 15 is needed for privacy. All are high,
  so the founder decides each in person. Each is served only to members who
  chose the aspiration (with consent where needed) and is never inferred.

| Package | Mapping | Aspirations that otherwise get no route |
| --- | --- | --- |
| P-L1 Relationships and family | `dim.relationships explores top.family_life` | 13 relationship and family aspirations (Noor's family topics) |
| P-L2 Money | `dim.finances explores top.side_income` | all 13 money aspirations (Chris and the business creator) |
| | `goal.finances.debt_budgeting.pay_off_debt leads_to out.debt_free`, `out.debt_free needs cap.budgeting` | Pay off debt |
| | `goal.finances.money_together.same_page leads_to out.financial_teamwork`, `out.financial_teamwork needs cap.money_conversations` | Get on the same page about money with my partner or family |
| P-L3 Faith | `dim.purpose_faith explores top.reflection_journaling` | all 12 purpose and faith aspirations (faith and growth creators) |
| | four `leads_to` (grow, rhythm, explore, discernment), plus `out.spiritual_growth needs cap.reflection` and `out.spiritual_curiosity needs cap.reflection` | Grow in my faith; Build a steady rhythm of prayer, reflection or study; Explore questions of faith; Grow in discernment |
| P-L4 Health | `dim.health explores top.nutrition` | Eat well without the stress; Plan and cook healthier meals (Priya) |
| P-L5 Trust | `goal.relationships.marriage.trust leads_to out.deeper_connection` | Build trust and closeness |

Notes for the founder:

* **Faith's first route needs no faith topic mapping.** It runs through
  reflection (`cap.reflection`, a personal growth topic). The faith topics
  themselves (`top.faith_spirituality`, `top.spiritual_practices`) arrive with
  the depth set.
* **The life-area context mapping is a choice of one.** Any `explores` mapping
  into the same interest opens the same context. The computation kept the
  least sensitive, best supplied one, for example side income rather than
  paying off debt.
* **P-L5 is a launch dependency by the rule, but its case is the weakest.** It
  serves one aspiration and needs counsel (special category). If counsel is
  not ready, the founder can let "Build trust and closeness" fall back to the
  Relationships topics at launch and move P-L5 to follow-up. Nothing else
  depends on it.

## 4. Review packages, ranked

| Rank | Package | Mappings | From batches | Gain (≥1 / ≥2 / ≥3) | Effort | Gain per effort | Coverage after (≥1 / ≥2) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | P-L1 relationships and family | 1 | T-B07 | 12 / 8 / 7 | 2 | 13.5 | 35 / 25 |
| 2 | P-L2 money | 5 | T-B05, T-B07 | 13 / 10 / 5 | 10 | 2.8 | 48 / 35 |
| 3 | P-L3 faith | 7 | T-B04, T-B07 | 12 / 8 / 6 | 14 | 1.86 | 60 / 43 |
| 4 | P-L4 health | 1 | T-B07 | 2 / 0 / 0 | 2 | 1 | 62 / 43 |
| 5 | P-L5 trust (counsel) | 1 | T-B03 | 1 / 1 / 0 | 4 | 0.5 | 63 / 44 |
| 6 | P-F1 depth: faith | 4 | T-B04, T-B07 | 0 / 4 / 0 | 8 | 0.5 | 63 / 48 |
| 7 | P-F2 depth: money | 3 | T-B05 | 0 / 2 / 0 | 6 | 0.33 | 63 / 50 |
| 8 | P-F3 faith (third routes) | 6 | T-B04, T-B07 | 0 / 0 / 4 | 12 | 0.33 | 63 / 50 |
| 9 to 14 | P-F4 health explores, P-F5 health information (clinical boundary), P-F6 relationships explores, P-F7 money, P-F8 trust and cultural community (counsel), P-F9 wellbeing and support | 28 | T-B02, T-B03, T-B05, T-B06, T-B07 | 0 | 58 | 0 | 63 / 50 |
| 15 to 18 | P-W1 health information prior, P-W2 classifier priors, P-W3 life-area tags, P-W4 problem routes | 93 | T-B01, T-B02, T-B08 to T-B11 | 0 | 139.5 | 0 | 63 / 50 |

Ranks 9 to 14 change no coverage for this cohort. They become relevant as the
cohort grows into their topics, such as sleep, fitness, dating, friendship and
caregiving. They also matter when classification's derived outcomes and
capabilities are turned on (B2, `classification_outcomes`): `needs` and
`maps_to` feed those. P-F9 still needs the support signposting of doc 09
section 8 in place.

### 4.1 Can wait (93): no reader today

These relations are not used by Discover or classification:

* problem routes (T-B01, 38: `served_by` and `discussed_in`, D-8);
* life-area tags (T-B08 to T-B10, 50: `in_dimension` and `relates_to`);
* classifier priors (T-B11, plus one T-B02 prior, 5 in all: `typical_purpose`).

Approving them changes nothing a member sees. Revisit each group only when a
feature that reads it is built.

### 4.2 Aspirations the 149 cannot serve for this cohort

32 aspirations get no relevant route even with all 149 approved: all of
community, most of health and lifestyle, dating, friendship and caregiving.
That is a gap in creator supply, not in review. These aspirations still get
their life area's topics in Discover. The JSON lists them under
`no_relevant_route_even_with_all`.

## 5. Where the 149 come from

| Source | Count |
| --- | --- |
| Mappings the seeds list as pending (declared review reason) | 99 |
| Structural relations the loader derives that touch a high sensitivity node (49 `in_dimension`, plus the faith background `relates_to`) | 50 |
| **Total pending** | **149** |

By effective sensitivity (the higher of the mapping's own tier and either end's
tier): standard 0, elevated 5, high 144.

The served count is 587. It was 586 at integration 2, before the Ask purpose
became active and `shr.conversations serves pur.ask` became usable. No
Discover route reads that mapping, so coverage is unaffected.

## 6. The original batches (review units, unchanged)

The batches stay as the review units. Each mapping in the JSON now also
carries its pilot tier, whether it is in the minimum set, and the reason. Each
batch carries its coverage gain, both on its own and on top of the launch
dependencies.

| Batch | Count | Criteria | Route | Pilot tiers | Gain alone (≥1 / ≥2) |
| --- | --- | --- | --- | --- | --- |
| T-B01 Problem routes | 38 | `served_by` or `discussed_in` from a problem node | Founder, deferred (D-8) | 38 wait | 0 / 0 |
| T-B02 Health near the clinical boundary | 5 | declared reason "close to the clinical safety boundary" | Founder, one by one (CI-06) | 4 follow-up, 1 wait | 0 / 0 |
| T-B03 Trust and intimacy, cultural community | 3 | aspiration route touching Trust & intimacy, Build trust and closeness, or cultural community | Founder with counsel | 1 launch, 2 follow-up | 0 / 0 |
| T-B04 Faith and spiritual growth | 14 | aspiration route touching faith, spiritual practice or discernment | Founder, one by one | 6 launch, 8 follow-up | 0 / 0 |
| T-B05 Money stress and debt | 8 | aspiration route touching debt or financial teamwork | Founder, one by one | 4 launch, 4 follow-up | 0 / 0 |
| T-B06 Emotional wellbeing and support | 12 | remaining aspiration routes | Founder, one by one, with signposting | 12 follow-up | 0 / 0 |
| T-B07 Topics a sensitive life area explores | 15 | `explores` from a high life area | Founder, one by one | 4 launch, 11 follow-up | 33 / 26 |
| T-B08 Life-area tags, standard topics | 17 | `in_dimension`, standard topic | Founder, as a batch | 17 wait | 0 / 0 |
| T-B09 Life-area tags, elevated topics | 25 | `in_dimension`, elevated topic | Founder, as a batch | 25 wait | 0 / 0 |
| T-B10 Life-area tags, high topics, faith background | 8 | `in_dimension` on a high topic; `bkg.faith_values relates_to per.faith_based` | Founder, one by one | 8 wait | 0 / 0 |
| T-B11 Classifier priors for grief and faith | 4 | `typical_purpose` on a high topic | Founder, as a batch | 4 wait | 0 / 0 |

Only T-B07 moves coverage on its own: no aspiration route counts without its
life area's context. On top of the launch dependencies, no single batch adds
more than 0 / 2 (T-B05). The packages above therefore cut across batches. For
example, faith's depth needs a T-B07 `explores` mapping together with T-B04's
mappings.

## 7. Delegated review (proposed, unchanged)

20270112000000 adds delegated review behind the switch
`taxonomy_delegated_review`, created OFF:

* A founder-appointed delegate decides **standard** mappings only, with a
  recorded reason.
* Each decision is recorded with the delegate as reviewer.
* Anything elevated or high is refused (`escalate_to_founder`).
* Since integration 3, `app_features` names the switch.

**None of the 149 can be delegated:** every one is elevated or high. A delegate
can only prepare reasons for founder batches.

## 8. T-B03: the Discover precondition is met

Integration 3 (20270112000000) changed `discover.member_targets`. It now
reaches a consent-required aspiration through a broader life area or domain
only when the member has an active consent to that life area. Approving a
T-B03 mapping can therefore no longer leak to members who did not consent.
Counsel's view on special category data still comes first.

## 9. Questions for the founder

1. Review P-L1 to P-L4 (14 mappings) for launch. Should P-L5 (trust, with
   counsel) be in the launch set, or fall back at launch?
2. Confirm that the 93 "can wait" mappings stay pending until a feature reads
   them.
3. Is the cohort model right? It drives every number here; the eight
   archetypes and their topics are in `pilot-cohort.json`.
4. Cultural communities (`top.cultural_communities`) is elevated, so it can
   appear in an opted in creator's observed summary. Should it be raised to
   high (a new taxonomy release)?
