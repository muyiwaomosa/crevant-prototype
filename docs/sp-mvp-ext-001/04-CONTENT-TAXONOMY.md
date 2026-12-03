# 04 Universal content taxonomy (working draft v0.2)

SP-MVP-EXT-001, work package WP1, requirements CI-01 to CI-06 and DI-01, decision D01 (and inputs to D03).

**Status: PROPOSAL for founder review. Nothing here is approved.** Revised for the founder direction of December 3 (second message), section 4 (with section 5 for sensitive topics). The founder retained the separation of subjects, purposes, perspectives, problems, outcomes, capabilities and commercial attributes; content is never forced into a personal development category.

Machine readable seed: `docs/sp-mvp-ext-001/taxonomy/content-taxonomy.v0.2.json`, release `tx-0.2`, shared with the Human Needs Matrix v0.2 (`03-HUMAN-NEEDS-MATRIX.md`, `needs-matrix.v0.2.json`). The v0.1 files stay beside them. Check with `node scripts/taxonomy/validate.mjs` and `node --test scripts/taxonomy/*.test.mjs scripts/taxonomy-load.test.mjs` (48 plus 8 tests; the `scripts/taxonomy` folder is not in the `npm test` glob, which only covers `scripts/*.test.mjs`).

**Naming:** in sections kept from v0.1, "goal" means the member's aspiration (doc 03, naming). Member-facing wording follows the founder terminology ("What matters to you?").

**What changed in v0.2:** 25 new topics, and every topic names its life areas (section 3); purposes carry `goal_eligible`; ask, celebrate and inform reassessed (section 4); outcomes and capabilities move from purely derived to a **hybrid** of derived candidates plus classifier confirmation, to be compared in evaluation (section 7); creator correction proposals, short content and sensitive topics (section 11); remaining classification decisions (section 12). Section 8.2 is superseded by the built taxonomy foundation (`20270104000000`).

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
| Purpose | Primary plus optional secondary from: educate, equip, inspire, express, connect, entertain (plus proposed "ask"). Only educate, equip and inspire are `goal_eligible` | AI suggestion, creator correction proposal | No |
| Format | text, photo, video | Rule from `social.posts.media_kind`. Never AI | Always (automatic) |
| Problems addressed | Problem IDs from the needs matrix | AI only when the post itself names the problem; creator proposal (section 11). Always a statement about the content | No, and empty by default |
| Outcomes supported | Outcome IDs | **Hybrid, to be evaluated:** derived candidates from topics through the matrix, confirmed by the classifier only when the post supports them (section 7.2) | No |
| Capabilities | Capability IDs | **Hybrid, to be evaluated**, as outcomes | No |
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

**v0.2: life areas on every topic.** Each topic lists the dimensions it belongs to (`dimensions`): Leadership is Career only, Communication is Relationships and Personal growth, Food & cooking is Lifestyle and Health. The contextual relevance rule (section 7) uses them: a post serves an aspiration only if it carries a topic in that aspiration's life area or an explicitly bridged one. Personal stories and Celebrations are `context_neutral`: they describe how something is shared, not which life area it is about, so they never satisfy a context condition. Topic to purpose mappings (`typical_purpose`, 31 lines in the content seed) are classifier priors and evaluation aids only; they never set a label.

**v0.2: new topics** from the founder's coverage list (81 topics in all, still under the same 22 interests; no interest added):

| Topic | Interest | Sensitivity | Life areas (dimensions) | Everyday |
|---|---|---|---|---|
| Trust & intimacy (`top.intimacy`) | Relationships & dating | high | Relationships | no |
| Single life (`top.singleness`) | Relationships & dating | elevated | Relationships | yes |
| Babies & early years (`top.early_years`) | Family & parenting | elevated | Relationships | no |
| Parenting teens (`top.parenting_teens`) | Family & parenting | elevated | Relationships | no |
| Blended & step families (`top.blended_families`) | Family & parenting | elevated | Relationships | no |
| Caregiving (`top.caregiving`) | Family & parenting | elevated | Relationships, Health | no |
| Personal finance basics (`top.personal_finance`) | Money & business | standard | Finances | no |
| Financial planning (`top.financial_planning`) | Money & business | elevated | Finances | no |
| Retirement planning (`top.retirement`) | Money & business | elevated | Finances | no |
| Career change (`top.career_change`) | Career & work | standard | Career | no |
| Project management (`top.project_management`) | Career & work | standard | Career | no |
| Critical thinking & problem-solving (`top.critical_thinking`) | Personal growth | standard | Personal Growth, Career | no |
| Decision-making (`top.decision_making`) | Personal growth | standard | Personal Growth, Career | no |
| Mindset & resilience (`top.mindset_resilience`) | Personal growth | standard | Personal Growth | no |
| Character & integrity (`top.character`) | Personal growth | standard | Personal Growth, Purpose & Faith | no |
| Wisdom & life lessons (`top.wisdom`) | Personal growth | standard | Personal Growth, Purpose & Faith | no |
| Gifts & strengths (`top.gifts_strengths`) | Personal growth | standard | Purpose & Faith, Personal Growth | no |
| Identity & self-understanding (`top.identity`) | Personal growth | elevated | Purpose & Faith, Personal Growth | no |
| Mobility & strength (`top.mobility`) | Fitness | standard | Health | no |
| Healthy living (`top.healthy_living`) | Fitness | standard | Health | yes |
| Health information (`top.health_literacy`) | Health & wellness | elevated | Health | no |
| Culture & heritage (`top.culture_heritage`) | Art & design | standard | Lifestyle, Community | yes |
| Community leadership & organising (`top.community_organising`) | Community & giving back | standard | Community | no |
| Social impact & causes (`top.social_impact`) | Community & giving back | elevated | Community | no |
| Cultural communities (`top.cultural_communities`) | Community & giving back | elevated | Community | yes |

## 4. Purpose

The six source purposes stay: educate, equip, inspire, express, connect, entertain. The founder asked whether **asking questions, celebrating and informing** need new purposes. The test applied: does a new value change what Splitpost does with the post?

| Candidate | Fits an existing purpose? | Behaviour it would change | Recommendation |
|---|---|---|---|
| **Ask** (a question, or a request for advice, recommendations or help) | Partly connect, but a question is not advice and should not be served as an answer to an aspiration; sensitive asks ("how do I cope with...") need safety routing | Yes: never goal eligible; can be surfaced to people who could answer (Stay connected); safety review for sensitive asks | **Add** as the optional seventh value `pur.ask` (status proposed, `goal_eligible: false`). Example 11 is the case |
| **Celebrate** (birthdays, anniversaries, milestones, shout-outs) | Yes: express plus connect, with the topic Celebrations (context neutral) | None: celebrations are never goal matches and are already discoverable by topic | **Do not add.** Use express or connect plus the Celebrations topic. Member-facing copy may still say "celebrate" |
| **Inform** (news, updates, announcements, event notices) | Explanatory content is educate; announcements and community updates are connect | One risk: an announcement labelled educate becomes goal eligible. The hybrid confirmation (section 7.2) removes it: an announcement supports no outcome, so it serves no aspiration | **Do not add for MVP.** Classifier guideline: explains how or why is educate; tells people something is happening is connect. Revisit if evaluation shows announcements labelled educate reaching aspirations (D-T1) |
| Promote or sell | Not a purpose | Disclosure, and keeping sales away from sensitive aspirations | Unchanged: the separate `commercial` flag |

Recommended set: six purposes plus proposed "ask", one primary and one optional secondary. Each purpose carries `goal_eligible` (true only for educate, equip and inspire); the validator derives the creator outcome question (CR-05) from it.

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

Perspective describes the post. It is never stored about members, never used to infer a reader's beliefs, and faith based posts are recommended only to members who chose faith interests or aspirations.

**Provenance** stored with every label set: `source` (ai, creator, founder_review, rule), `confidence` per label, `taxonomy_release` (for example `tx-0.1`), `model` (provider model and prompt version), `content_revision` (the post revision classified), `inputs_used` (text, caption, transcript, image; never private goals or messages), `review_state` (unreviewed, auto_accepted, needs_review, confirmed, corrected, rejected), `classified_at`, `reviewed_by`.

## 6. Worked examples

The first four are the source's acceptance examples. The last column comes from the tx-0.2 contextual relevance rule in section 7 (proposed_active mappings only), which the validator recomputes so the examples cannot drift from the rule (`derived_aspirations` in the seed).

| # | Post | Format | Topics | Purpose (primary / secondary) | Problem | Perspective | Aspirations it can serve (tx-0.2) |
|---|---|---|---|---|---|---|---|
| 01 (acceptance) | Celebrating 10 years of marriage today. Photo of the two of us at dinner. | Photo | Marriage & partnership, Celebrations | Express / Connect | none | Personal experience | none |
| 02 (acceptance) | Five ways we stopped arguing about money (after 3 years of trying). | Text | Marriage & partnership, Money & family, Working through conflict | Educate / Express | Financial conflict | Personal experience | Become a better listener; Get along better with family; Handle disagreements with friends well; Feel closer and more connected; Communicate better with my partner; Prepare for marriage |
| 03 (acceptance) | A funny football clip (goalkeeper slips, crowd laughs). | Video | Sports, Comedy | Entertain / none | none | none | none |
| 04 (acceptance) | Uncaptioned photo; subject unclear. | Photo | unknown (unclassified) | none / none | none | none | none |
| 05 | Happy 40th birthday to my big brother! Still beating me at everything. | Photo | Celebrations, Family life | Connect / Express | none | Personal experience | none |
| 06 | One year managing a team. Biggest lesson: praise in public, give feedback in private, and ask before you assume. | Text | Leadership, Working with others | Equip / Educate | none | Personal experience | Keep growing professionally; Get promoted or take on a bigger role; Work better with my manager and team; Find new clients and partners; Grow my business; Give and receive feedback with confidence; Lead a team well; Something else, or not sure yet |
| 07 | 15 minute weeknight dinner: one pan, five ingredients. Recipe in the caption. | Video | Food & cooking, Nutrition & meal planning | Equip / Entertain | none | none | Eat well without the stress; Plan and cook healthier meals; Keep a calmer, more organised home; Cook more at home; Something else, or not sure yet |
| 08 | The verse I read every morning before work, and why it steadies me. | Text | Faith & spirituality, Prayer, study & reflection | Inspire / Express | none | Faith based, Personal experience | none |
| 09 | Sunset over Lisbon from the castle walls. 10/10 would climb again. | Photo | Travel | Express / Entertain | none | Personal experience | none |
| 10 | Paid off my last credit card today. Here is the simple spreadsheet I used for 18 months. | Photo | Paying off debt, Budgeting, Personal stories | Inspire / Equip | Debt stress | Personal experience | Build a budget that works for me; Understand money better; Build savings I can rely on |
| 11 | Any tips for getting a two year old to sleep past 5am? Asking for a very tired friend (me). | Text | Parenting, Child development | Connect / Entertain (would be Ask) | none | Personal experience | none |
| 12 | New study: a 10 minute walk after meals lowered blood sugar spikes in adults (link to the journal). | Text | Fitness & exercise, Nutrition & meal planning | Educate / none | none | Research based | Build healthier everyday habits; Stay strong and mobile; Move more and stay consistent; Train for an event or a personal best; Eat well without the stress; Plan and cook healthier meals |
| 13 | My budgeting course opens Monday. 20% off for the first 50 people. | Text | Budgeting | Equip / none; commercial flag | none | none | none |

What the examples show:

* **Acceptance examples hold.** The anniversary (1) is Marriage, express and connect, no problem. The money post (2) is Marriage and money, educate and express, with "Financial conflict" because the post names it. The football clip (3) is Sports, entertain, no goal. The uncaptioned photo (4) stays unknown.
* **Birthday scenario (5).** Celebrations and Family life, connect and express. It matches no goal, so it is never presented as career or marriage advice, but members interested in "Life moments & stories" or "Family & parenting" can find it in Discover. Followers see it on Home exactly as today.
* **Promotion scenario (6).** The post never says "promotion". The aspiration "Get promoted or take on a bigger role" reaches Career progress, then Leadership, then the topic Leadership, and the post matches. It does **not** reach "Lead my family with confidence" or "Lead and organise in my community", although those also use Leadership: the post carries no family or community topic.
* **Weak links removed.** In v0.1 example 10 touched "Memorable travel" only because travel planning includes budgeting. In v0.2 it serves budgeting, money know-how and savings aspirations only; travel needs a travel topic. "Pay off debt" is not listed because its mappings are high sensitivity and pending review.
* **Pending review is visible.** The faith post (8) serves no aspiration until the faith mappings are reviewed; it is still found through the Faith interest by members who chose it.
* **Commercial (13) and question (11) posts are not goal matches.** They can still be found through interests.

## 7. Connecting the matrix to content (Discover matching)

```
Member side (private)                                         Post side (public labels)
aspiration -> outcome -> capability -> topic   <-match->   post topics (+ purpose gate + context)
                 ^ problem (only if the post names it)
interests (existing)                           <-match->   post interest (author topic or topic roll-up)
```

### 7.1 The tx-0.2 rule (contextual relevance)

1. **Eligibility first.** Blocks, visibility, moderation, followed-author exclusion and every existing Discover rule apply before any matching (DI-03). Home is untouched and stays relationship-based and chronological (DI-04).
2. **Purpose gate.** Only goal-eligible purposes (educate, equip, inspire), never commercial, never unclassified.
3. **Path and context.** A post serves an aspiration only through usable mappings (proposed_active or active): aspiration, outcome, capability, post topic; or aspiration, outcome, a problem the post names. Every context condition on the path must hold for the post (same life area, an explicit bridge, or a listed topic). Context-neutral topics never count. Full rule in doc 03 section 5; code in `relevance()` of `scripts/taxonomy/validate.mjs`; fixture of 24 pairs in `scripts/taxonomy/fixtures/relevance.v0.2.json`.
4. **Score** orders results inside what is relevant: per outcome, the sum over touched capabilities of the strength weights along the path (illustrative weights, not approved). Priorities rank first and never exclude (ON-02).
5. **Interest match** for every post, ordinary ones included, as For you does today. **Mix, not replace:** aspiration matches take at most an agreed share (illustrative: half), with the existing exploration slots and per-creator and per-topic limits.
6. **Explanations stay private** and use the member's own choice in plain words: "Because it matters to you: Career & work". Never a problem, never coaching wording, never an inference.
7. **Not used:** popularity, points balances, creator earnings or rewards as relevance shortcuts (direction section 6).

The exact ranking framework, signal precedence and fallback are stream D's deliverable; this rule is the taxonomy part of it.

### 7.2 Outcomes and capabilities: derived candidates plus classifier confirmation (hybrid)

The founder's concern: a topic alone is not proof that a post addresses every outcome or capability linked to that topic. A leadership post is not automatically about negotiation or career progress.

**Proposed hybrid.**

1. **Derive candidates.** From the post's accepted topics, through the tx-0.2 mappings (capability maps_to topic, outcome needs capability), with the context conditions evaluated against the post's own topics, list candidate capabilities and outcomes. Cheap, deterministic, explainable. Pending mappings are excluded.
2. **Confirm with the classifier.** The classifier receives the post's public text and the **candidate list only** (controlled ids, labels and short descriptions) and returns, for each candidate, supported or not, with a confidence and a short evidence quote from the post. It cannot add ids outside the candidate list; outputs are validated against it, as for topics (CI-03).
3. **Store** confirmed outcomes and capabilities as post labels with provenance (`source: ai`, model, taxonomy release, confidence, `basis: derived_confirmed`). Unconfirmed candidates are dropped, not stored as negatives.
4. **Match** aspirations through confirmed labels where they exist, and fall back to the derived rule (7.1) where a post has none (before evaluation, or when the provider is off).
5. **Never** infer anything about the author or the audience: no qualifications, no personal problems, no sensitive characteristics (direction section 4). Labels describe the post.

**Comparison plan (evaluation, before activation).** Three arms on the same representative, human-labelled set (the D03 evaluation set, stream B2):

| Arm | How outcomes and capabilities are set |
|---|---|
| A. Derived only | The section 7.1 rule, no classifier call for these facets |
| B. Direct classification | The classifier chooses from the full controlled outcome and capability lists, without candidates |
| C. Hybrid | Derived candidates, confirmed by the classifier (above) |

Measured per arm and per sensitivity tier: precision and recall against the human labels (outcome and capability level); precision of the resulting aspiration matches (does a reviewer agree the post serves the aspiration?); the share of posts with no supported outcome; stability across two runs; added tokens and cost per post; and failure modes (announcements, jokes, short posts). **Decision rule:** activate only an arm whose precision meets the threshold for its tier (placeholders in configuration marked unapproved, for example 0.85 standard and 0.95 elevated; high sensitivity labels stay review-only regardless). If no classifier arm beats arm A on precision, keep A. Stream B2 owns the evaluation harness and prompts; this doc fixes the taxonomy inputs.

**Expected result (an assessment, not evidence yet):** C should beat A on precision by dropping topic-only false positives (announcements labelled educate, posts that mention a topic in passing) at modest cost, and beat B on precision and cost (shorter, contextual lists). B is likely to over-label from long lists.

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

### 8.2 Proposed tables (design level only; superseded by `20270104000000_taxonomy_foundation.sql` on `claude/ext-integration`; schema gaps in doc 03 section 10)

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

* **The facet list is longer than the pilot needs.** Topics and purpose drive almost everything in Discover. Problems, outcomes and skills as stored post labels would multiply AI cost and error and look like advice claims. **Recommendation (updated in v0.2):** classify topics, purpose, perspective and the commercial flag; set outcomes and capabilities by the hybrid of section 7.2 only if evaluation shows sufficient precision, otherwise derive them; tag problems only when named in the post.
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
* Private by default (`public_default: false`). The optional description (200 characters in v0.2, founder direction section 5; v0.1 said 140) is public only if the creator turns it on. Faith and personal values is never used for ads, never inferred, and counted in founder reports only above the sensitive thresholds of doc 09 section 10.
* Background describes the creator; perspective (section 5) describes a post. They are linked (`related_perspective`) so the founder can see declared versus observed, but neither overwrites the other (CR-07) and neither is a quality signal.

### 10.5 Three intelligence sources (CR-07)

| Source | What | Where it comes from | Can it change the others? |
|---|---|---|---|
| Declared | Intents, sharing intents, subjects, creator outcomes, background | The creator, in onboarding or Settings | Never overwritten by anything |
| Observed | Topics, purposes and perspectives of the creator's own published posts | Accepted classifications (doc 05), aggregated per creator | No. May prompt the creator privately to add a subject; never applied automatically |
| Impact | How appropriate audiences responded | Saves, follows after a Discover suggestion, "Not relevant" dismissals and reports, per creator and topic, normalised by exposure, minimum counts | No. Bounded tie-breaker only, never proof of expertise or quality |

No source infers anything sensitive about the creator or the audience. Popularity (likes, follower counts, views) is not an input to any of them, consistent with check 058 for Discover.

## 11. Creator corrections, short content and sensitive topics (direction sections 4 and 5)

### 11.1 Creator correction proposals

* Creators may **remove** a label and, in addition, **propose a replacement** chosen from the controlled taxonomy (topics, purpose, perspective, problems the post addresses, confirmed outcomes and capabilities). No free text labels.
* A proposal is stored as `source: creator`, `review_state: proposed`; it **never becomes a verified AI classification** automatically. An accepted proposal becomes `corrected` after review; the AI label history is kept.
* A creator may propose that their content addresses a problem. It remains a statement about the content, never an inference about the creator or any reader, and is never shown as a personal attribute.
* Safeguards: per-creator rate limits (illustrative, in configuration), audit history of every proposal and decision, a review queue for sensitive labels (any high sensitivity proposal is reviewed by a person), and gaming checks (a creator repeatedly steering posts toward high-demand aspirations or away from sensitive review).
* **No correction may generate points, change financial eligibility or influence advertising.**

Stream B2 owns the store and functions; the taxonomy supplies the controlled lists and the sensitivity of each proposal (the most protective tier of the labels involved).

### 11.2 Short content and media

* A **meaningful content check** before any AI call: empty content, a lone emoji, one word or a bare link without text are not sent; short but meaningful captions are ("Paid off my last card today!"). Tests should cover short captions, ordinary social posts, links, emojis and empty content.
* Interfaces for transcripts and future image and video analysis may be prepared where cheap; no media processing, paid service or external call until cost, privacy, accuracy and MVP value are assessed. Format stays a rule from `media_kind`.

### 11.3 Sensitive topics: content classification is not personal profiling

* Labels on a public post (marriage, health, money, faith) describe the post. They never establish that the creator or any reader experiences a problem or holds a sensitive characteristic, and are never rolled up into a person-level attribute.
* Creators may review the content labels on their own posts. Sensitive inferred attributes are never shown to the creator, other members, advertisers or administrators as facts.
* Where classifications overlap, the **most protective** rule applies: a mapping takes the higher sensitivity of its two ends (doc 03 section 6), and a post with any high sensitivity label follows the high rules.
* Private member descriptions never go through the public post classification worker.

## 12. Remaining classification decisions

| # | Decision | Recommendation |
|---|---|---|
| D-T1 | Purpose set | Six source purposes plus proposed "ask"; celebrate and inform covered by existing purposes (section 4); revisit inform after evaluation |
| D-T2 | Facets the AI classifies in MVP | Topics, purpose, perspective (explicit only), commercial; problems only when named; outcomes and capabilities by the hybrid **only if** evaluation shows sufficient precision, otherwise derived |
| D-T3 | Precision thresholds for activating the hybrid or direct classification | Set from the evaluation; placeholders 0.85 standard, 0.95 elevated, high always review-only |
| D-T4 | Explanation wording in Discover | "Because it matters to you: ..." using the member's own choice; never problems, never coaching wording |
| D-T5 | Reviewer for creator correction proposals on sensitive labels | The same designated reviewer as doc 03 F1 |
| D-T6 | Who may move a taxonomy mapping from pending to active | The designated reviewer, recorded; needs schema support (doc 03 S3, S4) |
| D-T7 | Aspiration share of For you | Illustrative cap of half, exploration slots kept (stream D proposes exact parameters) |
| D-T8 | New interests | No interest added in v0.2; the 25 new topics sit under existing interests |
| D-T9 | Creator subject limits | The founder removed the low limits (direction section 3); stream A2 sets technical safeguards |
| D-T10 | Creator background description length | 200 characters in the v0.2 seed (direction section 5), unless stream A2 documents a constraint for 280 |
| D-T11 | Creator outcome wording | Keep the "Help people toward ..." pattern; new outcomes worded the same way; high sensitivity ones reviewed individually |

v0.1 decisions T5 (admin scope) and T7 (background later in Settings) stand.
