# 30. Priority mappings: founder review pack (tx-0.2)

Status: **for founder decision. Nothing here is approved.** The founder accepted
the review prioritisation in doc 25, not the mappings themselves. All 15 below
are still `pending_review`, and Discover still ignores them. This pack is docs
only. It changes no migration, seed or database.

How to use it: work through sections 2 to 6 in order and tick one box per
mapping. An approval takes effect only when it is recorded through the review
path in 20270112000000 (reviewer, date and reason), in a later migration or
review run. Ticking a box here does not do that.

Sources: `docs/sp-mvp-ext-001/taxonomy-review/review-batches.tx-0.2.json`
(`pilot_plan.launch_dependencies`), the tx-0.2 seeds, the pilot cohort model
(`taxonomy-review/pilot-cohort.json`) and `discover.member_targets` as defined
in 20270112000000. The figures come from `scripts/taxonomy/coverage.mjs` and
are pinned by `scripts/taxonomy-coverage.test.mjs`.

## 1. What you are deciding and why these 15

Discover matches an aspiration to a creator through a chain. The focus area
`leads_to` an outcome, the outcome `needs` a capability, the capability
`maps_to` a topic, and the topic has to sit inside the life area's context.
The context is the set of interests holding a topic that the life area
`explores`. A capability that lands outside the context never counts as an
aspiration match. That is the context rule.

With only the 587 served mappings, 23 of the 95 priority aspirations have at
least one relevant route for the modelled cohort. These 15 mappings are the
smallest set that brings it to 63. That is every aspiration the cohort can
serve at all. Taking out any one of them loses at least one aspiration. The
other 134 pending mappings add depth at most (doc 25, section 4).

| Order | Package | Mappings | Aspirations opened | Modelled archetypes |
| --- | --- | --- | --- | --- |
| P-L1 | Relationships and family | 1 | 13 | Family life (Noor) |
| P-L2 | Money | 5 | 13 | Money and careers (Chris), Business |
| P-L3 | Purpose and faith | 7 | 12 | Personal development, Faith |
| P-L4 | Health | 1 | 2 | Everyday cooking (Priya) |
| P-L5 | Trust (counsel) | 1 | 1 | Family life (Noor) |

The archetypes are modelled supply, not confirmed recruitment (section 8).

Every one of the 15 is declared **high** and is effective **high**. The
effective tier is the higher of the two nodes' tiers. A mapping is never
treated as less sensitive than its most sensitive end.

### 1.1 Protections that apply to every mapping here

The examples below refer to these by letter.

* **(A) Labels, not words.** Discover reads a post's accepted or confirmed
  topic labels only (`discover.post_labels`, 20270111000000). It never reads
  post text. A post that merely mentions debt, prayer or marriage matches
  nothing unless the post is labelled with that topic.
* **(B) Express consent.** All four life areas here (Relationships, Money,
  Purpose & faith, Health) are high. Every aspiration under them needs an
  active express consent to that life area. Without it the focus area cannot
  be stored (`focus.require_high_consent`) and Discover skips it
  (`discover.focus_consents` in `discover.member_targets`). Withdrawing the
  consent removes the selections. Pausing personalisation empties the reader.
* **(C) Goal eligibility.** Purposes such as Ask ("Asking for ideas or help")
  and Connect have `goal_eligible: false`. They never become an aspiration a
  member can hold. A post written to ask for help about debt or faith gives
  its reader no aspiration.
* **(D) The context rule.** Described above. It is what keeps a capability
  shared across life areas from pulling in creators from an unrelated one.
* **(E) Generic explanations.** When the matched node is high, the member's
  own explanation reads "Picked for what matters to you", with no label
  (`discover.explain`, `explain_sensitive_generic` on). Otherwise it names the
  topic matched, never the aspiration behind it.
* **(F) Pending is never served.** Until a mapping is approved, Discover and
  `taxonomy.usable_mappings()` ignore it (tests-local 570, section 7b).
* **(G) Nobody else sees it.** Section 7.

## 2. P-L1 Relationships and family

### 2.1 `dim.relationships explores top.family_life`

| | Source | Destination |
| --- | --- | --- |
| Id | `dim.relationships` | `top.family_life` |
| Member label | Relationships | Family life |
| Kind | life area (dimension) | topic, in interest Family (`int.family`) |
| Tier | high | elevated |

Relation: `explores`, strength core. Effective tier: **high**.

**Rationale.** The Relationships life area explores no topic in the Family
interest today, so no capability that lands in Family counts for it. Adding
this one mapping puts the Family interest in context: Parenting, Child
development, Family life, Home & everyday living, Babies & early years,
Parenting teens, Blended & step families and Caregiving. That opens 13
aspirations: Communicate better with my partner; Feel closer and more
connected; Build a stronger bond with my kids; Create calmer family routines;
Understand what my child needs at each stage; Handle disagreements with
friends well; Get along better with family; Prepare for marriage; Build trust
and closeness (with P-L5); Stay close to my kids through the teenage years;
Enjoy and navigate the early years; Lead my family with confidence; Help our
blended family feel like one. The Family life archetype (Noor) serves them
through Family life, Parenting, Blended & step families and Home & everyday
living.

**Privacy implications.** It touches family and parenting, so it is
inferential about home life. Discover also starts showing the member Family
life as a "dimension" route and the Family interest as context. The member's
explanation names the topic matched (elevated, so named, for example "Family
life"), never their aspiration. Caregiving and the early years sit in the same
context, and nothing extra is inferred about the member from that. Discover
computes on read and stores nothing.

**Appropriate matching.**
1. A member with consent to Relationships who chose "Create calmer family
   routines" is shown Noor's posts labelled Family life or Parenting.
2. A member who chose "Help our blended family feel like one" is shown posts
   labelled Blended & step families.
3. A member who chose "Build a stronger bond with my kids" is shown a
   Parenting post, explained as "Parenting", with nothing about their goal.

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a comedy post that jokes about "my kids" but is labelled
   Comedy is not matched to the parenting aspiration.
2. No consent (B): a member who never gave express consent to Relationships
   cannot store "Prepare for marriage", and Discover never reaches it, even if
   they follow Noor.
3. Context rule (D): "Build trust and closeness" needs Building trust, which
   also maps to Workplace relationships (Career). That topic is outside the
   Relationships context, so a careers creator is never an aspiration match
   for it.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

## 3. P-L2 Money

The five mappings together open all 13 money aspirations. 3.1 is the
dependency for the other four, which add the two aspirations whose chain is
missing.

### 3.1 `dim.finances explores top.side_income`

| | Source | Destination |
| --- | --- | --- |
| Id | `dim.finances` | `top.side_income` |
| Member label | Money | Side income |
| Kind | life area | topic, in interest Money (`int.money`) |
| Tier | high | standard |

Relation: `explores`, strength core. Effective tier: **high**.

**Rationale.** Money explores no topic in the Money interest today, so its
capability chains all fall outside context. This puts the Money interest in
context and opens all 13 money aspirations: Pay off debt; Build a budget that
works for me; Build savings I can rely on; Learn the basics of investing; Earn
more; Start a side income; Get on the same page about money with my partner or
family; Teach my kids about money; Understand money better; Build wealth over
the long term; Prepare for retirement; Work toward financial independence;
Build a steady, sustainable income. Pay off debt and Get on the same page also
need 3.2 to 3.5. They are served by the Money and careers archetype (Chris)
and the Business archetype (Budgeting, Saving, Investing basics, Personal
finance basics, Money & family, Side income, Starting a business, Sales &
marketing).

**Privacy implications.** Money is high: debt and money stress are sensitive.
Side income itself is standard, so a match through it is explained as "Side
income". The context also holds Paying off debt (high), and a match there is
explained generically (E). Advertisers never learn the member chose a money
aspiration (section 7). Note that ads' own sensitive guard covers faith and
wellness topics, not money. Ads still never see member focus, so that guard is
not what protects money here.

**Appropriate matching.**
1. A consenting member who chose "Start a side income" is shown posts labelled
   Side income or Starting a business.
2. A member who chose "Learn the basics of investing" is shown posts labelled
   Investing basics.
3. A member who chose "Build a budget that works for me" is shown Budgeting
   posts, explained as "Budgeting".

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a cooking post about "meals on a budget" labelled Food &
   cooking is not matched to Pay off debt.
2. No consent (B): without express consent to Money, no money aspiration is
   stored or used, however much the member reads about money.
3. Goal eligibility (C): a member who posted asking for budgeting help (Ask)
   does not gain a money aspiration from it.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 3.2 `goal.finances.debt_budgeting.pay_off_debt leads_to out.debt_free`

| | Source | Destination |
| --- | --- | --- |
| Id | `goal.finances.debt_budgeting.pay_off_debt` | `out.debt_free` |
| Member label | Pay off debt | Being debt free |
| Kind | focus area (aspiration) | outcome |
| Tier | high | high |

Relation: `leads_to`, strength core. Effective tier: **high**.

**Rationale.** "Pay off debt" has no outcome today, so it reaches nothing.
With 3.3 and 3.1 it reaches Budgeting through Being debt free, served by Chris.
It opens one aspiration, Pay off debt.

**Privacy implications.** Both ends are high. Debt is among the most
sensitive things a member can tell us. The match itself lands on Budgeting
(elevated), so the member sees "Budgeting", never "debt". Nobody else sees
either (section 7).

**Appropriate matching.**
1. A consenting member who chose "Pay off debt" is shown Chris's posts
   labelled Budgeting.
2. The explanation reads "Budgeting". "Debt" never appears on screen.

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a post titled "how I got out of debt" that the classifier
   or the creator labelled only Personal stories is not matched.
2. No consent (B): a member who follows Chris but gave no Money consent is
   never treated as wanting to pay off debt.
3. Pending (F): until this is approved, Pay off debt reaches no creator, even
   with consent.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 3.3 `out.debt_free needs cap.budgeting`

| | Source | Destination |
| --- | --- | --- |
| Id | `out.debt_free` | `cap.budgeting` |
| Member label | Being debt free | Budgeting |
| Kind | outcome | capability |
| Tier | high | elevated |

Relation: `needs`, strength strong. Effective tier: **high**.

**Rationale.** It completes the 3.2 chain. Budgeting maps to the Budgeting
topic in the Money interest, which is in context once 3.1 is approved. Opens
Pay off debt. Served by Chris.

**Privacy implications.** As 3.2. It also reaches the Budgeting topic only
for a member whose outcome is Being debt free, and that outcome is never shown
or stored outside the member's own selections.

**Appropriate matching.**
1. With 3.1 and 3.2, a consenting member with Pay off debt is shown Budgeting
   posts.
2. A member with "Build a budget that works for me" is unaffected. That chain
   already exists.

**Inappropriate matching the rules prevent.**
1. Context rule (D): without 3.1, Budgeting would count only as a weak
   capability route, never as an aspiration match.
2. No consent (B): Budgeting posts are never pushed to someone on the strength
   of an unconsented debt aspiration.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 3.4 `goal.finances.money_together.same_page leads_to out.financial_teamwork`

| | Source | Destination |
| --- | --- | --- |
| Id | `goal.finances.money_together.same_page` | `out.financial_teamwork` |
| Member label | Get on the same page about money with my partner or family | Being on the same page about money |
| Kind | focus area | outcome |
| Tier | high | high |

Relation: `leads_to`, strength core. Effective tier: **high**.

**Rationale.** The aspiration has no outcome today. With 3.5 and 3.1 it
reaches Money & family, served by Chris. Opens that one aspiration.

**Privacy implications.** High at both ends. It suggests money tension in a
couple or family. The member sees "Money & family" (elevated). Nobody else sees
anything.

**Appropriate matching.**
1. A consenting member with this aspiration is shown posts labelled Money &
   family.
2. The explanation names Money & family, never the partner or the tension.

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a relationships post that mentions "arguing about money"
   but is labelled Communication is not a Money & family match.
2. No consent (B): without Money consent nothing is stored or used.
3. Pending (F): unused until approved.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 3.5 `out.financial_teamwork needs cap.money_conversations`

| | Source | Destination |
| --- | --- | --- |
| Id | `out.financial_teamwork` | `cap.money_conversations` |
| Member label | Being on the same page about money | Talking about money |
| Kind | outcome | capability |
| Tier | high | elevated |

Relation: `needs`, strength core. Effective tier: **high**.

**Rationale.** It completes 3.4. "Talking about money" maps to Money & family
in the Money interest. Opens "Get on the same page about money with my partner
or family". Served by Chris.

**Privacy implications.** As 3.4.

**Appropriate matching.**
1. With 3.1 and 3.4, a consenting member is shown Money & family posts on
   talking about money at home.
2. "Teach my kids about money" already reaches Money & family through Budgeting
   and is unchanged.

**Inappropriate matching the rules prevent.**
1. Context rule (D): without 3.1 the topic would not count as an aspiration
   match.
2. Goal eligibility (C): a member who only asked a money question in a post
   does not get this aspiration.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

## 4. P-L3 Purpose and faith

4.1 opens the context. 4.2 to 4.7 give the four faith aspirations their
chains. All four land on Reflection & journaling, a standard topic. One
question for you before approving: that topic is served by the Personal
development archetype, whose posts may not be faith content. A member who
wants to grow in faith may be shown secular journaling creators. That is less
sensitive (the match is a standard topic). Whether it is relevant enough is
your call. The direct alternative, a chain to Faith & spirituality (high), is
not in tx-0.2.

### 4.1 `dim.purpose_faith explores top.reflection_journaling`

| | Source | Destination |
| --- | --- | --- |
| Id | `dim.purpose_faith` | `top.reflection_journaling` |
| Member label | Purpose & faith | Reflection & journaling |
| Kind | life area | topic, in interest Personal growth (`int.growth`) |
| Tier | high | standard |

Relation: `explores`, strength core. Effective tier: **high**.

**Rationale.** Purpose & faith explores no Personal growth topic today. This
puts the Personal growth interest in context and opens all 12 purpose and
faith aspirations: Find clarity about my direction; Use my gifts to make a
difference; Grow in my faith; Build a steady rhythm of prayer, reflection or
study; Explore questions of faith; Live in line with what I value; Explore my
identity and what shapes it; Discern my calling; Discover my gifts and
strengths; Grow in wisdom; Live with more purpose day to day; Grow in
discernment. The four faith aspirations also need 4.2 to 4.7. Served by the
Faith archetype and the Personal development archetype (Character &
integrity, Decision-making, Gifts & strengths, Habits & productivity, Purpose &
values, Reflection & journaling, Wisdom & life lessons).

**Privacy implications.** Faith is a special category. The context holds
Identity & self-understanding (elevated) and otherwise standard topics, so
most matches are explained by a plain topic name such as "Purpose & values".
Nobody else sees the aspiration (section 7). Ads' sensitive guard also refuses
faith topics outright.

**Appropriate matching.**
1. A consenting member who chose "Discern my calling" is shown posts labelled
   Gifts & strengths or Purpose & values.
2. A member who chose "Grow in wisdom" is shown Wisdom & life lessons posts.
3. A member who chose "Live in line with what I value" is shown Character &
   integrity posts, explained by that topic.

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a business post that says "faith in your product" is not
   matched to any faith aspiration.
2. No consent (B): without express consent to Purpose & faith no aspiration
   here is stored, and following a faith creator infers none.
3. Goal eligibility (C): a member who wrote a post asking for prayer (Ask) is
   not given "Grow in my faith".

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 4.2 `goal.purpose_faith.faith.grow leads_to out.spiritual_growth`

| | Source | Destination |
| --- | --- | --- |
| Id | `goal.purpose_faith.faith.grow` | `out.spiritual_growth` |
| Member label | Grow in my faith | Growing in faith |
| Kind | focus area | outcome |
| Tier | high | high |

Relation: `leads_to`, strength core. Effective tier: **high**.

**Rationale.** With 4.7 and 4.1 it reaches Reflection & journaling. Opens
"Grow in my faith". Served by the Personal development archetype.

**Privacy implications.** Religious belief, high at both ends. The member
sees "Reflection & journaling". The word "faith" never appears in the
explanation. Nobody else sees anything.

**Appropriate matching.**
1. A consenting member with "Grow in my faith" is shown Reflection & journaling
   posts.
2. If the Faith archetype labels its posts Reflection & journaling, those
   qualify too.

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a post that mentions church in passing but is labelled
   Family life is not a faith match.
2. No consent (B): nothing without express consent to Purpose & faith.
3. Pending (F): unused until approved.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 4.3 `goal.purpose_faith.faith.rhythm leads_to out.spiritual_growth`

| | Source | Destination |
| --- | --- | --- |
| Id | `goal.purpose_faith.faith.rhythm` | `out.spiritual_growth` |
| Member label | Build a steady rhythm of prayer, reflection or study | Growing in faith |
| Kind | focus area | outcome |
| Tier | high | high |

Relation: `leads_to`, strength core. Effective tier: **high**.

**Rationale.** As 4.2, for "Build a steady rhythm of prayer, reflection or
study". This is the closest fit of the four, because the topic reached is
reflection.

**Privacy implications.** As 4.2.

**Appropriate matching.**
1. A consenting member is shown journaling and reflection routine posts.
2. Explained as "Reflection & journaling".

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a productivity post that mentions "morning prayer" but is
   labelled Habits & productivity only is not matched through this chain.
2. No consent (B): nothing without consent.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 4.4 `goal.purpose_faith.faith.explore leads_to out.spiritual_curiosity`

| | Source | Destination |
| --- | --- | --- |
| Id | `goal.purpose_faith.faith.explore` | `out.spiritual_curiosity` |
| Member label | Explore questions of faith | Exploring questions of faith |
| Kind | focus area | outcome |
| Tier | high | high |

Relation: `leads_to`, strength core. Effective tier: **high**.

**Rationale.** With 4.6 and 4.1 it reaches Reflection & journaling. Opens
"Explore questions of faith".

**Privacy implications.** As 4.2. This one may concern a member who is
questioning or changing belief, so the generic and topic-only explanations
matter most here.

**Appropriate matching.**
1. A consenting member is shown Reflection & journaling posts.
2. The explanation never says "questions of faith".

**Inappropriate matching the rules prevent.**
1. No consent (B): nothing without consent, and withdrawal removes it at once.
2. Mere mention (A): a comedy sketch about religion labelled Comedy is not a
   match.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 4.5 `goal.purpose_faith.faith.discernment leads_to out.spiritual_growth`

| | Source | Destination |
| --- | --- | --- |
| Id | `goal.purpose_faith.faith.discernment` | `out.spiritual_growth` |
| Member label | Grow in discernment | Growing in faith |
| Kind | focus area | outcome |
| Tier | high | high |

Relation: `leads_to`, strength core. Effective tier: **high**.

**Rationale.** As 4.2, for "Grow in discernment". It sits under the faith
domain, so it is read as spiritual discernment.

**Privacy implications.** As 4.2.

**Appropriate matching.**
1. A consenting member is shown Reflection & journaling posts.
2. Decision-making posts are not reached through this chain. They come only
   through the separate Discern my calling and Grow in wisdom chains.

**Inappropriate matching the rules prevent.**
1. No consent (B): nothing without consent.
2. Pending (F): unused until approved.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 4.6 `out.spiritual_curiosity needs cap.reflection`

| | Source | Destination |
| --- | --- | --- |
| Id | `out.spiritual_curiosity` | `cap.reflection` |
| Member label | Exploring questions of faith | Reflection |
| Kind | outcome | capability |
| Tier | high | standard |

Relation: `needs`, strength core. Effective tier: **high**.

**Rationale.** Completes 4.4. Reflection maps to Reflection & journaling.

**Privacy implications.** As 4.4.

**Appropriate matching.**
1. With 4.1 and 4.4, a consenting member is shown Reflection & journaling
   posts.

**Inappropriate matching the rules prevent.**
1. Context rule (D): without 4.1 the topic is outside the Purpose & faith
   context and counts only as a weak capability route.
2. No consent (B): nothing without consent.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

### 4.7 `out.spiritual_growth needs cap.reflection`

| | Source | Destination |
| --- | --- | --- |
| Id | `out.spiritual_growth` | `cap.reflection` |
| Member label | Growing in faith | Reflection |
| Kind | outcome | capability |
| Tier | high | standard |

Relation: `needs`, strength strong. Effective tier: **high**.

**Rationale.** Completes 4.2, 4.3 and 4.5. Opens three aspirations.

**Privacy implications.** As 4.2.

**Appropriate matching.**
1. With 4.1 and any of 4.2, 4.3 or 4.5, a consenting member is shown
   Reflection & journaling posts.

**Inappropriate matching the rules prevent.**
1. Context rule (D): without 4.1 there is no aspiration match.
2. No consent (B): nothing without consent.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

## 5. P-L4 Health

### 5.1 `dim.health explores top.nutrition`

| | Source | Destination |
| --- | --- | --- |
| Id | `dim.health` | `top.nutrition` |
| Member label | Health & wellbeing | Nutrition & meal planning |
| Kind | life area | topic, in interest Wellness (`int.wellness`) |
| Tier | high | elevated |

Relation: `explores`, strength core. Effective tier: **high**.

**Rationale.** Health explores no Wellness topic today. This puts the Wellness
interest in context and opens "Eat well without the stress" and "Plan and cook
healthier meals", served by the Everyday cooking archetype (Priya). Nutrition
was chosen over Sleep because the cohort has a nutrition creator and no sleep
creator.

**Privacy implications.** Health is a special category. The context also
holds Sleep, Stress & rest, Health information (elevated) and Emotional
wellbeing (high). Once later chains land there, a match on Emotional wellbeing
is explained generically (E). Ads' sensitive guard refuses wellness topics.
Cooking content is low risk in itself. The risk is the inference from the
aspiration, and that stays with the member.

**Appropriate matching.**
1. A consenting member who chose "Plan and cook healthier meals" is shown
   Priya's posts labelled Nutrition & meal planning.
2. A member who chose "Eat well without the stress" is shown the same,
   explained as "Nutrition & meal planning".

**Inappropriate matching the rules prevent.**
1. Mere mention (A): a comedy post about a diet failing, labelled Comedy, is
   not matched.
2. No consent (B): without express consent to Health no health aspiration is
   stored or used.
3. Context rule (D): a capability that lands in a Food & cooking topic outside
   Wellness does not count as a health aspiration match.

**Decision**

- [ ] Approve
- [ ] Approve with condition: ____________________
- [ ] Decline

Reason: ____________________________________________

## 6. P-L5 Trust (conditional on counsel)

### 6.1 `goal.relationships.marriage.trust leads_to out.deeper_connection`

| | Source | Destination |
| --- | --- | --- |
| Id | `goal.relationships.marriage.trust` | `out.deeper_connection` |
| Member label | Build trust and closeness | Feeling close and connected |
| Kind | focus area | outcome |
| Tier | high | elevated |

Relation: `leads_to`, strength core. Effective tier: **high**. Review route:
founder with counsel.

**This mapping is conditional on counsel review.** Approve it only after
counsel confirms that inferring relationship trust needs for Discover is
acceptable under the consent wording (doc 24). Until then, tick "Approve with
condition" at most, with counsel as the condition, or decline.

**Rationale.** "Build trust and closeness" sits under marriage. With P-L1 it
reaches Family life and Blended & step families (through Quality time),
served by the Family life archetype (Noor). Opens that one aspiration.

**Privacy implications.** Trust in a marriage can signal difficulty, even
infidelity or abuse. That is why it goes to counsel. The member sees "Family
life" or "Blended & step families", never the aspiration. Nobody else sees
anything (section 7).

**Fallback if counsel says no or has not answered.** Decline this mapping.
"Build trust and closeness" then gets no aspiration route of its own. A member
who chose it, and consented to Relationships, is still served through the
Relationships topics: Family life and the Family interest, by way of P-L1's
`explores` routes, explained by topic. No inference is drawn from the trust
aspiration itself. Coverage drops by one aspiration, from 63 to 62.

**Appropriate matching.**
1. With counsel's agreement, a consenting member with this aspiration is shown
   Noor's Family life posts on spending time together.
2. The explanation names "Family life".

**Inappropriate matching the rules prevent.**
1. Context rule (D): Building trust also maps to Workplace relationships
   (Career). It is outside the Relationships context, so a workplace creator is
   never an aspiration match.
2. No consent (B): without Relationships consent nothing is stored or used.
3. Mere mention (A): a post that mentions "trust issues" but is labelled
   Personal stories is not matched.

**Decision**

- [ ] Approve (only after counsel review)
- [ ] Approve with condition: counsel review, then ____________________
- [ ] Decline (fallback to Relationships topics)

Reason: ____________________________________________

## 7. Sensitive aspirations are never disclosed to creators or advertisers

**Finding:** no app path gives a creator or an advertiser a member's aspiration,
life area, consent or the reason a creator was shown. One path gives a creator
the channel only. It is set out in 7.6. The evidence was taken from the code at
this branch and from the integrated local database built from its migrations.

### 7.1 Who can read the focus store

* The `focus` and `discover` schemas grant no usage to `anon`,
  `authenticated` or `service_role`. `intel` grants none either. `signals` is
  `service_role` only, and `ads` grants none.
* Only these functions read `focus.*`: the member's own `app_*` functions (my
  focus, set, remove, clear, consent grant and withdraw, Discover for you,
  personalisation copy, member introduction), `focus.member_view`,
  `focus.require_high_consent`, `ops.reapply_focus_deletions`, and Discover's
  guarded readers `discover.focus_selections`, `discover.focus_consents` and
  `discover.member_targets`. No founder, creator, ads or insights function
  reads it.
* Tests: `supabase/tests/060_member_focus_store.sql` (nobody but the owner
  reaches the schema; no edge function, ads, classification, creator insights
  or Home code reaches it) and `073_discover_ranking.sql` (each sensitive input
  passes one guarded reader that checks consent and pause).

### 7.2 Ads never read focus or labels

* Every `ads.*` function and every public ad function reads none of `focus`,
  `intel`, `discover`, `signals` or `taxonomy`. Checked by source in
  `pg_proc`.
* `ads.choose` and `ads.check_targeting` also refuse sensitive topics through
  `ads.topic_is_sensitive` (faith, wellness) and `ads.category_is_sensitive`.
* Tests: `060` (ads cannot reach focus), `063_classification_isolation.sql`
  (ads never touch labels) and `074_discover_ranking_separation.sql` (no
  ads function reads the discover schema, the focus store or Discover
  settings, and the ranking reads nothing of ads).

### 7.3 The observed creator summary counts only

* `app_observed_creator_profile` is built from the creator's own post labels.
  It holds counts per topic, excludes high-tier topics, and is readable by the
  creator themself or by the founder only. It is gated by its switches and the
  P18 opt-in. It has no member data in it.
* Test: `068_creator_privacy_p18.sql` (the observed summary stays own or
  founder only; outcomes, description and background are never public; the
  signal is server only and needs every switch plus an opt-in).

### 7.4 Creator insights

* `app_creator_insights`, `app_my_audience`, `app_my_audience_summary` and the
  post insight detail read neither `discover` nor `focus` nor labels. They are
  aggregates of follows, views and Support Intent.
* Tests: `060` and `063` (creator insights never reach focus or labels).

### 7.5 Founder-only views and the separation checks

* No `app_founder_*` function reads focus. The founder classification views
  read post labels (about posts, not members). The founder dashboard's Discover
  figure is a platform-wide count of follows from Discover.
* Separation tests: `072_loyalty_separation.sql` (loyalty reads no
  classification, taxonomy or focus), `074` (the ranking reads no ads,
  insights or loyalty), `077_taxonomy_review_privacy.sql` and
  `078_taxonomy_sensitive_nodes.sql` (review metadata is not member
  inferable; sensitive nodes keep their tiers), and tests-local
  `570_discover_ranking.sql` sections 7 and 7b (no consent, no use; a high
  match is explained generically; pending never served) and
  `590_taxonomy_review_privacy.sql` (the consent trigger; nothing inferable).
* Discover writes nothing about a match. The only Discover function that
  writes is `discover.register_behavioural_off` (the deletion register: a
  member id, no content). The client sends no analytics event with the
  explanation or reason.

### 7.6 What could disclose something: stated plainly

1. **Follow source.** `app_my_audience` gives a creator the count of new
   follows over 28 days by source, and one source is `discover`. It has no
   small-number suppression (unlike `app_my_audience_summary`, which hides
   counts under 5). A creator with one new follower who sees "discover: 1" can
   tell that this follower found them through Discover. That reveals the
   channel only, never the aspiration, life area or consent. It could still
   hint at one: a faith-only creator could guess that the follower's Discover
   had some faith-related reason, though Discover also matches on declared
   interests and behaviour. **Recommended:** suppress follow source counts
   below 5 before pilot launch. That is a code change, outside this docs-only
   pack.
2. **Founder operational access.** Anyone with direct SQL access to the
   database (the founder's operational role) can read the focus store. That is
   outside the app and outside these guarantees. It should be governed by the
   operations access policy.
3. **The member's own screen.** The member's explanation can name a topic
   (for example "Budgeting") to anyone looking at their screen. High matches
   are generic. Elevated topics are named.

Nothing else was found.

## 8. Cohort and the other 134

**The remaining 134 pending mappings are deferred.** They are not reviewed for
the pilot unless actual pilot demand shows a need, for example members holding
an aspiration whose supply exists but whose route is missing. Of the 134, 93
have no reader at all today (doc 25, section 4.1).

**The eight archetypes are modelled supply, not confirmed recruitment.** The
pilot target is 20 to 30 creators, introduced in phases. Later recruitment
should target the supply gaps: relationships, marriage, parenting, health,
fitness, emotional wellbeing, lifestyle and community. Coverage must be
recalculated once the actual cohort is confirmed:

```
# 1. Replace the archetypes in docs/sp-mvp-ext-001/taxonomy-review/pilot-cohort.json
#    with the confirmed creators and the taxonomy topics they publish on.
# 2. Regenerate the plan and see the new coverage, minimum set and tiers:
node scripts/taxonomy/review-batches.mjs --write
# 3. Re-run the tests. The pinned figures (23 -> 63, 15 launch mappings) will
#    fail and need updating to the new cohort:
node --test scripts/taxonomy-coverage.test.mjs scripts/taxonomy-review-batches.test.mjs
```

A different cohort can change which mappings are launch dependencies. Rerun
this pack's list from `pilot_plan.launch_dependencies` before acting on any
decision taken here.
