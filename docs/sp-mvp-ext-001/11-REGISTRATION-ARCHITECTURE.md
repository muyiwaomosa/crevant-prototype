# 11 Registration and creator intelligence architecture

SP-MVP-EXT-001, founder scope addition "Creator Intelligence and Supply Profiling", cited here as **CR-01 to CR-12** (so they do not clash with content intelligence CI-01 to CI-06). These fold into the existing work packages EXT-WP1 to EXT-WP6; there is no new work package.

**Status: PROPOSAL for founder review. Nothing here is approved.** Design level only: no migration, no code. Numbers for time and effort are estimates to validate in the pilot.

Related: taxonomy and creator facets in `03-HUMAN-NEEDS-MATRIX.md` and `04-CONTENT-TAXONOMY.md` section 10; seeds in `taxonomy/` (intents, questions, sharing intents and creator backgrounds are in `content-taxonomy.v0.1.json`); privacy design in `09-PRIVACY-GOVERNANCE-RISK.md` (focus areas, consent per sensitive area, thresholds); classification in `05-AI-CONTENT-INTELLIGENCE.md`.

## 1. Summary for the founder

* **One account, everyone can do everything (CR-01).** The new questions only decide which *optional* questions appear. They never change what a member can do, see on Home, or earn.
* **The intent question comes back, as multi-select (CR-02).** "What brings you to Splitpost?" with Learn and grow, Connect and explore, Create and share. It can be skipped; skipping gives today's short setup.
* **Each life area is asked once.** A member who picks Learn and Create chooses focus areas once; creator subjects are then suggested from them, with anything sensitive left unticked because subjects can be public.
* **Target 1 to 2 minutes after account creation.** Single-intent journeys fit (about 1 to 1.75 minutes). The combined learner plus creator journey takes about 2 min 20 s as specified; it fits in 2 minutes only if the existing "About you" step moves to a later prompt and creator background stays out of onboarding. Recommended.
* **Three kinds of creator intelligence are kept apart (CR-07):** what creators *say* (declared), what their posts *show* (observed by classification), and how appropriate audiences *respond* (impact). Nothing overwrites a declaration, and popularity is never used as a sign of expertise.
* **Plain warning:** CR-02 reverses part of BL-005, where you removed "What brings you to Splitpost?" to avoid a creator and consumer split. The new version is different (multi-select, grants nothing, editable), but it is your call to confirm (decision R1).

## 2. What exists today (inspected in the code)

| Piece | Where | Reuse |
|---|---|---|
| Account creation | Invitation or personal link, email, adults only, policy acceptance (`20261130000000_foundation_v2.sql`) | Unchanged and required |
| Setup steps | `src/app/profileDetails.tsx` `SETUP_STEPS`: Your name, Your interests, About you, People to follow. All skippable except the name | Kept; new steps slot in between |
| Retired intent question | BL-005 (`docs/SP-BACKLOG-001.md`): "What brings you to Splitpost?" (create, find, both) removed; old answers kept in `social.profile_details.identity`, unused | Not reused. The old single answer is not mapped to the new intents |
| Interests | `social.member_topics` (max 5), shown on profiles | The interests step |
| Creator posting topics | `social.creator_topics` (max 3), feeds `app_suggested_creators`; shown on the inviter card | Becomes "creator subjects" at interest level |
| Follow source | `social.follow_events.source` includes `discover` (`20261201000000_relationships.sql`) | Recommendation to follow conversion (CR-10) and impact (CR-07) |
| Search demand | `social.search_metrics_daily` (searches, selections per topic and day) | Non-sensitive demand signal for CR-10 and CR-11 |
| Creator Insights | `app_creator_insights`, `src/app/insights.tsx` | Home for "What your posts are about" and content opportunities (CR-11) |
| Welcome cards, milestones | `social.member_milestones`, `welcome.tsx` | Existing-member prompt and progressive prompts |

## 3. The intent question and decision tree (CR-02)

Asked straight after the name. Multi-select, all three may be chosen, with Skip. Editable later in Settings.

| Intent (`itn.*`) | Member wording | Switches on |
|---|---|---|
| Learn and grow | Find people and posts that help with the things you are working on | Focus areas |
| Connect and explore | Follow people and enjoy posts about what you love | Interests (already asked of everyone today) |
| Create and share | Share your own posts and build an audience | Sharing, subjects, and creator outcomes when relevant |

```
Account created (unchanged, required)
  -> 1 Name (required)
  -> 2 "What brings you to Splitpost?" (multi-select, skippable)
       |
       |-- Learn chosen?   -> 3 Focus areas: areas of life, then topics within them,
       |                       optional focus chips; consent card per sensitive area
       |
       |-- Learn or Connect chosen, or question skipped?
       |                   -> 4 Interests (existing step)
       |
       |-- Create chosen?  -> 5 What would you like to share?
       |                   -> 6 What do you enjoy creating content about?
       |                        (pre-filled, see section 4)
       |                   -> 7 How would you like your content to help people?
       |                        (only if Teaching or Inspiration was picked)
       |
  -> 8 About you (existing, skippable; recommended to move to a later prompt)
  -> 9 People to follow (existing; now ranked by creator discovery, section 9)
  -> Home (unchanged)
```

Rules:

* The intents grant nothing (`grants_nothing: true` in the seed, checked by the validator). A member who did not pick Create can still post; one who did not pick Learn can still add focus areas later.
* Skip means "no extra questions", not "none of these". A skipped member gets name, interests, about you and people: today's flow.
* Back works on every step, and every answer is saved when the step is left, so leaving mid-way loses nothing (ON-04).

## 4. Which questions appear, and how they are deduplicated

| Intents chosen | Focus areas | Interests | Sharing | Subjects | Creator outcomes | Screens (with About you) |
|---|---|---|---|---|---|---|
| Skipped | | yes | | | | 5 (name, intent, interests, about, people) |
| Connect | | yes | | | | 5 (same as today plus the intent question) |
| Learn, or Learn + Connect | yes | yes | | | | 6 |
| Create | | folded into subjects | yes | yes | if teaching or inspiration | 6 or 7 |
| Connect + Create | | yes | yes | yes, "Same as my interests" | if teaching or inspiration | 7 or 8 |
| Learn + Create, or all three | yes | yes | yes | yes, pre-filled | if teaching or inspiration | 8 or 9 |

Deduplication rules:

1. **Life areas are asked once.** Learn plus Create picks focus areas in step 3 only. Step 6 then shows a "From your focus areas" row of suggested subjects (focus area to outcome to capability to topic to interest; `subjectSuggestionsForFocus` in the validator). Only standard sensitivity subjects are pre-ticked; elevated and high ones (Relationships, Family, Wellness, Faith) appear unticked, because creator subjects can be shown on a profile and a private focus area must never become public by default.
2. **Interests and subjects are not asked twice.** For Connect plus Create, step 6 offers one tap "Same as my interests". For Create alone, the interests step is folded into step 6 with "Also show me posts about these" ticked, so the member chooses subjects once and they double as interests.
3. **Interests are not pre-filled from focus areas** beyond standard sensitivity suggestions, for the same reason: interests are shown on profiles.
4. **Creator outcomes are never pre-filled from the member's own focus areas.** Working on debt is not the same as teaching it.
5. **Step 7 only offers outcomes the chosen subjects can serve** (`creatorOutcomesForSubjects`), so it is a short list, never all 48.
6. **Sensitive consent is asked once per area,** inline in step 3, the first time the member opens that area (doc 09 section 6).

## 5. Required, optional, skippable, and the time budget

| Step | Status | Estimated time if answered | If skipped |
|---|---|---|---|
| Account creation | Required (unchanged) | Not counted in the target | n/a |
| 1 Name | Required (unchanged) | 10 s | n/a |
| 2 Intent | Optional, skippable | 8 s | 3 s |
| 3 Focus areas | Optional, skippable; each area and each chip optional | 30 s, plus about 8 s per sensitive area consent | 3 s |
| 4 Interests | Optional, skippable (unchanged) | 15 s | 3 s |
| 5 Sharing | Optional, skippable | 8 s | 3 s |
| 6 Subjects | Optional, skippable; specific topics optional | 15 s (25 s with specific topics; 8 s when pre-filled or "same as interests") | 3 s |
| 7 Creator outcomes | Optional, conditional | 12 s | 3 s |
| Creator background (CR-06) | Optional; **recommended not in onboarding** | 20 to 40 s | n/a |
| 8 About you | Optional, skippable (unchanged) | 25 s | 3 s |
| 9 People to follow | Optional (unchanged) | 15 s | 3 s |

The 1 to 2 minute target covers setup after account creation, as today. No step except the name is compulsory, nothing asks for self-rating or sensitive disclosure, and a member can finish with no focus areas and no subjects (ON-04, CR-08).

## 6. The journeys

| Journey | Steps | Screens | Estimate | Lean variant (About you moved to a later profile prompt) |
|---|---|---|---|---|
| Learner (Learn, one sensitive area) | 1, 2, 3, 4, 8, 9 | 6 | about 1 min 50 s | 5 screens, about 1 min 25 s |
| Teacher building an audience (Create, Teaching) | 1, 2, 5, 6 (with specific topics; doubles as interests), 7, 8, 9 | 7 | about 1 min 45 s | 6 screens, about 1 min 20 s |
| Social sharer (Connect + Create, Personal life) | 1, 2, 4, 5, 6 ("same as interests"), 8, 9 | 7 | about 1 min 30 s | 6 screens, about 1 min 5 s |
| Learner plus creator (Learn + Create, Teaching, one sensitive area) | 1, 2, 3, 4, 5, 6 (pre-filled), 7, 8, 9 | 9 | about 2 min 20 s | 8 screens, about 1 min 55 s; 7 screens and about 1 min 40 s if step 7 also moves to after the first post |
| Skipped intent (today's flow) | 1, 2, 4, 8, 9 | 5 | about 1 min 10 s | 4 screens, about 45 s |

**Recommendation:** adopt the lean variant. Move "About you" and creator background out of onboarding into profile prompts, and keep step 7 in onboarding only if pilot timing shows the combined journey under 2 minutes. Measure completion time and drop-off per step in the pilot (the source asks for this).

## 7. Data model (design level, no migration)

| Store | Holds | Visibility | Notes |
|---|---|---|---|
| `social.profile_details.intents` (new column, `text[]`) | Chosen intents (`itn.*`) | Private to the member | Low sensitivity. The retired `identity` column stays untouched and unused |
| `needs.member_selections`, `needs.member_consents` (doc 09) | Consumer focus areas and priorities; consent per sensitive area | **Private, never shown to anyone, including creators and the founder individually** | As designed in doc 09 section 3 |
| `social.member_topics` (existing) | Interests | Shown on profile, except sensitive interests hidden by default (doc 09 fix G1) | Unchanged |
| `social.creator_topics` (existing, cap 3, recommended 5) | Creator subjects at interest level | Shown on profile as today, except sensitive subjects hidden unless the creator turns them on | Extended with the five proposed interests |
| `social.creator_specific_topics` (new) | Optional specific topics (`top.*`) under a subject | Private by default; creator may show them | Used for matching and supply metrics |
| `social.creator_profile` (new) | Sharing intents (`shr.*`), background description (140 characters), `show_background` (default off), `show_specific_topics` (default off) | Sharing intents private; description public only if turned on | One row per member who answers |
| `social.creator_outcomes` (new) | Outcomes the creator intends to serve (`out.*`) | **Private in the MVP**; used for matching and aggregates | Showing "helps people toward debt freedom" on a profile reads like an advisory claim (CR-12) |
| `social.creator_backgrounds` (new) | Background IDs (`bkg.*`), `declaration` fixed to `self_declared` (value `verified` reserved, unused) | Private by default; each one can be shown if the creator chooses | Faith and personal values: high sensitivity, never used for ads or inference |
| `intel.creator_observed` (new, system only) | Per creator: topic, purpose and perspective counts from **accepted** classifications of their own published posts, over 30 and 90 days, with taxonomy release | The creator sees their own ("What your posts are about"); others never see it; founder sees aggregates | Recomputed daily; deleted with the account |
| `intel.creator_impact` (new, system only) | Per creator and topic per week: Discover exposures, distinct saves, follows with source `discover`, "Not relevant" dismissals, reports | Nobody sees it as a number in the MVP | Computed only where exposures reach a minimum (for example 20); never includes likes, views, follower counts, CP or Connection Score |
| `intel.supply_demand_weekly` (new) | Aggregated, suppressed bands per node (section 10) | Founder only | Thresholds from doc 09 section 10 are code, not switches |

All new member tables follow the existing pattern: row level security on, no grants, reached only through owner functions, cascade on account deletion, and added to the deletion register. The catalog check that keeps `ads.*` and creator-facing functions away from `needs.*` is extended to `social.creator_outcomes`, `social.creator_backgrounds` and `intel.*`.

## 8. What is learned later (progressive profiling)

| When | Prompt (private, dismissible, one at a time) | Writes to |
|---|---|---|
| After a member's first post | "Want people who'd enjoy this to find you? Add what you like to post about." (only if no subjects) | Creator subjects |
| After a post classified educate, equip or inspire | "How would you like your posts to help people?" with outcomes narrowed to that post's topics | Creator outcomes |
| After the third post | "Add a little about your background (optional)" | Creator background |
| When observed topics differ from declared for 3 or more posts | "Your recent posts are mostly about Travel. Add it to your subjects?" Accept or "No thanks" | Creator subjects only if accepted. **Never automatic** (CR-07) |
| Anytime | Settings, "Your Splitpost": intents, focus areas (with priorities and per-area consent), interests, creator profile (sharing, subjects, specific topics, outcomes, background, what is shown on the profile), Discover controls | All of the above; every item editable and deletable (CR-08) |

Prompts reuse `social.member_milestones` so each shows once, and at most one prompt appears per session.

## 9. Creator discovery (CR-09)

Recommended separately from posts (DI-02), in Discover People and the setup "People to follow" step. Home is unchanged.

**Order of operations**

1. **Eligibility first** (existing): visible, not blocked or muted, not already followed, not the member, moderation respected.
2. **Relevance** from topic overlap between the member and the creator:
   * Member side: topics reached by their focus areas (priorities weigh more), and topics under their interests.
   * Creator side, per topic: declared and observed agree (weight 1.0); observed only (0.8); declared only (0.6). Declared-only weight falls to 0.3 once the creator has five or more classified posts and none on that topic. It is never removed; the declaration stands (CR-07).
   * At most three matched topics count per creator, so broad generalists do not crowd out specialists.
3. **Impact as a bounded tie-breaker:** a multiplier between 0.9 and 1.1, only where the creator has enough Discover exposures on that topic, based on save and follow rates against dismissals and reports. It can never lift an irrelevant creator, and it ignores likes, views and follower counts. In a 25-member pilot it will almost always be 1.0, so **recommend leaving impact out of ranking until the cohort is in the hundreds** (store the data, do not use it).
4. **Cold start without inflating scores:** one in every four creator suggestion slots is reserved for new creators (first post within 30 days, or fewer than five classified posts) with any relevance, including declared-only. Who fills the slot rotates daily with the existing `md5(author_id || UTC day)` rotation. New creators are given exposure, not a fake score.
5. **Fair exposure:** existing per-topic caps and rotation apply; no ranking by reward balance, popularity or Connection Score (DI-05, check 058 extended).

**Private explanations** say which source matched, honestly:

* Observed: "Posts about Leadership, which fits your focus on career growth."
* Declared only: "Says they like to post about Leadership."
* Interest: "Posts about Comedy, one of your interests."

A match from a high sensitivity focus area is explained only to the member and never reveals anything to the creator. Members can dismiss a creator ("Not for me").

## 10. Founder supply and demand (CR-10)

Computed weekly into `intel.supply_demand_weekly`, at dimension, domain, focus area (goal) and topic level, subject to the thresholds in doc 09 section 10 (in the pilot: demand at dimension level only, cells under 5 hidden, counts rounded to 5).

| Measure | Definition |
|---|---|
| Demand (focus areas) | Distinct active members with a focus area that maps to the node |
| Demand (interests) | Distinct active members whose interests include the node's interest; plus searches and topic selections from `social.search_metrics_daily` |
| Intended supply | Creators who declared a subject, specific topic or creator outcome that maps to the node |
| Actual supply | Creators with at least one accepted, goal-eligible post (educate, equip or inspire, not commercial) on the node's topics in the last 30 days; plus the number of such posts |
| Gap band | Demand per active creator shown as none, low, medium or high, never a raw ratio |
| Gap type | **Unmet**: demand, no actual supply. **Intended, not delivered**: declared creators not posting (an activation conversation, not recruitment). **Acquisition opportunity**: high demand, low intended supply. **Well served**: neither |
| Declared versus observed | Per topic: creators declared only, observed only, both. Shows where creators' self-descriptions and posts diverge |
| Recommendation to follow | Follows with source `discover` after a creator suggestion, by dimension, shown only when the denominator is 10 or more |

The founder never sees an individual member's focus areas. Creator-level declared versus observed views are limited to standard sensitivity topics and exclude backgrounds; faith backgrounds are counted only in aggregate above the sensitive threshold.

## 11. Content opportunities for creators (CR-11, should-have)

A private card in the creator's Insights page, behind a new switch `creator_opportunities` (off).

* **Who sees it:** members who chose Create or have published.
* **What it shows:** at most three topics a week, each inside the creator's declared or observed subjects, where the gap band is medium or high. Example: "Members are looking for more posts about Budgeting. You said you like to post about Money." Actions: "Write a post" (opens the composer with the topic chosen) and "Not for me" (hides that topic for 90 days).
* **What it never shows:** member counts, anyone's focus areas, predicted reach, "trending" or "go viral" language, streaks, urgency, or any points or rewards link.
* **Data in the pilot:** interest-level demand and search demand only (non-sensitive), and standard sensitivity topics only. Doc 09 recommends creators see nothing derived from focus areas during the pilot; after the pilot, standard dimensions only, with a threshold of 10.
* **Why should-have:** with 25 members the signal is thin; the card is cheap once CR-10 exists, so build it last and switch it on only when the gap bands mean something.

## 12. Existing members

1. When the features are switched on, existing members see one dismissible Home card: "Help Splitpost suggest better people and posts." It opens the same flow from step 2, without name or people steps.
2. Pre-filled: interests from `social.member_topics`; subjects from `social.creator_topics`. Intents are suggested, not ticked (Create suggested if they have posted). The retired `identity` answer is not used (BL-005).
3. Existing creators appear in creator discovery without answering anything: their posts are classified by the backfill in doc 05 section 2.5, so observed supply exists from day one.
4. The updated Privacy Notice is accepted through the existing re-acceptance screen before any sensitive area can be opened (doc 09 section 6.3).
5. Nothing is required. A member who ignores the card keeps today's experience; everything is also in Settings.

## 13. Critical assessment

* **BL-005 reversal.** You removed the intent question once because it split members into creators and consumers. Multi-select and "grants nothing" avoid the split, but every extra screen costs completion. Simpler alternative: no intent question; show creator questions as a prompt after the first post. That is cheaper and equally respectful of "everyone is both", but loses the cold start benefit for creators who want discovery before posting.
* **Creator outcomes and background add claim risk.** A profile reading "Helps people toward debt freedom" or "Professional expertise: finance" invites reliance on unverified advice. Keep outcomes private, backgrounds private by default, no badges, and the existing high-risk safeguards (CI-06, CR-12).
* **Three intelligence stores mean three deletion and audit paths.** Each must be in the deletion register and the separation checks. Observed and impact data are derived and can be rebuilt, so keep them short-lived (recompute rather than archive).
* **Impact and opportunities need volume.** In the pilot they will be mostly empty or noisy. Build storage and suppression, defer their use.
* **Founder intelligence on 25 people is close to individual.** The thresholds in doc 09 apply; supply-side (content) metrics are the useful part during the pilot.

## 14. Founder decisions (proposed IDs, for the register)

| # | Decision | Recommendation |
|---|---|---|
| R1 | Reintroduce "What brings you to Splitpost?" (CR-02), partly reversing BL-005 | Yes, multi-select, skippable, grants nothing |
| R2 | Lean onboarding: About you and creator background move to later prompts | Yes, to meet the 2 minute target |
| R3 | Creator outcomes and backgrounds visibility | Outcomes private in MVP; backgrounds private by default, creator may show |
| R4 | Impact in creator ranking | Store from launch; use only when the cohort is in the hundreds |
| R5 | New creator reserved share | Illustrative one in four suggestion slots |
| R6 | Content opportunities (CR-11) timing | Build last, switch on after the pilot has enough demand data |

## 15. Incremental effort for CR-01 to CR-12 (engineer days, full / lean)

On top of the estimates in `07-MVP-IMPLEMENTATION-PLAN.md` (which already include DI-02 creator recommendations at 2.5 days and founder demand and supply at dimension level).

| Work package | What CR adds | Full | Lean |
|---|---|---|---|
| EXT-WP1 Taxonomy and privacy foundation | Seed additions and loader (intents, sharing, backgrounds, creator wording); `intents` column; creator profile, specific topics, outcomes and backgrounds stores with owner functions and visibility; separation checks and deletion register | 3.5 | 2.5 |
| EXT-WP2 Onboarding and preferences | Intent step and branching; sharing; subjects with pre-fill and "same as interests"; conditional outcomes; Settings creator profile; progressive prompts; existing-member pre-fill; journey tests | 7.5 | 5 |
| EXT-WP3 Content classification | Daily observed aggregation per creator; creator's own "What your posts are about" | 2 | 1.5 |
| EXT-WP4 Goal-based Discover | Creator relevance across declared and observed, new creator slots, private source-aware explanations, impact store (not used in lean), tests | 5 | 3.5 |
| EXT-WP5 Loyalty | None: intents and creator profiles never affect points | 0 | 0 |
| EXT-WP6 Intelligence and pilot | CR-10 intended versus actual supply, gap types, declared versus observed, conversion; CR-11 opportunities card (lean: deferred) | 6 | 3 |
| **Total** | | **24** | **15.5** |
