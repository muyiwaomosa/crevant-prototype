# SP-MVP-EXT-001: integration verification (14)

Branch `claude/ext-integration`, from `origin/main` 271fdf5. Streams merged in
order: A (taxonomy 20270104000000, member focus store 20270104100000, creator
profile store 20270104200000), B (classification queue 20270105000000), C
(reading sessions 20270106000000), then this integration's own migration
20270106500000. All six are held from member Production
(`supabase/members-held-migrations.txt`) and still apply on staging and
locally. Every capability sits behind a switch created OFF:
`focus_areas`, `creator_profiles`, `content_classification` and
`reading_sessions`. The taxonomy has no switch of its own; nothing reads it
until the founder loads and activates a version. The last `app_features`
definition (20270106000000) names all four switches.

**Deploy order (stream A):** the `post-media` Edge Function must be redeployed
before 20270104100000 reaches Production. 20270104100000 is held, so this is
recorded here and beside the entry in the held list.

## Summary

| Item | Requirement | Grade |
| --- | --- | --- |
| a | Universal classification | Partially supported |
| b | Creator intelligence (observed profile) | Supported (built here); P18 opt-in pending |
| c | Creator corrections | Partially supported (removal only); replacement designed below |
| d | Lifecycle | Supported (backfill and snapshot built here); one small gap |
| e | Media inputs | Partially supported; transcript slot and multimodal interface are gaps |
| f | Separation from Home, Discover, ads and rewards | Supported |

## (a) Universal classification: Partially supported

Evidence:

* Multiple labels per post across facets: `intel.post_labels` (one row per
  post, facet and id), limits in `validator.ts` `LIMITS` (topic 3, problem 2,
  outcome 2, perspective 2) plus one primary and one secondary purpose.
* Topics, purposes, problems and perspectives are offered to the classifier
  by `taxonomy.classifier_snapshot()` (20270106500000, built here: stream B
  called it but stream A had not built it, so until now no taxonomy reached
  the worker).
* Problems are never forced. `providers.ts` `stubClassify` picks a problem
  only when the post's own words match the problem's keywords, and only when a
  topic was found. `validator.ts` `validateClassification` marks any problem
  or outcome without a kept topic as unclassified
  (`problem_without_mapped_topic`). The journey's birthday post gets
  `top.celebrations` and no problem.
* Perspective: the seed and the validator allow perspectives only on
  explicit evidence for sensitive ids (`sensitive_needs_explicit`), and the
  prompt asks for explicit evidence only.

Gaps and the smallest change for each:

1. **Outcomes and skills (capabilities) are not classified.** The draft seed
   says so on purpose (`facets.outcomes` and `facets.skills`: "Not classified
   in MVP: derived at match time from topics through capabilities"), so the
   snapshot offers `outcome: []` and there is no skill facet. The needs matrix
   already maps capabilities to topics (`cap.*.topics`) and outcomes to
   capabilities. Smallest change: a read time function that derives a post's
   capabilities and outcomes from its accepted topics through those mappings,
   with no model call and no stored labels. Needs a founder decision (below).
2. **HM-02 mapping is empty.** `allowed_with_topics` is `{}` in the snapshot,
   so any problem may accompany any topic once a topic is found. Smallest
   change: fill `allowed_with_topics` in `taxonomy.classifier_snapshot()` from
   the needs matrix (problem to goal to domain, domain to topics) once the
   seed records a domain to topic mapping; the validator already enforces it.
3. **The stub treats "my", "I" and "we" as explicit personal experience.**
   Only the stub does this (it is never used on staging data); the Anthropic
   adapter's prompt asks for explicit evidence. Smallest change: none needed
   for production; note it so stub output is not read as a quality signal.

## (b) Creator intelligence: Supported (built here), P18 opt-in pending

Built: `public.app_observed_creator_profile(p_member uuid default null)`
(20270106500000).

* Aggregates topic and purpose labels from the creator's live posts, joined to
  active taxonomy nodes, counted per post, computed on read (nothing stored).
* The creator sees accepted and confirmed labels only. The founder
  (`social.current_founder()`) may view any member and also sees unreviewed
  `needs_review` labels, flagged `shadow`. Any other member gets
  `available: false`. It is granted to `authenticated` only, never `anon`.
* Never public and never read by another function (static check
  `supabase/tests/066_intelligence_integration.sql`).
* Distinct from the declared profile: it never reads or writes
  `social.creator_*` or the focus store (066 checks the source). The journey
  checks that `app_my_creator_profile()` is byte identical before and after.
* Infers nothing about the person: no problems, no perspectives, and topics of
  high sensitivity are withheld and only counted
  (`withheld_sensitive_topics`). Backgrounds stay self declared and
  unverified (`app_set_creator_profile`, stream A); nothing here can set
  `verified`.
* Returns `available: false, opt_in: 'pending_p18'` while
  `content_classification` or `creator_profiles` is off or no taxonomy is
  active, and always carries `opt_in: 'pending_p18'`.
* Impact is not built (out of scope).

Tests: `supabase/tests-local/530_intelligence_integration.sql` (self, founder,
other member, deleted post drops out, switch off) and the journey.

## (c) Creator corrections: Partially supported

Today only removal exists: `public.app_remove_post_label(p_label)` (the
author removes one AI label; recorded in `intel.label_removals`, and
`svc_classify_complete` never writes a removed id back). The author sees labels
with `public.app_my_post_labels(p_post)`. There is no way to propose a better
label.

### Design: "propose replacement" (not built)

* **Store.** `intel.label_proposals` (id, post_id, proposer_id, replaces_label
  null or a label id, facet, node_id, taxonomy_version, note up to 200
  characters, status `pending`, `accepted`, `rejected`, `withdrawn`,
  created_at, decided_at, decided_by, decision_reason). Private schema, row
  level security on, no grants, function access only, cascades with the post.
  Append only except the status columns.
* **Member function.** `app_propose_post_label(p_post, p_facet, p_node,
  p_replaces, p_note)`: the post's author only, live post only, behind
  `content_classification`. `p_node` must be an active node of the active
  version and of a facet the classifier may use (topic, purpose; problems only
  if the founder allows it; never perspective, never a high sensitivity id
  without explicit founder review). `p_replaces`, when given, must be one of
  the post's own AI labels. One pending proposal per post and facet; rate
  limited through `social.rate_check('label_proposal', uid)` (for example 10 a
  day). `app_withdraw_label_proposal(p_id)` withdraws a pending one.
* **No effect until accepted.** A pending proposal is not a label: it is never
  read by `app_observed_creator_profile`, Discover, ads or rewards, and the
  replaced label keeps its state. Static check: only the founder functions
  read `intel.label_proposals`.
* **Founder review.** Proposals join the existing review list
  (`app_founder_classification_review`, a new `proposals` section).
  `app_founder_label_proposal_decide(p_id, p_decision, p_reason)` accepts or
  rejects with a reason of 3 to 300 characters. Accepting writes a
  `post_labels` row with `source = 'creator'`, `review_state = 'confirmed'`
  and marks the replaced label `removed` (with a `label_removals` row so the
  model never writes it back). Every decision is an `intel.admin_events` row
  (`proposal_accepted`, `proposal_rejected`).
* **Versioning.** A proposal records the taxonomy version; if the active
  version changes before review, the proposal is shown as stale and can only
  be rejected.
* **Rollback.** Drop the two functions and the table; refuse while any
  accepted proposal exists.

## (d) Lifecycle: Supported, one small gap

* Multiple labels per post: see (a).
* Versioning: taxonomy versions in `taxonomy.versions`
  (`taxonomy.load_version`, `taxonomy.activate_version`); every job and label
  carries `taxonomy_version`, `model` and `prompt_version`; the claim moves
  queued jobs to the active version (`svc_classify_claim`).
* Reclassification on material edit: the deferred trigger function
  `intel.posts_enqueue` with `intel.is_material_edit` (Jaccard word
  similarity below 0.8, or words added to a post of at most three words).
  Journey: a one word edit does not re-enqueue; a rewrite does and the old
  labels are replaced (`svc_classify_complete` deletes the post's earlier AI
  labels).
* Duplicate prevention: `unique (post_id, content_hash, taxonomy_version)`
  with `on conflict` in `intel.enqueue`; `for update skip locked` with leases
  in `svc_classify_claim`; stale results refused by `svc_classify_complete`
  (lease, hash and version re-checked).
* Deleted content: `intel.posts_deleted` removes jobs, labels and removals
  when a post is deleted or hidden; foreign keys cascade. Journey checks it.
* Low confidence: calibrated confidence below `review_threshold` is
  unclassified, between the thresholds is `needs_review`
  (`validator.ts` `decide`), founder review via
  `app_founder_classification_review` and `app_founder_classification_decide`.
* Retry limits and dead letter: backoff 1, 5, 25, 120, 720 minutes; dead after
  `max_attempts` (default 5); `app_founder_classification_retry` revives one.
* Controlled backfill: **built here**,
  `public.app_founder_classification_backfill(p_limit, p_reason)`. Founder
  only; raises `unavailable` while `content_classification` is off; limit 1 to
  500; reason 3 to 300 characters; estimates each job's worst case cost
  (5000 input and 1024 output tokens at the configured prices) and refuses
  (`backfill_refused`, with the gate state) unless `intel.gate` is open for
  one; caps the count at the remaining daily and monthly budget divided by
  that estimate, less jobs already waiting; enqueues live posts newest first
  that have no job for their current content and version and none waiting;
  idempotent; recorded as `backfill_queued` in `intel.admin_events`. Tests in
  530 (newest first, the rest on a second call, a repeat queues nothing, the
  budget cap, refusal at the cap, switch off).

Gap: the material edit rule compares body plus the current description, but
the trigger fires only on a body change, so a description edit alone does not
re-enqueue. Today no member function edits a description after publishing, so
this cannot happen yet. Smallest change when description edits arrive: an
`after update of description on social.post_media` trigger calling the same
rule.

## (e) Media inputs: Partially supported

* Text body: yes (`intel.classifier_input`).
* Photo description: yes, `social.post_media.description` (alt text, 1 to 250
  characters) after the body; `content_type = 'photo_caption'`.
* Video caption: the video's caption **is the post body**; there is no
  separate video title or description field (`social.post_media` has only
  `post_id`, `upload_id`, `kind`, `description`, `created_at`). Content type
  `video_caption`.
* Insufficient content: a post with no words is stored as unclassified
  (`no_text`) with no provider call and no cost (`handler.ts` `runWorker`).
  Journey: the no-text photo makes no call. Partial: one word or emoji only
  posts still reach the provider. Smallest change: in `runWorker`, treat input
  with fewer than N letter or number words as unclassified `too_short` with
  no call (N is a founder decision; 3 matches the material edit rule).
* **Gap: transcript slot.** None exists. Smallest change: none in the schema
  yet; add an optional `transcript?: string` to `ClassifyRequest`
  (`providers.ts`), always undefined, and append it in
  `intel.classifier_input` when a future nullable transcript column exists.
* **Gap: multimodal interface.** `ClassifyRequest` is text only. Smallest
  change: an optional `media?: readonly { kind: 'image' | 'video_frame';
  ref: string }[]` on `ClassifyRequest`, ignored by both providers, with a
  validator rule that labels from media are never treated as explicit
  evidence for sensitive ids.

## (f) Separation: Supported

Static checks (staging safe):

* `supabase/tests/062_classification_queue.sql` and
  `063_classification_isolation.sql`: nothing in `intel` writes
  `social.posts` (never `posts.topic`); no member function outside the
  allowed list reads `intel`.
* `supabase/tests/066_intelligence_integration.sql` (new): no function in the
  `ads` or `sim` schemas reads `intel`, `focus`, `taxonomy` or
  `social.creator_*`; the Home, Discover, ads and insights functions read no
  labels, focus areas, taxonomy or reading records; no function updates
  `social.posts` from `intel`; only the creator and founder paths reach the
  observed profile.
* Reading sessions award nothing: `supabase/tests/065_*.sql` (stream C)
  checks that no reading function (`app_reading_session_*`, `sim.reading_*`,
  the video hook) names `sim.award`, `sim.award_core`, `sim.points_ledger`,
  `sim.unrewarded`, `sim.award_holds`, views, opens or `ads`, and that only
  those functions read the reading records.

Dynamic (journey, shadow mode on): Discover (all and by topic), ads matching
(`ads.choose` for content and feed), every post's `topic` and the reward
tables are identical before and after classification. A Clique member's
reading session qualifies once and the ledger, points, qualifications and
economy events do not change.

## Rollbacks

Staging rollbacks were missing for B and C; written here with this
migration's own, each with a check mode and a confirmation phrase:
`scripts/db/staging-rollback-intelligence-integration.sql`,
`staging-rollback-reading-sessions.sql`,
`staging-rollback-classification-queue.sql`, tested by
`scripts/db/rollback-*-test.sh` and added to the chain in
`scripts/db/rollback-test.sh`. Results on a local stack, newest first:
integration 13, reading sessions 14, classification queue 15, then A's
creator profile store 18, focus store 21, taxonomy 14; all pass.

## End to end journey

`scripts/e2e/intelligence-journey.sh` (driver `intelligence-journey.mjs`):
members act through PostgREST with their own tokens; the worker is the
deployed `classify-posts` module (`runWorker`) with the stub provider and the
service key. Local stacks only; repeatable (new members and posts each run).
Output on a fresh local stack (project `extint-journey`, all 67 migrations):

```
Intelligence journey, run 91673a21
PASS  the loader builds a payload from the draft seed
PASS  release tx-0.1 active; the classifier snapshot has its topics, purposes, problems and perspectives
PASS  app_features names every switch, all on
PASS  a high-sensitivity focus area is refused without consent
PASS  with consent, the member records focus areas (relationships, a marriage goal, career)
PASS  the creator declares purposes, subjects and a self-declared, unverified background
PASS  publishing enqueues one job per post
PASS  the worker classifies two posts with the stub; the no-text photo makes no provider call
PASS  growth post: topic career growth, problem career stagnation, purpose equip
PASS  birthday post: topic celebrations and no problem label
PASS  the no-text photo is unclassified (no_text), with no labels
PASS  labels are written in shadow mode
PASS  the creator can see their own post labels
PASS  Discover is identical before and after (2 and 2 posts)
PASS  ads matching and posts.topic are identical before and after
PASS  rewards (ledger, points, qualifications, economy events) are identical before and after
PASS  the creator sees an observed profile from their live posts (no problems)
PASS  the founder sees it, including shadow labels
PASS  another member cannot see it
PASS  the declared creator profile is unchanged
PASS  a small edit (one word added) does not re-enqueue
PASS  a material edit re-enqueues
PASS  after reclassification the old labels are replaced
PASS  deleting the birthday post removes its labels and jobs, and the observed profile drops it
PASS  reading the Clique post for the rule's time creates one qualification
PASS  and awards nothing (ledger, points, qualifications and economy events unchanged)
Intelligence journey: 26 passed, 0 failed
```

Labels the stub wrote: growth post `top.career_growth`,
`prb.career_stagnation`, `per.personal_experience` (accepted, explicit) and
`pur.equip` (needs review, implied); birthday post `top.celebrations`,
`per.personal_experience` (accepted) and `pur.express` (needs review); photo
unclassified `no_text`.

## Founder decisions needed

1. **P18 opt-in** for the observed creator profile: the function reports
   `pending_p18`; decide whether creators must opt in before the founder or the
   creator sees it.
2. **Sensitive topics** in the observed profile: currently withheld (count
   only). Confirm, or allow the creator alone to see their own.
3. **Outcomes and skills**: confirm they stay derived at match time (a)(1), or
   approve classifying them.
4. **HM-02 mapping** source for `allowed_with_topics` (a)(2).
5. **Minimum words** before a model call (e).
6. **Transcript slot and multimodal interface** (e): approve the interface
   only change now, or defer.
7. **Propose replacement** (c): approve the design, the rate limit and
   whether creators may propose problems.
8. **Backfill estimate**: the worst case per job (5000 input, 1024 output
   tokens) is a placeholder until the model and prompt are approved (D03).
