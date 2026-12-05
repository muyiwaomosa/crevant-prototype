# Content taxonomy alignment: publishing categories

Dec 5, 2026. Read-only review of `main` at 7a1ee2e. Wave 2 alignment, not a
new workstream and not a Wave 1 prerequisite. Nothing here changes staging or
Production.

**Bottom line.** The approved taxonomy already defines one structure for
registration, creator profiles, classification and Discover, and the 17 legacy
post categories are its first 17 subjects, matched exactly by slug. What's
missing is in publishing. The composer still offers only that flat legacy
list, one choice, after the post is published. Goal Discover can only see a
post's subject. Its topic-level routes (aspirations, life area topics,
capabilities) match a post only through classification labels, and those
stay off until Wave 3. A small frontend change makes publishing simple and
suggestion-led now. A single reviewed migration lets creators' own topic
choices feed Discover without classification.

## 1. Current implementation

| Surface | Structure used | Source of values | Files |
|---|---|---|---|
| Post category (composer, photo, video, edit) | One optional `social.posts.topic`, a legacy slug, set after publishing (`app_set_post_topic`) or by editing; labelled "Topic" | `social.topics`, 17 slugs (food, money, tech, learning, music, film, comedy, gaming, art, style, books, fitness, sports, wellness, faith, travel, family) | 20261123000000:38-55; 20261202000000:32, 259, 282; `src/app/content.tsx:179-235`; `media.tsx:763`; `pages.tsx:266`; `publishingStore.tsx:29` |
| Earlier versions of a post | `social.post_edits.previous_topic` (append-only) | legacy slug | 20261202000000:39-46 |
| Member interests | `social.member_topics` (5, or 200 with `member_preferences` on) | legacy slugs | 20261123000000; 20270108000000:581-593; `memberSetup.tsx:278-288` |
| Member focus and aspirations | focus store (dimensions, domains, focus areas, priorities) | taxonomy ids (needs matrix) | 20270104100000; 20270108000000 |
| Creator posting topics (legacy) | `social.creator_topics`, at most 3 | legacy slugs | 20261211000000:25-32; 20270108000000:852 |
| Creator subjects, purposes, outcomes | `social.creator_subjects` (interest and topic ids), `creator_purposes`, `creator_outcomes` | taxonomy ids | 20270104200000:16-60, 120; `memberSetup.tsx:295-297`; `makeYours.tsx:475-507` |
| Post classification | `intel.post_labels`: facets topic, purpose, problem, outcome, perspective; source ai, creator or founder | taxonomy ids | 20270105000000:135-157 |
| Creator label proposals | `intel.label_proposals`: the author proposes a label, and the founder accepts each one | taxonomy ids | 20270109000000:43-52, 715-742, 813-832 |
| Goal Discover | Candidates must have a legacy `posts.topic`; subject via `discover.interest_key` (slug to interest); topic labels only from `discover.post_labels` | both | 20270111000000:290, 322-336, 662-690 |
| Ads | Commercial categories, a separate list by design; content ads match `posts.topic` | legacy slugs | 20261208000000; 20261226000000:96 |

tx-0.2 (`docs/sp-mvp-ext-001/taxonomy/content-taxonomy.v0.2.json`): 22
interests (the 17 legacy ones with `legacy_slug`, plus relationships, career,
growth, community and stories, proposed), 81 topics beneath interests, 7
purposes, 3 formats (set by rule from `media_kind`, never by AI), 5
perspectives. Outcomes and capabilities are derived at match time, never asked.
Its `creator_subject_rules` already say: the same ids for creator subjects and
post classification, and declaring a subject never restricts publishing.

## 2. Gaps

1. **Publishing uses the legacy flat list only.** One optional subject from 17, picked from a dropdown, saved after the post exists. There is no specific topic and no purpose (`content.tsx:179-216`, `pages.tsx:266`).
2. **No suggestions from what the creator declared.** The composer shows the same alphabetical list to everyone, even though `creator_topics` and `creator_subjects` hold the creator's subjects (`content.tsx:162-176`).
3. **Topic-level Discover is inert without classification.** Aspiration, dimension-topic and capability targets match only `intel.post_labels`. Those are read only while `content_classification` is on and shadow mode is off (20270111000000:322-336, 524-545). With classification off until Wave 3, only interest-level routes match. So approving T-B07 (life area to topics) changes nothing in For you until posts carry topic labels.
4. **Five approved life areas can't be a post's subject.** relationships, career, growth, community and stories (36 of the 81 topics) have no legacy slug. `posts.topic` references `social.topics`, and For you only considers posts that have a legacy topic (20270111000000:662-668), so posts about marriage, careers or personal growth never reach For you.
5. **Manual categorization depends on the classification switches.** The only creator path to a topic label is a proposal, which needs both `content_classification` and `label_proposals` on, plus the founder's acceptance of each one (20270109000000:832). That is independent of paid AI (the stand-in provider) but not of Wave 3.
6. **Two creator structures side by side.** `creator_topics` (3 legacy slugs, read by creator suggestions) and `creator_subjects` (taxonomy ids). Onboarding writes subjects when `member_preferences` is on, and suggestions still read `creator_topics` (20270104200000:16-21).
7. **Naming collision.** "Topic" in the app and in `posts.topic` means a tx-0.2 *subject* (interest), while tx-0.2 "topic" is the specific level. Subject and topic are distinct in the data but conflated in the copy. Purpose exists for creators (`creator_purposes`) but never per post outside classification.
8. **Not a gap:** ads keep their own commercial categories (tx-0.2 `not_mapped`), and format is already a rule.

## 3. Recommended structure (one taxonomy, existing dimensions)

| Concept | tx-0.2 dimension | Where it lives for a post | Who sets it |
|---|---|---|---|
| Subject | `interest` (22; 17 = legacy slugs) | `social.posts.topic` (slug) for the 17; the parent of a topic label for the other 5 | Creator, at publishing (optional) |
| Specific topic | `topic` (81) | `intel.post_labels` facet topic, source creator | Creator, optional, up to 2; later AI adds source ai labels to the same table |
| Purpose | `purpose` (7) | `intel.post_labels` facet purpose, source creator | Optional, one tap, defaults from the creator's declared purposes |
| Format | `format` (3) | `social.posts.media_kind` (rule) | Nobody: automatic |
| Intended outcome | `outcome` (derived) | Not stored; derived through capabilities | Never asked |
| Perspective | `perspective` | AI only when explicit, never asked | Not in publishing |

Registration (interests, focus, creator subjects), publishing, classification
and Discover all use the same node ids. AI enriches the same `intel.post_labels`
rows later. No new category system.

## 4. Publishing UI changes (minimal)

1. Replace the dropdown with a **Subject** chip row in the composer, photo, video and edit forms. It shows the creator's declared subjects first (from `creator_subjects` when `creator_profiles` is on, otherwise `creator_topics`), then "More subjects" opens the rest. Optional; no subject is fine. The existing `TopicPrompt` hint stays.
2. After a subject is picked, an optional **"More specific"** row of that subject's topics (up to 2). For one of the five new subjects, the topic carries the subject.
3. Optional **"This post mainly…"** purpose chips (teaches, inspires, shares an experience, …), preselected from the creator's declared purposes and changeable with one tap.
4. Labels come from `app_taxonomy()` when available; otherwise from `social.topics`, the same slugs. Sensitive (elevated or high) topics are never preselected, which mirrors `creator_subject_rules`.
5. The post card keeps showing the subject label. Specific topics are shown to the author only (as `app_my_post_labels` already does).

No form fields are required, and nothing blocks publishing.

## 5. Legacy mapping

* All 17 legacy slugs map exactly to `int.*` through `taxonomy.nodes.legacy_slug` (FK-checked at load, 20270104000000:311). Existing posts keep `posts.topic` and `post_edits.previous_topic` untouched. Discover already reads them as interests (`discover.interest_key`). Nothing is lost.
* No backfill of topic, purpose or outcome labels: that would invent classifications. Uncategorised posts stay uncategorised; the author can add a subject by editing. Wave 3 classification may later add `source ai` labels, with provenance.
* `ops.pilot_creators.categories` and ads keep resolving by slug. `creator_topics` stays as written; the composer only reads it for suggestions.

## 6. Shortest implementation path

**Step A: frontend only, no migration (about 6 to 8 hours with tests).**
`src/app/content.tsx` (a SubjectPicker replacing TopicSelect, with suggestions
first), `media.tsx`, `pages.tsx`, `publishingStore.tsx`, the edit form, and the
copy ("Subject"). It uses `app_set_post_topic` and the creator's own setup
reads, which already exist on member Production. It is safe live (the same 17
values and the same writes). If you'd rather not change copy before Wave 2,
the taxonomy labels and declared-subject ordering can be gated on
`creator_profiles`. It ships in the next frontend release.

**Step B: one reviewed migration (about 14 to 18 hours including tests, plus
the staging and Production apply cycle).** This is needed for gaps 3 to 5;
there is no other way without turning classification on.
1. `app_set_post_labels(p_post, p_topics text[], p_purpose text)`: the author only, own live post, active tx ids, at most 2 topics and 1 purpose. It writes `intel.post_labels` with source creator and review state accepted, and replaces the author's earlier creator labels. Limits follow `app_propose_post_label`. High sensitivity is allowed, because it is the creator's own statement about their content, but it is never preselected.
2. `discover.post_labels`: also return source creator labels while `goal_discover` is on, whatever the classification switches. AI labels stay gated as today.
3. The For you candidate filter: a post qualifies with a legacy topic **or** an accepted topic label (20270111000000:662-668).
4. Ride-along (decision D4): append approved version rows (`reading-v1` with reading-v0's values, `loyalty-eb2` approved) as the "next necessary reviewed migration". No other change.

Frontend for B: the "More specific" and purpose rows in Step A's picker,
behind `creator_profiles` (UI) and read by Discover only with `goal_discover`
on. The frontend can deploy inert before the migration (it degrades through
the RPC compatibility allowlist, the existing pattern).

**Order.** A goes into the next frontend release. B is built and tested in
parallel, with its database apply scheduled with Wave 2. It needs your
authorization like any Production migration. Wave 1 is unaffected.

**Decisions for you.** (1) Step A copy now, or gated on `creator_profiles`.
(2) Creator topic labels accepted directly (recommended) or held for review
like proposals. (3) Approve Step B as Wave 2's one migration, with the D4
flags riding along.
