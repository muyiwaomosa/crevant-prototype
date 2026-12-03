# SP-MVP-EXT-001: requirement by requirement technical assessment

**Status:** assessment only, prepared December 3, 2026 under the founder's
instruction to assess, plan and prepare. Nothing here is a founder approval,
a rule decision or an authorization to deploy. Point values, multipliers,
cooldowns and windows quoted below are illustrative options, never
recommendations to finalize. No code, migration, switch, database or policy
was changed to produce this document.

**Baseline inspected:** branch `origin/claude/sp-mvp-ext-001` (main `ba98b99`
plus the source document), migrations through `20261231920000` (61 files, the
set member Production has applied), `src/app`, `src/lib`,
`supabase/functions`, `supabase/tests`, and the programme documents on
`origin/claude/sp-ux-002-assessment` and `origin/claude/sp-ux-002-corrections`.
Source: [SP-MVP-EXT-001-source.md](SP-MVP-EXT-001-source.md).

**How to read the estimates.** Engineer days for one experienced engineer,
including tests, rollback script and review notes in this repository's usual
standard. S is 1 day or less, M is 1.5 to 3 days, L is more than 3 days. The
number is the estimate; the letter is a quick read. Founder content work
(writing the taxonomy, reviewing copy), counsel time and AI provider costs are
not included.

**Classifications.** Reuse (works as is), Extend (add to something that
exists), Refactor (change how something existing works), Build (new),
Retire (stop using; only ever proposed here), Verify (prove with tests or
review that an existing guarantee still holds). Combinations are written with
a plus sign.

**Decision references.** To avoid confusion between registers, this document
prefixes decision IDs: `EXT-D01` to `EXT-D08` (this source, section 11),
`TA-D1` to `TA-D7` (SP-TA-001), `UX1-D1` to `UX1-D11` (SP-UX-001),
`UX2-D10` to `UX2-D15` (SP-UX-002 section 6a), `FR-01` to `FR-08` and `DD-01`
to `DD-18` (SP-UX-002 delegated decision register).

**The covering brief's principles A to F.** The brief as relayed to this
assessment does not letter its principles, so they are lettered here for
traceability; the lead document may renumber them:

| Ref | Principle from the covering brief |
|---|---|
| A | Three complementary pillars: Grow, Connect, Earn, in one app |
| B | Intentional discovery across life dimensions, domains, problems, outcomes, interests and immediate priorities; multi-select; a priority never excludes other choices; sensitive questions skippable |
| C | Freedom of ordinary expression: problem and outcome tags optional; social and recreational content equally legitimate |
| D | AI classification asynchronous, against a controlled versioned taxonomy; low confidence stays unclassified or goes to review; never presented as proof of accuracy or expertise |
| E | Home stays relationship based and chronological; goals never suppress Home content |
| F | Loyalty: "Choose your Clique. Engage consistently. Earn points. Redeem rewards." One currency (Connection Points), consistency multipliers, cooldowns, anti farming, grace periods; never trapping members (remove, unfollow and block always allowed); future marketplace architecture but no real redemption and no monetary value promise |

Cross-cutting instructions from the brief (challenge complexity, cost,
privacy, manipulation and liability; do not rebuild; do not over-scope) are
applied throughout and summarized in section 4.

---

## 1. Traceability table

Columns: **Class** (classification), **Existing code** (exact files,
functions, tables, migrations), **Change** (what must change), **Days**
(engineer days), **Depends on**, **Before decision?** (can engineering start
before the named founder decision; "Yes" always means behind a switch that is
created off, on local stacks and staging only).

### 1.1 Member needs and onboarding (ON)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| ON-01 | Build | None for life dimensions or domains. Closest: `social.topics` (17 interest topics, `20261123000000_profile_details.sql` l.30 to 55), `social.member_topics` (max 5, `app_set_profile_details` l.166) | New private schema (proposed `needs`) with dimension and domain catalog tables and a member selection table, many per dimension; member functions only, no table grants (same pattern as `social.member_topics`) | M 3 | HM-01, HM-02 schema | Yes, with placeholder seed (EXT-D01 fixes content) |
| ON-02 | Build | None | Problem and outcome catalog per domain; member selections of any number; optional `priority` flag that never filters other selections | M 3 | ON-01, HM-02 | Yes (EXT-D02 confirms optional priorities) |
| ON-03 | Reuse + Extend | `social.topics`, `social.member_topics`, `public.app_topics`, `app_set_profile_details`; UI `TopicPicker` in `src/app/profileDetails.tsx` (l.72 to 120), step 3 "What are you into?" | Interests already work alone and are skippable. Add missing interests (for example "Personal stories"; sports, comedy, music, travel, tech already exist); decide whether the cap of 5 rises (one constant in `api.ts` `LIMITS` and one check in SQL) | S 1 | EXT-D01 for new topics | Yes |
| ON-04 | Extend | Setup flow `src/app/profileDetails.tsx` (steps 3 to 5 with `skip(...)` and Back), welcome once per account `social.member_milestones` (`20261231400000`), `app_mark_milestone` | Insert optional "areas of life" and "specific needs" steps after interests; save partial progress server side (extend `member_milestones` or the new needs schema with a `step` marker); allow finishing with no goals (already true for interests) | M 2 | ON-01, ON-02 | Yes |
| ON-05 | Build + Extend | Settings route `settings/discover` (`src/app/discoverSettings.tsx`, M6 controls `app_discover_settings`, `app_set_discover_personalised`, `app_reset_discover_learning`); profile interests editor in `profileDetails.tsx` | Add "My goals and interests" editor (edit, delete all, reset); existing members reach it from Settings and from a one-time Home card, without re-registration; Discover reads selections on every request (computed on read, so changes apply on the next load) | M 2.5 | ON-01, ON-02, DI-01 | Yes |
| ON-06 | Extend | `app_discover_feed` already returns a `reason` column and tier (`20261231400000` l.288; replaced in `20261231500000` and `20261231900000`); no dismissal exists anywhere (searched) | Private "Why am I seeing this?" text built from the matched goal, interest or exploration; "Not relevant" dismissal (backend in DI-03). Never show a member's selected challenges to anyone else | S 1 | DI-03 | Yes |

### 1.2 Human Needs Matrix (HM)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| HM-01 | Build | None. `social.topics` has 17 slugs; the starter catalog's topics (listening, budgeting, leadership, sleep habits and so on) are finer than any existing topic | Seed eight dimensions and the 14 starter domains, problems, outcomes and topic mappings as versioned data rows; add finer content topics as a second level under existing interests (keep the 17 slugs stable, because ads context targeting and Discover use them) | S 1.5 | EXT-D01 (content), HM-02 | Yes (seed marked draft) |
| HM-02 | Build | Patterns to copy: append-only versioned tables (`sim.point_rules`, `sim.connection_rules`, `sim.rule_version_events` in `20261231800000`), retire with `active = false` (`social.topics`) | Stable IDs, synonyms, `taxonomy_version`, many-to-many mapping table (topic to outcome, with a relevance note), "Other / not sure" rows, founder editor in Control Center (add, rename, retire, map; every change recorded with actor and reason). A new version is published by the founder, never automatically | L 5 | none | Yes |

### 1.3 Universal content intelligence (CI)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| CI-01 | Build + Extend | `social.posts.topic` (one optional author-chosen topic, `20261202000000` l.32, `app_set_post_topic`, `app_edit_post`); `social.posts.media_kind`; photo `description` (alt text, `20261127000000` l.99) | New `post_labels` table, separate from `posts.topic`: topics (many, or unknown), purpose (primary and optional secondary from six values), optional problem and outcome links, provenance (source, confidence, taxonomy and model version, post revision, review state). The author's own topic stays authoritative and untouched. **Recommend dropping "perspective" from the MVP** (section 2.1) | M 3 | HM-02 | Yes |
| CI-02 | Build (reuse pattern) | Durable queue pattern: `ops.media_deletions` with `svc_media_drain_claim` / `svc_media_drain_done`, backoff (`20261127000000` l.555 to 590) and the `post-media` Edge Function schedule; publishing is already synchronous and AI free (`app_create_post`) | A `classification_jobs` queue filled by a trigger after a post is created (never blocking `app_create_post`), claimed by a new Edge Function (or a new route) on a schedule | M 3 | CI-01 | Yes |
| CI-03 | Build | Inputs that exist: post body, photo `description`; video has no description, caption or transcript (only `duration_ms`, `codec`, poster) | Provider adapter that sends post text and photo description only; photo-only and video-only posts are marked unknown unless media analysis is approved (EXT-D03). No transcription in MVP | M 2 | EXT-D03 for the live provider; a fake provider for tests | Yes (fake provider) |
| CI-04 | Build | Nothing similar; moderation queue UI pattern in `src/app/moderation.tsx` | Validate output against allowed IDs; below threshold store as unclassified or send to a founder review list; author sees suggestions on their own post and can accept, change or remove them | M 3 | CI-01, CI-02 | Yes |
| CI-05 | Build (reuse) | `social.post_edits` (edit history), request id idempotency (`20261119000000_publishing_request_ids.sql`), media queue retries | Re-queue only when the text changes materially (simple rule: body changed by more than a set share, or topic changed); unique job per post revision; retries with backoff; monthly and daily spend caps stored as settings with an automatic stop; the adapter receives only post content, never goals, interests or messages (enforced by the function signature and a check) | M 2 | CI-02 | Yes |
| CI-06 | Verify + Build | Moderation is separate today (`20261124000000_moderation.sql`, `ops.content_reports`, `app_mod_hide`); Home reads no topic (`app_home_feed_page`, `20261231700000`) | A label never hides, boosts or labels a post as advice or expertise. Posts the classifier marks as possible medical, financial or relationship advice go to the founder review list, not to automatic action. Tests prove Home is unchanged when the classifier is down | S 1.5 | CI-04 | Yes |

### 1.4 Discovery and creator strategy (DI)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| DI-01 | Extend | `public.app_discover_feed(p_topic, p_limit)` with tiers, daily rotation, 2 per creator, exploration floor, 40% topic cap and affinity (`20261231900000`, switch `discover_affinity` off) | Add a "matches your goals" source: posts whose labels (author topic or accepted, confident AI topics) map to the member's selected outcomes. Deterministic placement inside tier 1 beside declared interests, with a share limit like affinity's one third. AI labels are inputs only | L 4 | ON-02, HM-02, CI-04, FR-01 | Partly: build behind a new switch; placement rule needs founder approval |
| DI-02 | Extend | `app_suggested_creators` (`20261211000000` l.110), `app_discover_people`, `social.creator_topics` (max 3 posting topics) | Separate creator recommendations scored on declared posting topics and the labels of their recent posts; no single niche lock (creator topics stay editable, cap reviewed) | M 2.5 | CI-04, HM-02 | Yes |
| DI-03 | Build + Reuse | Blocks, mutes, visibility and moderation are already applied before ranking (joins on `social.visible_members`, mutes excluded); M6 member controls (personalisation off, reset) | New private `discover_dismissals` (post or creator, with an expiry); "reset my Discover" also clears dismissals and goal matching history | M 2 | none | Yes |
| DI-04 | Verify | `app_home_feed_page` (`20261231700000`): chronological, one card per original post, own posts excluded, repost placement fixed (DD-13); unseen creators strip `app_unseen_creators` (`pages.tsx` l.446) | Regression tests proving no Home function reads goals, labels or loyalty tables (extend the existing static checks, for example 054 and 058) | S 1 | DI-01 | Yes |
| DI-05 | Reuse + Verify | Fair rotation `md5(author_id ‖ UTC day)`, 2 per creator, 30 day freshness, exploration at positions 7/14/21/28, 40% topic cap, sensitive topic allowlist `social.discover_inferable_topics()`; check 058 proves Discover never reads likes, views, opens, `sim.*` or follower counts | Keep all of it; extend check 058 so the new goal source cannot read loyalty, CP or Connection Score tables; goals are declared, so the inference allowlist still applies only to behaviour | S 1.5 | DI-01 | Yes |
| DI-06 | Reuse + Extend | Tier 2 exploration, `app_discover_empty_reason`, `app_search_posts`, creator search. Gap: posts with no topic are excluded from Discover entirely (`posts.topic` comment, `20261202000000` l.35) | Allow confidently AI-labelled posts into general interest exploration; still never invent relevance (no label, no Discover) | S 1 | CI-04 | Yes |
| Founder intelligence (section 07) | Extend + Build | Founder reads exist but several are not in the app: `app_founder_overview`, `app_founder_program` are wired; `app_founder_pilot_caps`, `app_founder_pilot_concentration`, `app_founder_cohort_trends`, `app_founder_engagement_vs_issuance`, `app_founder_connection_overview`, `app_founder_integrity_flags`, `app_founder_points_reconciliation` exist in SQL (M5 and `20261230000000`) with no frontend caller (searched `src/`) | Add demand by domain and topic, eligible supply, active relevant creators, recommendation to follow conversion and unmet demand, each suppressed below a cohort floor; wire the existing pilot reads into the founder Insights page at the same time | M 3 | HM-02, CI-04 | Yes |

### 1.5 Clique loyalty and rewards (LR)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| LR-01 | Reuse + Verify | One ledger `sim.points_ledger`; `sim.award` then `sim.award_core` (`20261231800000` l.170 to 330); one currency since `20261230000000` | No new currency. Verify copy everywhere says Connection Points | S 0.5 | none | Yes |
| LR-02 | Refactor + Build | `sim.point_rules` (versioned), award triggers on saves, comments, reposts, shares, likes, posts (`sim.capture` in `20261205000000` l.189 to 238; `sim.capture_connection` in `20261230000000` l.500 to 566) | New action (for example `clique_post_consumed`) awarded once per member and canonical post (source key `consume:<member>:<post>`), only for an eligible Clique creator's post. A new rule version where saves, comments, reposts and likes are 0. No change to existing ledger rows | M 3 | LR-03, EXT-D04, EXT-D06 | Yes for mechanics; values stay illustrative |
| LR-03 | Build (reuse video) | Text and photo: `social.post_views` (client 50% visible for 2 s, `views.ts` `VIEW_RULES`, `app_mark_viewed`), documented as "never used for Connection Points" (`20261121000000` l.54, l.143); `social.post_opens` "never a reward signal" (`20261210000000` l.40). Video: server-issued session `app_video_session_start` / `app_video_session_report` with merged intervals, 90% of duration, 10 s minimum, played time not above real time (`20261230000000` l.873 to 975, `src/app/videoCompletion.ts`) | Video: reuse sessions, with a separate loyalty threshold (90% is strict for loyalty; needs validation). Text and photo: a new server-issued reading session (start, visible-time heartbeats, server checks elapsed time), kept apart from `post_views` so the existing "never for points" commitment holds. Accessible path: opening the post page and staying for a minimum time counts, so screen reader users are not excluded | L 5 | EXT-D04 thresholds | Yes |
| LR-04 | Build | Nothing per creator and member except the Clique row's `added_at` (the 24 hour ×5 wait) | Loyalty tier per (member, creator) pair, computed weekly from qualified consumption in the ledger: count of weeks with at least one qualified consumption, relative to the creator's own publishing weeks (cadence), with grace weeks; versioned `loyalty_rules` (base, tier thresholds, multipliers, grace, decay). Illustrative values only | L 5 | LR-02, LR-03, EXT-D04 | Yes (rules table with placeholder version) |
| LR-05 | Reuse + Extend | Capacity 25 in `social.clique_members_guard` (`20261120000000`); a follow is required; removal always allowed; removal reasons `removed`, `unfollowed`, `replaced`, `blocked` (`20261206000000` l.75); 120 changes an hour rate limit; ×5 restarts on re-add because continuity is read from the open row's `added_at` | Replacement cooldown: after a removal or replacement, a new creator cannot fill that slot until the cooldown ends; removing is never blocked. Exceptions: `blocked`, creator suspended or deleted, moderation hide. Tier never transfers and restarts on re-add | M 2 | EXT-D04 cooldown length | Yes |
| LR-06 | Reuse + Extend | Source key uniqueness and advisory lock in `sim.award_core`; `app_latest_award`; UX-41 live feedback `src/app/pointsStore.ts`, `points.tsx`, `pointsCopy.ts`; ledger statuses `recognized` and `pending_review`; award holds (`sim.award_holds`) | Return the new award in the consumption call itself (as the video report already does) so the balance updates at once; label pending amounts; nothing is spendable (no spending exists) | S 1 | LR-02 | Yes |
| LR-07 | Build | `ops.connections` North Star counts any meaningful activity (`20261210000000`) | Award never depends on AI labels (a birthday post earns the same as a growth post). Private "growth insights" counts consumption of goal-matched posts, shown only to the member | S 1.5 | CI-04, LR-02 | Yes |
| LR-08 | Refactor + Verify | `repost` 5/25 and `external_share` 5/25 in gam2-v1 (`20261230000000` l.131 to 149); share verification `sim.share_verification`; referral review `app_founder_review_referral` | In the new version repost earns 0; verified share and referral move to a reviewed advocacy path (pending until the founder reviews). Member copy changes across points schedule, tour, My Split, Boost (`pointsLabels.ts`, `pointsCopy.ts`, `split.tsx`, `tour.tsx`) | M 2.5 | EXT-D04, EXT-D06 | Mechanics yes; copy waits for Rules text |
| Illustrative economic configuration | Build | Pilot shadow reads (`sim.pilot_shadow`, `sim.derived_award_points`, `app_founder_engagement_vs_issuance`) | An offline simulation (script plus a founder read) that replays the pilot's real consumption under candidate base values, tiers and caps; no values chosen | M 2 | LR-04 | Yes |

### 1.6 Reward integrity (RI)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| RI-01 | Reuse + Verify | Unique `source_key`, per-member advisory lock, append-only ledger with reversals as new rows (`sim.ledger_is_append_only`), `sim.merge_intervals` (non-overlapping playback), own content never earns | Apply the same to the new action; tests for duplicate, retried and replayed consumption | S 1 | LR-02 | Yes |
| RI-02 | Reuse + Extend | `sim.integrity_flags` kinds `reciprocal_engagement`, `pair_concentration`, `referral_lockstep`, `repetitive_content`, `artificial_playback`; `sim.integrity_scan`; observation only (UX2-D13) | Add `slot_cycling` and `consumption_velocity` (many qualified reads in a short time) and low-effort repeated posting by a Clique creator | M 2 | LR-05 | Yes |
| RI-03 | Reuse + Extend | Hourly rate limits (`social.rate_check`, video 120 sessions an hour), per-action daily counts, 200 CP a day, 100 CP per creator a day, cap modes `aggregate_caps_enforced` and `creator_cap_enforced` changed only by `ops.set_economy_setting` | Give the new action its own daily count and keep the per-creator cap enforced; caps stay configurable | S 1 | LR-02 | Yes |
| RI-04 | Reuse + Verify | `sim.reverse`, `app_founder_hold_award`, `app_founder_release_award`, qualification decisions; `videoCompletion.ts` already says playback is not proof of attention | Reuse; add member facing appeal route for a held or reversed loyalty award (today appeals exist for moderation only, `app_appeal`) | S 1 | none | Yes |

### 1.7 Privacy and safety (PS)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| PS-01 | Build + Verify | Sensitive topic handling: `ads.topic_is_sensitive`, `social.discover_inferable_topics()` | Needs are declared only, never inferred; no free text fields for challenges in MVP (choices only), so nothing sensitive is typed; tests | S 1 | ON-01 | Yes |
| PS-02 | Build | Private tables reached only through functions (pattern of `social.member_topics`, `social.profile_details`); ads use only `ads.preferences` and post context, never interests (`ads.preferences` comment, `20261208000000` l.170) | Goals schema with no table grants; deleted on account deletion (cascade) and on member request; static checks that `ads.*`, creator Insights, Post Insights and founder per-member views never read it | M 2 | ON-01 | Yes |
| PS-03 | Build + Extend | Privacy requests `ops.member_requests` (access, correction, deletion), founder deletion `app_founder_delete_member`, deletion register (`20261216000000`, kinds account, post, comment), retention purges (`ops.purge_feedback`, `ops.purge_expired_report_data`) | Include goals and labels in the access copy; retention rule for classification inputs and outputs; processor log (which post went to which provider, when); deletion of a post deletes its labels and jobs; documents for counsel | M 2.5 | EXT-D03, EXT-D07 | Yes (engineering), text needs counsel |
| PS-04 | Reuse + Verify | Threshold 5 in `social.audience_figures`, `app_post_insights_detail`, `app_post_viewer_counts` (`20261231400000` l.484, `20261231500000` l.853); 10 for advertisers (`ads.private_count`); `n >= 5` in `app_founder_cohort_trends`; adult attestation `ops.age_attestations`; block, report, moderation | Apply the floor of 5 to every new founder aggregate (domain demand, goal matched consumption) and widen to complementary suppression where two numbers could be subtracted | S 1 | Founder intelligence | Yes |

### 1.8 Economics and marketplace (EC)

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| EC-01 | Reuse | `redeemable = false` and `economy = false` for every award while `unified_economy` is off (`sim.award_core`); "simulated" wording across My Split | Keep loyalty CP as non-redeemable recognition. **Recommend no mock offers in MVP** (they invite the very expectation EC-02 forbids); if the founder wants them, label each "example, not available" | S 1 | EXT-D06 | Yes |
| EC-02 | Verify | Rules 1.1 "no monetary value" disclosures | Copy review of every new surface | S 0.5 | none | Yes |
| EC-03 | Reuse + Verify | Append-only ledger; every row names its `rule_version`; no conversion ever written; `sim.split` 40/20/40 (`20261205000000` l.260) | Prove with a test that the new version writes new rows only and never touches gam2-v1 rows. Funding a future marketplace from the 20% fan pool and also settling the pool to members would double fund it: decision EXT-D06 | S 0.5 | EXT-D06 | Yes |

### 1.9 Operations, pilot measures and release acceptance

| ID | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| OPS-1 Reuse stack, ledger, switches, Control Center | Reuse | `ops.feature_switches` with `app_founder_set_switch` and reasons (`SwitchesPanel`, `control.tsx` l.229) | New switches created off: `needs_onboarding`, `content_classification`, `goal_discover`, `clique_loyalty` | S 0.5 | none | Yes |
| OPS-2 Versioned rules | Reuse + Extend | `sim.rule_version_events`, `ops.set_rule_version` (owner only, reason recorded) | New loyalty version rows; taxonomy versions (HM-02) | S 0.5 | LR-04 | Yes |
| OPS-3 Classification queue monitoring, cost budgets | Build | Media drain monitoring `ops.media_drain_runs` | Queue depth, failure rate, spend today and this month, automatic stop at the cap; Control Center panel | M 1.5 | CI-02 | Yes |
| OPS-4 Audit records, emergency pause | Reuse + Build | `sim.reward_settings.paused` (no ops function and no Control Center control: UX-48 plan section 4 found it is changed by a direct SQL update); `emergency-close.sql` | Add `ops.set_rewards_paused(actor, reason)` with an event table, and a classification pause switch | S 0.5 | none | Yes |
| OPS-5 Keep Production rewards paused, unified economy off | Verify | Production state: `paused = true`, `unified_economy = false` (UX2-D15) | Nothing to build; activation stays a founder action | 0 | none | n/a |
| Pilot measures | Reuse + Build | WACCC `ops.connections` (follow based); D7 to D30 retention in `app_founder_cohort_trends` (weekly active weeks 1 to 8); CP concentration `sim.concentration`, `app_founder_pilot_concentration`; unrewarded engagement `sim.unrewarded` and `analytics.events`; invalid award rate from reversals and holds | Add Clique based connection variant, repeat Clique connection rate, onboarding completion and abandonment (from setup steps), recommendation usefulness (dismissals against follows and saves), classification accuracy by content type (needs a labelled sample the founder reviews), AI cost per post (from job records). Label simulated economics apart from behaviour | L 5 | CI-02, LR-02, ON-04 | Yes |
| Release acceptance | Verify + Build | Harnesses: `e2e/` journeys, `scripts/db/rollback-test.sh`, `members-workflow-test.sh`, signature harness (108 scenarios), `check-approved-migrations.sh` | New journeys for each listed scenario (multi goal and interest only registration, ordinary post, AI failure fallback, goal aligned Discover, unchanged Home, quiet fan earning, duplicate rejection, tier advancement, low frequency creator fairness, cooldown, immediate balance), staging screenshots, rollback chain | L 4 | all | Partly |

### 1.10 Covering brief principles

| Ref | Class | Existing code | Change | Days | Depends on | Before decision? |
|---|---|---|---|---|---|---|
| A Grow, Connect, Earn in one app | Reuse + Verify | Five navigation destinations; Discover (Grow), Home and Clique (Connect), My Split (Earn) | No new destination: goals live in setup and Settings, insights in My Split | S 0.25 | none | Yes |
| B Intentional multi-select discovery | Build | See ON-01, ON-02, DI-01 | Covered there | (in ON, DI) | EXT-D01, EXT-D02 | Yes |
| C Ordinary expression | Verify | Publishing needs no topic today (`app_create_post`) | Tests that a post with no tags publishes, reaches followers and earns loyalty CP like any other | S 0.25 | LR-07 | Yes |
| D Asynchronous, controlled AI | Build | See CI | Covered there | (in CI) | EXT-D03 | Yes |
| E Home relationship based | Verify | See DI-04 | Covered there | (in DI-04) | none | Yes |
| F Loyalty, never trap | Build + Reuse | See LR-05: removal, unfollow, block already always allowed and never rate limited past the 120 an hour change limit | Covered there; tests that cooldown never blocks removal | S 0.5 | LR-05 | Yes |

### 1.11 Effort total

| Area | Engineer days |
|---|---|
| Onboarding ON-01 to ON-06 | 12.5 |
| Human Needs Matrix HM-01, HM-02 | 6.5 |
| Content intelligence CI-01 to CI-06 | 14.5 |
| Discover DI-01 to DI-06 and founder demand intelligence | 15 |
| Loyalty LR-01 to LR-08 and economic simulation | 22.5 |
| Reward integrity RI-01 to RI-04 | 5 |
| Privacy PS-01 to PS-04 | 6.5 |
| Economics EC-01 to EC-03 | 2 |
| Operations OPS-1 to OPS-5 | 3 |
| Pilot measures | 5 |
| Release acceptance | 4 |
| Principles A to F (residual verification) | 1 |
| **Total, base** | **97.5** |
| Integration, review rounds and contingency (20%) | 19.5 |
| **Total with contingency** | **about 117 engineer days** |

A leaner MVP (section 4.3) brings the base to about 70 days.

---

## 2. Area by area: what exists, then the gap

### 2.1 Interest and topic categorization

**What exists.**
* `social.topics`: 17 fixed interest topics (food, money, tech, learning,
  music, film, comedy, gaming, art, style, books, fitness, sports, wellness,
  faith, travel, family), slug keys, retired with `active = false`
  (`20261123000000_profile_details.sql` l.30 to 55). No other migration adds
  a topic.
* Member interests `social.member_topics`, at most 5, private, written only
  by `app_set_profile_details`.
* Creator posting topics `social.creator_topics`, at most 3
  (`20261211000000_unified_onboarding.sql`).
* Post topic `social.posts.topic`: one optional topic chosen by the author
  after publishing (`app_set_post_topic`) or by editing (`app_edit_post`,
  history in `social.post_edits`). A post with no topic reaches followers but
  is left out of Discover (`20261202000000` l.35).
* Sensitive handling in two places: ads never use faith or health
  (`ads.topic_is_sensitive`); M6 Discover never infers wellness, faith or
  family from behaviour (`social.discover_inferable_topics()`).
* Ads contextual targeting compares a campaign's `context_topics` with the
  post's `topic` (`ads.choose`, `20261208000000` l.302).

**Gap.** No life dimensions, domains, problems, outcomes, synonyms, mapping
table, taxonomy versions or founder editor. No AI or system label on a post;
a post has at most one topic. The 17 topics are coarse: "Money & business"
cannot distinguish debt repayment from investing literacy.

**Recommendation.** Keep the 17 slugs as the stable top level (Discover, ads
and Insights depend on them) and add finer topics beneath them in the new
taxonomy. Keep AI labels in their own table and **never write them into
`posts.topic`**: otherwise a classifier would silently change ad context
targeting and override the author's own choice. Name the new concept "needs"
or "aspirations" in code and something like "What you're working on" in the
app: the word "goals" already means the SP-PRG-001 progression goals
(`sim.goal_versions`, `progression.tsx`, `journey.tsx`), and reusing it would
confuse members and code.

**Challenge.** The "perspective" field (CI-01) asks the classifier to
recognise an "explicitly evidenced viewpoint". In practice that means faith,
political or moral viewpoints, which are sensitive under Canadian privacy law
and invite the accusation of profiling. Its discovery value in an MVP is
small. Recommendation: drop it from the MVP.

### 2.2 Registration and onboarding

**What exists.** Registration is closed on Production
(`ops.registration_settings.paused`). Sign-up only through an invitation or a
member's personal link (`ops.registration_links`, `hook_before_user_created`,
`20261130000000_foundation_v2.sql`), adults only (`ops.age_attestations`),
required policy acceptance (`ops.policy_acceptances`,
`ops.policies_outstanding`). Setup (`src/app/profileDetails.tsx`): interests
(step 3, skippable), about you (step 4, with Back), people you might like
(step 5); inviter card; My Split explanation; welcome cards once per account
(`social.member_milestones`, `src/app/welcome.tsx`); six-stop tour
(`tour.tsx`).

**Gap.** No life areas, needs or priorities; partial progress is held in the
page only (leaving mid-setup loses unsaved choices); no existing-member path
to new questions.

**Recommendation.** Two optional screens after interests ("Areas of life",
then "What would help right now" per chosen domain), each with Skip, Back and
"Not sure". Save each screen when it is left. Existing members get one
dismissible Home card and a Settings entry. This adds no navigation
destination and no mandatory question (ON-04).

### 2.3 Creator profiles

**What exists.** `public.profiles`, `social.profile_details` (identity, bio,
follow reason), posting topics (max 3), avatar, cover (`social.profile_covers`),
website link (`20261221000000`), Followers and Following counts, creator
setup progress (`app_my_creator_setup`), creator Insights
(`app_creator_insights`, `app_post_insights_detail`).

**Gap.** "Declared expertise" (DI-02) does not exist beyond posting topics
and a free text bio. No creator facing view of what needs their audience has
(and there should not be one at individual level, PS-02).

**Recommendation.** Treat posting topics, extended to the finer taxonomy, as
the declared expertise. Do not add credentials or "expert" badges: CI-06 says
classification is not expertise verification, and a badge would create
reliance liability for medical, financial and relationship advice.

### 2.4 Publishing and media processing

**What exists.** `app_create_post` (text, or one photo, or one video),
request ids so a retry never double posts
(`20261119000000_publishing_request_ids.sql`). Photos: client prepared JPEG,
600 KB, two server copies, optional alt description up to 250 characters
(`20261127000000`). Video: H.264 MP4 up to five minutes and 720p, 110 MB,
client prepared (`videoPrep.ts`), poster, no server transcoding
(`20261213000000`). All files go through the `post-media` Edge Function with
a durable deletion queue. Editing keeps history. Nothing calls an AI service
anywhere in the repository (searched `src`, `supabase/functions`,
`package.json`).

**Gap.** No post-publication job queue for content analysis; no video
description, caption or transcript field.

**Recommendation.** Publishing stays exactly as it is (CI-02 asks for no
latency). Classification runs from a queue after the post exists, using the
same claim, done and backoff pattern as the media deletion drain. For video,
add an optional author written description field rather than transcription
(cheaper, no audio processing, no new processor terms).

### 2.5 Discover affinity and recommendation logic

**What exists today (switch `discover_affinity` off, so Production runs the
20261231500000 rules).**
* Eligibility: live posts with a topic, under 30 days old, not the member's
  own, creator not followed and not muted, creator visible (no block either
  way, not suspended).
* Tier 1: the member's interests. Tier 2: other topics, labelled, only while
  tier 1 has fewer than 6 posts.
* Fair rotation: `md5(author_id ‖ UTC day)` inside each band, then recency;
  at most 2 posts per creator; every creator's first post before anyone's
  second.
* Repost lift: a post under 7 days old moves up at most 2 places from distinct
  legitimate reposters (`social.discover_repost_lift`).
* A `reason` column per item and `app_discover_empty_reason` for empty states.

**M6 rules, built behind the switch (FR-01 pending).** Declared interests
first; learned affinity from saves, meaningful comments and reposts in the
last 30 days, at most 3 topics, each from 2 or more posts, never wellness,
faith or family, at most a third of tier 1; exploration at positions 7, 14,
21 and 28; no topic over 40% of a page; posts the member already engaged with
left out; member controls to turn learning off and reset it. Check 058 proves
the function never reads likes, views, opens, shares, `sim.*` or follower
counts.

**Gap against DI-01 to DI-06.** No goal or outcome source; no dismissal; no
separate creator recommendation by expertise; untagged posts never reach
Discover; explanations are generic ("In your interests").

**Recommendation.** Build goal matching as one more deterministic source
inside the M6 structure rather than a new ranker. Placement option for the
founder (illustrative): goal-matched posts may fill up to a third of tier 1,
interest posts keep at least a third, exploration keeps its floor. Approve
FR-01 and the goal source together, so the Discover rules change once.

### 2.6 Home distribution and repost logic

**What exists.** `app_home_feed_page` (`20261231700000`): people the member
follows, newest first, one card per original post, the member's own posts
never shown; a followed creator's post stays at its own time even when
reposted (DD-13); a non-followed creator's post is introduced by reposts of
people the member follows, placed at the earliest first repost time
(`social.repost_firsts`) and never moved by later reposts, undo or redo;
attribution of up to two reposters; muted and blocked creators left out. The
unseen Clique creators strip is `app_unseen_creators` (`pages.tsx` l.446).
Correction release PR #196 removes the Home filter strip, not the Clique
strip.

**Gap.** None for this scope. DI-04 is a guarantee to keep, not a build.

**Recommendation.** Add a static check that Home functions never read the
needs schema, post labels or loyalty tables, and a journey proving a goal
change leaves Home identical. Reposting keeps its distribution role even if
it stops earning CP (LR-08): distribution rights are unaffected.

### 2.7 Clique membership and replacement controls

**What exists.**
* `social.clique_members`: one row per membership, closed and never deleted;
  capacity **25** enforced by the guard trigger `social.clique_members_guard`
  under a per-member lock; a follow is required (`20261120000000`).
* Removal reasons: `removed`, `unfollowed`, `replaced`, `blocked`
  (`20261206000000` l.75; a block closes the membership, l.356).
* `app_clique_add`, `app_clique_remove`, `app_clique_replace` (a swap in one
  transaction).
* **Cooldown today: none.** The only limit is a rate limit of 120 Clique
  changes an hour per member (a replacement counts as 2). A member can remove
  and replace creators freely.
* **×5 multiplier logic:** at award time, `sim.award_core` checks that the
  creator has been in the member's Clique continuously for at least
  `clique_min_age` (24 hours, `sim.connection_rules` gam2-v1). Removing and
  re-adding opens a new row, so the 24 hours restart. It is decided at the
  moment of the contribution, never retroactively. Base points are awarded
  immediately during the first 24 hours; only the multiplier waits.

**Gap.** No replacement cooldown, no per pair consistency, no safety
exceptions (none needed yet because nothing is restricted).

**Recommendation.** A cooldown on filling a freed slot, never on removing.
Exempt `blocked`, and a creator who is suspended, deleted or hidden by
moderation. Because tiers are earned per pair and restart on re-add (LR-05),
cycling already gains nothing once tiers exist; a cooldown is a second line
of defence, not the main one. Simpler alternative worth considering: no
cooldown in the first pilot weeks, with `slot_cycling` observed by an
integrity flag, and a cooldown switched on only if cycling appears. That
avoids a "trapped" feeling for new members still finding their creators.

### 2.8 Connection Points issuance (gam2-v1 rule table)

**What earns today** (`20261230000000` l.131 to 149; general, Clique ×5,
rewarded a day). Production is paused, so today nothing is issued at all.

| Action | General | Clique | A day |
|---|---|---|---|
| Like | 0 | none | 10 |
| Save | 2 | 10 | 5 |
| Meaningful comment (20 or more visible characters, not a repeat within 7 days) | 3 | 15 | 5 |
| Qualified video completion (90% coverage, 10 s minimum, server session) | 3 | 15 | 5 |
| Repost | 5 | 25 | 3 |
| Verified external share (a different member opens the link and then engages) | 5 | 25 | 3 |
| Original post | 0 | none | 2 |
| Qualified referral (recognition) | 20 | none | 2 |
| Follow, Clique join, post open, ad view | 0 | none | none |

Plus: at most 200 CP a day for post contributions and at most 100 CP a day
from one creator (both enforced; M5 can switch them to observation with a
recorded reason); once per member, post and action, so undo and redo never
earn again; never your own content.

**Gap against LR-02.** Today's model pays for *actions* (save, comment,
repost, share); LR-02 pays for *qualified consumption* of a Clique creator's
new post. There is no consumption action in the table.

### 2.9 Reward rules and multipliers

**What exists.** A single multiplier (×5) with one condition (24 hours of
continuous Clique membership). Rule versions are rows (`sim.point_rules`,
`sim.connection_rules`, append-only), selected by
`sim.reward_settings.rule_version` and changed by `ops.set_rule_version` with
a recorded reason (`sim.rule_version_events`). `repost_undo_reverses` exists
as an inert flag.

**Gap.** No tiers, no consistency measure, no cadence adjustment, no grace,
no decay. The illustrative ×1, ×1.5, ×2 and ×3 ladder over 0, 2, 4 and 8
weeks needs a weekly computation per member and creator pair.

**Recommendation.** Keep the rule version mechanism; add a `loyalty_rules`
row per version (base, thresholds, multipliers, grace weeks, decay). Compute
tiers on read from the ledger at first (no state table), which is simpler to
audit and reverse; add a cached table only if performance needs it. Fewer
tiers are simpler for members to understand: three tiers carry the idea as
well as four.

### 2.10 Member progression and qualification

**What exists.** SP-PRG-001 goals engine (`20261217000000`,
`20261218000000`): creator CQ-01 to CQ-06, consumer FQ-01 to FQ-06, target
values in `sim.goal_versions` (founder set), switch `progression` **off**.
Under the unified economy (off), consumer qualification is a qualifying score
of 2,500 CP plus founder approval (`sim.check_connection_qualification`,
basis `connection_score`). Connection levels Member 0, Connector 100,
Contributor 500, Influencer 2,500, Ambassador 10,000, Champion 25,000, display
only. Locked, eligible and settled simulated earnings states.

**Gap and conflict.** Consumer qualification counts actions the new model
stops rewarding (FQ-02 meaningful engagements, FQ-04 external shares). The
2,500 target and the level thresholds were calibrated to gam2-v1 earn rates;
at an illustrative 4 to 12 CP per qualified post, reaching 2,500 takes
roughly 200 to 600 qualified Clique posts. Recalibration is a founder
decision (EXT-D06), not an engineering one. Creator qualification (CQ-01 to
CQ-06) is unaffected.

### 2.11 My Split

**What exists.** `src/app/split.tsx` (973 lines): Boost summary, eligibility,
next steps, achievements, how My Split works (`MySplitIntro`), Connection
Points history, referrals waiting for review, invitation link. Live award
feedback (UX-41) through `pointsStore.ts` and `app_latest_award`. Paused
wording (DD-06, DD-11).

**Gap.** Nothing about per creator loyalty tiers, cooldown state or private
growth insights.

**Recommendation.** Add one "Your Clique" section (tier per creator, next
tier, grace weeks left) and one private "Growth" line (how much of what you
read matched what you are working on), inside My Split. No new destination.

### 2.12 Founder Control Center

**What exists.** `src/app/control.tsx`: registration and limits, invitation
links, feature switches with reasons, privacy requests, waitlist, official
account. Founder Insights (`insights.tsx`) reads `app_founder_overview` and
`app_founder_program`.

**Gaps.** The rewards pause has no Control Center control and no audit table
(the UX-48 plan, section 4, had to use a direct SQL update). Seven founder
read functions built for the pilot (M5 and `20261230000000`) have no screen.
No taxonomy editor, classification queue or AI spend view.

**Recommendation.** Add the taxonomy editor, classification queue and spend,
loyalty rule versions (read only; changes stay in the SQL Editor with a
reason, as for every economic setting), and wire the existing pilot reads.
Keep economic switches out of one-click UI.

### 2.13 Advertising and the 40:20:40 revenue allocation

**What exists.** Advertising is off on Production; founder-managed campaigns
(`20261208000000`, lifecycle `20261231920000`); context targeting by post
topic, member chosen ad categories (`ads.preferences`, never derived from
interests); the simulated split `sim.split`: content-associated ad revenue
40% creator, 20% fan pool, 40% Splitpost; general feed ads 100% Splitpost
(`20261205000000` l.260).

**Does the loyalty change touch revenue share?** Not the percentages. It
changes who holds the points that the 20% pool is divided by, but only if
the unified economy is on: today every CP is recognition (`redeemable =
false`, `economy = false`) and the pool is shared among redeemable points
only. If loyalty CP joined the pool, high volume readers of many Clique
creators would take most of it, and a future marketplace funded from the
same 20% would double fund it (EC-03). Recommendation: keep the unified
economy off for loyalty CP during the MVP and decide the pool's future
(settle to members, or fund the marketplace, not both) under EXT-D06.

**Guard to add.** AI labels must never feed ad context or targeting (PS-02).
A static check over the ads functions makes that provable.

### 2.14 Event tracking and analytics: are today's signals good enough for LR-03?

| Signal | Where | What it records | Grade |
|---|---|---|---|
| Post view | `social.post_views`, `app_mark_viewed`, `ViewTracker.tsx`, `views.ts` | First view only per member and post; `visible` (50% on screen for 2 seconds, client timer) or `played` (3 seconds of video); 3,000 new views an hour cap; no duration stored | UX signal; documented as "never used for Connection Points" |
| Post open | `social.post_opens`, `app_note_open` | First time a member opened the post page | Intelligence only; "never a reward signal" |
| Dwell time | none | The intelligence migration says the 8 second in-feed dwell "is not measured yet" (`20261210000000` l.10) | Missing |
| Video watch completion | `sim.video_sessions`, `app_video_session_start` and `app_video_session_report`, `videoCompletion.ts` | Server issued session; merged visible playback intervals; refuses more playback than real time; awards at 90% of a video of 10 s or more; no new session once rewarded | Reward grade, but strict (90%) and only for other members' videos |
| Viewer counts | `social.post_viewer_counts`, `app_post_viewer_counts` (switch `post_viewer_counts` off), author Insights | Unique viewers from views, opens, comments, saves, reposts, shares and qualified video; shown only at 5 or more | Aggregate display, not per member proof |
| Action events | `analytics.events` (server triggers) | Post created, edited, deleted, liked, unliked, saved, unsaved, reposted, unreposted, shared; comment added and deleted; Clique joined and left; registered; support intent | No view or open events |

**Verdict.** Not good enough for LR-03 as they stand. Text and photo views
are client timers with no server session, recorded once, with no duration,
and the repository has made a documented design commitment that they are
never used for points. Reusing them for CP would break that commitment and
reward fast scrolling. Video is close: reuse the session design with a
loyalty threshold to validate. Build a separate server-issued reading session
for text and photo posts. A known gap to fix alongside: while rewards are
paused, video sessions that reach 90% end as `not_qualified`, so viewer
counts miss them (HANDOVER section 5).

### 2.15 Privacy and governance controls

**What exists.**
* Deletion: `app_founder_delete_member` (only through an open deletion
  request, username typed); account and content removed, files queued,
  unsettled simulated points forfeited as recorded reversals, ledger kept
  without the member; `ops.deletion_register` (account, post, comment) with
  off-database logging so a restore can re-apply deletions (`20261216000000`).
* Privacy requests: `ops.member_requests` (access, correction, deletion),
  one open per kind, withdrawable, resolved by the founder (`20261212000000`).
* Cohort threshold of five: author Insights and viewer counts suppressed
  below 5 unique viewers; advertiser reports below 10; founder cohort trends
  require 5 on each side.
* Moderation, block and report, appeals; adult-only attestation; policy
  acceptance gate.

**Gaps for this scope.** Needs data, labels and classification jobs are not
in the access copy or the retention rules; no processor record for AI calls;
the privacy notice says nothing about declared needs or AI classification
(the notice v1.1 draft does not cover them); deletion of labels must follow
post deletion (cascade) and deletion of needs must follow account deletion
(cascade) and a member's own "delete my answers".

**Challenge.** Declared needs such as marriage difficulty, debt, sleep,
stress or faith are sensitive personal information. Collecting them raises
consent, safeguarding and breach exposure. Ways to keep the risk low: choices
only (no free text), private by default and forever, never sent to the
classifier or to advertisers, deletable in one tap, and no per member founder
view (aggregates only, suppressed below 5). Counsel review of the notice is a
gate before any external member sees these questions.
