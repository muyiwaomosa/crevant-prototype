# SP-MVP-EXT-001: intentional Discover ranking (16)

Stream D, EXT-WP4 (FR-01, DI-01 to DI-06, CR-09 in part). Founder direction
of Dec 3 (second message), section 6, with sections 2 (contextual
relevance) and 5 (P18). This is the exact proposed ranking logic for review
before activation. **Foundations only:** built and tested behind the
`goal_discover` switch, created OFF; every value below is illustrative and
stored as UNAPPROVED configuration.

Branch `claude/ext-stream-d-discover` from `claude/ext-integration` (8d76188).
Migration `20270111000000_discover_ranking.sql` (held from member
Production). Checks `supabase/tests/073_discover_ranking.sql` and
`074_discover_ranking_separation.sql`; local tests
`supabase/tests-local/570_discover_ranking.sql`; client
`src/app/api/discoverRanking.ts` (no screen) with
`discoverRanking.test.ts`.

## 1. What is built and what is untouched

| Piece | What it is |
|---|---|
| Switch `goal_discover` | Created off (name from 02, OPS-1). While off, `app_discover_for_you` answers `available: false` with no items and nothing can be turned on. |
| `public.app_discover_for_you(p_limit)` | For you, ranked. Each item is the post as Discover shows it, plus `tier`, `source`, `signals` (codes only) and `explanation`. No scores. |
| `discover.ranking_config` | Versioned parameters (draft, active, retired; `approved` false). `dr-0.1` seeded active and unapproved. Never edited in place. |
| `discover.member_settings` | The member's choices: behavioural personalisation (default off) and up to five perspectives. Private, deleted with the account. |
| Member functions | `app_discover_ranking_settings` (also the access copy), `app_set_discover_ranking_settings`, `app_clear_discover_ranking_settings`. |
| Founder functions | `app_founder_discover_ranking_config`, `app_founder_discover_ranking_propose`, `app_founder_discover_ranking_activate` (each with a reason). |
| Guarded readers | `discover.focus_selections`, `discover.post_labels`, `discover.creator_observed_topics` (through `discover.creator_observed_opt_in`), `discover.learned_interests`. |

Untouched: Home (`app_home_feed_page` and the other feed functions), today's
Discover (`app_discover_feed`, including the M6 rules behind
`discover_affinity`), `app_suggested_creators`, `app_discover_people`, ads,
rewards. Check 074 proves none of them reads the new ranking; test 570
proves Home and today's Discover give byte identical answers before and
after the switch, focus areas and labels change.

**Relation to the existing switch.** The direction says "behind the existing
inactive switches". `discover_affinity` (M6) still governs today's Discover
and is unchanged. The new framework needs a separate switch because it is a
different function with a different data basis (02, OPS-1 names
`goal_discover`). Recommendation: activate one or the other for For you,
not both; once `goal_discover` is accepted, `discover_affinity` becomes the
fallback path's setting only.

## 2. Signals and precedence

Targets are computed on read from what the member declared
(`discover.member_targets`). Nothing is stored about the member except the
settings row.

| Precedence | Route (source) | Where it comes from | dr-0.1 weight |
|---|---|---|---|
| 1 | `declared_interest` | an interest in `social.member_topics` | 1.0 |
| 2 | `aspiration` | focus area (or every focus area under a chosen domain or dimension) `leads_to` outcome `needs` capability `maps_to` topic, **and the topic is in the selection's context** | 1.2 |
| 3 | `dimension` | a topic the selected dimension `explores` | 0.8 |
| 4 | `dimension_interest` | an interest in the selected dimension's context (posts with only the author's topic) | 0.5 |
| 5 | `capability` | a capability topic outside the context; counts only on an anchored post (section 3) | 0.4 |
| 6 | `behavioural` | at most 3 inferable interests from the member's own saves, meaningful comments and reposts, only when turned on | 0.5 |
| bonus | `creator_subject` | the creator declared that subject (public subjects only while `creator_subjects_public_only`) | 0.3 |
| bonus | `creator_observed` | the creator opted in (P18) and at least 2 of their live posts carry the topic (accepted labels) | 0.2 |
| bonus | `perspective` | an accepted perspective label the member chose | 0.2 |

* **Priorities** multiply every weight of that selection by
  `priority_multiplier` (1.5). They rank; they never exclude (test 570).
* **Labels** (topics and perspectives only) count only when
  `content_classification` is on, shadow mode is off, the label is
  `accepted` or `confirmed`, and the id is active in the active taxonomy.
  Problem, purpose and outcome labels are never read (check 073). The
  author's own topic (`posts.topic`) always counts.
* **Bonuses only add** to a post that is already relevant. A creator's
  subject, observed topics or a perspective never make a post relevant.
* **Focus areas** count only while `focus_areas` is on, the member has not
  paused personalisation, and (for a dimension that needs consent) the
  consent is active.
* **Declared creator subjects** count only while `creator_profiles` is on.
* **Observed creator intelligence** counts only for creators who opted in.
  The single boundary is `discover.creator_observed_opt_in(uuid[])`: it
  asks stream A2's `signals.observed_summary_allowed(uuid)` (integration 2:
  false unless `observed_summary_consent`, `content_classification` and
  `creator_profiles` are on and the creator's latest decision is an opt in).
  High sensitivity topics are never used at creator level.

## 3. The context rule

A shared capability alone never makes content relevant. For a selection in
dimension D:

* the context of D is every topic whose interest is the interest of a topic
  D explores (career explores career growth, leadership, entrepreneurship,
  so the career and money interests are its context);
* a topic reached through outcome and capability **inside** the context is
  `aspiration`;
* a topic reached **outside** the context is `capability` and counts only on
  a post that also carries a context key (a topic or an interest) of the
  same dimension.

Worked example (test 570, section 3): a member who wants to grow at work.
Active listening maps to communication (a relationships topic) and to
workplace relationships (a career topic).

| Post | Keys | Result |
|---|---|---|
| Workplace relationships and communication | career topic, relationships topic | relevant: `aspiration` (workplace relationships) plus `capability` (communication, anchored) |
| Leadership | career topic | relevant: `aspiration` and `dimension` |
| Communication and marriage | relationships topics only | **not** relevant (exploration only) |
| Communication alone | relationships topic | **not** relevant |

## 4. The formula

```
relevance  = min(relevance_cap, sum over routes of that route's best weight)
bonus      = w_creator_subject [if] + w_creator_observed [if] + w_perspective [if]
freshness  = 2 ^ ( - age_hours / freshness_half_life_hours )
fresh_mult = freshness_floor + (1 - freshness_floor) * freshness

score (relevant)    = (relevance + bonus) * fresh_mult
score (exploration) = w_explore * fresh_mult
```

Candidate order before assembly: relevant first, then score, then the daily
creator rotation `md5(author_id || UTC day)`, then newest, then post id. The
best `candidate_pool` (400) are assembled.

Eligibility is today's Discover: live posts with a topic, at most
`max_age_days` (30) old, not the member's own, creator visible (no block
either way, not suspended), not followed, not muted, and never a post the
member saved, commented on or reposted.

## 5. Page assembly (fairness, exploration, diversity)

One position at a time, the best remaining post by

```
effective = score * creator_repeat_factor ^ (that creator's posts on the page)
                  * topic_repeat_factor   ^ (posts of that topic on the page)
```

* At most `max_per_creator` (2) posts per creator.
* A topic already at `floor(topic_cap_share * limit)` (40%) is deferred:
  pass 1 respects the cap, pass 2 (only when nothing else fits) ignores it,
  so the cap never empties a page.
* Every `explore_every`th position (7, 14, 21, 28) takes the best
  exploration post (no relevance), falling back to relevant ones.
* Every `cold_start_every`th position (5, 10, ...) takes the best post of a
  cold-start creator, relevant first, then exploration, then anything.
* Ties keep the candidate order (strictly greater wins), so the answer is
  deterministic for a given day.

**Cold start.** A creator whose first live post is within `cold_start_days`
(14), or who has at most `cold_start_max_posts` (3) live posts in 30 days.
Never follower counts, likes or any audience measure. Test 570: the new
creator's relevant post is placed at position 5 ("New creator in Money &
business"); with `cold_start_every` 0 (a founder version) it ranks below 5.

## 6. Fallback

* Switch off: `available: false`, no items. The client keeps today's
  Discover.
* No declarations (no declared interest, no usable focus area, no
  behavioural interest; perspectives and context anchors alone do not
  count), or no active version: `mode: fallback`, the items are exactly
  `app_discover_feed(null, limit)` (today's Discover, including whatever
  `discover_affinity` does), with `explanation.kind = fallback` and today's
  reason text. Test 570 compares them word for word.
* No active taxonomy: declared interests still rank (keys fall back to the
  legacy slugs); focus areas, labels and creator signals are simply absent.
* Before the migration (member Production): the client gets null and keeps
  today's Discover (rpc-ahead entries, vitest).

## 7. Explanation model

Shown only to the member, on their own screen. Never a score.

| Kind | When | Text |
|---|---|---|
| `interest` | best route is a declaration (declared interest, aspiration, dimension, dimension interest, anchored capability) | "Because you're into {label}" |
| `activity` | best route is behavioural | "Because you've enjoyed posts about {label}" |
| `new_creator` | placed in a cold-start position, or an exploration post of a cold-start creator | "New creator in {label}" |
| `explore` | no relevance | "Something new: {label}" |
| `fallback` | no declarations | today's reason text |
| any | the matched label is high sensitivity and `explain_sensitive_generic` | "Picked for what matters to you" (new creator: "New creator on Splitpost"); `label` null |

The label is the topic's member label (or label), never the goal's wording,
so a member who chose a promotion goal sees "Because you're into
Leadership", never coaching language. The best match is the highest
weight, then the precedence order of section 2.

## 8. Privacy boundaries

* **Function only.** The `discover` schema is reachable by no role but the
  owner (not members, visitors or the service key). Members reach it only
  through their own functions; check 073 fails the build if any other
  function, view or policy reads it.
* **Focus store.** Read only by `discover.focus_selections`, the one
  addition to check 060's allowlist; switch, pause and consent enforced.
* **Labels.** Read only by `discover.post_labels` and
  `discover.creator_observed_topics`, the two additions to check 063's
  allowlist; both read no member data (063's own rule).
* **Advertising.** No function in `ads` or `sim`, and no `app_ad*`,
  `app_founder_ad*`, `svc_ad*` or sponsored function, reads the discover
  schema, the focus store, member settings or perspectives (check 074).
  The ranking reads nothing of ads.
* **Sensitive dimensions** count only with active consent; a leftover
  selection without consent is ignored (test 570). High sensitivity labels
  are never named in an explanation and never used at creator level.
* **Behavioural personalisation** is opt in (default off, P9's recommended
  default), uses only activity after it was turned on, honours the earlier
  "personalise Discover" setting when that is off, and never infers health,
  faith or family (the existing allowlist `social.discover_inferable_topics`).
* **Settings** are own data only, included in the member's access copy
  (`app_discover_ranking_settings`), deleted by
  `app_clear_discover_ranking_settings` (works while off) and with the
  account (cascade). They are not written to the deletion register: they
  are choices like the M6 Discover columns, not answers about the member
  (see decision D-6 below).
* **Observed creator intelligence**: only with the creator's opt in (P18);
  `app_observed_creator_profile` is never called (check 066 unchanged).

## 9. What is never used for relevance

Likes (For you shows the like count and "liked by me" as Discover always
has, after ranking), views, opens, outside shares, video and reading
records, follower counts, the repost lift, Post Connection Scores, points,
ledgers, rewards, creator earnings, payouts, ads. Check 074 reads every
ranking function's source for these; test 570 adds likes, saves, reposts,
follows and comments by others and ledger points for a creator and the
order does not change.

Note: M6's bounded repost lift (`discover_repost_lift`) is deliberately not
carried into the new framework: distinct reposters are a popularity signal
under section 6 of the direction.

## 10. Parameters awaiting the founder (dr-0.1, unapproved)

Every parameter is required in a version and validated against its bounds
(`discover.param_bounds`). A new version is proposed as a draft and then
activated with a reason; `approved` records whether the values are approved.

| Parameter | dr-0.1 | Bounds | Meaning |
|---|---|---|---|
| `w_declared_interest` | 1.0 | 0 to 5 | declared interest |
| `w_aspiration` | 1.2 | 0 to 5 | aspiration path in context |
| `w_dimension` | 0.8 | 0 to 5 | dimension's explored topic |
| `w_dimension_interest` | 0.5 | 0 to 5 | interest in the dimension's context |
| `w_capability_anchored` | 0.4 | 0 to 5 | capability topic on an anchored post |
| `w_behavioural` | 0.5 | 0 to 5 | learned interest |
| `w_creator_subject` | 0.3 | 0 to 2 | creator declared the subject |
| `w_creator_observed` | 0.2 | 0 to 2 | opted-in observed creator topic |
| `w_perspective` | 0.2 | 0 to 2 | chosen perspective |
| `w_explore` | 0.5 | 0 to 2 | exploration base |
| `priority_multiplier` | 1.5 | 1 to 3 | priority selection |
| `relevance_cap` | 3.0 | 0.5 to 10 | ceiling on stacked routes |
| `freshness_half_life_hours` | 72 | 6 to 720 | freshness decay |
| `freshness_floor` | 0.35 | 0 to 1 | minimum freshness multiplier |
| `max_age_days` | 30 | 1 to 30 | eligibility window |
| `max_per_creator` | 2 | 1 to 5 | per page |
| `creator_repeat_factor` | 0.6 | 0.1 to 1 | diminishing returns per creator |
| `topic_repeat_factor` | 0.85 | 0.1 to 1 | diminishing returns per topic |
| `topic_cap_share` | 0.4 | 0.1 to 1 | topic cap (deferred, never emptying) |
| `explore_every` | 7 | 0 to 20 | exploration position (0 off) |
| `cold_start_every` | 5 | 0 to 20 | cold-start position (0 off) |
| `cold_start_days` | 14 | 1 to 90 | new creator window |
| `cold_start_max_posts` | 3 | 0 to 20 | low-frequency creator threshold |
| `candidate_pool` | 400 | 50 to 1000 | assembled candidates |
| `behavioural_window_days` | 30 | 1 to 90 | activity window |
| `behavioural_min_posts` | 2 | 1 to 10 | posts per learned interest |
| `behavioural_max_interests` | 3 | 0 to 5 | learned interests |
| `observed_min_posts` | 2 | 1 to 20 | posts per observed creator topic |
| `creator_subjects_public_only` | true | boolean | use only subjects the creator made public |
| `explain_sensitive_generic` | true | boolean | never name a high sensitivity match |

## 11. Evaluation plan (before activation)

1. **Offline replay on staging** (no member impact): for a panel of seeded
   personas (interest only, one aspiration, aspiration with priority,
   sensitive dimension with consent, behavioural on, no declarations),
   compute `discover.rank` with dr-0.1 and alternatives; record per page
   the share of relevant items, distinct creators, distinct topics, cold
   start share, exploration share and the explanation mix.
2. **Context precision**: a labelled set of 100 (persona, post) pairs judged
   relevant or not by a reviewer; target: no capability-only false
   positives, precision of tier 1 at least 0.8 (threshold for the founder).
3. **Fair exposure**: over 14 simulated days, every eligible creator with a
   relevant post appears at least once for some persona; Gini of
   impressions across creators reported; new creators reach a position at
   or above 5 when they have a relevant post.
4. **Non-influence checks** (automated, already in 570 and 074): popularity
   and rewards never move rank; Home and today's Discover unchanged.
5. **Privacy review** against 09: consent, pause, generic explanations,
   no ad access, behavioural opt in.
6. **Internal trial** (about Jan 11): founder and testers with the switch on
   for their cohort only after FR-01 approval; collect "this is relevant"
   and "not for me" feedback through the existing feedback path; compare
   with the fallback. Labels stay shadowed until D03 passes, so the trial
   first measures declared interests, focus areas and author topics.

## 12. Founder decisions (consolidated)

| Id | Decision | Recommendation |
|---|---|---|
| D-1 | Approve the ranking logic of sections 2 to 7 (FR-01) | Approve the structure; values via D-2 |
| D-2 | Approve or change the dr-0.1 values (section 10) | Evaluate per section 11 first |
| D-3 | Use creator subjects only when public (`creator_subjects_public_only`) | Keep true until P16 and P17 visibility controls ship |
| D-4 | Generic explanations for high sensitivity matches | Keep true |
| D-5 | Behavioural personalisation default (P9) | Off (built) |
| D-6 | Discover settings in the deletion register | Not needed (choices, like M6's columns); revisit with privacy review |
| D-7 | Which switch governs For you after acceptance (`goal_discover` versus `discover_affinity`) | `goal_discover`, with today's Discover as fallback |
| D-8 | Problem labels as an optional route (direction section 2) | Not used yet; reconsider after HM-02 mappings and review of high sensitivity mappings |
| D-9 | Untagged posts with confident labels in exploration (DI-06) | After D03 passes |

## 13. Gaps and integration notes

* `app_features` names `goal_discover` (integration 2 adds it to the last
  definition, in 20270110000000); the client also reads `available` from
  `app_discover_for_you`.
* The P18 boundary calls A2's `signals.observed_summary_allowed(uuid)`
  (integration 2 removed the earlier stand-in name).
* Labels are read whatever content revision they describe; reclassification
  replaces them (`svc_classify_complete`). A content hash check can be added
  if the review finds stale labels matter.
* Not built here: dismissals (DI-03), creator recommendations by expertise
  (DI-02, CR-09 beyond the cold-start rule), founder demand and supply
  reads, a Discover screen using the new function, a staging rollback
  script for 20270111000000.
