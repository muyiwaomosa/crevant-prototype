# 25. Taxonomy review batches (tx-0.2)

SP-MVP-EXT-001 round 3, stream T. The 149 mappings the taxonomy v0.2 seeds
leave waiting for a human reviewer, organised into 11 review batches. The
machine-readable list is `taxonomy-review/review-batches.tx-0.2.json`, generated
from the seeds by `node scripts/taxonomy/review-batches.mjs --write` and checked
by `--check`, by `scripts/taxonomy-review-batches.test.mjs` and, against the
database after loading the real seeds, by `scripts/db/taxonomy-review-test.sh`.

**No mapping has been approved.** Every mapping below stays
`pending_human_review`, and pending mappings are never served: not by
`taxonomy.usable_mappings`, `app_taxonomy`, Discover's targets, or the classifier
snapshot (tests 078 and 590).

## Where the 149 come from

| Source | Count |
| --- | --- |
| Mappings the seeds list as pending (declared review reason) | 99 |
| Structural relations the loader derives that touch a high sensitivity node (49 `in_dimension`, plus the faith background `relates_to`) | 50 |
| **Total pending** | **149** |

By effective sensitivity (the higher of the mapping's own tier and either
end's tier): standard 0, elevated 5, high 144.

## The batches

| Batch | Count | Criteria | Example mappings | Recommended route |
| --- | --- | --- | --- | --- |
| T-B01 Problem routes | 38 | `served_by` or `discussed_in` from a problem node (all high) | `prb.caregiver_strain discussed_in top.caregiving`; `prb.debt_stress discussed_in top.budgeting` | Founder, deferred until D-8 decides whether Discover uses problem routes at all (it does not today) |
| T-B02 Health near the clinical boundary | 5 | declared reason "close to the clinical safety boundary" (elevated) | `cap.health_literacy maps_to top.health_literacy`; `goal.health.everyday.health_info leads_to out.informed_health_choices` | Founder, one by one, with the advice safety controls (CI-06) in view |
| T-B03 Trust and intimacy, cultural community | 3 | aspiration route touching Trust & intimacy, Build trust and closeness, or Connect with my cultural community | `cap.building_trust maps_to top.intimacy`; `goal.community.belonging.culture leads_to out.belonging` | Founder with counsel. Precondition below |
| T-B04 Faith and spiritual growth | 14 | aspiration route touching faith, spiritual practice or discernment | `cap.discernment maps_to top.faith_spirituality` | Founder, one by one |
| T-B05 Money stress and debt | 8 | aspiration route touching debt, financial teamwork, budgeting under them | `goal.finances.debt_budgeting.pay_off_debt leads_to out.debt_free` | Founder, one by one |
| T-B06 Emotional wellbeing and support | 12 | remaining aspiration routes: emotional balance, support, resilience, caregiving | `cap.asking_for_support maps_to top.emotional_wellbeing` | Founder, one by one, with support signposting in place |
| T-B07 Topics a sensitive life area explores | 15 | `explores` from a high life area | `dim.finances explores top.budgeting` | Founder, one by one (faith and spirituality separately) |
| T-B08 Life-area tags, standard topics | 17 | `in_dimension` from a standard topic to a high life area | `top.communication in_dimension dim.relationships` | Founder, as a batch; a delegate may prepare the reasons |
| T-B09 Life-area tags, elevated topics | 25 | `in_dimension` from an elevated topic to a high life area | `top.blended_families in_dimension dim.relationships` | Founder, as a batch; a delegate may prepare the reasons |
| T-B10 Life-area tags, high topics, faith background | 8 | `in_dimension` where the topic is high; `bkg.faith_values relates_to per.faith_based` | `top.debt_repayment in_dimension dim.finances` | Founder, one by one |
| T-B11 Classifier priors for grief and faith | 4 | `typical_purpose` on a high topic (classifier hints only) | `top.grief_loss typical_purpose pur.connect` | Founder, as a batch |

The JSON file lists every mapping in each batch with its reason, tiers and
effective sensitivity.

## Delegated review (proposed)

Founder direction asked for a way to clear volume without the founder deciding
every line. 20270112000000 adds it, behind the switch `taxonomy_delegated_review`
(created OFF):

* The founder appoints a delegate (`app_founder_taxonomy_set_delegate`, with a
  reason), and can end the appointment at any time.
* A delegate may decide a mapping (`app_taxonomy_delegate_review_mapping`) only
  when it is standard by every measure: the mapping, both ends and the relation.
  Each decision needs a reason (10 to 500 characters), names its batch, and is
  written to an append-only record with the delegate as reviewer
  (`reviewer_role = 'delegate'`), next to the usual taxonomy change log entry
  (`reviewed_by = 'delegate:<member id>'`).
* Anything elevated or high is refused (`escalate_to_founder`). A delegate who
  finds a standard mapping materially ambiguous records `escalated`, which keeps
  it pending for the founder. A mapping the founder already decided cannot be
  changed by a delegate (`founder_decided`).
* The founder sees every decision, founder and delegate, in one list
  (`app_founder_taxonomy_review_records`).
* The switch is read on the server only; no member screen needs it, so
  `app_features` is not redefined (it stays as 20270110000000 defines it).

**Finding: none of the 149 can be delegated.** Every one is elevated or high by
effective sensitivity, so every one is routed to the founder. Delegation becomes
useful for later releases, where new standard mappings are expected; for tx-0.2
a delegate can only help by preparing reasons for batches T-B08, T-B09 and
T-B11, which the founder then decides together.

## Before approving T-B03: a Discover precondition

Discover (20270111000000, `discover.member_targets`) expands a member's choice
of a whole life area or domain to every aspiration beneath it. If
`goal.community.belonging.culture leads_to out.belonging` were approved, a
member who chose Community or Belonging would receive posts for the cultural
community aspiration without the consent that choice now needs on its own
(20270112000000). Exclude high sensitivity aspirations from that expansion
first, then decide T-B03.

## Questions for the founder

1. Cultural communities (`top.cultural_communities`) is elevated, so it can be
   learned into an opted in creator's observed summary and served by topic. Raise
   it to high (a new taxonomy release) so it never is?
2. Confirm the delegated route as proposed, and who would be appointed.
3. T-B01: keep problem routes pending until D-8, as recommended?
