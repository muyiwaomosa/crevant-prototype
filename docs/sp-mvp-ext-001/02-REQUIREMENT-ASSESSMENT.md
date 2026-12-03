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
| Founder intelligence (section 07) | Extend + Build | Founder reads exist but several are not in the app: `app_founder_overview`, `app_founder_program` are wired; `app_founder_pilot_caps`, `app_founder_pilot_concentration`, `app_founder_cohort_trends`, `app_founder_engagement_vs_issuance`, `app_founder_connection_overview`, `app_founder_integrity_flags`, `app_founder_points_reconciliation`, `app_founder_time_to_qualify`, `app_founder_pilot_patterns`, `app_founder_pilot_operations`, `app_founder_creator_cap` exist in SQL (M5 and `20261230000000`) with no frontend caller (searched `src/`) | Add demand by domain and topic, eligible supply, active relevant creators, recommendation to follow conversion and unmet demand, each suppressed below a cohort floor; wire the existing pilot reads into the founder Insights page at the same time | M 3 | HM-02, CI-04 | Yes |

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

A leaner MVP (section 4.3) brings the base to about 81 days (about 97 with
contingency). These figures are for the original source scope only; the
creator intelligence addition (1.12) and the combined totals (1.13) follow.

### 1.12 Creator intelligence and supply profiling (CR, founder scope addition)

Added Dec 3 by founder instruction, folded into EXT-WP1 to WP6 of
[07-MVP-IMPLEMENTATION-PLAN.md](07-MVP-IMPLEMENTATION-PLAN.md). Cited as CR-01
to CR-12 so they do not clash with content intelligence CI-01 to CI-06. The
area findings are in section 2.16.

| ID | Class | Existing code | Change | Days | WP | Depends on | Before decision? |
|---|---|---|---|---|---|---|---|
| CR-01 Unified identity | Verify | No account types. `social.profile_details.identity` (`creator`, `fan`, `both`) is "descriptive only, grants nothing" (`20261123000000` l.60 to 77) and has not been asked since BL-005. `ops.member_access.cohort` and `ops.registration_links.cohort` (`creator`, `fan`, `tester`, `founder`) are acquisition and reporting labels (feedback filter, `analytics.class_for`), not capability gates (searched every read) | Static check that no member function gates a capability on `identity`, `cohort` or the new intent answer; journey: an "interests only" member can publish, see Insights and both journeys | S 0.5 | WP1 | none | Yes |
| CR-02 Intent question "What brings you to Splitpost?" | Build | The same question existed and was retired by BL-005 (2.16). Its column `identity` remains, frozen | New multi-select answer (Learn and grow, Connect and explore, Create and share) in the private member preference store, **not** the old `identity` column. It only chooses which optional questions come next; skippable, changeable in Settings, never read by ranking, eligibility or first steps | M 1.5 | WP2 | Founder confirms the partial reversal of BL-005 (wording and multi-select) | Store yes; screen after decision |
| CR-03 Creator sharing purposes | Build | None. The purpose list exists only as a proposal for post labels (CI-01) | Optional multi-select of the same six purposes (educate, equip, inspire, express, connect, entertain), in the creator profile store | S 1 | WP1 store, WP2 screen | HM-02 purpose list | Yes |
| CR-04 Creator subjects and specific topics | Extend | `social.creator_topics` (max 3 of the 17 slugs, `app_set_creator_topics`, `app_member_creator_topics`, `app_my_creator_setup`; `20261211000000`). The picker screen was removed by BL-005; the API `setCreatorTopics` still exists in `api.ts` with no screen calling it, and the server still uses stored rows for suggestions | Allow taxonomy topic IDs (subject level and specific topic) beside the 17 slugs, keep the slug rows for compatibility; reinstate an optional picker inside Profile editing; publishing never checks it | M 2 | WP1 store, WP2 screen | HM-02 | Yes |
| CR-05 "How your content helps people" outcomes | Build | None | Optional outcome IDs from the Human Needs Matrix, offered only when the creator chose educate, equip or inspire | S 1 | WP2 | CR-03, HM-01 | Yes |
| CR-06 Optional background, self-declared vs verified | Build | Free text `bio` (160 characters) and `follow_reason` (140) only | Optional short background with a `verification_state` that can only be `self_declared` in the MVP (CR-12); shown publicly only with the words "Self-described"; reportable like a bio | S 1.5 | WP1 store, WP2 screen | CR-12, EXT-D07 notice line | Yes |
| CR-07 Declared, observed and impact kept distinct | Build | Declared: posting topics (CR-04). Observed: none until post labels exist (CI-01). Impact: author-only Insights `app_creator_insights`, `app_my_audience_summary`, `app_my_top_posts`, `app_post_insights_detail` (threshold 5), Post Connection Score (M6b, off) | Three sources with their own tables and provenance: declared rows written only by the creator; observed creator topics derived on read from accepted, confident post labels; impact from existing aggregates. No source overwrites another; follower counts and engagement never feed "expertise"; observed topics use the sensitive allowlist | M 2 | WP3 | CI-01, CI-04 | Yes |
| CR-08 Editable preferences without restricting use | Extend | Profile editing (`profileDetails.tsx`), Settings (`settings/discover`) | One "How I use Splitpost" settings block for intent, purposes, subjects, outcomes and background; every field clearable; none required for any action | S 1 | WP2 | CR-02 to CR-06 | Yes |
| CR-09 Creator discovery matched to focus areas, fair exposure | Extend | `app_suggested_creators` (`20261211000000` l.110 to 158): posting topics or interests overlapping the caller's interests, ordered by shared count, then declared posting topics, then follow reason, then last post time; a member with no posting topics and no posts is never suggested; returns follower counts. `app_discover_people` (search) | Match the member's focus areas and interests to declared and observed creator topics (deterministic); daily rotation within score bands as Discover does; a reserved share for creators with few followers or recent first posts; follower count never used in ordering; Home untouched. Builds on DI-02 (2.5 days already counted) | M 2 | WP4 | CR-04, CR-07, DI-02 | Yes, behind `goal_discover` |
| CR-10 Founder supply and demand intelligence | Extend | North Star `ops.connections` and `app_founder_overview` (`20261210000000`), `app_founder_program`, pilot reads (M5); acquisition: `ops.pilot_creators.categories` (max 3, waitlist creators), creator links, `waitlist_api.admin_acquisition_summary` | Demand (members per focus area), intended supply (declared creator topics), actual supply (observed topics of recent posts), gaps, acquisition opportunities (gap areas against waitlist creator categories), declared against observed agreement; aggregates only, suppressed below 5. Builds on the founder intelligence row (3 days already counted) | M 2.5 | WP6 | CR-04, CR-07, ON-02 | Yes |
| CR-11 Advisory creator content opportunities (should-have) | Build | None | Creator-facing aggregate hints ("members interested in budgeting are looking for more posts"), dimension or topic level only, at or above the threshold, wording never promises reach or earnings | M 2 | WP6 | CR-10 | Yes; deferred in the lean plan |
| CR-12 No credential verification; safeguards | Verify + Build | Moderation, reports and hides; no badges exist | No "verified" or "expert" state in the MVP; AI labels never set qualifications; posts flagged as possible medical, financial or relationship advice go to review (CI-06) | S 0.5 | WP3 | CI-06 | Yes |

### 1.13 Combined effort by work package (EXT plus CR)

| Work package | Plan (07), full / lean | CR addition, full / lean | New full | New lean |
|---|---|---|---|---|
| EXT-WP1 Taxonomy and privacy foundation | 13 / 10 | 2.5 / 2.5 (CR-01, creator profile store) | 15.5 | 12.5 |
| EXT-WP2 Onboarding and preferences | 12.5 / 12.5 | 7 / 5 (CR-02 to CR-06, CR-08; lean defers CR-06 background and merges CR-05 into the CR-03 screen) | 19.5 | 17.5 |
| EXT-WP3 Content classification | 14.5 / 12 | 2 / 2 (CR-07 observed source, CR-12) | 16.5 | 14 |
| EXT-WP4 Goal-based Discover | 15 / 12.5 | 2.5 / 2.5 (CR-09, CR-07 use in matching) | 17.5 | 15 |
| EXT-WP5 Loyalty | 29.5 / 25 | 0 / 0 | 29.5 | 25 |
| EXT-WP6 Intelligence and pilot | 13 / 9 | 4.5 / 2.5 (CR-10, CR-11; lean defers CR-11) | 17.5 | 11.5 |
| **Base total** | **97.5 / 81** | **18.5 / 14.5** | **116** | **95.5** |
| With 20% contingency | 117 / 97 | 22 / 17.5 | **about 139** | **about 115** |

### 1.14 Structure-neutral work that can start before founder decisions

"Structure-neutral" means the same code is needed whatever the founder
decides on values, wording, tiers or ranking placement. Everything is behind
a switch created off, on local stacks and staging only.

| Piece | Why it is neutral | Not included (waits for decisions) |
|---|---|---|
| Taxonomy tables, versioning and seed loader (HM-02) | Any seed content loads into the same structure | Seed content (EXT-D01) |
| Private member preference store: focus areas, interests extension, intent answer (ON-01, ON-02, CR-02) | Owner-only functions, cascade deletion, access copy, no grants | Question wording, intent screen |
| Creator profile store: purposes, subjects and topics, outcomes, self-declared background (CR-03 to CR-06) | Declared data only; nothing reads it for ranking yet | Public display of background (notice line) |
| Server reading sessions for text and photo, loyalty threshold hook on video sessions (LR-03) | Needed under any loyalty structure, per post or per week | Thresholds and award values (EXT-D04) |
| Classification queue, `post_labels`, stub provider, spend caps, kill switch (CI-01 to CI-05) | Provider-agnostic | Live provider and inputs (EXT-D03) |
| Discover dismissals and private explanation text (DI-03, ON-06) | Independent of placement rules | Goal source switch-on (FR-01) |
| Static checks: Home, ads and Discover never read needs, labels or loyalty (DI-04, DI-05, PS-02, CR-01) | Guarantees, not rules | none |
| Privacy plumbing: access copy, retention purges, processor log (PS-03) | Needed for any collection | Notice text (EXT-D07) |
| Rewards pause function with audit, classification pause (OPS-4) | Safety tooling | none |
| Wiring the existing founder pilot reads into Insights (OPS, pilot measures) | Already built in SQL | none |
| `slot_cycling` and `consumption_velocity` integrity flags (RI-02) | Observation only | Cooldown length |

Not structure-neutral: loyalty rule values, tiers and cooldown length; the
Discover goal placement rule; CR-02 wording; recalibration of 2,500 CP and
levels; Rules and notice text.

### 1.15 Migration and file boundaries for parallel streams

Streams as in 07 section 4. New migrations are numbered after
`20261231930000` (messaging, held); the timestamps below are reservations, not
files (none are written by this assessment). Each stream owns its schema
objects and files; nobody else edits them.

| Stream | Migrations (reserved) | Owns (database) | Owns (files) | Must not touch |
|---|---|---|---|---|
| A: WP1 then WP2 | `20270104000000_taxonomy_foundation.sql`, `20270104100000_member_focus_store.sql`, `20270104200000_creator_profile_store.sql`, later `20270104300000_onboarding_focus.sql` | New `taxonomy` schema; new private `focus` schema (member focus areas, intent); new creator profile tables in `social` (`creator_purposes`, `creator_outcomes`, `creator_background`); extension of `social.creator_topics` | `src/app/focus/` (new), `src/app/creatorProfile/` (new), `profileDetails.tsx`, `discoverSettings.tsx`, `scripts/taxonomy/` (loader), `docs/sp-mvp-ext-001/taxonomy/` | `social.posts`, `sim.*`, `app_discover_feed` |
| B: WP3 | `20270105000000_classification_queue.sql` | New `intel` schema (`post_labels`, `classification_jobs`, spend settings, review list); one trigger on `social.posts` insert and update that only enqueues | `supabase/functions/classify-posts/` (new), `src/app/control/classification.tsx` (new) | `posts.topic`, `post-media` function, `ads.*` |
| C: WP5 | `20270106000000_reading_sessions.sql`, later `20270106100000_loyalty_engine.sql` | `sim.reading_sessions` and its two member functions; later the only stream allowed to replace `sim.award_core`, add rule versions and Clique cooldown checks (`app_clique_add`, `app_clique_replace`) | `src/app/readingSession.ts` and a reading tracker (new; `ViewTracker.tsx` and `views.ts` unchanged), `points*.ts`, `split.tsx` | `social.post_views`, `social.post_opens`, Discover |
| D: WP4 then WP6 | `20270107000000_goal_discover.sql`, `20270107100000_founder_supply_demand.sql` | The only stream allowed to replace `app_discover_feed`, `app_suggested_creators`, `app_discover_people`; new founder read functions | `discover.tsx`, `insights.tsx`, `src/app/control/` panels for demand and supply (new files) | Home functions, `sim.*` writes |

Shared points and how to avoid conflicts:
* **Feature switch list.** Every migration widens `ops.feature_switches`
  with the dynamic block used by M6 (`20261231900000` l.55 to 72), so order
  never matters.
* **`src/app/api.ts`** (about 4,000 lines) is touched by every stream. Each
  stream adds its calls in its own module (for example `src/app/api/focus.ts`)
  and adds one re-export line to `api.ts`.
* **Database check numbers.** Reserve `supabase/tests` 059 to 061 for A, 062
  to 063 for B, 064 to 065 for C, 066 to 067 for D; matching `tests-local`
  ranges; each stream updates `approved-migrations.sha256` only for its own
  files.
* **`control.tsx`.** New panels in new files under `src/app/control/`;
  `control.tsx` only imports them.
* **Dependency order.** B's trigger and D's goal source read A's taxonomy
  tables, so A's first migration lands first; C depends on nothing new.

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
(the UX-48 plan, section 4, had to use a direct SQL update). At least eleven founder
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

### 2.16 Creator intelligence and supply profiling (CR-01 to CR-12)

**What exists.**
* **Account types: none.** Every member can post, follow, join Cliques, see
  Insights and both progression journeys. `profile_details.identity`
  (creator, fan, both) is descriptive only and no longer asked. Access
  cohorts (`creator`, `fan`, `tester`, `founder` on `ops.member_access` and
  registration links) are acquisition and reporting labels, not gates.
* **Creator posting topics:** `social.creator_topics`, at most 3 of the 17
  slugs. The screen to set them was removed by BL-005; stored rows are still
  used by `app_suggested_creators`. Waitlist creators also carry up to 3
  `ops.pilot_creators.categories` (acquisition only).
* **Profile fields:** display name, username, avatar, cover, bio (160),
  "why follow" (140), website link, interests (up to 5, private), Followers
  and Following counts.
* **Onboarding:** five welcome cards in the founder's words (UX-01, UX-02,
  `welcome.tsx`), then setup: interests, about you, people to follow
  (`profileDetails.tsx`), inviter card, six-stop tour. No question about how
  the member intends to use Splitpost.
* **Creator insights:** Your Insights (`insights.tsx`:
  `app_creator_insights`, `app_my_audience_summary`, `app_my_top_posts`) and
  Post Insights (`postInsights.tsx`: `app_post_insights_detail`), author only,
  suppressed below 5 viewers.
* **Founder intelligence:** North Star Weekly Active Creator-Consumer
  Connections (`ops.connections`, `app_founder_overview`), `app_founder_program`,
  and the unwired pilot reads (1.4).
* **Creator recommendation:** `app_suggested_creators` orders by shared
  topics, then declared posting topics, then a "why follow" text, then the
  most recent post. A member with no posting topics and no posts is never
  suggested; there is no rotation, so the same few active creators lead every
  list, and new creators get no reserved exposure.

**BL-005 history.** SP-BACKLOG-001 BL-005 ("Unified profile experience",
built in PR #141) removed "What brings you to Splitpost?" (create, find,
both) from setup and Edit profile, together with the separate "Share your
own work" card and its posting-topic picker. The founder's reason: one
account and one experience, no artificial creator and consumer distinction.
The problem was not the question itself but what hung off it: first steps
differed by the answer, creator goals were hidden until a first post, and
the single choice put members in a creator or consumer box. Earlier answers
were kept and change nothing.

**How CR-02 avoids that problem (proposal).**
1. Multi-select, with three non-exclusive answers, so nobody is boxed in.
2. It only decides which *optional* questions are offered next (focus areas,
   creator purposes and subjects). First steps, capabilities, both journeys,
   Discover and Home are identical whatever the answer.
3. Skippable, changeable at any time in Settings, never required.
4. Stored in a new private field, not the old `identity` column, and never
   read by ranking, eligibility, rewards or advertising (a static check
   proves it, CR-01).
5. The founder should confirm explicitly that CR-02 partially reverses
   BL-005, so the backlog record and its tests (for example the `app.test.tsx`
   cases asserting "no creator or consumer question") are updated on purpose,
   not silently.

**Gap.** No creator purposes, outcomes, specific topics or background; no
separation of declared, observed and impact signals; no supply and demand
view; no fair exposure in creator suggestions.

**Challenges.**
* **Background text (CR-06)** is the riskiest field: members may read
  "nurse" or "financial adviser" as a credential. Keep it short, always
  labelled "Self-described", reportable, and deferrable in the lean plan.
* **Advisory opportunities (CR-11)** nudge creators toward demand. At
  aggregate topic level this is useful; below the threshold, or phrased as
  "you'll get more reach", it becomes manipulation and a reach promise.
  Recommendation: should-have, after the pilot baseline.
* **Declared against observed (CR-07)** must not become a public "accuracy"
  score for a creator; keep the comparison in founder aggregates only.

---

## 3. Impact on previously approved requirements and decisions

Classification: **Unaffected**, **Extended** (kept, built upon), **Superseded**
(replaced by this scope if the founder adopts it), **Potential conflict**
(cannot both stand as written; needs a founder decision). Nothing is retired
by this document. Anything that looks retirable is listed in 3.4 for a
founder decision.

### 3.1 Register

| Item | Source | Classification | One line reason |
|---|---|---|---|
| TA-D1 Dec 23 release, no requirement removed | SP-TA-001 | Potential conflict | About 117 engineer days cannot fit before Dec 23; EXT-D08 rebaselines the schedule |
| TA-D2 Controlled self-registration | SP-TA-001 | Unaffected | Registration stays closed; onboarding adds optional steps only |
| TA-D3 Video format limits | SP-TA-001 | Unaffected | No transcoding or transcription added |
| TA-D4 Policies for counsel, external access closed | SP-TA-001 | Extended | New notice and Rules text for needs, AI and loyalty join the counsel queue |
| TA-D5 Vercel Pro, email sender | SP-TA-001 | Extended | An AI provider becomes a new paid processor (EXT-D03) |
| TA-D6 Economic model preserved; point table configurable | SP-TA-001 | Extended | A new rule version uses the configurable table; 40:20:40 untouched |
| TA-D7 Work-package authorization | SP-TA-001 | Unaffected | Same change control |
| UX1-D1 Cobalt Signature | SP-UX-001 | Unaffected | New screens follow it |
| UX1-D2 Welcome once per account | SP-UX-001 | Unaffected | Existing-member card is separate |
| UX1-D3 Shared content resurfaces once | SP-UX-001 | Unaffected | Home logic untouched (DI-04) |
| UX1-D4 and UX1-D11 Share reversal, contribution integrity | SP-UX-001 | Potential conflict | If reposts and shares stop earning automatically (LR-08), there is little left to reverse; the principle survives for advocacy awards under review |
| UX1-D5 Aggregate insights first | SP-UX-001 | Extended | Private growth insights and founder demand views are aggregates |
| UX1-D6 Progressive Discover, no popularity ranking | SP-UX-001 | Extended | Goal matching adds a source; popularity stays excluded |
| UX1-D7 Covers, UX1-D8 usernames | SP-UX-001 | Unaffected | Not touched |
| UX1-D9 Rules 1.1 copy correction | SP-UX-001 | Unaffected | Historical; Rules 1.1 stays the text in force |
| UX1-D10 Dec 23 baseline: basic creator insights from existing data only, no new view counting | SP-UX-001 | Potential conflict | LR-03 needs new consumption measurement; it must be a new, separately approved capability, not slipped into the Dec 23 baseline |
| UX2-D10 Aggregate caps observation-only in the pilot | SP-UX-002 | Potential conflict | RI-03 says keep caps until revised rules are validated; an uncapped consumption reward is easier to farm than uncapped saves |
| UX2-D11 100 CP per creator enforced | SP-UX-002 | Extended | Applies to the new action; it caps one creator's daily value |
| UX2-D12 gam2-v2 and Rules 1.2 in principle, values unchanged | SP-UX-002 | Potential conflict | gam2-v2 keeps the per-action table that LR-02 and LR-08 replace (3.3) |
| UX2-D13 Observation-only abnormal volume indicator | SP-UX-002 | Extended | Add slot cycling and consumption velocity flags |
| UX2-D14 Review thresholds, never automatic reinstatement | SP-UX-002 | Unaffected | Same governance for new caps |
| UX2-D15 Unified economy intended during the pilot; rewards paused until authorized | SP-UX-002 | Potential conflict | Loyalty CP in the fan pool changes who receives the 20% and risks double funding with a marketplace; recommend unified economy stays off for the MVP |
| SP-GAM-003 gam2-v1 schedule and Rules 1.1 | SP-GAM-003 | Potential conflict | Core conflict, see 3.2 |
| SP-GAM-003 Connection Score (lifetime CP), levels 0 to 25,000 | SP-GAM-003 | Extended, with recalibration | Score remains lifetime CP; level thresholds were set for gam2-v1 earn rates |
| SP-GAM-003 2,500 CP consumer qualification | SP-GAM-003, SP-PRG-001 | Potential conflict | Calibrated to action rewards; time to qualify changes (2.10) |
| SP-GAM-003 24 hour Clique wait for ×5 | SP-GAM-003 | Potential conflict | LR-04 says multipliers come from consistent engagement, not elapsed time; a 24 hour wait is elapsed time |
| SP-GAM-003 Qualified video completion (90%, 10 s) | SP-GAM-003 | Extended | Reused as the LR-03 video signal; threshold revalidated |
| SP-GAM-003 Verified share, qualified referral | SP-GAM-003 | Extended | Kept as the reviewed advocacy path (LR-08) |
| SP-GAM-003 Original post 0 CP | SP-GAM-003 | Unaffected | LR model rewards consumers; creators still earn no CP for posting |
| SP-PRG-001 creator qualification CQ-01 to CQ-06 | SP-PRG-001 | Unaffected | Creator milestones do not depend on CP |
| SP-PRG-001 consumer qualification FQ-01 to FQ-06 | SP-PRG-001 | Potential conflict | FQ-02 and FQ-04 measure actions that stop earning; FQ-01 (10 creators in Clique) and FQ-03 (weekly retention) align well with LR-04 |
| SP-PRG-001 principles (consistency over volume, connection over attention) | SP-PRG-001 | Extended | LR-04 implements consistency; "connection over attention" is at risk if consumption pays (section 4.2) |
| SP-PRG-001 progression never determines distribution | SP-PRG-001 | Unaffected | DI-05 keeps loyalty out of ranking |
| UX-41 live CP feedback | SP-UX-002 | Extended | Reused for immediate balance updates (LR-06) |
| UX-45 Post Connection Score (M6b, FR-03, DD-02) | SP-UX-002 | Potential conflict (minor) | Weights 2/3/3/5/5 mirror gam2-v1 values; see 3.3 |
| M6 Discover rules FR-01 (DD-05, DD-17) | SP-UX-002 | Extended | Goal source slots into the same structure; approve together |
| FR-02 Repost reversal (M5 inert flag) | SP-UX-002 | Superseded if LR-08 adopted | Reposts would earn nothing under the new version, so nothing to reverse; gam2-v1 awards were never reversible anyway |
| FR-04 Rules 1.2 and notice v1.1 | SP-UX-002 | Potential conflict | Rules 1.2 must become a new Rules version for the loyalty model; notice v1.1 must add needs and AI processing |
| FR-05 Advertising policies and activation | SP-UX-002 | Unaffected | Add the check that AI labels never feed ads |
| FR-06 Production applies, activation, pilot launch | SP-UX-002 | Extended | New switches join the activation gates |
| FR-07 Messaging D1 to D11 | SP-UX-002 | Unaffected | Messages are never sent to the classifier (CI-05) |
| FR-08 Follow lists notice line | SP-UX-002 | Unaffected | Not touched |
| DD-13 Home repost placement | SP-UX-002 | Unaffected | Preserved by DI-04 |
| DD-11 Paused Boost hides pending rows | SP-UX-002 | Unaffected | Same rule applies to loyalty awards while paused |
| DD-16 Ads fail closed | SP-UX-002 | Unaffected | Not touched |
| DD-09, DD-14 Follow lists | SP-UX-002 | Unaffected | Not touched |
| UX-48 points activation plan (founder testing on Production with gam2-v1) | SP-UX-002 corrections | Potential conflict | See 3.2; recommendation: do not run |
| Inner Clique capacity 25 | `20261120000000` | Unaffected | Retained provisionally (LR-05) |
| `social.post_views` and `social.post_opens` "never a reward signal" | `20261121000000`, `20261210000000` | Unaffected if a new session is built; Potential conflict if reused | Recommend the new reading session so the commitment stands |
| DSC-05 one optional author topic per post | IP-4a, `20261202000000` | Extended | AI labels are separate and many; the author topic stays |
| Interests at most 5 | `20261123000000` | Extended | Raise only if the founder wants more interests (ON-03) |
| PR #196 correction release (Home filter strip, Profile rows, profile header) | open PR | Unaffected | Independent; must merge first because main is frozen |

### 3.2 gam2-v1 against LR-02 and LR-08, and what it means for UX-48

**The conflict in plain terms.** gam2-v1 rewards *doing something* to a post:
a save (2 or 10), a meaningful comment (3 or 15), a video watched through (3
or 15), a repost (5 or 25), a verified share (5 or 25). Likes earn 0. LR-02
rewards *consuming* each new post of a creator you chose, once, and says
likes, saves, follows, joins and logins do not stack base rewards. LR-08 says
reposting does not earn automatically. Under gam2-v1 a Clique repost is the
single highest earning action (25 CP); under the revised model it earns 0.
These cannot both be the member's rules at the same time.

**What survives.** The ledger, award path, source key uniqueness, Clique
check, caps, holds, reversals, verified share and referral review, and video
completion. Only the rule table (values and which actions count) and the
multiplier condition change. That is a new rule version, not a rebuild.

**What it means for UX-48.** The UX-48 plan (on
`claude/sp-ux-002-corrections`, `docs/sp-ux-002/UX-48-POINTS-ACTIVATION.md`)
would resume issuance on member Production for founder and test accounts
under gam2-v1 (one recorded SQL update of `sim.reward_settings.paused`). The
founder has said not to activate the existing reward rules merely to
demonstrate points if that conflicts with the revised strategy. It does
conflict:
* the founder would be testing, and forming impressions of, a schedule (CP
  for saves, comments, reposts) that the revised strategy replaces;
* any CP written stays in the append-only ledger under gam2-v1 for good and
  must then be reconciled under EXT-D06 (small, but real);
* a resume applies to every active member (there is no per-account switch;
  plan section 3), so the safety depends on registration staying closed.

**Recommendation (for founder decision).** Do not run the UX-48 activation.
Close the UX-48 finding as "explained: points are paused by decision D15".
Demonstrate the loyalty mechanics instead on staging or a local stack under a
draft loyalty rule version marked illustrative, once LR-02, LR-03 and LR-06
exist (about 9 engineer days in). If the founder wants to see the existing
live feedback animation sooner, use the existing local demo at Production's
migrations (33 of 33 in ACCEPTANCE-CORRECTIONS.md), not Production.

### 3.3 gam2-v2, Rules 1.2 drafts and the Post Connection Score

**gam2-v2 and Rules 1.2 (drafts, not published).** gam2-v2 was designed as
gam2-v1's values unchanged plus pilot cap observation and repost undo
reversal (`REWARDS-RULES-1.2-CHANGES.md`, rows R6 to R13). Against the new
model:
* Same values, likes 0, Clique ×5 after 24 hours (R7 to R9): conflict with
  LR-02, LR-04, LR-08.
* Pilot without daily limits (R10): conflict with RI-03 for a consumption
  reward.
* Repost undo reversal (R13, R24): moot if reposts earn nothing.
* Fixed pool, dilution disclosure, simulated pilot settlement (R18, R19):
  still useful text, but only relevant if the unified economy runs.
* Every "no entitlement" and "no monetary value" disclosure (R3), prospective
  changes only (R26), review not automatic punishment (R23): fully reusable.

Conclusion: gam2-v2 should not be created as drafted. Rules 1.2 should be
reworked into the Rules version that introduces the loyalty model, reusing
its disclosure, change and review clauses. Publishing 1.2 and then a further
version weeks later would mean two member re-acceptance rounds for one
pilot.

**Post Connection Score (UX-45, M6b, switch off).** It is not a currency and
never ranks Home or Discover, so it does not contradict the loyalty model.
Two tensions: its weights (save 2, comment 3, video 3, repost 5, verified
share 5) are the same numbers as gam2-v1 base points, so members would read
it as "points the post earned" just as those actions stop earning; and it
ignores consumption, which becomes the core loyalty signal. Options for the
founder: (a) keep it author-only as an engagement quality measure and say
plainly it is not CP; (b) defer FR-03 until the loyalty model is settled, then
decide whether qualified consumption belongs in it. Recommendation: (b),
because it costs nothing (the switch is off) and avoids shipping a metric
whose meaning would shift within weeks.

### 3.4 Proposed retirements, needs founder decision

Nothing below is retired. Each needs an explicit founder decision.

| Proposed retirement | Why | What would remain |
|---|---|---|
| The gam2-v1 per-action schedule for **future** awards (saves, comments, reposts, video, shares as independent earners) | Replaced by one base award per qualified Clique post (LR-02, LR-08) | All gam2-v1 ledger rows, unchanged; the rule rows stay for history |
| The gam2-v2 rule version as drafted and Rules 1.2 in its current form | Built on the schedule above | Reusable clauses folded into the loyalty Rules version |
| FR-02 repost undo reversal | Nothing to reverse if reposts earn 0 | `repost_undo_reverses` flag stays inert |
| The 24 hour ×5 Clique multiplier | Elapsed time, not consistency (LR-04) | Clique continuity as an eligibility input to tiers |
| The UX-48 Production resume under gam2-v1 | Conflicts with the revised strategy (3.2) | Rewards stay paused |
| Running the unified economy during the MVP pilot (UX2-D15 intention) | Pool dilution and double funding risk (2.13) | Simulated recognition CP; settlement path kept for later |
| The 2,500 CP target and level thresholds at their current values | Calibrated to gam2-v1 rates | Recalibrated values under EXT-D06 |
| Consumer goals FQ-02 and FQ-04 in their current form | Measure actions that stop earning | Replace with consistency based measures |
| Observation-only aggregate caps during the pilot (UX2-D10) for the new consumption action | Farming risk is higher for consumption | Caps enforced until validated |

---

## 4. Reuse first summary, risks and dependencies

### 4.1 What already exists and saves the most work

1. **The economy engine** (`sim.award`, `sim.award_core`, append-only ledger,
   source keys, holds, reversals, rule versions with recorded changes,
   pause, cap modes). The loyalty model is a new rule version and one new
   action, not a new economy. Saves an estimated 15 to 20 days.
2. **Server-issued video sessions** with interval merging and real-time
   checks: the design LR-03 needs, ready for video and a template for text
   and photo reading sessions. Saves about 4 days.
3. **Discover structure and safeguards** (M6, built and tested behind a
   switch): rotation, creator caps, exploration floor, topic cap, sensitive
   allowlist, member controls, and the check that ranking never reads
   rewards. Goal matching becomes one more source. Saves about 6 days.
4. **Home's relationship feed and its deduplication** (M4): DI-04 is a
   regression test, not a build.
5. **Clique history with removal reasons, capacity guard and locks**: the
   cooldown and safety exceptions are a few checks on existing rows.
6. **Integrity flags** (reciprocal engagement, pair concentration, repetitive
   content, artificial playback) and founder pilot reads (concentration,
   cohort trends, engagement against issuance): most pilot measures exist in
   SQL and need a screen.
7. **Privacy plumbing**: function-only private tables, cascade deletion,
   deletion register, privacy requests, threshold of five, feature switches
   with reasons, the durable queue pattern for the classification jobs.

### 4.2 Top risks of rework

1. **Activating or publishing anything under gam2-v1 or gam2-v2 now** (UX-48,
   Rules 1.2): rework of Rules, member re-acceptance twice, ledger
   reconciliation.
2. **Building tiers before EXT-D04 sets the shape**: build the mechanism with
   versioned parameters, never hard-coded values.
3. **Writing AI labels into `posts.topic`**: would silently change ad
   targeting and the author's choice, and would be hard to unwind.
4. **Reusing `post_views` for rewards**: breaks a documented commitment and
   rewards scrolling; a later fix would mean reversing awards.
5. **Turning the unified economy on with consumption CP**: once settled
   allocations exist they cannot be quietly undone.
6. **Calling the new concept "goals"**: collides with progression goals in
   code and copy.
7. **Attention farming.** Paying CP for each consumed post invites opening
   posts for points rather than reading them. Mitigations are built in
   (Clique only, at most 25 creators, new posts only, once per post, per
   creator cap, server sessions), but the founder should know this pulls
   against "connection over attention". A simpler alternative that keeps the
   loyalty idea: award per **week of consistent engagement with a Clique
   creator** rather than per post. It is cheaper, harder to farm and easier to
   explain, at the cost of less immediate feedback.

### 4.3 A leaner MVP (proposal)

| Cut or simplify | Saves (days) | Cost |
|---|---|---|
| Drop "perspective" and secondary purpose from labels | 1.5 | Less detail in founder analytics |
| No media analysis; photo and video use text only (unknown otherwise) | 1 | More unknown labels on media posts |
| No creator correction screen at first (founder review only) | 1.5 | Creators can't fix suggestions until later |
| Three tiers computed on read, no grace or decay in the first version | 2.5 | Less nuance for low frequency creators (needs a test) |
| No replacement cooldown at launch, only the `slot_cycling` flag | 1.5 | Relies on tiers resetting to deter cycling |
| Founder taxonomy editor as SQL plus a read view, full editor later | 3 | Founder needs help to change the taxonomy |
| Separate creator recommendations later (DI-02) | 2.5 | Creators found through posts only |
| Pilot measures limited to those already in SQL plus onboarding completion | 3 | Fewer pilot metrics on day one |
| No mock offers | (avoids) | None |

Lean base: 97.5 minus 16.5, so about 81 engineer days, or about 97 with
the same 20% contingency.

### 4.4 Overall effort and critical dependencies

**Effort:** 97.5 engineer days base, about 117 with 20% contingency; about
81 base (97 with contingency) for the lean variant. With the creator
intelligence addition (CR-01 to CR-12, section 1.13): **116 base, about 139
with contingency; lean 95.5 base, about 115 with contingency.** Founder content work (taxonomy, copy),
counsel review and AI provider cost are additional.

**Critical dependencies, in order:**
1. **PR #196 correction release merged and accepted** (main is frozen until
   then); new work branches from it.
2. **EXT-D01 taxonomy seed** (content, not code): blocks the taxonomy
   content, onboarding copy and goal matching quality, not the schema.
3. **EXT-D03 AI provider, inputs, budget and privacy terms**: blocks live
   classification; adapter, queue and fake provider can be built first.
4. **EXT-D04 loyalty parameters and EXT-D06 legacy transition**: block
   Rules text, recalibration and any activation; mechanics can be built with
   illustrative versions.
5. **EXT-D07 Rules and privacy notice with counsel**: gate for any external
   member seeing needs questions or earning loyalty CP.
6. **FR-01 Discover rules**: approve with the goal source so ranking changes
   once.
7. **Hosted staging applies** need the founder's environment approval
   (DD-08); every new migration is behind a switch created off.

**Can start now, before any founder decision:** HM-02 schema, CI-01 to CI-05
with a fake provider, ON-01 to ON-05 with a draft seed, LR-03 reading
sessions, LR-05 cooldown mechanics, RI-01 to RI-04, PS-01, PS-02, OPS-1 to
OPS-4 and the Control Center wiring of existing pilot reads, all on local
stacks and staging behind switches that are off.

## 5. SP-UX-002 closure status in the traceability matrix (Dec 3)

| Requirement | Status | Stage reached | Carried into |
|---|---|---|---|
| UX-49 Home navigation simplification | Accepted | Built, deployed, accepted (Production, Dec 3) | DI-04 Home regression suite protects it |
| UX-51 Profile duplicated navigation | Accepted | Built, deployed, accepted | None |
| UX-50 Profile cover and Cobalt Signature profile | Implemented; activation and functional acceptance pending | Built, deployed (switch off) | 07 section 10; D07 policy release |
| UX-48 Connection Points experience | Superseded by SP-MVP-EXT-001 loyalty strategy; immediate server-confirmed recognition mandatory | Not activated (gam2-v1 stays paused) | LR-06, EXT-WP5, checklist E3 |

Stage vocabulary as in 01 section 6: built, deployed, activated, accepted.

