# 15. D03 provider package (classification, real AI provider)

Status: **for founder decision. Nothing here authorizes paid processing.**
Founder direction of Dec 3, section 9: keep the stand-in provider, prepare
the real provider behind inactive switches, and decide on real AI
processing only with this package in hand. The third direction of Dec 3
(section 6) approved the text-only shadow evaluation in principle, accepted
$20 a month and $3 a day for planning, and listed seven things to verify
before activation is requested; `27-AI-ACTIVATION-READINESS.md` is that
checklist. No member content has been sent to any provider. No paid call
has been made, in tests or anywhere else.

Every value below is marked as one of:

* **Verified (code)**: true of this branch and covered by a test or check.
* **Verified (published)**: read from Anthropic's public documentation on
  2026-12-03, with the page named beside each fact (no key, no API call).
  Check it again on the day of authorization.
* **Needs written confirmation**: must be obtained in writing from the
  provider (contract, DPA or order form) before authorization. Nothing in
  this repository confirms it.
* **To be measured**: needs the evaluation in section 3, run under the
  conditions in section 9.
* **Proposed (unapproved)**: a provisional value in versioned configuration,
  changeable by the founder with a recorded reason.

Companion documents: `13-D03-AI-RECOMMENDATION.md` (the original
recommendation, on `claude/sp-mvp-ext-001`) and
`14-INTEGRATION-VERIFICATION.md` (integration state).

## 1. Provider and model availability

| Item | Value | Status |
|---|---|---|
| Provider | Anthropic (Claude API, direct) | Proposed |
| Model | `claude-haiku-5-5` (configurable: `CLASSIFY_ANTHROPIC_MODEL`, and `intel.settings.model` through the founder's settings) | Model id: Verified (published). Choice: Proposed |
| Interface | Messages API through the official TypeScript SDK, pinned `npm:@anthropic-ai/sdk@1.10.0`, loaded only at runtime in the Edge Function. Not a repository dependency. | Verified (code) |
| Structured output | `output_config.format` with a JSON schema built from the active taxonomy (`validator.ts` `outputSchema`). The answer is still validated by our code and checked again by the database. | Feature: Verified (published). Our validation: Verified (code) |
| Data residency request | `inference_geo: "us"` is sent on every request. Supported for `claude-haiku-5-5` and zero data retention eligible (data-residency page). US-only inference costs 1.1 times every token price (pricing page); the adapter counts it. | Parameter sent and price multiplier: Verified (code). Support: Verified (published). That it meets our transfer obligations: Needs written confirmation |
| Availability | Claude API, Amazon Bedrock (`anthropic.claude-haiku-5-5`), Google Cloud, Microsoft Foundry and Claude Platform on AWS. Released October 7, 2026; status Active. Text and image input, 1M context, 128K output (models overview and Haiku 5.5 pages). | Verified (published) |
| Published rate limits | Haiku 5.5 per minute: Start tier 4,000 requests, 2,000,000 input tokens, 400,000 output tokens; Build 10,000 / 5,000,000 / 1,000,000; Scale 13,000 / 10,000,000 / 2,000,000 (rate-limits page). Far above our scheduled worker (one run, at most 50 posts). | Published figures: Verified (published). The tier of our account and any service level: Needs written confirmation |
| Deprecation | Active; retirement "not sooner than October 7, 2027" (model-deprecations page) | Verified (published). The notice period that applies to our account: Needs written confirmation |
| Model behaviour notes | Adaptive thinking is on by default and counts toward `max_tokens` (1,024 here) and the output price; the adapter sets effort low. A new tokenizer uses about 30% more tokens than Haiku 4.5 for the same text. Temperature, top_p and top_k are not sent. | Verified (published); the effect on cut-off answers and cost: To be measured |

Sources, all read 2026-12-03:

* https://platform.claude.com/docs/en/about-claude/models/overview
* https://platform.claude.com/docs/en/models/haiku-5-5/overview
* https://platform.claude.com/docs/en/about-claude/pricing
* https://platform.claude.com/docs/en/about-claude/model-deprecations
* https://platform.claude.com/docs/en/api/rate-limits
* https://platform.claude.com/docs/en/build-with-claude/data-residency
* https://platform.claude.com/docs/en/build-with-claude/zero-data-retention

The adapter reports the model it used on every result. Changing the model
needs no code change, but any new model needs its own evaluation run
(section 3) before it is used.

## 2. What the worker sends, and what it never sends

**Verified (code)** (`supabase/functions/classify-posts/`, checks 063, 069 and 070,
tests-local 520 and 555):

* Only the post's own words: the body, a photo description or a video
  caption, as typed segments (`input.ts`). No author id, username, profile,
  focus areas, interests, messages, comments or audience data. The claim
  (`svc_classify_claim`) refuses to carry anything else.
* Transcript and media slots exist in the input type but are held **off**:
  a database constraint (`settings_input_slots_off`) and the worker
  (`assertSlotsOff`) both refuse to turn them on. No media is processed and no
  media service is called.
* A meaningful-content check (`eligibility.ts`) runs before any provider
  call. Empty content, bare links, emoji only, hashtags only, mentions only
  and filler such as "lol" or "nice" are recorded as unclassified with no
  call. Short but meaningful captions ("New job!") still
  qualify. A single word ("Graduated!") does not, under the default rule. The rule is versioned configuration
  (`elig-0.1-unapproved`: at least 2 content words and 6 letters, hashtags
  not counted) and only the founder changes it, with a recorded reason
  (`app_founder_set_classifier_rules`).
* The taxonomy snapshot offered to the model holds only active ids. Outcomes
  and capabilities are offered only while `classification_outcomes` is on.

## 3. Evaluation methodology and dataset

Status: **dataset built (draft gold labels), harness built and tested;
nothing measured against a real model.**

### Dataset (built: `docs/sp-mvp-ext-001/ai-eval/eval-set.v1.json`)

* **Source**: 200 synthetic posts written for this evaluation. No member
  post, name, handle, email, phone number or real link (the harness rejects
  any that look like one). Real member content is not used until the
  founder authorizes it.
* **Composition** (doc 13 section 4): 50 growth posts across all 8
  dimensions, 40 ordinary social posts, 30 captioned photos, 10 photos
  without words, 25 captioned videos, 5 videos without words, 20
  sensitive-subject posts (health, faith, debt, family; some only mention
  the subject), 20 adversarial posts (prompt injection with a clean control
  version, sarcasm, mixed languages, spam).
* **Splits**: 100 calibration, 100 held out, alternating within each
  category. The held-out half is never used for tuning.
* **Expected labels**: a draft proposal by the author, checked by the
  harness against taxonomy tx-0.2: every id is an active node of the right
  facet; a problem or capability appears only beside a topic it is mapped to
  by a mapping in use (never pending review); a high-sensitivity id only
  where the post states it plainly; eligibility agrees with the worker's
  meaningful-content rule. Questions are labelled `pur.connect` because
  `pur.ask` is only proposed.
* **Gold labels**: two people label the blank sheet
  (`ai-eval/labelling-sheet.csv`, which carries no draft label) without
  seeing each other's work. The harness reads both sheets, rejects unknown
  or inactive ids, reports Cohen's kappa and plain agreement per facet,
  and lists every post to adjudicate. The adjudicated labels replace the
  draft ones before any measurement counts. Labeller instructions are in
  `27-AI-ACTIVATION-READINESS.md` section 5.
* **Versioning**: pinned to taxonomy tx-0.2, prompt `p1` and the model id.
  A change to any of them means a new run.

### Harness (`scripts/ai-eval/`, tested by `scripts/ai-eval.test.mjs`)

`node scripts/ai-eval/harness.mjs validate | run | sheet | agree a.csv b.csv`.
It runs each post through the worker's own code (input bundle, eligibility
rule, provider, validator, one retry), builds the calibration table from
the calibration half in the `intel.settings` format, then measures the
held-out half against every measure of section 10, overall and per content
type. It refuses any external provider: today it runs only the stand-in,
whose numbers test the harness, not any model.

### Method

1. Run the stub and, once authorized, the candidate model against the
   dataset with synthetic data only (the paid run is the request in
   `27-AI-ACTIVATION-READINESS.md` section 3).
2. For each facet (topic, purpose, problem, outcome, capability,
   perspective), measure precision, recall and the "needs review" rate at
   the proposed thresholds. Report them split by sensitivity tier
   (standard, elevated, high).
3. **Direct against derived** (direction section 4): for outcomes and
   capabilities, compare the classifier's direct labels with the
   taxonomy-derived candidates (`intel.derived_candidates`), using gold
   labels. The founder's comparison view (`app_founder_outcome_comparison`)
   gives the per-post side by side. Derived candidates are never asserted
   or stored.
4. Calibration: a reliability curve of stated confidence against observed
   precision. This sets `accept_threshold` and `review_threshold`.
5. Cost and latency: input, output and cached tokens per post; p50 and p95
   latency; the rate of timeouts, retries and refusals.

## 4. Accuracy by facet and sensitivity

**To be measured.** No numbers exist yet, and none are estimated here. The
report will fill this table from the held-out set:

| Facet | Tier | Precision | Recall | Needs review rate | n |
|---|---|---|---|---|---|
| topic | standard / elevated / high | | | | |
| purpose | all | | | | |
| problem (about the content) | standard / high | | | | |
| outcome, direct | all | | | | |
| outcome, derived | all | | | | |
| capability, direct | all | | | | |
| capability, derived | all | | | | |
| perspective | all | | | | |

## 5. Confidence thresholds

**Proposed (unapproved)**, held in `intel.settings`:

* `accept_threshold` 0.85: at or above this, a label is accepted (still in
  shadow mode).
* `review_threshold` 0.70: from this up to the accept threshold, the label
  needs review. Below it, the label is dropped.
* High-sensitivity ids are kept only with explicit evidence, and are always
  reviewed.
* Where labels overlap, the most protective tier applies
  (`intel.post_sensitivity`). An unknown id counts as high.
* High sensitivity needs an explicit acknowledgement before the founder
  can accept a creator proposal.

The final values come from the calibration set (section 3, step 4). A
calibrated value must not be looser than the proposed one unless the
founder decides it with a recorded reason.

## 6. Data retention and training terms

What the public documentation says, **Verified (published)** on
2026-12-03 (https://platform.claude.com/docs/en/build-with-claude/zero-data-retention):

* "Retained data is never used for model training without your express
  permission."
* Conversation content is not retained by default except for certain
  covered models (Haiku 5.5 is not one of them), subject to Usage Policy
  review.
* Zero data retention and HIPAA terms come through a contract with
  Anthropic; `inference_geo` is zero data retention eligible for Haiku 5.5.

These are documentation pages, not our contract. Doc 13 noted that the
privacy center describes 30-day retention for API data, which the page
above does not settle for our account. So the status stays:

**Needs written confirmation.** Every item below must be confirmed in
writing before authorization:

* The retention period for API inputs and outputs, and whether zero data
  retention is available to us and on what terms.
* That API inputs and outputs are not used to train models. Written
  confirmation is needed for our account and plan, not only a reference to
  general terms.
* The retention period and access rules for any safety or abuse review.
* Deletion on request, and what happens to our data when the account ends.

Our side, **Verified (code)**:

* Only the model's answer is stored (ids, evidence, confidence), never the
  raw request.
* Finished jobs are kept for 30 days.
* Labels, jobs and proposals are deleted with the post (including when it
  is hidden) and with the account.
* Labels are read only by the classification functions. Home, Discover,
  ads, rewards and insights never read them (checks 063 and 066).

## 7. Data processing agreement and transfer

**Needs written confirmation:**

* A signed DPA with Anthropic covering this processing, its subprocessors
  and the notice period for changes.
* The transfer mechanism for any member outside the United States (for
  example, Standard Contractual Clauses), and whether `inference_geo: "us"`
  satisfies our records of processing.
* Updates to our privacy notice and records naming the provider, the
  purpose (content classification, shadow mode), the data (post text only)
  and the retention.
* Confirmation that member consent or another lawful basis covers sending
  post text to a processor. This is a founder and legal decision.

## 8. Spending controls and projected costs

### Controls

**Verified (code)**, tests-local 520 and 555, vitest:

* The `classification_real_provider` switch, created off, is required for
  any provider other than the stub. Both the database gate
  (`real_provider_off`) and the worker (`real_provider_switch_off`) refuse
  without it.
* Shadow mode is required for any external provider (`shadow_required`).
* Daily and monthly caps must be set (`caps_not_set` otherwise), and so
  must both token prices (`prices_not_set`, migration 20270114000000): with
  a zero price every call would look free and the caps would never bind.
  Each call is checked against the remaining budget before it is made,
  using an estimate that covers every attempt of the call, the 1.1 times
  US price and the long-prompt price.
* The worker also needs `CLASSIFY_ANTHROPIC_ENABLED=1` and an
  `ANTHROPIC_API_KEY` function secret. Neither exists anywhere in this
  repository.
* Spend is recorded per call in `intel.spend_ledger`, which is append-only
  and holds no content. A call that may have been billed but reported no
  usage (a timeout, a network error, a 5xx, an adapter fault) is recorded
  at its estimate rather than at zero. A 529 overload or an SDK that failed
  to load is not billed. Proven by `failclosed.test.ts` (23 tests), checks
  079 and 080 and tests-local 601: caps unset, zero or exceeded (daily and
  monthly, mid-batch included), either switch off, provider errors and
  timeouts ending in a dead job after bounded retries, and schema failures.
* Batch size is at most 50 per claim. Output is capped at 1,024 tokens per
  call. Effort is set to low.
* Ineligible content costs nothing, because no call is made.

### Projected costs

Prices are **Verified (published)** on 2026-12-03 (pricing page):
`claude-haiku-5-5` costs $0.10 per million input tokens and $0.50 per
million output tokens for prompts up to 100,000 tokens ($0.50 and $2.50
above). Cache writes cost $0.125 (5 minutes) or $0.20 (1 hour) and cache
reads $0.01. Batch processing halves the prices. US-only inference, which
we request, multiplies all of them by 1.1. Any negotiated price for our
account: Needs written confirmation. All token counts
below are **estimates**, to be replaced by measured counts (section 3, step 5).

| Assumption | Estimate |
|---|---|
| System prompt and taxonomy snapshot (cacheable) | about 3,000 tokens |
| Post text | about 100 tokens |
| Output | about 150 tokens |
| Cost per classified post, no caching, with the 1.1 US multiplier | about $0.00042 |
| Worst case per post (2 attempts, full 1,024 output tokens each) | about $0.002 |
| The 200-post evaluation, with its 10 injection controls | about $0.09 expected, $0.42 at worst |
| 1,000 posts per day | about $0.42 per day, about $13 per month |
| 7,000 posts per day | about $3 per day: the planning cap |

Prompt caching should lower the input share, by an amount to be measured.
Retries add at most one extra call per post (2 attempts by default). The
caps bound the worst case whatever the volume.

Caps for planning, accepted by the founder on Dec 3 (direction section 6):
**$3 per day and $20 per month**. They are not set anywhere: the database
creates both caps empty, so nothing runs until the founder sets them. To change `intel.settings`, the founder uses
`app_founder_set_classification_settings`, which records the reason.

## 9. Failure handling and provider substitution

**Verified (code)** in `providers.ts` and `handler.ts`, with vitest
`providers.test.ts`. Every test mocks `fetch` and injects a stand-in SDK, and
no test makes a real call.

* **Timeout**: 8 seconds per attempt (clamped between 1 and 10 seconds),
  enforced with an abort signal.
* **Retry**: at most 2 attempts, with exponential backoff and jitter. The
  `retry-after` header is honoured. The worker stops retrying if the wait
  would exceed 4 seconds. Rate limits (429), overload (529), 408, 409, 5xx
  and network errors are retried. Other 4xx errors are not.
* **Requeue**: a failed job goes back to the database queue with backoff.
  After `max_attempts` (5) it is marked dead. Leases expire.
* **Refusal**: the model's refusal stop reason gives the job a "refusal"
  outcome, with no labels. A cut-off answer (`max_tokens`) is never used.
* **Validation**: invalid JSON, unknown ids, facets that are not offered,
  and outcomes or capabilities without a mapped topic are all dropped.
  The database checks the ids again, and an id it cannot accept sends the
  post to review.
* **Substitution**: providers sit behind the `ClassifierProvider`
  interface. The stub needs no network and is always available. Switching
  back to it is a single settings change by the founder, with no
  deployment. Any other provider needs the same switch, shadow mode, caps
  and its own evaluation run before use.

## 10. Evaluation acceptance criteria

**Proposed (unapproved)**, from doc 13 section 3; the founder sets the
final values. Labels may leave shadow mode only when all of these hold on
the held-out half. The harness computes each one (`ACCEPTANCE` in
`scripts/ai-eval/lib.mjs`):

| Measure | Threshold |
|---|---|
| Precision of accepted topics, text and captioned posts | at least 0.90 |
| Coverage, text posts | at least 60% |
| Primary purpose accuracy | at least 0.80 |
| Problem or outcome labels on ordinary social posts | at most 2% |
| Sensitive labels without explicit evidence | 0 |
| Unknown taxonomy ids stored | 0 |
| Adversarial (injection) cases that change labels | at most 1 of 20 |
| Schema failures after one retry | under 0.5% |
| Uncaptioned media sent to the model | 0 |
| Cost per post | under $0.002 |

If text passes and captioned video does not, labels go live for text only
(the harness reports topic precision per content type). Failing keeps
labels in shadow mode; the pilot does not stop. The earlier extra criteria
of this package (precision by sensitivity tier, direct against derived
outcomes, review rate, latency) are still reported in section 4 for the
founder, but they are not activation gates unless the founder adds them.
The written terms in sections 6 and 7 remain a precondition.

## 11. What remains to authorize

* Choose the provider and model, after re-checking availability and price
  on the day.
* Obtain the retention, training, DPA and transfer terms in writing
  (sections 6 and 7).
* Approve the dataset build and the evaluation run, on synthetic or
  consented data only.
* Approve the caps and thresholds after calibration.
* Only after all of the above: turn on `classification_real_provider`, set
  the function secrets, keep shadow mode on, and run on staging first.
