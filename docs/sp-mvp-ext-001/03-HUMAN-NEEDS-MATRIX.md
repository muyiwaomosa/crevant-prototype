# 03 Human Needs Matrix (working draft v0.2)

SP-MVP-EXT-001, work package WP1, requirements HM-01 and HM-02, decision D01. Revised for the founder direction of December 3 (second message), sections 2 and 4.

**Status: PROPOSAL for founder review. Nothing here is approved.** The founder approved the eight life dimensions and the relational architecture in principle and asked for a refined catalogue before it becomes the taxonomy baseline. This v0.2 is that refinement. It is still a working draft: ordinary mappings are proposed under delegated authority, high sensitivity mappings wait for designated human review, and nothing is active until the founder activates the release.

Machine readable seeds: `docs/sp-mvp-ext-001/taxonomy/needs-matrix.v0.2.json` and `content-taxonomy.v0.2.json`, release `tx-0.2`. The v0.1 files (`tx-0.1`) are kept unchanged beside them for history and comparison. Both are checked by `node scripts/taxonomy/validate.mjs` (every release in the folder) and `node --test scripts/taxonomy/*.test.mjs`.

**Naming.** Internally the node a member picks is an **aspiration**. It is stored under `goals` with the stable `goal.*` prefix (renaming would renumber every id, which the founder ruled out) and loads into the database as kind `focus_area`. Members never see the words aspiration, goal, problem, outcome, capability or intention type. Member-facing wording follows the founder's terminology (direction section 1): the selection screen asks **"What matters to you?"**, refinements read **"What would you like to see more of?"** and **"What are you interested in right now?"**, settings read **"Make Splitpost yours"**, and creators are asked **"What do you love to share?"**. Splitpost is an intentional social platform, not coaching: the intelligence stays underneath (Invisible Intelligence).

## 0. Change register (v0.1 to v0.2)

| # | Change | Why (founder direction, Dec 3) | Effect on ids |
|---|---|---|---|
| C1 | Every cross-layer relation moved from inline fields into one `mappings` list, each with a relevance **strength** (core, strong, supporting), a **context condition** (same_dimension, topic_overlap, unconditional) and a **review status** (proposed_active, pending_human_review, active, retired) | Section 2: "A shared capability alone must not automatically make unrelated content relevant"; high sensitivity mappings need human review | None. All 324 v0.1 relations kept, now explicit (goal to problem links became the problem route) |
| C2 | Four internal **intention types** on every aspiration: overcome, improve, achieve, explore | Section 2: distinguish aspirations from problems | None (new field) |
| C3 | **Aspirations no longer name a problem.** The v0.1 goal to problem link became the optional problem route (problem served_by outcome, problem discussed_in topic) | Section 2: selecting an aspiration is never evidence of a problem; problems are an optional route | None. Every v0.1 problem kept |
| C4 | **Problem to topic mapping completed**: every problem now reaches at least one outcome and one topic (47 problems, 52 served_by, 96 discussed_in mappings) | Section 2: "the currently empty problem-to-topic mapping is a material gap" | None |
| C5 | **Coverage expanded** for the eight areas: 7 domains, 36 aspirations, 7 problems, 15 outcomes, 20 capabilities and 25 topics added; synonyms added where an existing node already covers an item; 67 founder coverage items each resolve to at least one node | Section 2: coverage requirements, "not instructions to create a separate taxonomy node for every example" | New ids only, `introduced_in: "tx-0.2"` |
| C6 | Every topic names its **life areas** (`dimensions`); story and occasion topics (personal stories, celebrations) are `context_neutral` | Needed by the context conditions | None (new fields) |
| C7 | 35 capabilities marked **transferable** (leadership, communication, discipline, decision-making and similar); a transferable capability never connects content without a context condition | Section 2: keep the capability layer; shared capability alone is not relevance | None |
| C8 | Mapping **sensitivity** is the most protective tier of its two ends; every high mapping is `pending_human_review` (99 of 607 mappings, including 5 held because they sit next to the clinical boundary) | Section 2 (human review before activation), section 5 (most protective rule) | None |
| C9 | **Validator and tests** extended: coverage, orphan nodes in every layer, duplicate mappings, near duplicate labels, dangling ids, sensitive mappings never active, contextual relevance fixture | Section 2: "Include coverage, orphan-node, duplicate-mapping and contextual-relevance tests" | None |
| C10 | Personal growth prompt changed from "Becoming who you want to be" to "Ideas, learning and the way you think" | Section 1 terminology (avoid "Who do you want to become?") | Wording only |
| C11 | Two tx-0.1 weak links removed: a pure budgeting post no longer reaches "Travel more" (context condition), and money posts about couples no longer reach "Teach my kids about money" (topic overlap) | Section 2 contextual relevance | None |

Nothing was deprecated or renumbered. Every v0.1 node id survives with the same kind (tested).

## 1. What already exists (inventory)

As in v0.1, with two updates: the founder has now asked for the arbitrary limits of 5 interests and 3 creator subjects to be removed (direction section 3; stream A2 owns that change), and the taxonomy foundation on `claude/ext-integration` (`20270104000000_taxonomy_foundation.sql`, `scripts/taxonomy/load.mjs`) is where these seeds load (section 10). `social.topics` keeps its 17 slugs; the 22 interests and every legacy slug are unchanged in v0.2.

| What | Where | What it holds | How this draft uses it |
|---|---|---|---|
| Interest topics | `social.topics`, seeded in `20261123000000_profile_details.sql` | 17 slugs: food, money, tech, learning, music, film, comedy, gaming, art, style, books, fitness, sports, wellness, faith, travel, family. Retired with `active = false`, never deleted. | Kept exactly as the member "interests" layer. Every slug survives with the same meaning (validator test checks this against the migration). |
| Member interests | `social.member_topics` | At most 5 per member, suggest 3, all optional | Unchanged. Goals are a separate, additional private selection. |
| Creator posting topics | `social.creator_topics` (`20261211000000_unified_onboarding.sql`) | At most 3 per member, from the same 17 slugs | Unchanged. Later: creators could also pick finer topics. |
| Post topic | `social.posts.topic` (`20261202000000_content.sql`) | One optional slug chosen by the author. "Uncategorized posts reach followers but are left out of discovery." | Kept as the author's own choice. AI labels are added beside it, never overwrite it. |
| Inference allowlist | `social.discover_inferable_topics()` (`20261231900000_discover_affinity.sql`, switch off) | Discover may infer 14 topics; never wellness, faith or family | Reused as the rule for sensitivity: anything `high` is never inferable, and family stays non inferable. |
| Ads sensitive topics | `ads.topic_is_sensitive()` (`20261208000000_advertising.sql`) | faith and wellness never used for contextual ads | Kept. The draft recommends goals are never used for ads at all. |
| Ad categories | `ads.categories` | 15 commercial categories, deliberately "never derived from content interests" | Deliberately **not** mapped. Keeps goals and ads apart (PS-02). |
| Pilot creator categories | `ops.pilot_creators.categories` | A 9 slug subset of the interests | Resolves through the interests' legacy slugs. |
| Discover UI | `src/app/discover.tsx`, `discoverSearch.ts`, `discoverSettings.tsx` | For you, People, Topics tabs; interests drive For you; private personalisation controls and reset | The matrix plugs in as another input to For you; the controls and private explanations already exist and are extended, not rebuilt. |
| Onboarding UI | `src/app/onboarding.tsx`, `profileDetails.tsx` (`TopicPicker`) | Interest picker (5 max), posting topics (3 max) | Goal selection would be a new optional step after interests (ON-04), reusing the picker pattern. |

Nothing in the repository today models life dimensions, domains, goals, problems, outcomes or capabilities. That part is new.


## 2. The eight dimensions (approved in principle)

**Relationships, Finances, Career, Health, Purpose & Faith, Personal Growth, Lifestyle, Community.** Member wording: Relationships; Money; Career & work; Health & wellbeing; Purpose & faith; Personal growth; Lifestyle & fun; Community. Only the Personal growth prompt changed (C10).

## 3. How the matrix is shaped

```
Dimension -> Domain -> Aspiration --leads_to--> Outcome --needs--> Capability --maps_to--> Topic -> creators and posts
                                                   ^                                        ^
                       Problem (optional route) --served_by                        discussed_in
Dimension --explores--> starter topics ("Other or not sure")        Topic --typical_purpose--> Purpose (classifier prior only)
```

| Layer | v0.1 | v0.2 | What it is | Who sees it |
|---|---|---|---|---|
| Dimension | 8 | 8 | Broad life area | Members |
| Domain | 39 | 46 | Area inside a dimension, plus one "Other or not sure" per dimension | Members (optional) |
| Aspiration (`goal.*`) | 67 | 103 | What the member would like more of, worded positively | Only the member (private) |
| Problem | 40 | 47 | A challenge a post or a creator's content may address. Optional route only | **Never shown to or stored about members** |
| Outcome | 48 | 63 | The desired result, shared across domains | Private explanations; creator outcome wording |
| Capability | 45 | 65 | Transferable or specific skill that connects areas | Private explanations; creator guidance |
| Content topic | 56 | 81 | What a post is about (doc 04) | Everyone (public post labels) |
| Mappings | 324 inline | 607 explicit | Many to many relations with strength, context and status | Internal |

## 4. Intention types (internal only)

| Type | Meaning | Aspirations in v0.2 | Example |
|---|---|---|---|
| overcome | Address a challenge | 4 | Care for a loved one while looking after myself |
| improve | Strengthen an existing area | 53 | Communicate better with my partner |
| achieve | Reach a desired milestone | 24 | Prepare for retirement |
| explore | Discover an interest or possibility | 22 | Discover my gifts and strengths; every "Something else, or not sure yet" |

Rules (validator and tests enforce the first three):

1. Every aspiration carries exactly one intention type. "Other or not sure" is always explore.
2. **No aspiration links to a problem**, whatever its type. "Get promoted or take on a bigger role" is achieve and has no path to "Career stagnation". An overcome aspiration says what the member would like help with, not what is wrong with them.
3. Intention types are never shown to members and add **no registration question**. The taxonomy editor assigns them; a member only ever picks an aspiration.
4. Intended use: tone and mix of recommendations and of explanations (an explore aspiration favours variety and new creators; an achieve aspiration favours step by step equip content), and supply and demand reporting. Not a ranking weight until Discover evaluation shows it helps (stream D).

## 5. Mappings: strength, context and review status

Every mapping is one line in the `mappings` list:

```json
{"from":"out.confident_parenting","relation":"needs","to":"cap.leadership","strength":"supporting","context":{"mode":"same_dimension"},"status":"proposed_active","sensitivity":"standard","introduced_in":"tx-0.2"}
```

| Relation | From, to | Count | Context used |
|---|---|---|---|
| leads_to | aspiration to outcome | 107 | same_dimension (always) |
| needs | outcome to capability | 186 | same_dimension; 16 explicit bridges; 7 topic_overlap |
| maps_to | capability to topic | 105 | unconditional (the topic is what the capability is about) |
| served_by | problem to outcome | 52 | same_dimension (always) |
| discussed_in | problem to topic | 96 | unconditional |
| explores | dimension to starter topic | 30 | unconditional |
| typical_purpose | topic to purpose (doc 04) | 31 | unconditional; classifier prior and evaluation only |

**Strength** orders results inside what is already relevant: core (central), strong (clearly part of it), supporting (helps, weak alone). Weights in `mapping_model.strength_weights` (1, 0.7, 0.4) are illustrative and marked `approved: false`.

**The contextual relevance rule** (`relevance()` in `scripts/taxonomy/validate.mjs`). A post serves an aspiration only when:

1. its purpose is educate, equip or inspire, it is not commercial and it is classified (as in v0.1);
2. there is a usable path aspiration, outcome, capability, one of the post's topics (or, when the post itself names a problem, aspiration, outcome, problem); usable means proposed_active or active, never pending or retired;
3. **every context condition on that path holds for the post**: same_dimension means the post carries at least one topic in the aspiration's own life area, or in a life area an edge on the path explicitly bridges to (`also_dimensions`); topic_overlap means the post carries one of the listed topics. Context-neutral topics (personal stories, celebrations) never satisfy a condition.

So the founder's example holds: "Lead my family with confidence" reaches the Leadership capability, but a corporate sales post (Sales & marketing, Leadership) has no family topic and does not connect; a post about leading a family through change (Leadership, Parenting) does. The test that removes every context condition shows the same pair would connect without them, so the check genuinely bites.

**Explicit bridges** are the only way a post from another life area serves an aspiration, and each is a reviewable line:

| Outcome | Capability | Condition |
|---|---|---|
| Stronger family bonds | Making time for each other | topic_overlap: Parenting, Family life, Child development, Parenting teens, Babies & early years, Blended & step families |
| Higher income | Negotiation | also Career |
| Higher income | Growing income | also Career |
| Higher income | Career planning | also Career |
| Extra income | Growing income | also Career |
| Extra income | Selling | also Career |
| Money-wise kids | Talking about money | topic_overlap: Parenting, Child development, Family life, Parenting teens, Babies & early years |
| Money-wise kids | Understanding child development | also Relationships |
| Money-wise kids | Budgeting | topic_overlap: Parenting, Child development, Family life, Parenting teens, Babies & early years |
| Job-ready skills | Learning new skills | also Personal Growth |
| Meaningful contribution | Volunteering | also Community |
| Meaningful contribution | Mentoring | also Community |
| A new skill | Creative skills | also Lifestyle |
| Guidance found | Building professional relationships | also Career |
| A fulfilling single life | Clear relationship expectations | topic_overlap: Single life, Dating |
| Financial independence | Growing income | also Career |
| A steady, sustainable income | Growing income | also Career |
| A steady, sustainable income | Career planning | also Career |
| A steady, sustainable income | Business development | also Career |
| A smooth career change | Learning new skills | also Personal Growth |
| Healthy dating | Clear relationship expectations | topic_overlap: Dating, Single life |
| A compatible partner | Clear relationship expectations | topic_overlap: Dating, Single life |
| Enjoyable activities | Regular exercise | topic_overlap: Outdoors & adventure, Sports |

**Review status.** `proposed_active` (ordinary, proposed under delegated authority), `pending_human_review` (high sensitivity, or next to an approved safety boundary), `active` (reviewed, needs `review.reviewed_by` and `review.reviewed_at`; none in v0.2), `retired` (history). The loader withholds pending and retired mappings from a loaded version (section 10).

## 6. Sensitivity, safety boundaries and human review

Node tiers are unchanged from v0.1 and doc 09 (standard, elevated, high). New:

* **Mapping sensitivity is the most protective tier of its two ends** (founder direction section 5). The validator refuses a declared tier weaker than that.
* **Every high sensitivity mapping is `pending_human_review`** (94 mappings). The validator refuses one that is proposed_active or active. Five more elevated mappings around health information are held because they sit next to the clinical boundary.
* What is held, by area: all faith mappings (Purpose & faith dimension explores, spiritual growth and exploration, discernment), all emotional wellbeing and support mappings, debt and money conflict, marriage trust and intimacy, grief, caregiver strain, cultural community belonging, the "Other or not sure" starter topics of the four high sensitivity dimensions, and health information.
* Until a designated human reviews them, these aspirations still exist and can be selected, but nothing is recommended through them except by interest (as today). This is deliberate: the founder asked for review before activation.

**Safety boundaries** (in `safety_boundaries` in the seed, from doc 09 sections 7 and 8):

| Area | Boundary |
|---|---|
| Health, clinical | Everyday wellbeing and general health information only. No diagnoses, conditions, symptoms, medication, treatment, weight targets, eating disorders, pregnancy or fertility nodes. "Health information" means understanding general information, never personal medical advice |
| Health, emotional | Stays high sensitivity, every mapping pending review, support signposting and crisis line per doc 09 section 8; posts with a self-harm signal are never recommended |
| Relationships | No nodes about abuse, infidelity, divorce proceedings or sexuality. "Trust & intimacy" means emotional closeness and is high sensitivity |
| Finances | Education and stories, never personalised advice; commercial posts never match aspirations |
| Faith | Shown only when chosen; never inferred; every faith mapping pending review |
| Cultural communities | Choosing one can reveal ethnic origin: the aspiration is high sensitivity, declared only |

Publishing about marriage, health, money or faith says nothing about the creator's own life (direction section 5). Problems describe content, never people; they are never stored about a member or exposed as an attribute of a creator.

## 7. Coverage of the founder's eight areas

Each founder item resolves to at least one existing or new node (tested word for word against the founder's list). Where an existing node already covered an item, v0.2 adds synonyms instead of a new node: discipline (Building habits), professional development (Career growth), calling and purposeful living (Purpose & values), recreation (Outdoors), everyday life (Personal stories), family relationships (Family life), marriage preparation (Marriage).

| Founder area | Coverage item | Resolves to |
|---|---|---|
| Relationships | Marriage preparation | `goal.relationships.marriage.prepare`, `out.strong_start_marriage`, `cap.shared_expectations` |
| Relationships | Trust | `cap.building_trust` |
| Relationships | Intimacy | `top.intimacy`, `goal.relationships.marriage.trust` |
| Relationships | Relationship expectations | `cap.shared_expectations` |
| Relationships | Dating | `dom.relationships.dating`, `top.dating` |
| Relationships | Singleness | `dom.relationships.singleness`, `top.singleness` |
| Relationships | Parenting stages | `top.early_years`, `top.parenting_teens`, `top.child_development` |
| Relationships | Blended families | `top.blended_families`, `goal.relationships.family.blended` |
| Relationships | Caregiving | `dom.relationships.caregiving`, `top.caregiving`, `cap.caregiving_skills` |
| Relationships | Family relationships | `dom.relationships.family`, `top.family_life` |
| Money | Financial literacy | `dom.finances.literacy`, `cap.financial_literacy`, `top.personal_finance` |
| Money | Investing education | `cap.investing_literacy`, `top.investing_basics` |
| Money | Wealth building | `goal.finances.saving_wealth.build_wealth`, `out.long_term_wealth` |
| Money | Financial planning | `cap.financial_planning`, `top.financial_planning` |
| Money | Retirement preparation | `goal.finances.planning.retirement`, `out.retirement_ready`, `top.retirement` |
| Money | Sustainable income | `goal.finances.income.steady`, `out.sustainable_income` |
| Money | Financial independence | `goal.finances.planning.independence`, `out.financial_independence` |
| Career and work | Entrepreneurship | `dom.career.business`, `top.entrepreneurship` |
| Career and work | Business development | `cap.business_development`, `goal.career.business.develop` |
| Career and work | Professional development | `goal.career.advancement.develop`, `top.career_growth` |
| Career and work | Leadership | `dom.career.leadership`, `cap.leadership`, `top.leadership` |
| Career and work | Workplace effectiveness | `goal.career.skills.effective`, `out.workplace_effectiveness` |
| Career and work | Project management | `cap.project_management`, `top.project_management` |
| Career and work | Problem-solving | `cap.problem_solving`, `top.critical_thinking` |
| Career and work | Career transitions | `goal.career.job_search.transition`, `out.smooth_transition`, `top.career_change` |
| Health and wellbeing | Everyday healthy living | `dom.health.everyday`, `top.healthy_living` |
| Health and wellbeing | Physical capability | `out.physical_capability` |
| Health and wellbeing | Mobility | `cap.mobility_training`, `top.mobility` |
| Health and wellbeing | Fitness | `dom.health.fitness`, `top.fitness_exercise` |
| Health and wellbeing | Nutrition | `dom.health.nutrition`, `top.nutrition` |
| Health and wellbeing | Sleep | `cap.sleep_habits`, `top.sleep` |
| Health and wellbeing | Appropriate health literacy | `cap.health_literacy`, `top.health_literacy` |
| Health and wellbeing | Emotional wellbeing (within approved safety boundaries) | `dom.health.emotional`, `top.emotional_wellbeing` |
| Health and wellbeing | Clinical topics (safety boundary: general information only) | `top.health_literacy` |
| Purpose and faith | Identity | `goal.purpose_faith.meaning.identity`, `out.secure_identity`, `top.identity` |
| Purpose and faith | Gifts | `cap.discovering_strengths`, `top.gifts_strengths` |
| Purpose and faith | Purpose | `dom.purpose_faith.meaning`, `top.purpose_values` |
| Purpose and faith | Calling | `goal.purpose_faith.meaning.calling` |
| Purpose and faith | Spiritual development | `out.spiritual_growth`, `top.spiritual_practices` |
| Purpose and faith | Discernment | `cap.discernment`, `goal.purpose_faith.faith.discernment` |
| Purpose and faith | Wisdom | `cap.practical_wisdom`, `top.wisdom` |
| Purpose and faith | Purposeful living | `goal.purpose_faith.values.purposeful`, `out.integrity_alignment` |
| Personal growth | Character | `cap.character`, `top.character` |
| Personal growth | Self-awareness | `cap.self_awareness` |
| Personal growth | Mindset | `cap.growth_mindset`, `top.mindset_resilience` |
| Personal growth | Resilience | `cap.resilience`, `out.resilience` |
| Personal growth | Critical thinking | `cap.critical_thinking`, `top.critical_thinking` |
| Personal growth | Decision-making | `cap.decision_making`, `top.decision_making`, `out.sound_decisions` |
| Personal growth | Discipline | `cap.habit_building`, `out.follow_through` |
| Personal growth | Productivity | `top.habits_productivity`, `cap.time_management` |
| Personal growth | Education | `dom.personal_growth.learning`, `top.learning_education`, `goal.personal_growth.learning.education` |
| Lifestyle and fun | Entertainment | `top.film_tv`, `top.comedy`, `top.gaming`, `top.music` |
| Lifestyle and fun | Culture | `top.culture_heritage`, `goal.lifestyle.hobbies.culture` |
| Lifestyle and fun | Sports | `top.sports` |
| Lifestyle and fun | Recreation | `top.outdoors`, `goal.lifestyle.travel.recreation` |
| Lifestyle and fun | Creativity | `cap.creative_skills`, `top.art_design` |
| Lifestyle and fun | Travel | `dom.lifestyle.travel`, `top.travel` |
| Lifestyle and fun | Personal expression | `pur.express`, `top.style_beauty` |
| Lifestyle and fun | Home | `dom.lifestyle.home`, `top.home_living` |
| Lifestyle and fun | Everyday life | `top.personal_stories`, `top.home_living` |
| Community | Social connection | `out.belonging`, `top.friendship`, `goal.community.belonging.connect` |
| Community | Mentoring | `dom.community.mentoring`, `cap.mentoring`, `top.mentoring` |
| Community | Belonging | `dom.community.belonging`, `out.belonging` |
| Community | Cultural communities | `top.cultural_communities`, `goal.community.belonging.culture` |
| Community | Community leadership | `dom.community.leadership`, `cap.community_organising`, `top.community_organising` |
| Community | Service | `dom.community.service`, `cap.volunteering`, `top.volunteering` |
| Community | Social impact | `top.social_impact`, `goal.community.leadership.impact` |

New capabilities (all map to at least one topic; transferable ones always travel with a context condition):

| Capability | Transferable | Sensitivity | Maps to topics |
|---|---|---|---|
| Clear relationship expectations (`cap.shared_expectations`) | no | elevated | Marriage & partnership, Dating, Single life |
| Building trust (`cap.building_trust`) | yes | standard | Trust & intimacy, Communication, Working with others |
| Practical caregiving (`cap.caregiving_skills`) | no | elevated | Caregiving |
| Understanding money basics (`cap.financial_literacy`) | no | standard | Personal finance basics, Budgeting |
| Financial planning (`cap.financial_planning`) | no | elevated | Financial planning, Retirement planning |
| Business development (`cap.business_development`) | no | standard | Sales & marketing, Starting a business |
| Managing projects (`cap.project_management`) | yes | standard | Project management |
| Problem-solving (`cap.problem_solving`) | yes | standard | Critical thinking & problem-solving |
| Critical thinking (`cap.critical_thinking`) | yes | standard | Critical thinking & problem-solving |
| Decision-making (`cap.decision_making`) | yes | standard | Decision-making |
| Resilience (`cap.resilience`) | yes | standard | Mindset & resilience |
| Self-awareness (`cap.self_awareness`) | yes | standard | Identity & self-understanding, Reflection & journaling |
| Growth mindset (`cap.growth_mindset`) | yes | standard | Mindset & resilience |
| Character and integrity (`cap.character`) | yes | standard | Character & integrity |
| Practical wisdom (`cap.practical_wisdom`) | yes | standard | Wisdom & life lessons |
| Discernment (`cap.discernment`) | no | high | Prayer, study & reflection, Faith & spirituality |
| Discovering your gifts and strengths (`cap.discovering_strengths`) | yes | standard | Gifts & strengths |
| Mobility and strength training (`cap.mobility_training`) | no | standard | Mobility & strength |
| Understanding health information (`cap.health_literacy`) | no | elevated | Health information |
| Organising people and events (`cap.community_organising`) | no | standard | Community leadership & organising, Social impact & causes |

New topics are listed in doc 04 section 3.

## 8. The catalogue

Full list with ids, synonyms and every mapping in the JSON. "Review: pending" means at least one of the aspiration's outcome mappings waits for human review.

### Relationships (`dim.relationships`, high)

Member wording: "Relationships": The people closest to you.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Marriage & partnership | Communicate better with my partner | improve | Healthier communication | elevated | proposed |
| Marriage & partnership | Feel closer and more connected | improve | Deeper connection | elevated | proposed |
| Marriage & partnership | Prepare for marriage (new) | achieve | A strong start to marriage (new) | elevated | proposed |
| Marriage & partnership | Build trust and closeness (new) | improve | Deeper connection | high | pending |
| Dating | Date with clarity and healthy boundaries | improve | Healthy dating | elevated | proposed |
| Dating | Meet someone who shares my values | achieve | A compatible partner | elevated | proposed |
| Parenting | Build a stronger bond with my kids | improve | Stronger family bonds | elevated | proposed |
| Parenting | Create calmer family routines | improve | Calmer family routines | standard | proposed |
| Parenting | Understand what my child needs at each stage | explore | Confident parenting | elevated | proposed |
| Parenting | Stay close to my kids through the teenage years (new) | improve | Stronger family bonds | elevated | proposed |
| Parenting | Enjoy and navigate the early years (new) | improve | Confident parenting | elevated | proposed |
| Parenting | Lead my family with confidence (new) | improve | Confident parenting | standard | proposed |
| Friendships | Make and keep good friends | achieve | Belonging | elevated | proposed |
| Friendships | Handle disagreements with friends well | improve | Healthier communication | elevated | proposed |
| Family | Get along better with family | improve | Healthier communication | elevated | proposed |
| Family | Set healthy boundaries with family | improve | Respectful boundaries | elevated | proposed |
| Family | Help our blended family feel like one (new) | improve | Stronger family bonds | elevated | proposed |
| Single life (new) | Enjoy single life to the full (new) | improve | A fulfilling single life (new) | elevated | proposed |
| Caring for loved ones (new) | Care for a loved one while looking after myself (new) | overcome | Sustainable caregiving (new) | elevated | proposed |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

### Finances (`dim.finances`, high)

Member wording: "Money": Your money and financial future.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Budgeting & debt | Pay off debt | overcome | Freedom from debt | high | pending |
| Budgeting & debt | Build a budget that works for me | improve | Financial stability | elevated | proposed |
| Saving & wealth | Build savings I can rely on | achieve | Financial security | elevated | proposed |
| Saving & wealth | Learn the basics of investing | explore | Long term wealth | elevated | proposed |
| Saving & wealth | Build wealth over the long term (new) | achieve | Long term wealth | elevated | proposed |
| Income | Earn more | achieve | Higher income | elevated | proposed |
| Income | Start a side income | achieve | Extra income | standard | proposed |
| Income | Build a steady, sustainable income (new) | achieve | A steady, sustainable income (new) | elevated | proposed |
| Money with family | Get on the same page about money with my partner or family | improve | Financial teamwork | high | pending |
| Money with family | Teach my kids about money | improve | Money-wise kids | standard | proposed |
| Money know-how (new) | Understand money better (new) | improve | Confidence with money (new) | standard | proposed |
| Planning & retirement (new) | Prepare for retirement (new) | achieve | Ready for retirement (new) | elevated | proposed |
| Planning & retirement (new) | Work toward financial independence (new) | achieve | Financial independence (new) | elevated | proposed |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

### Career (`dim.career`, elevated)

Member wording: "Career & work": Your work and professional growth.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Career advancement | Get promoted or take on a bigger role | achieve | Career progress | standard | proposed |
| Career advancement | Work better with my manager and team | improve | Good working relationships | standard | proposed |
| Career advancement | Keep growing professionally (new) | improve | Job-ready skills; Career progress | standard | proposed |
| Job search & career change | Find a job I enjoy | achieve | A new role | elevated | proposed |
| Job search & career change | Find work that fits me better | explore | Career clarity | standard | proposed |
| Job search & career change | Make a successful career change (new) | achieve | A smooth career change (new) | standard | proposed |
| Leadership | Lead a team well | improve | Effective leadership | standard | proposed |
| Leadership | Give and receive feedback with confidence | improve | Good working relationships | standard | proposed |
| Business | Start a business | achieve | A viable business | standard | proposed |
| Business | Grow my business | improve | A growing business | standard | proposed |
| Business | Find new clients and partners (new) | achieve | A growing business | standard | proposed |
| Work skills | Build skills for the work I want | improve | Job-ready skills | standard | proposed |
| Work skills | Be more effective at work (new) | improve | Effectiveness at work (new) | standard | proposed |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

### Health (`dim.health`, high)

Member wording: "Health & wellbeing": Feeling well in body and mind.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Fitness & movement | Move more and stay consistent | improve | Sustainable fitness | elevated | proposed |
| Fitness & movement | Train for an event or a personal best | achieve | An athletic goal reached | standard | proposed |
| Fitness & movement | Stay strong and mobile (new) | improve | Strength and mobility (new) | standard | proposed |
| Eating well | Eat well without the stress | improve | Sustainable eating | elevated | proposed |
| Eating well | Plan and cook healthier meals | improve | Sustainable eating | standard | proposed |
| Rest & stress | Sleep better | improve | Restful sleep | elevated | proposed |
| Rest & stress | Handle stress in healthier ways | overcome | Healthier routines | elevated | proposed |
| Emotional wellbeing | Feel more steady and at peace | improve | Emotional balance | high | pending |
| Emotional wellbeing | Know where to find support when life is hard | overcome | Feeling supported | high | pending |
| Everyday healthy living (new) | Build healthier everyday habits (new) | improve | Healthier routines; Sustainable fitness | standard | proposed |
| Everyday healthy living (new) | Understand health information I come across (new) | explore | Informed everyday health choices (new) | elevated | pending |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

### Purpose & Faith (`dim.purpose_faith`, high)

Member wording: "Purpose & faith": Meaning, values and, if it matters to you, faith.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Purpose & direction | Find clarity about my direction | explore | Clarity of purpose | elevated | proposed |
| Purpose & direction | Use my gifts to make a difference | improve | Meaningful contribution | standard | proposed |
| Purpose & direction | Explore my identity and what shapes it (new) | explore | A secure sense of identity (new) | elevated | proposed |
| Purpose & direction | Discern my calling (new) | explore | Clarity of purpose | elevated | proposed |
| Purpose & direction | Discover my gifts and strengths (new) | explore | Clarity of purpose; Meaningful contribution | standard | proposed |
| Faith & spiritual life | Grow in my faith | improve | Spiritual growth | high | pending |
| Faith & spiritual life | Build a steady rhythm of prayer, reflection or study | improve | Spiritual growth | high | pending |
| Faith & spiritual life | Explore questions of faith | explore | Spiritual exploration | high | pending |
| Faith & spiritual life | Grow in discernment (new) | improve | Spiritual growth | high | pending |
| Living your values | Live in line with what I value | improve | Living your values | elevated | proposed |
| Living your values | Grow in wisdom (new) | improve | Clearer thinking and better decisions (new) | standard | proposed |
| Living your values | Live with more purpose day to day (new) | improve | Living your values | elevated | proposed |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

### Personal Growth (`dim.personal_growth`, standard)

Member wording: "Personal growth": Ideas, learning and the way you think.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Habits & follow-through | Follow through on what I start | improve | Follow-through | standard | proposed |
| Habits & follow-through | Make better use of my time | improve | Focused time | standard | proposed |
| Confidence | Feel more confident | improve | Self-confidence | elevated | proposed |
| Communication skills | Speak up and present with confidence | improve | Confident communication | standard | proposed |
| Communication skills | Become a better listener | improve | Healthier communication | standard | proposed |
| Learning | Learn something new | explore | A new skill | standard | proposed |
| Learning | Read more | improve | A reading habit | standard | proposed |
| Learning | Continue my education (new) | achieve | A new skill | standard | proposed |
| Mindset & resilience (new) | Bounce back from setbacks (new) | improve | Resilience through setbacks (new) | standard | proposed |
| Mindset & resilience (new) | Think clearly and make good decisions (new) | improve | Clearer thinking and better decisions (new) | standard | proposed |
| Mindset & resilience (new) | Grow in character (new) | improve | Living your values | standard | proposed |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

### Lifestyle (`dim.lifestyle`, standard)

Member wording: "Lifestyle & fun": The things that make life enjoyable.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Hobbies & creativity | Make more time for creativity | improve | Enjoyable activities | standard | proposed |
| Hobbies & creativity | Pick up a new hobby | explore | Enjoyable activities | standard | proposed |
| Hobbies & creativity | Discover more culture and entertainment (new) | explore | Enjoyable activities | standard | proposed |
| Travel & adventure | Travel more, on a budget I can manage | achieve | Memorable travel | standard | proposed |
| Travel & adventure | Spend more time outdoors and active (new) | improve | Enjoyable activities | standard | proposed |
| Home & everyday living | Cook more at home | improve | An enjoyable home life | standard | proposed |
| Home & everyday living | Keep a calmer, more organised home | improve | An enjoyable home life | standard | proposed |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

### Community (`dim.community`, standard)

Member wording: "Community": Belonging and giving back.

| Domain | Aspiration the member sees | Intention (internal) | Outcome(s) | Sensitivity | Review |
|---|---|---|---|---|---|
| Service & volunteering | Volunteer and serve others | achieve | Meaningful contribution | standard | proposed |
| Mentoring | Mentor someone | achieve | Meaningful contribution | standard | proposed |
| Mentoring | Find a mentor | achieve | Guidance found | standard | proposed |
| Belonging | Feel part of a community | improve | Belonging | elevated | proposed |
| Belonging | Settle into a new place | achieve | Belonging | elevated | proposed |
| Belonging | Connect with my cultural community (new) | explore | Belonging | high | pending |
| Belonging | Meet people who share my interests (new) | explore | Belonging | standard | proposed |
| Community leadership (new) | Lead and organise in my community (new) | achieve | Positive community impact (new) | standard | proposed |
| Community leadership (new) | Make a difference on causes I care about (new) | achieve | Positive community impact (new); Meaningful contribution | elevated | proposed |
| Other or not sure | Something else, or not sure yet | explore | Exploring this area | standard | proposed |

## 9. Problems: the optional route

Problems are internal labels for content. They enter only when a post itself names one, or when a creator proposes that their content addresses one (doc 04 section 11; a statement about the content, never about a person). Each problem now reaches at least one outcome (`served_by`) and topic (`discussed_in`). The served_by mapping still needs the post to be about the aspiration's life area, so a shared problem alone never connects: "Inconsistent habits" on a fitness post does not reach "Read more" (fixture case rel.16).

| Problem (internal only) | Sensitivity | Served by outcome(s) | Discussed in topics | Status |
|---|---|---|---|---|
| Recurring conflict | high | Healthier communication | Working through conflict; Communication | pending review |
| Growing apart | high | Deeper connection | Marriage & partnership; Communication | pending review |
| Unclear boundaries | elevated | Healthy dating; Respectful boundaries | Healthy boundaries; Dating | proposed |
| Hard to meet the right people | elevated | A compatible partner | Dating; Friendship; Marriage & partnership | proposed |
| Difficulty connecting | elevated | Stronger family bonds | Communication; Marriage & partnership; Family life | proposed |
| Chaotic routines | standard | Calmer family routines | Parenting; Family life; Home & everyday living | proposed |
| Unsure what a child needs | elevated | Confident parenting | Child development; Parenting; Parenting teens | proposed |
| Loneliness | high | Belonging | Friendship; Local community | pending review |
| Family tension | high | Healthier communication | Communication; Healthy boundaries | pending review |
| Debt stress | high | Freedom from debt | Paying off debt; Budgeting | pending review |
| Financial stress | high | Financial stability | Budgeting; Saving | pending review |
| Low savings | elevated | Financial security | Saving; Budgeting | proposed |
| Unsure about investing | standard | Long term wealth | Investing basics; Saving | proposed |
| Income not enough | elevated | Higher income | Side income | proposed |
| Financial conflict | high | Financial teamwork | Money & family; Working through conflict | pending review |
| Unsure how to teach kids about money | standard | Money-wise kids | Money & family | proposed |
| Career stagnation | elevated | Career progress | Leadership; Negotiation | proposed |
| Workplace friction | elevated | Good working relationships | Leadership; Working with others | proposed |
| Job search struggle | elevated | A new role | Job search & interviews; Career growth | proposed |
| Career that does not fit | elevated | Career clarity | Career growth; Job search & interviews; Career change | proposed |
| New to leading people | standard | Effective leadership | Leadership; Working with others | proposed |
| Unvalidated business idea | standard | A viable business | Starting a business; Sales & marketing | proposed |
| Business not growing | elevated | A growing business | Sales & marketing; Running a business; Starting a business | proposed |
| Skills gap | standard | Job-ready skills | Technology; Career growth; Job search & interviews | proposed |
| Inconsistent habits | standard | Sustainable fitness; Sustainable eating; A reading habit | Habits & productivity; Fitness & exercise; Nutrition & meal planning | proposed |
| No time to cook | standard | Sustainable eating | Nutrition & meal planning; Food & cooking | proposed |
| Poor rest | elevated | Restful sleep | Sleep; Stress & rest | proposed |
| Stress overload | high | Healthier routines | Stress & rest | pending review |
| Feeling overwhelmed | high | Emotional balance | Emotional wellbeing; Stress & rest | pending review |
| Going through a hard time | high | Feeling supported | Emotional wellbeing; Grief & loss | pending review |
| Lack of direction | elevated | Clarity of purpose | Reflection & journaling; Purpose & values; Gifts & strengths | proposed |
| Inconsistent spiritual practice | high | Spiritual growth | Prayer, study & reflection; Faith & spirituality; Reflection & journaling | pending review |
| Life out of step with values | elevated | Living your values | Purpose & values; Reflection & journaling; Character & integrity | proposed |
| Procrastination | standard | Follow-through | Habits & productivity | proposed |
| Overcommitted | standard | Focused time; An enjoyable home life | Habits & productivity; Home & everyday living | proposed |
| Self-doubt | elevated | Self-confidence | Confidence; Mindset & resilience; Communication | proposed |
| Fear of speaking up | standard | Confident communication | Public speaking; Communication | proposed |
| Limited leisure | standard | Enjoyable activities; Memorable travel | Habits & productivity; Travel; Art & design | proposed |
| Isolation | high | Belonging | Local community; Friendship | pending review |
| No one to learn from | standard | Guidance found | Mentoring | proposed |
| Caregiver strain (new) | high | Sustainable caregiving | Caregiving | pending review |
| Not ready for retirement (new) | elevated | Ready for retirement | Retirement planning; Financial planning | proposed |
| Unsure how to change careers (new) | elevated | A smooth career change | Career change | proposed |
| Difficulty making decisions (new) | standard | Clearer thinking and better decisions | Decision-making | proposed |
| Recovering from a setback (new) | elevated | Resilience through setbacks | Mindset & resilience | proposed |
| Stiffness and limited mobility (new) | elevated | Strength and mobility | Mobility & strength | proposed |
| Money feels confusing (new) | standard | Confidence with money | Personal finance basics | proposed |

## 10. Loading into the database, and schema gaps for stream A2

**Checked.** On a copy of `scripts/taxonomy/load.mjs` from `claude/ext-integration` (branch `claude/ext-doc-taxonomy`), both releases build a payload and both load through `taxonomy.load_version` of `20270104000000_taxonomy_foundation.sql` in a scratch Postgres 16 with minimal stubs (`social.topics`, `ops.history_append_only`, `ops.feature_on`, `social.current_founder`, `social.current_member`): tx-0.1 gives 361 nodes and 343 mappings; tx-0.2 gives 471 nodes and 637 mappings with 99 mappings withheld; tx-0.2 then activates over tx-0.1 (no node id dropped) and `public.app_taxonomy()` returns 418 member-visible nodes and 526 mappings with no problem node or problem mapping.

**Small loader change made (docs branch copy only):** the unchanged loader fails on this folder (two releases) and, given the v0.2 files alone, loads only 19 mappings because it does not read a `mappings` list. The copy now reads the `mappings` list and carries strength, context, status and sensitivity in the payload; **withholds** pending_human_review and retired mappings into `source.withheld_mappings` (because the table has no status, they would otherwise go live with the version); loads topic `dimensions` as `in_dimension` mappings; and picks the newest release in a folder unless `--release` names one (needed by `scripts/e2e/intelligence-journey.sh`, which passes the folder). Tests in `scripts/taxonomy-load.test.mjs` (8, all passing). Integration should take this version of both files.

**What the schema lacks (for stream A2; no migration edited here):**

| # | Gap | Today | What A2 should add |
|---|---|---|---|
| S1 | Mapping relevance strength | `taxonomy.mappings` is `(version_id, from_id, relation, to_id)`; `load_version` ignores extra keys | `strength text check (strength in ('core','strong','supporting'))` |
| S2 | Mapping context condition | Not stored | `context jsonb not null default '{"mode":"unconditional"}'` with a check on `mode` (same_dimension, topic_overlap, unconditional) and on `also_dimensions` / `topics` resolving in the same version |
| S3 | Mapping review status and reviewer | Not stored; every loaded mapping is live once the version is active | `status text check (status in ('proposed_active','pending_human_review','active','retired'))`, `sensitivity`, `reviewed_by`, `reviewed_at`, `review_reason`; `public.app_taxonomy()` and every server reader must use only active and proposed_active; activation must refuse a high mapping that is not pending or reviewed |
| S4 | Reviewing a mapping without a new release | `taxonomy.guard()` forbids any change to mappings in place | A founder or designated reviewer function to move one mapping from pending_human_review to active (with reason, recorded in `taxonomy.changes`), or an explicit decision that each review produces a new release |
| S5 | Intention type | Kept in `attributes.intention_type` of a `focus_area` node; not validated | A check in `load_version` (one of overcome, improve, achieve, explore for every focus_area), or a column. Never exposed to members: `app_taxonomy()` does not return attributes today, keep it that way |
| S6 | Withheld mappings | Only in `versions.source.withheld_mappings` (loader change) | Once S3 exists, load them with their status instead |
| S7 | Topic life areas | Loaded as `in_dimension` mappings (no change needed) | Optional: server helper returning a topic's dimensions for the relevance rule |
| S8 | Context-neutral topics, transferable capabilities, goal-eligible purposes | Kept in `attributes` | Server relevance code (stream D) reads them from attributes; no column needed |

## 11. Validation and tests

`node scripts/taxonomy/validate.mjs` checks every release in the folder. For tx-0.2 it adds: intention types; no aspiration to problem link; mapping kinds, strength, context and status; duplicate mappings; dangling ids (mappings, contexts, topic dimensions, coverage); orphan nodes in every layer (aspiration without outcome, outcome without capability or without an aspiration or problem reaching it, capability without outcome or topic, problem without outcome or topic, topic reached by nothing and not everyday, dimension without starter topics); near duplicate labels within a kind (token overlap of 80 percent or more, with a reviewed allowlist); sensitive mappings never active; a transferable capability, an aspiration and a problem route always carrying a context condition; every coverage item resolving; and the worked examples agreeing with the relevance rule.

`node --test scripts/taxonomy/*.test.mjs`: 48 tests (25 for tx-0.1, unchanged and passing; 23 for tx-0.2), plus 8 loader tests in `scripts/taxonomy-load.test.mjs`. The contextual relevance fixture is `scripts/taxonomy/fixtures/relevance.v0.2.json` (24 pairs that must or must not connect, two of them only after review).

## 12. Decisions

**Recorded under delegated authority** (reversible by editing the seed; evidence is the validator and fixture):

| # | Decision | Rationale |
|---|---|---|
| DA1 | Keep `goals` / `goal.*` as the storage name for aspirations | Stable ids; the database kind `focus_area` and the focus store already use it |
| DA2 | Same-dimension context on every aspiration path, with explicit bridges | Simplest rule that stops shared capabilities leaking across life areas; bridges are visible and reviewable |
| DA3 | Withhold pending mappings at load time | The schema cannot yet mark them; withholding is the protective default |
| DA4 | Add new nodes only where no existing node covers an item; otherwise synonyms | Founder: coverage requirements, not a node per example |
| DA5 | Hold health information mappings for review although elevated | They border the clinical boundary |

**Needed from the founder or a designated reviewer:**

| # | Decision | Recommendation |
|---|---|---|
| F1 | Name the designated human reviewer for high sensitivity mappings, and whether review happens per mapping (needs S4) or per release | One named reviewer; per release for the pilot, per mapping once S4 exists |
| F2 | Review the 99 pending mappings, area by area (faith, emotional wellbeing, debt and money conflict, intimacy, grief, caregiving, cultural communities, health information, high sensitivity starter topics) | Approve faith and health information first; keep emotional wellbeing held until the crisis line placement and review routing are tested (doc 09, P1) |
| F3 | Faith wording (v0.1 F1) and the new "Grow in discernment" and "Discern my calling" | Keep neutral wording |
| F4 | Whether "Trust & intimacy" and "Connect with my cultural community" belong in the pilot | Include, high sensitivity and declared only; drop if the privacy assessment advises |
| F5 | Member wording of aspirations under the new terminology ("What would you like to see more of?") | Stream A2 previews will test short subject-like chips; aspiration labels can change without changing ids |

## 13. Critical assessment

* **Size.** v0.2 has 103 aspirations and 607 mappings. Every one is something to word, review and translate. The explicit list makes review possible line by line, but it is a real cost. Mitigation: most growth came from the founder's coverage list; future additions should come from measured unmet demand.
* **Same-dimension context is coarse.** It stops the clear cross-area leaks (fixture) but still lets a same-area post reach every aspiration in that area through a shared capability (the money-arguing acceptance post reaches five relationship aspirations and one communication aspiration). The hybrid classifier confirmation in doc 04 section 7 is the next filter; topic_overlap lines can tighten individual mappings.
* **Pending review reduces reach.** Faith, emotional wellbeing and debt aspirations match nothing through the matrix until reviewed. That is the intended protective default, but it should be reviewed before the internal trial so members who choose these areas still see relevant content.
* **Problems remain a liability surface.** Keep them internal, tag only when a post names one, never infer them about anyone.

## How to change the draft

Edit `needs-matrix.v0.2.json` or `content-taxonomy.v0.2.json`, then run `node scripts/taxonomy/validate.mjs` and `node --test scripts/taxonomy/*.test.mjs scripts/taxonomy-load.test.mjs`. Never renumber or delete an id: deprecate a node with `status` and `replaced_by`, retire a mapping with `status: "retired"`.
