# 03 Human Needs Matrix (working draft v0.1)

SP-MVP-EXT-001, work package WP1, requirement HM-01 and HM-02, decision D01.

**Status: PROPOSAL for founder review. Nothing here is approved.** It is a representative working draft to react to, not a validated catalogue. The source itself calls its table "a starter catalog, not an exhaustive validated taxonomy", and this draft keeps that spirit.

Machine readable seed: `docs/sp-mvp-ext-001/taxonomy/needs-matrix.v0.1.json` (checked by `node scripts/taxonomy/validate.mjs`). The content side is in `04-CONTENT-TAXONOMY.md` and `content-taxonomy.v0.1.json`; the two share one release ID, `tx-0.1`.

**Naming.** This document says "goal" for the node a member picks because that is the internal ID prefix (`goal.*`). Member-facing text should say **focus areas**, as `09-PRIVACY-GOVERNANCE-RISK.md` (gap G3) recommends, because "goals" already means creator qualification goals in the Rewards Rules and Privacy Notice.

## 1. What already exists (inventory)

The matrix must build on these, not replace them. All facts below are from the code on `origin/claude/sp-mvp-ext-001`.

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

## 2. The eight dimensions (confirmed)

The source table uses exactly these eight, and this draft keeps them: **Relationships, Finances, Career, Health, Purpose & Faith, Personal Growth, Lifestyle, Community.** Member wording differs slightly where it reads warmer ("Money" rather than "Finances", "Health & wellbeing", "Lifestyle & fun"). Founder input needed on the "Purpose & Faith" wording (section 7).

## 3. How the matrix is shaped

```
Dimension  ->  Domain  ->  Goal (what the member picks)  ->  Outcome  ->  Capabilities  ->  Content topics
                               \-> Problem (internal only, optional)
```

| Node | Count in draft | What it is | Who sees it |
|---|---|---|---|
| Dimension | 8 | Broad life area | Members (first onboarding question) |
| Domain | 39 (31 specific + one "Other or not sure" per dimension) | A specific area inside a dimension, e.g. Marriage, Dating, Parenting, Friendships, Family | Members (optional second question) |
| Goal | 67 | An aspiration the member can pick, worded positively: "Communicate better with my partner" | Members (optional third question) and only the member |
| Problem | 40 | The struggle behind a goal, e.g. "Recurring conflict". Optional per goal | **Never shown to or stored about members.** Used to label content that explicitly names a problem, and in aggregate founder reports |
| Outcome | 48 | The desired result, e.g. "Healthier communication". Shared across domains | Members see the warm `member_label` in private explanations |
| Capability | 45 | A skill or practice that gets someone to the outcome, e.g. Active listening. Shared across outcomes | Private explanations; creator guidance |
| Content topic | 56 (in the content taxonomy) | What a post is about | Everyone (topics are public on posts) |

Key design choices:

1. **Members pick goals, never problems.** ON-02's example "Communicate better" becomes a goal whose hidden problem is "Recurring conflict". The member never has to say "we argue". Only the goal ID is stored. Storing a problem against a member would be inferring a sensitive trait, which PS-01 forbids.
2. **Many to many through capabilities.** Active listening is one capability used by seven outcomes (healthier communication, deeper connection, stronger family bonds, belonging, good working relationships, effective leadership, confident communication), so it serves marriage, parenting, friendships, family, the workplace and personal growth without being copied.
3. **Problems are optional on goals.** 12 goals (plus the eight "Other or not sure" goals) are pure aspirations ("Grow in my faith", "Mentor someone") with no problem at all.
4. **Every dimension has "Other or not sure".** It matches the dimension's `explore_topics` instead of capabilities, so choosing it still gives sensible Discover results without inventing relevance (DI-06).
5. **Stable IDs** with a type prefix (`dim.`, `dom.`, `goal.`, `prb.`, `out.`, `cap.`, `top.`, `int.`). IDs never change meaning and are never reused; labels can change freely.
6. **Synonyms** on dimensions, domains, problems, capabilities and topics, for search and for the classifier prompt.

## 4. Sensitivity (a flag on every node)

| Level | Meaning in the draft | Examples |
|---|---|---|
| standard | Ordinary areas. May be inferred from behaviour only if already on the inference allowlist. | Lifestyle, Personal growth, Community, leadership |
| elevated | Personal life areas. Declared only, never inferred, never used for ads or creator-visible analytics, small cohorts suppressed in founder reports. | Parenting, friendships, saving, job search, confidence |
| high | All of elevated, plus: always skippable, never the first question, never in any creator or advertiser view, advice safety controls apply to posts (CI-06), explanations never name a problem. | Marriage and dating, debt, money conflict, emotional wellbeing, sleep and stress, faith, grief |

All goals are private whatever their level. Sensitivity governs inference, analytics, ads and advice safety, not visibility. The validator refuses a `high` interest marked inferable, matching `discover_inferable_topics()` today.

**Guidance for high sensitivity areas (proposal):**

* Ask about them only after the member has chosen the dimension, and with a visible "Skip" and "Prefer not to say".
* Phrase as aspirations. Never ask the member to rate themselves or describe a struggle (ON-04).
* Relationships: no domains about abuse, infidelity, divorce proceedings or sexuality in MVP. Posts on those subjects are left to moderation and safety controls, not goal matching.
* Health: everyday wellbeing only. No diagnoses, conditions, medications, weight targets or treatment domains (founder input, section 7). "Know where to find support when life is hard" should show a signposting card to real help services alongside content, and Discover should never imply content is a substitute for care.
* Finances: education and stories, never personalised advice. Debt goals never trigger commercial or promotional content (see the `commercial` flag in doc 04).
* Faith: shown only when the member picks Purpose & Faith; never inferred; never used to steer members who did not choose it.

## 5. The draft catalogue

The full list with IDs and synonyms is in the JSON. This is the readable version. "Problem" is internal and never shown to members.

### Relationships (`dim.relationships`, high)

Member wording: "Relationships": The people closest to you.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Marriage & partnership | Communicate better with my partner | Recurring conflict | Healthier communication | elevated |
| Marriage & partnership | Feel closer and more connected | Growing apart | Deeper connection | elevated |
| Dating | Date with clarity and healthy boundaries | Unclear boundaries | Healthy dating | elevated |
| Dating | Meet someone who shares my values | Hard to meet the right people | A compatible partner | elevated |
| Parenting | Build a stronger bond with my kids | Difficulty connecting | Stronger family bonds | elevated |
| Parenting | Create calmer family routines | Chaotic routines | Calmer family routines | standard |
| Parenting | Understand what my child needs at each stage | Unsure what a child needs | Confident parenting | elevated |
| Friendships | Make and keep good friends | Loneliness | Belonging | elevated |
| Friendships | Handle disagreements with friends well | Recurring conflict | Healthier communication | elevated |
| Family | Get along better with family | Family tension | Healthier communication | elevated |
| Family | Set healthy boundaries with family | Unclear boundaries | Respectful boundaries | elevated |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |

### Finances (`dim.finances`, high)

Member wording: "Money": Your money and financial future.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Budgeting & debt | Pay off debt | Debt stress | Freedom from debt | high |
| Budgeting & debt | Build a budget that works for me | Financial stress | Financial stability | elevated |
| Saving & wealth | Build savings I can rely on | Low savings | Financial security | elevated |
| Saving & wealth | Learn the basics of investing | Unsure about investing | Long term wealth | elevated |
| Income | Earn more | Income not enough | Higher income | elevated |
| Income | Start a side income | none | Extra income | standard |
| Money with family | Get on the same page about money with my partner or family | Financial conflict | Financial teamwork | high |
| Money with family | Teach my kids about money | Unsure how to teach kids about money | Money-wise kids | standard |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |

### Career (`dim.career`, elevated)

Member wording: "Career & work": Your work and professional growth.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Career advancement | Get promoted or take on a bigger role | Career stagnation | Career progress | standard |
| Career advancement | Work better with my manager and team | Workplace friction | Good working relationships | standard |
| Job search & career change | Find a job I enjoy | Job search struggle | A new role | elevated |
| Job search & career change | Find work that fits me better | Career that does not fit | Career clarity | standard |
| Leadership | Lead a team well | New to leading people | Effective leadership | standard |
| Leadership | Give and receive feedback with confidence | none | Good working relationships | standard |
| Business | Start a business | Unvalidated business idea | A viable business | standard |
| Business | Grow my business | Business not growing | A growing business | standard |
| Work skills | Build skills for the work I want | Skills gap | Job-ready skills | standard |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |

### Health (`dim.health`, high)

Member wording: "Health & wellbeing": Feeling well in body and mind.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Fitness & movement | Move more and stay consistent | Inconsistent habits | Sustainable fitness | elevated |
| Fitness & movement | Train for an event or a personal best | none | An athletic goal reached | standard |
| Eating well | Eat well without the stress | Inconsistent habits | Sustainable eating | elevated |
| Eating well | Plan and cook healthier meals | No time to cook | Sustainable eating | standard |
| Rest & stress | Sleep better | Poor rest | Restful sleep | elevated |
| Rest & stress | Handle stress in healthier ways | Stress overload | Healthier routines | elevated |
| Emotional wellbeing | Feel more steady and at peace | Feeling overwhelmed | Emotional balance | high |
| Emotional wellbeing | Know where to find support when life is hard | Going through a hard time | Feeling supported | high |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |

### Purpose & Faith (`dim.purpose_faith`, high)

Member wording: "Purpose & faith": Meaning, values and, if it matters to you, faith.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Purpose & direction | Find clarity about my direction | Lack of direction | Clarity of purpose | elevated |
| Purpose & direction | Use my gifts to make a difference | none | Meaningful contribution | standard |
| Faith & spiritual life | Grow in my faith | none | Spiritual growth | high |
| Faith & spiritual life | Build a steady rhythm of prayer, reflection or study | Inconsistent spiritual practice | Spiritual growth | high |
| Faith & spiritual life | Explore questions of faith | none | Spiritual exploration | high |
| Living your values | Live in line with what I value | Life out of step with values | Living your values | elevated |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |

### Personal Growth (`dim.personal_growth`, standard)

Member wording: "Personal growth": Becoming who you want to be.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Habits & follow-through | Follow through on what I start | Procrastination | Follow-through | standard |
| Habits & follow-through | Make better use of my time | Overcommitted | Focused time | standard |
| Confidence | Feel more confident | Self-doubt | Self-confidence | elevated |
| Communication skills | Speak up and present with confidence | Fear of speaking up | Confident communication | standard |
| Communication skills | Become a better listener | none | Healthier communication | standard |
| Learning | Learn something new | none | A new skill | standard |
| Learning | Read more | Inconsistent habits | A reading habit | standard |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |

### Lifestyle (`dim.lifestyle`, standard)

Member wording: "Lifestyle & fun": The things that make life enjoyable.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Hobbies & creativity | Make more time for creativity | Limited leisure | Enjoyable activities | standard |
| Hobbies & creativity | Pick up a new hobby | none | Enjoyable activities | standard |
| Travel & adventure | Travel more, on a budget I can manage | Limited leisure | Memorable travel | standard |
| Home & everyday living | Cook more at home | none | An enjoyable home life | standard |
| Home & everyday living | Keep a calmer, more organised home | Overcommitted | An enjoyable home life | standard |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |

### Community (`dim.community`, standard)

Member wording: "Community": Belonging and giving back.

| Domain | Goal the member sees | Problem (internal only) | Outcome | Sensitivity |
|---|---|---|---|---|
| Service & volunteering | Volunteer and serve others | none | Meaningful contribution | standard |
| Mentoring | Mentor someone | none | Meaningful contribution | standard |
| Mentoring | Find a mentor | No one to learn from | Guidance found | standard |
| Belonging | Feel part of a community | Isolation | Belonging | elevated |
| Belonging | Settle into a new place | Isolation | Belonging | elevated |
| Other or not sure | Something else, or not sure yet | none | Exploring this area | standard |



## 6. Shared capabilities (the many to many layer)

The most reused capabilities, and the content topics they map to. The full list of 45 is in the JSON.

| Capability | Used by outcomes | Maps to content topics |
|---|---|---|
| Active listening | 7 | Communication |
| Saying what you need, kindly | 6 | Communication, Healthy boundaries |
| Reflection | 6 | Reflection & journaling |
| Building habits | 6 | Habits & productivity |
| Budgeting | 6 | Budgeting |
| Managing time | 5 | Habits & productivity |
| Knowing your values | 5 | Purpose & values |
| Career planning | 5 | Career growth, Job search & interviews |
| Working through disagreements | 3 | Working through conflict, Communication |
| Leadership | 3 | Leadership |

Worked chain for the source's journey (Sarah): Relationships, Marriage, "Communicate better with my partner" leads to outcome Healthier communication, which needs Active listening, Saying what you need and Working through disagreements, which map to the topics Communication, Healthy boundaries and Working through conflict. Her Career goal "Get promoted or take on a bigger role" leads to Career progress, then Leadership, Negotiation, Building professional relationships and Career planning, then topics Leadership, Negotiation, Career growth and Job search. That is how a leadership post with no mention of "promotion" reaches her (doc 04, example 6).

Mappings must make sense in context (HM-02). The draft keeps capability to topic links narrow on purpose: Active listening maps only to Communication, not to Marriage, so a wedding photo is not recommended to someone working on listening skills.

### Outcomes reused for creators (CR-05)

The same 48 outcomes describe the **supply** side. When a creator says they share teaching or inspiration (CR-03), they may optionally answer "How would you like your content to help people?" from the outcomes, using creator wording (`creator_label`, for example "Help people toward career progress"). This needs no second list:

* **Demand and supply meet on one ID.** A member focused on "Get promoted" reaches `out.career_progress`; a creator who chose "Help people toward career progress" declared supply for the same node. The founder's supply and demand view (CR-10, doc 11 section 10) compares them directly.
* **Narrowed by subjects.** A creator is only offered outcomes their declared subjects can serve (outcome to capability to topic), so the list is short and relevant.
* **Two outcomes are not offered to creators:** "Feeling supported" (support in hard times should be signposting to real help, not a creator claim) and "Exploring this area" (a member-side placeholder). Every outcome carries `creator_selectable`, checked by the validator.
* **Not a credential.** A declared outcome says what the creator intends to make, never that they are qualified or that their content works (CR-12). Members never see a creator's declared outcomes as a badge in the MVP; they are used for private matching and founder reports only.
* **Never pre-filled from private focus areas.** A creator who is privately working on debt is not assumed to teach it.

## 7. Where founder input is needed

| # | Question | Draft position | Recommendation |
|---|---|---|---|
| F1 | Faith wording. Is the dimension "Purpose & faith", "Faith & purpose" or "Meaning & faith"? Are faith goals worded "Grow in my faith" or more specifically Christian? | "Purpose & faith", prompt "Meaning, values and, if it matters to you, faith". Neutral goal wording. | Keep neutral wording in onboarding so members of any or no faith feel welcome; let Christian creators' own content carry the specific language. Matthew 4:19 stays in the brand story, not in a goal label. |
| F2 | Health boundaries. Which health areas are in scope? | Everyday wellbeing only: fitness, eating well, rest and stress, emotional wellbeing. No conditions, diagnoses, weight targets, medication, pregnancy or fertility. | Keep this boundary for MVP. Emotional wellbeing goals show a support signpost. Ask counsel before adding anything clinical. |
| F3 | Coverage priorities. Which domains matter most for pilot creators and members? | All 31 specific domains seeded equally. | Before pilot, mark 10 to 12 "priority" domains where you can recruit creators (the source's 14 rows are a good start). Show all domains, but measure unmet demand on the priority ones first. Expand only from real demand (HM-02). |
| F4 | Relationships scope. Should anything beyond marriage, dating, parenting, friendships and family be included (for example single parenting, blended families, caring for parents, grief)? | Not as domains. Grief exists only as a content topic. | Wait for demand data. Each addition is another high sensitivity area to moderate. |
| F5 | Interest cap. The draft proposes five new interests (Relationships & dating, Career & work, Personal growth, Community & giving back, Life moments & stories), making 22. The current cap is 5 per member. | Cap unchanged. | Keep 5 for now, or raise to 8 if pilot members say 5 is too few. Do not add more interests than this. |
| F6 | Priorities. ON-02 allows optional priorities. | Goals can be marked "priority" (at most 3). Priorities rank Discover, never exclude. | Agree. |

## 8. Critical assessment (where the proposal adds risk or cost)

* **Size and upkeep.** Even this "representative" draft has about 300 nodes and several hundred links. Every node is something the founder must word, keep consistent and eventually translate. For Discover in MVP, only goal, outcome, capability and topic are needed. Problems add classification cost, error risk and liability (labelling a post as addressing "debt stress" reads like advice). **Recommendation:** keep problems internal, tag a post with a problem only when the post names it, and do not ask the AI to infer problems.
* **Onboarding length.** Three levels of optional questions across eight dimensions can easily take several minutes. **Recommendation:** onboarding asks dimension then domain only; goals appear inline as chips and can be skipped entirely. Deeper goals later in settings (ON-04 "deeper profiling later").
* **Privacy.** Selected goals are special category data in practice (health, faith, relationships, finances). Collection is optional and declared, which is right, but it increases breach impact and deletion scope. **Recommendation:** store goal IDs only, in their own table, excluded from analytics exports and ad systems, deleted with the account, and never shown to creators even in aggregate below the cohort floor.
* **Manipulation risk.** A goal like "Pay off debt" could attract predatory "get rich" content. **Recommendation:** the `commercial` flag (doc 04) excludes promotional posts from goal matching for high sensitivity goals.
* **Simpler alternative worth considering.** A goals list with direct goal to topic links (no outcome or capability layer) would be about a third of the size and good enough for pilot matching. The capability layer earns its keep mainly for creator recruitment ("which skills are under-served") and for the many to many reuse. If founder time is tight, start with goal to topic only and add capabilities after pilot. This draft includes capabilities because the source asks for them.

## 9. How to change the draft

Edit the JSON, then run `node scripts/taxonomy/validate.mjs` and `node --test scripts/taxonomy/validate.test.mjs`. The validator checks unique IDs, that every mapping resolves to the right kind of node, no orphan topics or capabilities, every domain has an outcome, every dimension has an "Other or not sure" domain and every node carries a sensitivity flag. Versioning and Control Center administration are described in doc 04, section 8.
