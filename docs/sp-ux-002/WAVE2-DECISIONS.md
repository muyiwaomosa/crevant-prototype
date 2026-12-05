# Wave 2 decisions: taxonomy mappings and Discover ranking values

Dec 5, 2026. Prepared for the founder. Packages what already exists
(`25-TAXONOMY-REVIEW-BATCHES.md`, `taxonomy-review/review-batches.tx-0.2.json`,
`16-DISCOVER-RANKING.md`, migrations 20270108000000 to 20270112000000 on
`main` 7a1ee2e). Nothing here runs until the founder authorizes Wave 2.

## 1. Taxonomy mappings (A1 to A3)

### What the 149 actually gate

Verified in the code:

* **`focus_areas` needs none of them.** Members choose life areas and
  aspirations (nodes); storing those choices reads no mapping. The switch can
  go on with every one of the 149 still pending.
* **Discover "For you" reads three kinds**: `explores` (a life area to its
  topics) and the aspiration chain `leads_to`, `needs`, `maps_to`. Only
  `proposed_active` or human reviewed `active` mappings are served; pending
  ones are stored and never used.
* **Everything else is classifier only (Wave 3)**: `in_dimension`,
  `typical_purpose`, `relates_to` and the problem routes. Nothing in Discover
  or focus areas reads them; they reach the classifier through
  `taxonomy.usable_mappings()` (service role only).
* **The real gap for Discover is `explores`.** Personal Growth, Lifestyle,
  Community and Career already explore their topics (15 mappings, usable).
  Relationships, Finances, Health and Purpose & Faith explore nothing until
  T-B07 is decided, so a member who picks one of those four whole life areas
  gets no life area topics in For you. Their aspiration routes are mostly
  usable already (96 of 107 `leads_to`, 167 of 186 `needs`, 94 of 105
  `maps_to`); the batches below fill the rest.
* The T-B03 precondition in doc 25 is met: 20270112000000 (Integration 3)
  serves a high sensitivity aspiration only with the member's express consent
  to its life area.

### Batches in priority order

| Priority | Batch | Count | Gates | Recommendation |
|---|---|---|---|---|
| 1 | T-B07 Topics a sensitive life area explores | 15 | For you for Relationships, Finances, Health, Purpose & Faith | **Approve all 15 as active.** Everyday topics (budgeting, sleep, friendship, marriage...). The 3 faith rows (`dim.purpose_faith explores` faith_spirituality, purpose_values, reflection_journaling) decided as their own sitting, as doc 25 asks; recommended approve, since only members who chose Purpose & Faith with consent reach them |
| 2 | T-B05 Money stress, debt, money as a couple | 8 | Aspirations "pay off debt", "same page on money" | **Approve all 8** |
| 3 | T-B04 Faith and spiritual growth | 14 | The four faith aspirations | **Approve all 14**, one by one (each reason names the aspiration) |
| 4 | T-B06 Emotional wellbeing, support, caregiving | 12 | Emotional and support aspirations | **Keep pending.** Doc 25 conditions it on support signposting, which is not built. Members choosing these still get declared interests and other routes |
| 5 | T-B02 Health near the clinical boundary | 5 | "Health information" aspiration | **Keep pending** until the advice safety controls (CI-06) exist |
| 6 | T-B03 Trust and intimacy, cultural community | 3 | Two aspirations | **Keep pending until counsel** gives the cultural and high sensitivity wording (Notice 1.1 [COUNSEL]) |
| Wave 3 | T-B08, T-B09, T-B10 life area tags (17, 25, 8); T-B11 classifier priors (4) | 54 | Classifier only | Decide with Wave 3 |
| Deferred | T-B01 Problem routes | 38 | Nothing (D-8: Discover does not use problem routes) | Keep pending |

Before `goal_discover` goes on: priority 1 is the one that matters; 2 and 3
are quick wins. Before `focus_areas`: none. Rows 4 to 6 can follow at any
time without blocking Wave 2.

The doc 25 question "raise Cultural communities from elevated to high" needs a
new taxonomy release; it is not needed for Wave 2 because observed topics come
only from classification (Wave 3). Leave it with T-B03 and counsel.

Named delegate (`taxonomy_delegated_review`): Wave 3. None of the 149 can be
delegated anyway (all elevated or high).

### How the founder records a decision (existing tooling)

The decision function is `public.app_founder_taxonomy_review_mapping(version,
from, relation, to, decision, reviewer, reason)`: founder only, decision
`active` (needs a human reviewer; null means the founder), reason 3 to 500
characters, recorded in `taxonomy.changes`. It works on a loaded draft or the
active version, so the founder can decide right after the Wave 2 load and
before activating tx-0.2. `<version>` is the id shown by
`select * from public.app_founder_taxonomy_versions();`.

Member Production SQL editor, acting as the founder (priority 1 shown;
priorities 2 and 3 use the same form with the rows from
`review-batches.tx-0.2.json`, which Claude will print on request):

```sql
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<founder account id>', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_founder_taxonomy_review_mapping(<version>, f, 'explores', t, 'active', null,
         'T-B07: everyday topic explored by a life area the member chose with consent (Wave 2, founder Dec 5)')
from (values
  ('dim.finances', 'top.budgeting'), ('dim.finances', 'top.personal_finance'), ('dim.finances', 'top.saving'),
  ('dim.finances', 'top.side_income'), ('dim.health', 'top.fitness_exercise'), ('dim.health', 'top.healthy_living'),
  ('dim.health', 'top.nutrition'), ('dim.health', 'top.sleep'), ('dim.relationships', 'top.communication'),
  ('dim.relationships', 'top.family_life'), ('dim.relationships', 'top.friendship'), ('dim.relationships', 'top.marriage')
) as m(f, t);
-- Faith, as its own decision:
select public.app_founder_taxonomy_review_mapping(<version>, 'dim.purpose_faith', 'explores', t, 'active', null,
         'T-B07 faith: topic explored by Purpose & Faith, served only with consent (Wave 2, founder Dec 5)')
from (values ('top.faith_spirituality'), ('top.purpose_values'), ('top.reflection_journaling')) as m(t);
commit;
```

Check: `select * from public.app_founder_taxonomy_review_records();` lists the
15 with the founder as reviewer.

## 2. Discover ranking values (D-1, D-2)

Recommendation: **approve the ranking logic (D-1) and dr-0.1 as provisional
pilot values (D-2)**, the same approach as reading rule v1: start with them,
refine from pilot feedback. The doc 16 section 11 offline evaluation is
replaced by the pilot trial (section 11 item 6), per your no new assessment
direction. Nothing in the code argues for different values. D-3 and D-4 stay
true; D-5 stays off (built).

| Parameter | Value | What it does |
|---|---|---|
| `w_declared_interest` | 1.0 | Weight of an interest the member declared |
| `w_aspiration` | 1.2 | Weight of a topic reached through a chosen aspiration, in its life area |
| `w_dimension` | 0.8 | Weight of a topic the chosen life area explores |
| `w_dimension_interest` | 0.5 | Weight of a wider interest within that life area |
| `w_capability_anchored` | 0.4 | Weight of a capability topic outside the aspiration's context |
| `w_behavioural` | 0.5 | Learned interest, only if the member turned activity on (default off) |
| `w_creator_subject` | 0.3 | Bonus when the creator publicly declared the subject |
| `w_creator_observed` | 0.2 | Bonus for an opted in creator's observed topic (inert until Wave 3) |
| `w_perspective` | 0.2 | Bonus for a perspective the member asked for |
| `w_explore` | 0.5 | Base score for exploration picks |
| `priority_multiplier` | 1.5 | Boost for selections marked as a current priority |
| `relevance_cap` | 3.0 | Ceiling so stacked routes cannot dominate |
| `freshness_half_life_hours` | 72 | A post's freshness halves every 3 days |
| `freshness_floor` | 0.35 | Older relevant posts keep at least 35% |
| `max_age_days` | 30 | Posts older than 30 days are not ranked |
| `max_per_creator` | 2 | At most 2 posts per creator on a page |
| `creator_repeat_factor` | 0.6 | Each further post from the same creator counts less |
| `topic_repeat_factor` | 0.85 | Same for repeated topics |
| `topic_cap_share` | 0.4 | One topic fills at most 40% of a page (never empties it) |
| `explore_every` | 7 | Every 7th slot is an exploration pick |
| `cold_start_every` | 5 | Every 5th slot can go to a new or low frequency creator |
| `cold_start_days` | 14 | A creator counts as new for 14 days |
| `cold_start_max_posts` | 3 | Or while they have 3 posts or fewer |
| `candidate_pool` | 400 | Posts considered per request |
| `behavioural_window_days` | 30 | Activity window for learned interests |
| `behavioural_min_posts` | 2 | Posts needed to learn an interest |
| `behavioural_max_interests` | 3 | Learned interests kept |
| `observed_min_posts` | 2 | Posts needed for an observed creator topic |
| `creator_subjects_public_only` | true | Only subjects the creator made public |
| `explain_sensitive_generic` | true | Never name a high sensitivity match in the explanation |

Verified: the jsonb below passes `discover.param_problems` (every key present,
no unknown key, all within bounds; the migration checks the same values on
seeding). A new version name is required: `dr-0.1` already exists
(`version_exists`) and is already active, and only a draft can be activated.
`dr-0.1-approved` matches the version pattern. Activation retires `dr-0.1` and
never touches the `goal_discover` switch.

```sql
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<founder account id>', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_founder_discover_ranking_propose('dr-0.1-approved', '{
  "w_declared_interest": 1.0, "w_aspiration": 1.2, "w_dimension": 0.8, "w_dimension_interest": 0.5,
  "w_capability_anchored": 0.4, "w_behavioural": 0.5, "w_creator_subject": 0.3, "w_creator_observed": 0.2,
  "w_perspective": 0.2, "w_explore": 0.5, "priority_multiplier": 1.5, "relevance_cap": 3.0,
  "freshness_half_life_hours": 72, "freshness_floor": 0.35, "max_age_days": 30, "max_per_creator": 2,
  "creator_repeat_factor": 0.6, "topic_repeat_factor": 0.85, "topic_cap_share": 0.4, "explore_every": 7,
  "cold_start_every": 5, "cold_start_days": 14, "cold_start_max_posts": 3, "candidate_pool": 400,
  "behavioural_window_days": 30, "behavioural_min_posts": 2, "behavioural_max_interests": 3,
  "observed_min_posts": 2, "creator_subjects_public_only": true, "explain_sensitive_generic": true
}'::jsonb, 'dr-0.1 values, approved provisionally for the pilot (founder, Wave 2)');
select public.app_founder_discover_ranking_activate('dr-0.1-approved', true,
  'Founder approved D-1 and D-2 provisionally for the pilot; refine from pilot evidence');
commit;
```

Check: `select public.app_founder_discover_ranking_config();` shows
`dr-0.1-approved` active with approved true, `dr-0.1` retired.

## 3. `observed_summary_consent` belongs in Wave 3

Verified: the observed summary (`app_observed_creator_profile`) returns
`available: false` and no topics unless `content_classification` is on, and
Discover's observed creator bonus (`discover.creator_observed_topics`) reads
only accepted classification labels while classification is on and not
shadowed. Both are built from classification labels. With the switch on in
Wave 2, creators could only record a consent that has no visible effect.

Recommendation: **move `observed_summary_consent` to Wave 3**, together with
classification and the P18 line. Wave 2 becomes `creator_profiles`,
`focus_areas`, `member_preferences`, `goal_discover`.

## 4. Decisions for the founder

| # | Decision | Recommendation |
|---|---|---|
| W2-1 | T-B07, 15 explores mappings (12 plus 3 faith) | Approve as active |
| W2-2 | T-B05 (8) and T-B04 (14) | Approve as active |
| W2-3 | T-B06, T-B02, T-B03 | Keep pending (signposting, CI-06, counsel) |
| W2-4 | T-B08 to T-B11 and T-B01 | Wave 3 or deferred |
| W2-5 | D-1 ranking logic, D-2 dr-0.1 values | Approve provisionally for the pilot as `dr-0.1-approved` |
| W2-6 | `observed_summary_consent` | Move to Wave 3 |
