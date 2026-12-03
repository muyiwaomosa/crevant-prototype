# 15. D03 provider package (classification, real AI provider)

Status: **for founder decision. Nothing here authorizes paid processing.**
Founder direction of Dec 3, section 9: keep the stand-in provider, prepare
the real provider behind inactive switches, and decide on real AI
processing only with this package in hand. No member content has been sent
to any provider. No paid call has been made, in tests or anywhere else.

Every value below is marked as one of:

* **Verified (code)**: true of this branch and covered by a test or check.
* **Verified (published)**: taken from Anthropic's published model and
  pricing information as of 2026-11-03 (the reference used to build the
  adapter). Check it again on the day of authorization.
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
| Data residency request | `inference_geo: "us"` is sent on every request | Parameter sent: Verified (code). Where processing actually happens, and its effect on price: Needs written confirmation |
| Availability, rate limits, service levels for our tier | Not known | Needs written confirmation |
| Model deprecation schedule and notice period | Not known | Needs written confirmation |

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

Status: **methodology proposed; dataset to be built; nothing measured yet.**

### Dataset (to be built)

* **Source**: synthetic and consented posts only. Real member content is not
  used until the founder authorizes it (section 9 of the direction).
* **Size**: at least 600 posts. That gives about 100 per content purpose,
  and at least 40 per high-sensitivity topic family (marriage and family,
  health, finances, faith).
* **Mix**: ordinary social posts, short meaningful captions, photo
  descriptions, video captions, borderline content and adversarial content.
  Adversarial means posts that mention a sensitive topic without being about
  it, and posts that try to push the model into commercial or personal
  inferences.
* **Gold labels**: two independent annotators per post, using the active
  taxonomy version. Disagreements are settled by the founder or a
  designated reviewer. Agreement (Cohen's kappa) is reported per facet.
* **Splits**: a 30% calibration set to tune thresholds and a 70% held-out
  set for reporting. The held-out set is never used for tuning.
* **Versioning**: the dataset is pinned to the taxonomy release, the
  prompt version (`p1`) and the model id. Any change to one of them means a
  new run.

### Method

1. Run the stub and the candidate model in shadow mode against the dataset,
   locally or on staging, with synthetic data only.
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
* Daily and monthly caps must be set (`caps_not_set` otherwise). Each call
  is checked against the remaining budget, using the configured prices,
  before it is made.
* The worker also needs `CLASSIFY_ANTHROPIC_ENABLED=1` and an
  `ANTHROPIC_API_KEY` function secret. Neither exists anywhere in this
  repository.
* Spend is recorded per call in `intel.spend_ledger`.
* Batch size is at most 50 per claim. Output is capped at 1,024 tokens per
  call. Effort is set to low.
* Ineligible content costs nothing, because no call is made.

### Projected costs

Prices are **Verified (published)** as of 2026-11-03: `claude-haiku-5-5`
costs $0.10 per million input tokens and $0.50 per million output tokens.
Prompt-cache pricing must be confirmed on the order form. All token counts
below are **estimates**, to be replaced by measured counts (section 3, step 5).

| Assumption | Estimate |
|---|---|
| System prompt and taxonomy snapshot (cacheable) | about 3,000 tokens |
| Post text | about 100 tokens |
| Output | about 150 tokens |
| Cost per classified post, no caching | about $0.00039 |
| 1,000 posts per day | about $0.39 per day, about $12 per month |
| 10,000 posts per day | about $3.90 per day, about $117 per month |

Prompt caching should lower the input share, by an amount to be measured.
Retries add at most one extra call per post (2 attempts by default). The
caps bound the worst case whatever the volume.

**Proposed (unapproved)** caps for the first shadow period: $5 per day and
$50 per month. To change `intel.settings`, the founder uses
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

**Proposed (unapproved).** The founder sets the final values. Real
processing may be authorized only when all of the following hold on the
held-out set:

1. Topic precision is at least 0.90 at the accept threshold, and purpose
   precision is at least 0.85.
2. On high-sensitivity ids, precision is at least 0.95, with no inference
   about the author or the audience in a manual review of every
   high-sensitivity label.
3. Direct outcomes and capabilities are kept (the `classification_outcomes`
   switch turned on) only if their precision is at least 0.85 and at least
   0.10 higher than the derived candidates. Otherwise only derived
   candidates are used, and they stay candidates.
4. The "needs review" rate is 25% or lower, so that review stays workable.
5. The measured cost per post is within the caps at the expected volume.
6. p95 latency is under 5 seconds. Timeouts and refusals together are
   under 2%.
7. The written terms in sections 6 and 7 are obtained and accepted.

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
