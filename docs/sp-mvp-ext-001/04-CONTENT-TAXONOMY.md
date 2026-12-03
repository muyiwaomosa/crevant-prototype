# 04 Universal content taxonomy (working draft v0.1)

SP-MVP-EXT-001, work package WP1, requirements CI-01 to CI-06 and DI-01, decision D01 (and inputs to D03).

**Status: PROPOSAL for founder review. Nothing here is approved.** No migration is included; tables in section 8 are a design sketch only.

Machine readable seed: `docs/sp-mvp-ext-001/taxonomy/content-taxonomy.v0.1.json`. It shares release `tx-0.1` with the Human Needs Matrix (`03-HUMAN-NEEDS-MATRIX.md`, `needs-matrix.v0.1.json`). Check both with `node scripts/taxonomy/validate.mjs` and `node --test scripts/taxonomy/validate.test.mjs` (25 tests; this folder is not in the `npm test` glob, which only covers `scripts/*.test.mjs`).

## 1. Principles

1. **Ordinary expression is equal.** A birthday, a joke or a match highlight is as legitimate as a how-to. Problems and outcomes are optional and empty for ordinary updates (CI-01).
2. **Classify the post, never the person.** Labels describe what a post says. Nothing about the author's or reader's beliefs, health or circumstances is inferred (PS-01).
3. **Publish first, classify later.** No mandatory tags, no AI wait. Home never depends on classification (CI-02, CI-06).
4. **Unknown is a valid answer.** Low confidence stays unclassified or goes to review. No invented relevance (DI-06).
5. **Reuse what exists.** The author's own topic (`social.posts.topic`) and the 17 interest slugs stay as they are; the taxonomy adds finer topics beneath them.

## 2. The facets at a glance

| Facet | Values | Who sets it | Required? |
|---|---|---|---|
| Topics | 56 controlled topic IDs (`top.*`), grouped under 22 interests | AI suggestion, creator correction | No. Zero topics means unknown |
| Purpose | Primary plus optional secondary from: educate, equip, inspire, express, connect, entertain (plus proposed "ask") | AI suggestion, creator correction | No |
| Format | text, photo, video | Rule from `social.posts.media_kind`. Never AI | Always (automatic) |
| Problems addressed | Problem IDs from the needs matrix | AI only when the post itself names the problem | No, and empty by default |
| Outcomes supported | Outcome IDs | **Not classified.** Derived at match time from topics (section 7) | n/a |
| Skills | Capability IDs | **Not classified.** Derived from topics | n/a |
| Perspective | personal experience, professional, faith based, research based, opinion | AI only when explicitly evidenced in the post | No |
| Commercial | true or false | AI suggestion or creator declaration | No (default false) |
| Provenance | source, confidence, release, model, revision, inputs, review state | System | Always |

Creator-side facets on the same taxonomy (requirements CR-03 to CR-06) describe a **creator**, never a post: sharing intents, subjects, creator outcomes and background (section 10).

## 3. Topics

**Two layers, one of them existing.** Members keep choosing broad *interests* (the 17 existing `social.topics` slugs, plus 5 proposed). Posts get finer *topics*, each rolling up to exactly one interest. So a post labelled "Leadership" still counts for members who chose "Career & work", and a post labelled "Budgeting" counts for "Money & business", with no change to how interests work today.

Topics marked "everyday" in the JSON are ordinary social topics (sports, comedy, music, travel, food, family life, celebrations, personal stories and so on). They are valid with no link to any goal.
| Interest (existing slug or proposed) | Sensitivity | Inferable today | Topics beneath it |
|---|---|---|---|
| Food & cooking (`food`) | standard | yes | Food & cooking |
| Money & business (`money`) | standard | yes | Budgeting (elevated), Paying off debt (high), Saving (elevated), Investing basics (elevated), Side income, Money & family (elevated), Starting a business, Sales & marketing, Running a business |
| Tech (`tech`) | standard | yes | Technology |
| Learning (`learning`) | standard | yes | Learning & education |
| Music (`music`) | standard | yes | Music |
| Film & TV (`film`) | standard | yes | Film & TV |
| Comedy (`comedy`) | standard | yes | Comedy |
| Gaming (`gaming`) | standard | yes | Gaming |
| Art & design (`art`) | standard | yes | Art & design, Photography & crafts |
| Fashion & beauty (`style`) | standard | yes | Fashion & beauty |
| Books & writing (`books`) | standard | yes | Books & writing |
| Fitness (`fitness`) | standard | yes | Fitness & exercise |
| Sports (`sports`) | standard | yes | Sports, Outdoors & adventure |
| Health & wellness (`wellness`) | high | no | Sleep (elevated), Stress & rest (elevated), Emotional wellbeing (high), Nutrition & meal planning (elevated) |
| Faith & Spirituality (`faith`) | high | no | Faith & spirituality (high), Prayer, study & reflection (high) |
| Travel (`travel`) | standard | yes | Travel |
| Family & parenting (`family`) | elevated | no | Parenting (elevated), Child development (elevated), Family life (elevated), Home & everyday living |
| Relationships & dating (proposed) | elevated | no | Marriage & partnership (elevated), Dating (elevated), Friendship, Communication, Working through conflict (elevated), Healthy boundaries (elevated) |
| Career & work (proposed) | standard | no | Career growth, Leadership, Job search & interviews, Negotiation, Working with others, Public speaking |
| Personal growth (proposed) | standard | no | Habits & productivity, Confidence, Reflection & journaling, Purpose & values |
| Community & giving back (proposed) | standard | no | Volunteering & service, Mentoring, Local community |
| Life moments & stories (proposed) | standard | no | Celebrations, Personal stories, Grief & loss (high) |


Notes on the topic layer:

* The existing post topic chosen by the author maps to its interest directly. The AI adds finer topics beside it and never overwrites the author's choice. If they disagree, the author's choice wins for display; both are stored.
* `money` stays standard and inferable as today, but the budgeting, debt and family money topics under it carry their own elevated or high flags and are never inferred. Inference should move from interest level to topic level when Discover affinity is switched on.
* "Home & everyday living" sits under Family & parenting only because no existing interest fits; that is a compromise to revisit.
* `ads.categories` is deliberately not mapped: ads stay separate from content interests and goals, as the advertising migration requires.

## 4. Purpose

The six purposes in the source are kept. Should more be added?

| Candidate | Assessment | Recommendation |
|---|---|---|
| Inform / news | Overlaps with educate. A news label invites misinformation and current-affairs moderation work that the pilot is not resourced for. | **Do not add.** Use educate. |
| Celebrate | Birthdays and anniversaries already fit express plus connect, and the acceptance example uses exactly that. A separate value adds a classification choice with no different Discover behaviour. | **Do not add.** Use the "Celebrations" topic instead. |
| Ask / seek help | Changes behaviour: a question is not advice, should not be recommended to goal seekers as if it were, and sensitive asks ("how do I cope with...") need safety handling. | **Add as optional seventh value** (proposed, `pur.ask`). Cheap and useful. Founder decision. |
| Promote / sell | Promotion is not a purpose: a sponsored post can still educate. What matters is disclosure and keeping sales content away from vulnerable goals (debt, health). | **Do not add as a purpose.** Use a separate `commercial` flag. |

Minimal recommended set: educate, equip, inspire, express, connect, entertain, plus ask. Seven values, one primary and one optional secondary.

## 5. Format, perspective and provenance

**Format** is set by rule from the existing publisher (`social.posts.media_kind`: null for text, photo, video). The AI never sets it. Captions count as text input for classification. Reposts are not classified separately; the canonical post's labels apply.

**Perspective** is only recorded when the post itself shows it:

| Value | Evidence required in the post |
|---|---|
| Personal experience | The author says it is their own experience ("we", "I tried", "my story") |
| Professional | The author states a professional role. Self-declared, never verified, never shown as a credential or used to imply expertise (CI-06) |
| Faith based | The post explicitly draws on faith, scripture or prayer |
| Research based | The post cites research, data or a named source. Not a judgement of quality |
| Opinion | The post presents a view as the author's opinion |

Perspective describes the post. It is never stored about members, never used to infer a reader's beliefs, and faith based posts are recommended only to members who chose faith interests or goals.

**Provenance** stored with every label set: `source` (ai, creator, founder_review, rule), `confidence` per label, `taxonomy_release` (for example `tx-0.1`), `model` (provider model and prompt version), `content_revision` (the post revision classified), `inputs_used` (text, caption, transcript, image; never private goals or messages), `review_state` (unreviewed, auto_accepted, needs_review, confirmed, corrected, rejected), `classified_at`, `reviewed_by`.

## 6. Worked examples

The first four are the source's acceptance examples. The last column comes from the goal matching rule in section 7, which the validator recomputes so the examples cannot drift from the rule. The number in brackets is how many of the outcome's capabilities the post touches.

| # | Post | Format | Topics | Purpose (primary / secondary) | Problem | Perspective | Goal outcomes it can serve (score) |
|---|---|---|---|---|---|---|---|
| 01 (acceptance) | Celebrating 10 years of marriage today. Photo of the two of us at dinner. | Photo | Marriage & partnership, Celebrations | Express / Connect | none | Personal experience | none |
| 02 (acceptance) | Five ways we stopped arguing about money (after 3 years of trying). | Text | Marriage & partnership, Money & family, Working through conflict | Educate / Express | Financial conflict | Personal experience | Financial teamwork (2), Deeper connection (1), Good working relationships (1), Healthier communication (1), Money-wise kids (1), Stronger family bonds (1) |
| 03 (acceptance) | A funny football clip (goalkeeper slips, crowd laughs). | Video | Sports, Comedy | Entertain / none | none | none | none |
| 04 (acceptance) | Uncaptioned photo; subject unclear. | Photo | unknown (unclassified) | none / none | none | none | none |
| 05 | Happy 40th birthday to my big brother! Still beating me at everything. | Photo | Celebrations, Family life | Connect / Express | none | Personal experience | none |
| 06 | One year managing a team. Biggest lesson: praise in public, give feedback in private, and ask before you assume. | Text | Leadership, Working with others | Equip / Educate | none | Personal experience | Effective leadership (2), Career progress (1), Good working relationships (1), A growing business (1) |
| 07 | 15 minute weeknight dinner: one pan, five ingredients. Recipe in the caption. | Video | Food & cooking, Nutrition & meal planning | Equip / Entertain | none | none | Sustainable eating (2), An enjoyable home life (1) |
| 08 | The verse I read every morning before work, and why it steadies me. | Text | Faith & spirituality, Prayer, study & reflection | Inspire / Express | none | Faith based, Personal experience | Spiritual exploration (1), Spiritual growth (1) |
| 09 | Sunset over Lisbon from the castle walls. 10/10 would climb again. | Photo | Travel | Express / Entertain | none | Personal experience | none |
| 10 | Paid off my last credit card today. Here is the simple spreadsheet I used for 18 months. | Photo | Paying off debt, Budgeting, Personal stories | Inspire / Equip | Debt stress | Personal experience | Freedom from debt (2), Financial security (1), Financial stability (1), Financial teamwork (1), Memorable travel (1), Money-wise kids (1) |
| 11 | Any tips for getting a two year old to sleep past 5am? Asking for a very tired friend (me). | Text | Parenting, Child development | Connect / Entertain (would be Ask) | none | Personal experience | none |
| 12 | New study: a 10 minute walk after meals lowered blood sugar spikes in adults (link to the journal). | Text | Fitness & exercise, Nutrition & meal planning | Educate / none | none | Research based | An athletic goal reached (1), Sustainable eating (1), Sustainable fitness (1) |
| 13 | My budgeting course opens Monday. 20% off for the first 50 people. | Text | Budgeting | Equip / none; commercial flag | none | none | none |

What the examples show:

* **Acceptance examples hold.** The anniversary (1) is Marriage, express and connect, no problem. The money post (2) is Marriage and money, educate and express, with "Financial conflict" because the post names it. The football clip (3) is Sports, entertain, no goal. The uncaptioned photo (4) stays unknown.
* **Birthday scenario (5).** Celebrations and Family life, connect and express. It matches no goal, so it is never presented as career or marriage advice, but members interested in "Life moments & stories" or "Family & parenting" can find it in Discover. Followers see it on Home exactly as today.
* **Promotion scenario (6).** The post never says "promotion". The member's goal "Get promoted or take on a bigger role" reaches Career progress, then Leadership, then the topic Leadership, and the post matches. The validator test suite checks this.
* **Weak links are visible.** Example 10 touches "Memorable travel" with a score of 1 only because travel planning includes budgeting. The score keeps it at the bottom; a founder setting could later require a score of 2 for high sensitivity goals.
* **Commercial (13) and question (11) posts are not goal matches.** They can still be found through interests.

## 7. Connecting the matrix to content (Discover matching)

```
Member side (private)                              Post side (public labels)
goal -> outcome -> capabilities -> topics   <-match->   post topics (+ purpose gate)
interests (existing)                        <-match->   post interest (author topic or topic roll-up)
```

Proposed deterministic rule (DI-01, "rules first, AI labels are inputs"):

1. **Eligibility first.** Blocks, visibility, moderation, followed-author exclusion and every existing Discover rule apply before any matching (DI-03). Home is untouched (DI-04).
2. **Goal match.** A post can serve goals only if its purpose (primary or secondary) is educate, equip or inspire, it is not commercial, and it has accepted topics. It then serves every outcome with a capability mapped to one of its topics. Score is the number of that outcome's capabilities touched. Priority goals rank first; priorities never exclude other goals (ON-02).
3. **Interest match.** Every post, including ordinary ones, matches members through its interest exactly as For you does today.
4. **Mix, not replace.** For you blends goal matches, interest matches and the existing exploration slots and per-creator and per-topic limits (from `20261231900000`). Goal matches should take at most an agreed share (illustrative: half) so recreational content is never crowded out.
5. **Explanations stay private** and use the warm outcome wording: "Because you're working on: Conversations that bring you closer". Never a problem label. Dismiss and "not interested" already exist in Discover settings and are extended to goals (ON-06, DI-03).
6. **No classification, no goal match.** Unclassified posts still appear through interests (if the author chose a topic), creator search and exploration (DI-06).

To keep reads fast, publishing a release precomputes each goal's topic set (the `topicsForGoal` function in the validator shows the logic) into the release snapshot.

## 8. Versioning and administration

### 8.1 What the founder should be able to do in Control Center without a deployment

| Routine change | In Control Center | Notes |
|---|---|---|
| Edit labels, member wording, descriptions, sort order | Yes | Takes effect when the draft release is published |
| Add or remove synonyms | Yes | |
| Add a domain, goal, outcome, capability or topic | Yes | Must pass the validation checks before publishing |
| Add or remove a mapping (goal to outcome, outcome to capability, capability to topic, topic to interest) | Yes | Same |
| Deprecate a node, or merge one into another | Yes | Never delete. Merging sets `replaced_by` |
| Raise a node's sensitivity | Yes | Immediate effect on publish |
| Lower a node's sensitivity, or make an interest inferable | **No, engineering and privacy review** | Lowering protection should not be a one-click change |
| Add a dimension, a facet, or a new purpose value | **No, engineering change** | Changes classifier prompts, UI and tests |

### 8.2 Proposed tables (design level only, no migration)

| Table | Purpose | Key columns |
|---|---|---|
| `tax.releases` | One row per release | `id` (`tx-0.1`), `status` (draft, published, retired), `based_on`, `published_at`, `published_by`, `notes`, `checksum` |
| `tax.nodes` | Every node of every kind, one table | `id` (stable, primary key), `kind`, `parent_id` (dimension for a domain, domain for a goal, interest for a topic), `label`, `member_label`, `description`, `sensitivity`, `status` (active, deprecated, proposed), `replaced_by`, `introduced_in`, `deprecated_in`, `sort_order`, `everyday`, `is_other`, `legacy_slug` |
| `tax.edges` | All many to many links | `from_id`, `to_id`, `relation` (goal_problem, goal_outcome, outcome_capability, capability_topic, dimension_explore_topic), `introduced_in`, `removed_in` |
| `tax.synonyms` | Search and classifier terms | `node_id`, `term`, `locale`, `kind` (synonym, legacy_slug, search_alias) |
| `tax.release_snapshots` | Immutable published copy | `release_id`, `payload` (the whole taxonomy as JSON, same shape as the seed files), `goal_topics` (precomputed) |
| `tax.change_log` | Audit | `actor`, `release_id`, `action`, `node_id`, `before`, `after`, `reason`, `at` |

How it works:

1. Edits always go to the single **draft** release. Nothing members see changes while editing.
2. **Publish** runs the same checks as `scripts/taxonomy/validate.mjs` (in SQL or an Edge Function), refuses on any error, writes an immutable snapshot, and switches the "current release" pointer. Discover, onboarding and the classifier read only the current snapshot.
3. **Rollback** is pointing back to the previous snapshot. No data is lost.
4. **Version numbers:** minor (`tx-0.2`) for additions, wording, synonyms and mappings; major (`tx-1.0`) for merges, deprecations or sensitivity changes, which deserve a closer look.
5. A feature switch in `ops.feature_switches` (for example `goal_discover`, off) gates all member-facing use, matching how Discover affinity is gated today.

### 8.3 Deprecation, merging and member data

* Nodes are never deleted and IDs are never reused.
* A deprecated node keeps working for history. If it has `replaced_by`, readers follow the chain at read time: a member who chose an old goal is treated as having the new one, and is shown it next time they open settings. No silent bulk rewrite of member data.
* A deprecated node with no replacement is dropped from matching and the member sees "this option was retired" in settings, with the choice to pick another.
* Merging two topics: mark the old one deprecated with `replaced_by`, move its synonyms to the new one. Posts keep their old labels; matching resolves them through `replaced_by`, so no reclassification is needed.

### 8.4 How classifications reference the version

Each classification row (design sketch: `social.post_classifications`) stores `post_id`, `content_revision`, `taxonomy_release`, the labels, and the provenance fields in section 5. Labels are always IDs, never free text. When the taxonomy changes, old rows stay valid because IDs are stable and `replaced_by` resolves them. Posts are reclassified only on a material revision of the post (CI-05), not on every taxonomy release. A bulk reclassification after a major release is an explicit founder action with a spend cap.

The classifier is given only the current release's active topic, purpose and perspective IDs with labels and synonyms, plus the post's public text, caption and (if approved) transcript. Its output is validated against those IDs; anything else is discarded (CI-03).

## 9. Critical assessment

* **The facet list is longer than the pilot needs.** Topics and purpose drive almost everything in Discover. Problems, outcomes and skills as stored post labels would multiply AI cost and error and look like advice claims. **Recommendation:** classify topics, purpose, perspective and the commercial flag only; derive outcomes and skills from topics; tag problems only when named in the post.
* **Accuracy will be uneven.** Short, joking or photo-only posts will often come back unknown. That is acceptable by design, but goal-aware Discover will look thin until enough posts carry topics. Reusing the author's own topic choice (already in the composer) is the cheapest way to improve coverage; consider gently suggesting a topic after posting.
* **Perspective is the riskiest facet.** "Faith based" and "professional" labels can be wrong and can look like endorsements. Keep them out of anything public in MVP; use them only for private matching and founder reporting.
* **Founder admin cost.** A Control Center editor for nodes, edges and releases is real work (an editor, validation, publish and audit). **Simpler alternative for the pilot:** keep the taxonomy in these JSON files, load it by a migration, and let Control Center change only labels, synonyms, sort order and active or deprecated status. Build the full editor only if pilot demand shows frequent structural changes. This draft recommends the simpler path for MVP.

## 10. Creator intelligence facets (CR-01 to CR-12)

The founder's Creator Intelligence and Supply Profiling addition (cited as CR-01 to CR-12 to avoid clashing with CI-01 to CI-06) reuses this taxonomy rather than adding a second one. The registration flow that asks these questions is in `11-REGISTRATION-ARCHITECTURE.md`. Everything below is in `content-taxonomy.v0.1.json` and checked by the validator.

### 10.1 Sharing intents mapped to content purposes (CR-03)

"What would you like to share?" Multi-select, optional, editable.

| Sharing option (`shr.*`) | Content purposes it corresponds to | Asks "How would you like your content to help people?" (CR-05) |
|---|---|---|
| Teaching and education | educate, equip | Yes |
| Inspiration and encouragement | inspire | Yes |
| Personal life and experiences | express, connect | No |
| Entertainment and creativity | entertain, express | No |
| Conversations and perspectives | connect, express, ask (proposed) | No |

The mapping is the bridge between what a creator **intends** to share and what the classifier **observes** in their posts (purpose labels), so the two can be compared without any new vocabulary. If the founder does not approve "ask" (T1), the last row simply maps to connect and express. The validator refuses a sharing option whose outcome question does not follow its purposes.

### 10.2 Creator subjects (CR-04)

"What do you enjoy creating content about?" uses the **same IDs as post classification**: interests (`int.*`) as subjects, and optional specific topics (`top.*`) beneath a chosen subject. Because declared subjects and observed post topics share IDs, declared and observed supply compare directly (CR-07, CR-10).

* **Reuse:** the existing `social.creator_topics` (max 3 interest slugs, `20261211000000`) already is "declared subjects" at interest level. It is extended, not replaced: the five proposed interests are added to `social.topics`, and finer topics go in a companion store (doc 11, section 7).
* **Never restricts publishing** (CR-08). A creator who declared Food may post about anything; the composer's topic picker still offers every topic.
* **Pre-fill** (doc 11): suggestions come from interests and, for Learn plus Create members, from chosen focus areas. Only standard sensitivity subjects are pre-ticked; elevated and high ones are suggested unticked, because subjects can be shown on a profile and a private focus area must never leak into a public profile by default. The validator test suite checks this (`subjectSuggestionsForFocus`).
* **Cap:** recommend raising the creator subject cap from 3 to 5 to match interests (one constant and one SQL check), with any number of specific topics up to 10.

### 10.3 Creator outcomes (CR-05)

Only when a chosen sharing option maps to educate, equip or inspire. Options are the Human Needs Matrix outcomes, with creator wording (`creator_label`, for example "Help people toward healthier communication"), **narrowed to outcomes the creator's subjects can serve** (outcome to capability to topic, `creatorOutcomesForSubjects`). A leadership creator sees career and working-relationship outcomes, not debt. Two outcomes are never offered to creators: "Feeling supported" (support in hard times is signposting, not something a creator should claim) and the "Other or not sure" placeholder. A creator outcome describes intended content. It is not a claim of expertise or results (CR-12), and it is never pre-filled from the creator's own private focus areas (wanting to pay off debt is not the same as teaching it).

### 10.4 Creator background (CR-06)

| Background (`bkg.*`) | Related post perspective | Sensitivity | Note |
|---|---|---|---|
| Professional expertise | professional | elevated | May reveal employer or occupation |
| Personal experience | personal experience | elevated | May reveal life events |
| Formal education or qualifications | none | standard | Never shown as a credential |
| Research and independent learning | research based | standard | |
| Faith and personal values | faith based | **high** | Religious belief is special category data |
| Hobbies and creative interests | none | standard | |
| Everyday life | none | standard | |

Rules (all enforced by the validator):

* `declaration: self_declared` only. `verification_supported: false`; the value `verified` is **reserved** for a later release and unused in the MVP (CR-12). The interface wording is "In their own words", never "Verified", "Expert" or a badge.
* Private by default (`public_default: false`). The optional description (140 characters) is public only if the creator turns it on. Faith and personal values is never used for ads, never inferred, and counted in founder reports only above the sensitive thresholds of doc 09 section 10.
* Background describes the creator; perspective (section 5) describes a post. They are linked (`related_perspective`) so the founder can see declared versus observed, but neither overwrites the other (CR-07) and neither is a quality signal.

### 10.5 Three intelligence sources (CR-07)

| Source | What | Where it comes from | Can it change the others? |
|---|---|---|---|
| Declared | Intents, sharing intents, subjects, creator outcomes, background | The creator, in onboarding or Settings | Never overwritten by anything |
| Observed | Topics, purposes and perspectives of the creator's own published posts | Accepted classifications (doc 05), aggregated per creator | No. May prompt the creator privately to add a subject; never applied automatically |
| Impact | How appropriate audiences responded | Saves, follows after a Discover suggestion, "Not relevant" dismissals and reports, per creator and topic, normalised by exposure, minimum counts | No. Bounded tie-breaker only, never proof of expertise or quality |

No source infers anything sensitive about the creator or the audience. Popularity (likes, follower counts, views) is not an input to any of them, consistent with check 058 for Discover.

## 11. Open founder decisions (D01, with recommendations)

| # | Decision | Recommendation |
|---|---|---|
| T1 | Approve the purpose set | Six from the source plus optional "ask"; promotion as a separate commercial flag |
| T2 | Which facets the AI classifies in MVP | Topics, purpose, perspective (explicit only), commercial. Derive outcomes and skills |
| T3 | The five proposed new interests | Approve Career & work, Relationships & dating and Life moments & stories at least; they cover the source's examples |
| T4 | Goal share of For you | Illustrative cap of half, with existing exploration slots kept |
| T5 | Admin scope for MVP | Simple path in section 9: JSON seed by migration, Control Center edits wording, synonyms and status only |
| T6 | Who owns mappings | Founder owns wording and priorities; a named reviewer checks high sensitivity mappings before publish |
| T7 | Creator background in onboarding or later (CR-06) | Later: Settings plus one prompt after a creator's third post. Keeps onboarding under 2 minutes |
| T8 | Creator subject cap | Raise from 3 to 5, plus up to 10 specific topics |
| T9 | Creator outcome wording | Approve "Help people toward ..." pattern; review high sensitivity outcomes (debt, emotional balance, faith) individually |
