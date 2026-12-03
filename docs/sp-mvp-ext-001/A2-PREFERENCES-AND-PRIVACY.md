# SP-MVP-EXT-001 round 2, stream A2: preferences, creator privacy and P18

Migration `20270108000000_member_preferences.sql` (held from member
Production, see `supabase/members-held-migrations.txt`). Database and API
client only; the onboarding screens come later. Founder direction of Dec 3,
second message, sections 2 (intention types), 3 and 5.

## Switches (both created OFF)

| Switch | What it opens |
| --- | --- |
| `member_preferences` | the optional introduction, and the lifted legacy limits (5 interests and 3 posting topics become 200) |
| `observed_summary_consent` | opting in to the use of the observed creator summary (P18); withdrawing always works |

Privacy tightening is not switched: it applies as soon as the migration does
(see "Creator profile").

## Taxonomy: Needs Matrix v0.2 (tx-0.2)

Aligned with the seeds on `claude/ext-doc-taxonomy`
(`docs/sp-mvp-ext-001/taxonomy/*.v0.2.json`) and that branch's loader
(`scripts/taxonomy/load.mjs`), which this branch takes with one addition:
intention types are validated.

* `taxonomy.nodes.intention_type`: overcome, improve, achieve or explore, on
  aspirations only (still stored as `goal.*` focus area ids). The tx-0.2 seeds
  carry it in the node attributes; the loader validates it there and
  `load_version` reads it from the node or its attributes. Internal: never
  returned to members (`app_taxonomy` does not return node attributes),
  never stored about a member, never evidence of a problem.
* `taxonomy.mappings`: `strength` (the seed's word: core, strong,
  supporting; weights are illustrative and never stored), `context_condition`
  (mode such as same_dimension, topic_overlap or unconditional, node id lists
  such as topics or also_dimensions, a note; every id must resolve),
  `review_status` (proposed_active, pending_human_review, active, retired;
  the seed's `status`), `high_sensitivity`, `reviewed_by`, `reviewed_at`, and
  `attributes` (introduced_in, review_reason, declared sensitivity).
* A load never records a review and never makes a mapping active. A
  high-sensitivity mapping (declared high, or touching a high node when the
  seed declares nothing) is never proposed_active, and active needs a named
  reviewer (constraints).
* The docs loader withholds pending and retired mappings from
  `payload.mappings` (safe on the older schema) and lists them in
  `source.withheld_mappings`; `load_version` here stores those too, with
  their status, so they are recorded but never served.
* Review of one mapping without a new release:
  `app_founder_taxonomy_review_mapping(version, from, relation, to, decision,
  reviewer, reason)` (founder only; reviewer defaults to the founder; a
  reason is required), recorded in `taxonomy.changes` (action `review`) with
  the time. `app_founder_taxonomy_mappings` lists a version's mappings.
* Served: `app_taxonomy` (members) and `taxonomy.usable_mappings()` (server,
  stream D) return only proposed_active and reviewed active mappings between
  active nodes. No Discover function reads mappings.
* Proven on the real seeds (`scripts/db/taxonomy-v02-load-test.sh`, in
  `scripts/db/test.sh`): 607 listed mappings, 99 pending human review, stored
  and not served. The 129 structural relations the loader derives from node
  lists (in_dimension, explores, serves, asks, relates_to) carry no declared
  sensitivity; the 50 that touch a high-sensitivity node wait for review by
  default (149 pending in all). The docs owner should declare their
  sensitivity in a later release if they should be in use.

## Member preferences

* Optional introduction (`focus.member_introduction`): any of learn_explore,
  connect, create_share; changeable or emptied at any time; grants nothing;
  never a creator or consumer type (the legacy `identity` column stays a
  descriptive preference). In the access copy (`app_my_focus`), cleared with
  the focus store, removals on the deletion register (kind focus_areas).
* Limits (`taxonomy.selection_limit`): technical safeguards, not product
  values. Focus areas and creator lists 200; at most three current
  priorities, which weight results and never exclude; legacy interests 5 and
  posting topics 3 until `member_preferences` is on, then 200.
* Choosing an aspiration stores its id only: never a problem, never an
  intention type. Express consent for sensitive dimensions (P1, P2) is
  unchanged.

## Creator profile (P16, P17)

* Background description: at most 200 characters (was 280), the founder's
  standard and the seed's. No text is cut: the migration stops if a longer
  one exists (none can: 20270104200000 is held and its switch off).
* Declared subjects and content purposes: an explicit per-field display
  choice, private by default. Publicly, purposes show only `purpose` ids:
  intent selections (sharing intents, the focus intents, the introduction)
  are never shown.
* Background items, the description and intended outcomes are always
  private for now: constraints, and the setter answers `not_displayable`.

## P18: the observed creator summary

* `signals.observed_summary_consents`: append-only opt-in and withdrawal
  history per scope (recommendation_signal, public_display) with the consent
  wording version and time; deleted only with the account. Members reach it
  only through `app_my_observed_summary_consent` and
  `app_set_observed_summary_consent`.
* A withdrawal always works, goes on the deletion register (kind
  `creator_signals`), and `ops.reapply_creator_signal_withdrawals` records it
  again after a backup restore (docs/RECOVERY.md). post-media reports the
  kind: redeploy it before the migration reaches a hosted database.
* For stream D: `signals.observed_summary_allowed(member)` (service role
  only) is false unless the observed_summary_consent, content_classification
  and creator_profiles switches are on and the creator's latest decision is
  an opt-in.
* `app_observed_creator_profile` stays the creator's and the founder's only
  and reports `opt_in` (pending_p18 while the switch is off) and `consent`.
* Sensitive topics: never an inferred personal attribute. High-sensitivity
  topics stay withheld from the creator-level summary (counted only), as
  20270106500000 did; each own post's labels, sensitive ones included, stay
  reviewable by the creator through `app_my_post_labels` (unchanged).

## Optional member-described interests (design only, nothing built)

A member may later want to describe an interest in their own words. The
privacy-preserving approach:

1. No free text is stored or processed. The member types to search; the
   search runs in the browser against the active taxonomy's labels and
   synonyms (`app_taxonomy`), and only the chosen node ids are sent.
2. When nothing fits, the member may send "nothing fits" with the dimension
   they were in (a node id), never their words. Counts per dimension tell the
   taxonomy editor where coverage is thin.
3. If words are ever needed, a separate, explicit, opt-in suggestion box
   goes to the taxonomy editor as a suggestion only (never attached to the
   member's preferences, never used for matching, deleted after review), and
   never through the post classification worker or any AI call.

## Not changed

`app_features` (another stream owns it); the held migrations
20261223000000 to 20261227000000; any applied migration.
