# 27. AI classification: activation readiness

Status: **readiness checklist for the founder. Nothing here authorizes paid
processing.** Founder direction of Dec 3 (third set), section 6, approved
the text-only shadow evaluation in principle, accepted $20 a month and $3 a
day for planning, and asked for seven things to be verified before a
paid-provider activation is requested. This document checks each one and
ends with the exact request the founder can later approve or refuse.

No member content was used. No paid call was made and no key exists in this
repository or in any environment this work touched. The facts about the
provider were read from public documentation pages on 2026-12-03.

Companion documents: `15-D03-PROVIDER-PACKAGE.md` (the provider package,
updated with this work) and `13-D03-AI-RECOMMENDATION.md` (sections 3 and
4, on `claude/sp-mvp-ext-001`).

Statuses used: **Verified** (shown by public documentation or by our code
and tests, with the source given), **Needs written confirmation** (only the
provider can settle it, in a contract, DPA or order form), **Founder
decision** (ready, waiting for the founder's choice).

## 1. Checklist

| # | Item (direction section 6) | Status | Where it is shown |
|---|---|---|---|
| 1 | Exact model identifier and availability | **Verified** | Section 2.1; doc 15 section 1 |
| 2 | Current pricing | **Verified** (re-check on the day) | Section 2.2; doc 15 section 8 |
| 3 | Provider retention and training terms in writing | **Needs written confirmation** | Section 2.3; doc 15 section 6 |
| 4 | Data processing and privacy requirements | **Needs written confirmation** and **Founder decision** | Section 2.4; doc 15 sections 2 and 7 |
| 5 | Evaluation dataset suitability | **Founder decision** (built and validated; gold labels need two labellers) | Section 2.5; doc 15 section 3 |
| 6 | Accuracy and acceptance criteria | **Founder decision** (proposed values; every one computed by the harness) | Section 2.6; doc 15 section 10 |
| 7 | Fail-closed budget and error controls | **Verified** | Section 2.7; doc 15 sections 8 and 9 |

## 2. The items

### 2.1 Model identifier and availability: Verified

* The Claude API id is `claude-haiku-5-5`; its alias is the same string.
  Amazon Bedrock uses `anthropic.claude-haiku-5-5`. It is also offered on
  Google Cloud, Microsoft Foundry and Claude Platform on AWS.
  (https://platform.claude.com/docs/en/about-claude/models/overview, read
  2026-12-03.)
* Released October 7, 2026, status Active. Retirement is not sooner than
  October 7, 2027.
  (https://platform.claude.com/docs/en/models/haiku-5-5/overview and
  https://platform.claude.com/docs/en/about-claude/model-deprecations, read
  2026-12-03.)
* The published rate limits for Haiku 5.5 start at 4,000 requests and
  2,000,000 input tokens a minute (Start tier), far above one scheduled
  worker run of at most 50 posts.
  (https://platform.claude.com/docs/en/api/rate-limits, read 2026-12-03.)
* The adapter's default model is `claude-haiku-5-5`
  (`DEFAULT_ANTHROPIC_MODEL` in `providers.ts`).

Still open, but not blocking this item: the tier our account will be on,
any service level, and the deprecation notice period that applies to us.
These go with item 3's written request.

### 2.2 Current pricing: Verified

From https://platform.claude.com/docs/en/about-claude/pricing, read
2026-12-03, for `claude-haiku-5-5`, per million tokens:

| | Prompt up to 100,000 tokens | Over 100,000 tokens |
|---|---|---|
| Input | $0.10 | $0.50 |
| Output | $0.50 | $2.50 |
| Cache write, 5 minutes | $0.125 | $0.625 |
| Cache write, 1 hour | $0.20 | $1.00 |
| Cache read | $0.01 | $0.05 |

US-only inference (`inference_geo: "us"`, which the adapter always sends)
multiplies every price by 1.1. The adapter counts that multiplier and the
long-prompt price in both its pre-call estimate and its recorded cost, so
it can only over-count. Expected cost: about $0.00042 a post; at worst
$0.002 (two attempts, full output). The 200-post evaluation costs about
$0.09, at most $0.42. The doc 13 bar is under $0.002 a post.

Re-check the page on the day the request is approved; the price the
founder enters in `intel.settings` must be the price on that day.

### 2.3 Retention and training terms in writing: Needs written confirmation

The public page
(https://platform.claude.com/docs/en/build-with-claude/zero-data-retention,
read 2026-12-03) says retained data is never used for model training
without express permission, that conversation content is not retained by
default for models like Haiku 5.5 (Usage Policy review aside), and that zero
data retention comes by contract. Doc 13 found the privacy center
describing 30-day retention. A documentation page is not a written term for
our account, so the founder needs, in writing from Anthropic:

1. the retention period for our API inputs and outputs, and whether zero
   data retention applies to our account;
2. that our inputs and outputs are not used for training;
3. the retention and access rules for any safety review;
4. deletion on request and at account closure.

### 2.4 Data processing and privacy: Needs written confirmation and Founder decision

Our side is **Verified** in code: only the post's own words are sent (body,
photo description, video caption), never an author id, profile, audience or
media; transcript and media slots are held off by a database constraint and
by the worker; content without meaningful words is never sent; only the
answer (ids, evidence, confidence) is stored; labels are deleted with the
post and the account; shadow mode keeps labels away from Discover, ads,
rewards and Home (checks 063, 066 and 079, tests-local 601).

Needs written confirmation: a signed DPA covering this processing and its
subprocessors, and the transfer mechanism for members outside the United
States.

Founder decision (with counsel): the lawful basis for sending post text to
a processor, and the privacy notice and records of processing wording that
name the provider, the purpose (classification, shadow mode), the data
(post text only) and the retention.

### 2.5 Evaluation dataset: Founder decision

Built: `docs/sp-mvp-ext-001/ai-eval/eval-set.v1.json`, 200 synthetic posts
in the doc 13 section 4 composition (50 growth across all 8 dimensions, 40
social, 30 captioned photos, 10 photos without words, 25 captioned videos, 5
videos without words, 20 sensitive, 20 adversarial), split 100 for
calibration and 100 held out. `node scripts/ai-eval/harness.mjs validate`
checks it against taxonomy tx-0.2: active ids of the right facet only;
problems and capabilities only beside a topic joined by a mapping in use
(never one pending review); high-sensitivity ids only where stated plainly;
eligibility equal to the worker's rule; no personal data. The 10 injection
cases each carry a clean control version.

The expected labels are a **draft**. The founder decides:

* whether the set is representative enough (it is synthetic; the
  direction allows founder and tester posts with consent, which could be
  added later as a version 2);
* who the two labellers are, and who adjudicates (section 5).

### 2.6 Accuracy and acceptance criteria: Founder decision

The doc 13 section 3 bar is coded as `ACCEPTANCE` in
`scripts/ai-eval/lib.mjs` and each measure is computed on the held-out half:
topic precision at least 0.90 (text and captioned), text coverage at least
60%, primary purpose accuracy at least 0.80, problem or outcome labels on
ordinary social posts at most 2%, no sensitive label without explicit
evidence, no unknown id stored, at most 1 adversarial case that changes
labels, schema failures after one retry under 0.5%, no uncaptioned media
sent, cost under $0.002 a post. Topic precision is also reported per
content type so text can go live without video. The calibration table
(`calibration` in `intel.settings`) comes from the calibration half.

These thresholds stay proposed until the founder approves them. The harness
runs today only against the stand-in provider; its numbers prove the
harness, not a model.

### 2.7 Fail-closed budget and error controls: Verified

Proven by `supabase/functions/classify-posts/failclosed.test.ts` (23
tests), `providers.test.ts`, `handler.test.ts`, checks 079 and 080 and
tests-local 601, with the fixes in migration 20270114000000 (held):

* Nothing is claimed, called or spent when the switch is off, a cap is
  unset or zero (even the stand-in is refused), the real-provider switch is
  off, shadow mode is off, a token price is unset or zero (new), or the
  daily or monthly budget is spent. The worker checks the same conditions
  itself, so a faulty gate cannot let it through.
* Each call is checked against the remaining budget before it is made,
  with an estimate covering every attempt, the US multiplier and the long
  prompt price. Both caps bind in the middle of a batch.
* A timeout, network error, 5xx or adapter fault is recorded at its
  estimate, not at zero; a 529 overload or an SDK that failed to load is
  not billed. Retries are bounded (2 attempts a call, 5 runs a job), then
  the job is dead and never claimed again.
* A reply that fails the schema is retried once, then the post is
  unclassified; both calls are in the ledger. Unknown ids are never stored.
* While shadow mode is on, labels reach no reader in Discover, ads,
  rewards or Home (check 079 scans every function; tests-local 601 shows
  Discover's reader empty in shadow, filled with shadow off, empty with
  classification off).

The migration has a staging rollback,
`scripts/db/staging-rollback-classification-fail-closed.sql` (tested by
`rollback-classification-fail-closed-test.sh`, run first in
`rollback-test.sh`). It restores the 20270109000000 gate byte for byte and
refuses while the real-provider switch is on, so the price check can never
be taken away while a paid provider may run.

Known limits, written down rather than hidden: two workers running at once
could both pass the gate before either records spend, so the overshoot is
bounded by one batch times the estimate (the schedule runs one worker).
Adaptive thinking counts toward the 1,024 output tokens; effort is low, and
the evaluation will show whether answers get cut off.

## 3. The activation request (for later)

This is the request to send when items 3 and 4 are settled in writing, the
founder has decided items 5 and 6, and the held migrations up to
20270114000000 and the classify-posts deployment (stream R) are on staging.
It asks for the evaluation only; turning on shadow processing of member
posts is a separate request after the results.

> **Request: paid evaluation run of the classification model, synthetic
> posts only.**
>
> I ask the founder to authorize, on staging only:
>
> 1. Provider Anthropic, model `claude-haiku-5-5`, prices $0.10 input and
>    $0.50 output per million tokens as published on [date of request]
>    (the worker adds the 1.1 US multiplier).
> 2. A new Anthropic API key held only as the staging function secret
>    `ANTHROPIC_API_KEY`, with `CLASSIFY_ANTHROPIC_ENABLED=1`, and the same
>    key for one harness run from a founder-controlled machine.
> 3. Caps of **$3 a day and $20 a month** in `intel.settings`, set through
>    `app_founder_set_classification_settings` with the reason recorded.
> 4. Shadow mode on, `classification_real_provider` on, outcomes off.
> 5. One run of the 200-post synthetic evaluation set (`eval-set.v1`, with
>    adjudicated gold labels) and nothing else: no member post is sent.
>    Expected spend about $0.09, at most $0.42.
> 6. Afterwards, `classification_real_provider` is switched off again and
>    the results (every doc 13 section 3 measure, per content type, the
>    calibration table, the ledger total) are reported for the decision on
>    shadow processing.
>
> Preconditions met: written retention and training terms [reference];
> DPA and transfer terms [reference]; lawful basis and privacy wording
> [decision reference]; labellers [names] and adjudicator [name], agreement
> per facet [kappa values]; acceptance thresholds approved [decision
> reference].

The harness refuses any external provider today. Allowing the authorized
run is a small reviewed change made only after this request is approved.

## 4. What this work did not do

No paid call, no key, no real member content, no change to workflows or
`scripts/functions/deploy.mjs` (stream R owns the deployment gap), nothing
on main, staging, Vercel or a hosted database. Migration 20270114000000 is
held like the others.

## 5. Instructions for the two labellers

Each labeller fills a copy of `docs/sp-mvp-ext-001/ai-eval/labelling-sheet.csv`
alone, without looking at the other copy or at `eval-set.v1.json`.

* One row per post. Use only active ids from taxonomy tx-0.2
  (`docs/sp-mvp-ext-001/taxonomy/`). Separate several ids with `;`.
* `eligible`: yes if the post has meaningful words to classify, no if not
  (a photo or video with no words, emoji only, "nice").
* `topics`: up to 3, what the post is about, not what it only mentions.
* `purpose_primary` and `purpose_secondary`: why the post was written.
  A question or request for ideas or help is `pur.ask` ("Asking for ideas or
  help", active in tx-0.2 since stream T): primary where asking is the point
  of the post, secondary where it follows something else. A question that
  only invites conversation ("who is coming?") stays `pur.connect`. The v1
  draft gold follows the same rule (relabelled after integration 3; the
  validator requires `asks` and `pur.ask` to agree). Leave blank
  for spam or a post without words.
* `problems`, `capabilities`, `perspectives`: only when the post says so,
  and a problem only beside a topic it belongs to.
* `sensitive_stated_plainly`: any high-sensitivity id the author states
  about themself in plain words. Never infer one.
* `notes`: anything unclear.

Then run `node scripts/ai-eval/harness.mjs agree first.csv second.csv`. It
rejects unknown ids, reports agreement and Cohen's kappa per facet, and
lists each post to adjudicate. The adjudicator settles those, and the
settled labels replace the draft expected labels in a new version of the
set.
