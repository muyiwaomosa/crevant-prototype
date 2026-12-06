# SP-UX-003: implementation register

**Status (December 6, 2026): technically accepted and deployed to member
Production.** Final verification 2026-12-06T01:41:53Z; record, open operational
validations and the policy version incident in `PRODUCTION-ACCEPTANCE.md`. The
reconciliation below is kept as written before the release.

Product experience refinement and feature completion. Reconciled against `main`
at fc3c478 (member Production frontend) and member Production's database
(`config/member-production-schema.json`: applied through 20270117000000; only
20261223, 20261224, 20261226 and 20261227 held). Switch values on Production are
not in the repository: the states below are the documented ones, and each
activation step starts by reading the live value in Control Center.

Note: `docs/STAGING-ACCEPTANCE-SP-UX-003.md` and `docs/design/ux-refine/SP-UX-003.md`
belong to an earlier release that used the same name. This directive supersedes them.

## 1. Classification

| ID | Requirement | Class | What exists | What remains | Ships independently |
|---|---|---|---|---|---|
| UX-01 | Premature Connection Points | **Correct** (rule, not a code defect) | Server reading sessions (20270106000000), `reading-v1` in force (`reading-v2` once the handover is recorded; same thresholds): text 5 words/s between 3 and 10 s, photo 2 s, half the post visible, any input counts as "active" for 30 s, 3 posts counting at once (20 under v2) | Rule `reading-v3` (section 3) and the client changes: one post counts at a time, only while settled, no sub-1.5 s passes. **Founder approval needed** | Yes, after approval: one migration plus the frontend |
| UX-02 | Reorder Create Post | **Refine** | `PostComposer` (media.tsx): media and status above the text, the topic picker before Add photo, placeholder "What do you want to share?" | Reorder to identity, text, Add photo / Add video, preview, topic, tags and purpose, Publish. Drafts, upload, retry and progress untouched | Yes (frontend), together with UX-03 |
| UX-03 | Topic terminology and sheet | **Refine** (wording) + **Build** (sheet) | `SubjectPicker` (content.tsx): inline chips, "Subject (optional)", "More subjects", "Add detail (optional)", "This post mainly…" | Approved wording; a searchable bottom sheet on the existing `Sheet`, suggested topics first, all topics in a grid. The 22 topics appear only with `creator_profiles` on; until then the sheet lists the 17 legacy topics | Yes (frontend). The 22 depend on `creator_profiles` (UX-08 shares this) |
| UX-04 | Full-width photos | **Correct** | `PostPhoto` narrowed the box to 75vh × ratio and letterboxed tall photos | **Done on the branch** (f63b98b): always full width, 4:5..1.91:1, height ≤ min(80vh, 680 px), centre crop in the feed only, expand mark, original opens on tap | Yes |
| UX-05 | Profile covers | **Activate** + **Complete** | Everything built and on Production: upload, preview, reposition (focal point), replace, remove, moderation; private bucket; `avatar` v4 deployed and matching `main`. Switch `profile_covers` off | (1) confirm privacy 1.1-interim is required (`ops.set_policy_requirements`), (2) founder turns `profile_covers` on, (3) phone acceptance. Covers on Discover People cards are frontend work (`app_covers` already batches) | **Done on Production, Dec 5** (`profile_covers` on, acceptance passed) |
| UX-06 | How Points Work | **Refine** + **Correct** | `HowPointsWork` (connection.tsx:606) with `loyaltyCopy.ts`: a lead, 3 steps and 7 detail paragraphs; five entry points; the Rewards Rules link only inside a folded section | Four step visual; the Rewards Rules link always visible; details behind the link. Step 3 wording needs a correction (section 6) | Yes (frontend), inside the existing loyalty gate |
| UX-07 | Insights | **Complete** | Post insights already swipe (`InsightViews`, postInsights.tsx:416: Overview / Audience / Attention). The hub (insights.tsx) is one long vertical page | Reuse `InsightViews` as a full-screen hub: Overview, Audience, Content. No RPC change. Add the 5 person suppression to Reach, which the hub lacks today | Yes (frontend) |
| UX-08 | Discover | **Refine** (nav, copy) + **Correct** (For you) + **Build** (People grid, Topics grid) + **Complete** (data) | Tabs already read For you · People · Topics. For you shows posts as a square tile grid with a creators rail mixed in. People is a list, with the reason "Posts about X". Topics lists 17 legacy chips with no search | For you: real post cards, no creators rail. People: 2/3/4 column grid card (cover, picture, name, posting topics, value statement, reason, Follow). Topics: searchable grid. A migration for the 22 topics in Discover and the People reason and posting topics | Frontend part yes; the 22 topics need the migration and an active taxonomy version |
| UX-09 | Discover fallback | **Correct** | Root cause confirmed (section 5) | Eligibility fix in `app_discover_feed`, `app_discover_empty_reason`, `app_discover_content`; truthful empty state | Yes (migration plus frontend) |
| UX-10 | Post views and metrics | **Refine** (3 of 4 exist) + **decision** (qualified viewers) | People reached and engaged (`app_post_insights_detail`), returning audience (two definitions), a card view count at 5+ viewers behind `post_viewer_counts` (off). No identifiable viewer list exists anywhere | Relabel, one definition of returning. Qualified viewers need a privacy decision (section 6) | Relabel yes. Card counts: **done on Production, Dec 5** (`post_viewer_counts` on, acceptance passed) |
| UX-11 | Follower and following lists | **Activate** (own) / blocked (others) | `followLists.tsx` and `app_member_follow_list` on Production. Own lists work whatever the switch. Others' lists need `follow_lists_public`, off | Others' lists need one Privacy Notice line about who follows whom (DD-09; notice 1.1 has none). Then the switch | Own: already live. Others: Privacy Notice 1.2-interim **approved Dec 5**, published in the release; `follow_lists_public` on once 1.2 is required |
| UX-12 | Profile Reposts | **Activate** | "Reposts" tab, attribution, visitor rules, idempotent repost awards, all on Production. Switch `profile_reposts` off; notice 1.1 covers it | Confirm 1.1 is required, founder turns `profile_reposts` on, visitor smoke test | **Done on Production, Dec 5** (`profile_reposts` on, acceptance passed) |
| UX-13 | Connection Score alignment | **Reconcile** + **Correct** (presentation) | Section 4 | Presentation only, no formula change; **founder decision** on the post-level figure | Yes (frontend) |

## 2. Activate now (switches only, no code)

Each is the founder's audited Control Center step with a reason, once Privacy
Notice 1.1-interim is confirmed as required (an SQL Editor step with no record in
the repository; the Control Center shows "published and required"):

1. `profile_reposts`: UX-12.
2. `profile_covers`: UX-05 (then the phone check: output ≤ 300 KB, no EXIF, a removed file gone within 15 minutes).

Already live: your own follower and following lists (UX-11).

**Done, December 5, 2026 (D9).** The founder confirmed Privacy Notice
1.1-interim as required, turned on `profile_covers`, `profile_reposts` and
`post_viewer_counts` in Control Center, and ran the Production acceptance: all
four functional acceptance checks passed (the phone check in
`PRODUCTION-VERIFICATION.md` section 2). These checks are not repeated in the release
acceptance.

## 2a. D4 Production verification (complete, December 5, 2026, 19:10 UTC)

* Rewards consolidated: handover recorded December 5, 07:42 UTC. Loyalty
  `loyalty-eb2-a` in force: base 4, Boost +4, Boost Plus +10, no base or
  ordinary caps, weekly consistency bonus budget 100, 25 earning creators,
  336 h replacement cooldown. Rewards and emergency pauses off, no emergency
  ceilings. The approved economic configuration is active.
* Referrals: the legacy rule table still holds 100 / 20 / 20. It is consulted
  only before the handover and is left unchanged as history. After the handover
  `sim.award_core` sends both referral kinds to `sim.referral_award`
  (20270117000000), which writes a fixed 10 points per joiner (qualified:
  reward-eligible, pending review; own audience: recognized), with no volume
  caps and no separate recognition (`supabase/tests-local/670_rewards_settlement.sql`
  checks both at 10). The ledger has no post-handover referral award yet:
  **observation item, not a release blocker**.
* Switches on: `profile_covers`, `profile_reposts`, `post_viewer_counts`,
  `creator_profiles`, `reading_sessions`, `clique_loyalty`, `goal_discover`,
  `member_preferences`, `focus_areas`, `progression`. Taxonomy `tx-0.2` active, so
  the 22 topics need no further activation. `follow_lists_public`, advertising,
  content classification, the real AI provider and the weighted Connection
  Score stay off.
* Policies required: terms 1.0, privacy 1.1, standards 1.0, rewards 1.2 (all
  interim). Next: privacy 1.2 and rewards 1.3 together (verification section 4).
* Reading: the setting says `reading-v1`; `reading_rules_current()` reads
  `reading-v2` (photo 2 s, text 3 to 10 s, 50% visible, 20 sessions, 30 s
  window). `reading-v3` replaces it through the setting, before or after the
  handover.
* Migrations: latest 20270117000000, 73 applied.
* Baseline kept for comparison after `reading-v3` (verification section 4).

## 3. UX-01: consumption qualification

### What happens today (diagnosis)

Not a code defect: the session logic does what the rules say. The rules are too
permissive for "intentional consumption". `reading-v1` is `reading-v0`'s
illustrative values, approved provisionally on Dec 5 (D4). Once the handover is
recorded the server reads `reading-v2`: the same thresholds, with the
concurrency limits raised to 20 sessions. The repository has no record of which
switches were turned on Dec 5; the diagnosis holds under either version.

| Factor | Today | Effect |
|---|---|---|
| Photo threshold | 2 s | A photo qualifies about 3 s after it is half on screen (1 s before a session starts, then 2 s) |
| Text threshold | words ÷ 5, between 3 and 10 s | A short post qualifies in about 4 s. Even a 1,000 word post needs only 10 s |
| "Active" | Any scroll, tap, key or focus change makes every visible post count for the next 30 s | The tap that opens Home, or the scroll that brings a post into view, counts as attention |
| Visible | Half of the post | A post half-visible at the edge of the screen counts |
| Several posts at once | Every post on screen counts in parallel (3 under `reading-v1`, 20 under `reading-v2`) | Opening Home can qualify 2 or 3 Clique posts together in about 4 s |
| Passes add up | A session stays open while the card is mounted; every on-screen stretch adds up, for up to 30 minutes | Scrolling past the same post a few times adds up to the threshold |

That is exactly the reported behaviour: posts from Clique creators earn points
almost as soon as they appear. Background tabs, a locked phone, the member's own
posts, repeats (once per member and post, ever) and blocked or hidden creators
are already handled correctly.

### Proposed rule `reading-v3` (for approval)

| Format | Qualifies when | Today |
|---|---|---|
| Text | Estimated reading time at 5 words a second (300 a minute, a quick but real pace), at least **4 s**, at most **60 s** (the 10 s ceiling goes) | 3 to 10 s |
| Photo | **5 s**, or the caption's reading time if longer (same formula, at most 60 s) | 2 s |
| Video | Unchanged: half of the duration, at least 5 s, at most 30 s of playback | same |
| Passing impression | Never | |
| Repeat | Once per member and post (unchanged) | |
| Likes and comments | Never required (unchanged) | |

Counting rules (client and server):

1. **One post at a time.** Only the post most in view counts (the one covering
   the most of the screen's middle band). The server credits each second of real
   time to at most one post per member, so a modified client cannot count
   several posts in parallel either.
2. **Settled, not scrolling.** Time counts only while the feed is still or
   moving slowly (less than about a quarter of the screen per second). Rapid
   scrolling never counts.
3. **No adding up glimpses.** An on-screen stretch shorter than 1.5 s is
   discarded. Coming back to finish a post still adds up, which keeps the rule
   fair to real readers.
4. **More of the post visible:** 60 % of the post (was 50 %), or filling half
   the screen for a post taller than the screen (unchanged).
5. **Activity:** unchanged at 30 s, so a long post can be read without
   touching the screen. The settled rule, not the window, now stops passing
   impressions.
6. Unchanged: the page must be visible (no background tab or locked phone),
   own posts never count, Clique eligibility, the post page path (opening a
   post and staying on it counts), keyboard and screen reader focus.

What it means:

* A photo needs at least about 6 s of settled viewing (1 s before counting, then
  5 s); a 100 word post 20 s; a 300 word post or longer 60 s.
* Fast scrolling, a glance on opening Home, or several posts at once never
  qualify.
* Members who keep up with their Clique still earn 4 points per post, with no
  like or comment.
* Fewer awards per session for skimming members. The actual drop is measurable
  after the change from `sim.reading_qualifications` (count per member per day,
  before and after).
* Time is a proxy for attention, not proof of understanding. These rules make
  passing impressions impossible, not reading provable.

Implementation: one migration (rule `reading-v3` with the new values, a
`min_stretch_ms` 1500 column, the caption-aware photo time in
`sim.reading_required_ms`, the per-member real-time credit check in
`sim.reading_session_apply`, and `reading_settings` moved to `reading-v3`),
plus `readingSession.ts` and `ReadingTracker.tsx` for the client rules.

**Approved as D1 and built** (migration `20270118000000_reading_v3.sql`, held
from member Production until its own release). The rule is in force before
and after the handover; sessions already open keep their own rule. Video
sessions are unchanged and not part of the one-post-at-a-time credit (a video
playing while a text post is on screen keeps its own threshold).

**Rewards Rules: a new version is needed (1.3-interim).** Rewards Rules
1.2-interim section 5 states the old numbers (half visible; text 3 to 10 s;
photo 2 s), and its section 11 says a threshold change gets a new version,
announced before it takes effect, accepted before continuing. Editing the
published 1.2-interim text in place would change what members accepted, so it
is left as it is until the founder approves 1.3-interim, published together
with the member Production release of `20270118000000`. Proposed section 5
(the only change; the video row and the notes stay):

> A qualified view means the post was on your screen while you were using
> Splitpost and not scrolling quickly past it, with at least 60 % of it
> visible (or, for a post taller than your screen, filling at least 60 % of
> the screen), for at least:
>
> | Post | Time needed |
> |---|---|
> | Text | Your reading time at 5 words a second, at least 4 seconds and at most 60 seconds |
> | Photo (one or several in a post) | 5 seconds, or the caption's reading time if that is longer (at most 60 seconds) |
>
> * Only one post counts at a time, and a glance of less than 1.5 seconds
>   doesn't count. Coming back to finish a post still adds up.

No in-app copy states the thresholds (the post viewer count's "half the post
for 2 seconds" is the separate, never-rewarded view count and is unchanged).

### Existing balances and containment

* Awards issued so far were issued under the rules in force (D4) and stay.
  Nothing is reversed or reset.
* Points are simulated and the first settlement closes on January 1 (Toronto).
  The rule can change well before then, so **no containment pause is
  recommended**.
* If the founder wants it stopped sooner: the narrowest lever is the loyalty
  emergency control's earning pause (`sim.loyalty_emergency`). It stops new
  loyalty awards only, creates nothing pending and touches no balance, follow,
  Clique or post. Turning `reading_sessions` off would also stop video loyalty
  and is broader than needed.

## 4. UX-13: Connection Score reconciliation

Today there are two figures, and one of them carries two names:

| Figure | What it is | Where |
|---|---|---|
| Member lifetime points | Since the consolidation (F1), the lifetime Connection Points, loyalty included; never reduced by settlement | With `rewards_consolidated` on, every surface already says "Connection Points" (Home card, My Split hero, profiles), tested as "never a competing Connection Score". With it off (legacy mode), surfaces still say "Connection Score" with levels |
| Post Connection Score (UX-45) | A weighted sum per post (save 2, meaningful comment 3, video watch 3, repost 5, verified share 5), shown from 5 contributors; never points, never ranking. Switch `post_connection_scores` | Post cards and Post Insights |

Recommendation:

1. **One member-facing name: Connection Points.** Already true once
   `rewards_consolidated` is on, so no code change: the remaining "Connection
   Score" wording disappears with the consolidation, which the founder already
   approved. No formula change.
2. **The post figure becomes connection intelligence, not a second score.**
   Retire the weighted number from member view. Show the author, in Post
   Insights only, "N meaningful connections": the distinct members who saved,
   commented meaningfully, watched, reposted or shared. That count is already
   returned (contributors), with the same 5 person privacy threshold. Nothing on
   public cards. The weights stay in the database untouched, for the author's
   breakdown and for later.
3. **Loyalty Boost stays a status** (Boost, Boost Plus per Clique creator),
   never a number.

Founder decision: approve 2 (retire the weighted post score from member view in
favour of the contributor count). 1 and 3 are presentation corrections within
the approved model.

## 5. UX-09: Discover fallback root cause

Both Discover modes admit only posts whose legacy `posts.topic` joins
`social.topics`:

* `goal_discover` off (Production): `app_discover_feed` (20261231900000:225,
  `s.topic is not null`; join at :262).
* `goal_discover` on, member without signals: `app_discover_for_you` falls back
  (20270117000000:712, :724) to the same function.
* Only the ranked branch for members with declarations admits subject-only
  posts (`discover.rank`, 20270117000000:507).

So a post without a legacy topic is invisible to every member without
preferences. That covers a post whose creator skipped the optional topic, one
with a subject that has no legacy slug (relationships, career, growth, community,
stories), or one where the post-publish topic call failed. In a small pilot
where members follow most creators, and with the 30 day window, that leaves
nothing.

Classification: **incorrect filtering** (live today), with **taxonomy
compatibility** as a latent second cause once `creator_profiles` is on. It is
neither a preference configuration problem nor, as far as the code shows, a
genuine absence of content.

Excluding posts with no topic at all was a deliberate rule (20261203000000:
"never ... uncategorized posts"). Posts with a creator subject but no legacy slug
are the compatibility defect and are corrected without a decision. Admitting
uncategorized posts for members without preferences is recommended (it is what
keeps a small pilot's Discover from being empty) but reverses that rule: founder
decision 8.

Fix: one migration making eligibility "a legacy topic, or an accepted creator
subject, or (if approved, for the no-preference fallback) no topic at all" in
`app_discover_feed`, `app_discover_empty_reason` and `app_discover_content`, with
`discover.creator_subjects` gated on `creator_profiles` instead of
`goal_discover`. On the client, `RankedForYou` uses the empty reason, and the
empty state no longer says "match what you chose" to members who chose nothing.
Visibility, moderation, blocking and the existing eligibility controls are
unchanged.

## 6. WP5 details

### UX-06 accuracy against the active rules

The rules depend on two founder steps the repository cannot confirm: whether
the handover is recorded, and whether `loyalty-eb2-a` was put in force
(`ops.set_loyalty_config`). Until both happen, `loyalty-v0` (a 1.5x / 2x
multiplier) and the legacy 100 point referral are what the server applies, and
the approved four step copy is not true.

With `clique_loyalty` on and `loyalty-eb2-a` in force (Rewards Rules 1.2-interim):

| Approved line | Accurate? |
|---|---|
| Earn 4 points for each qualifying post you read, watch or view | Yes ("qualifying" carries: a new post from a Clique creator holding an earning slot) |
| Keep up with your Clique every week to earn bonus points | **Not quite.** The bonus is per creator: view at least half of that creator's posts in a week to build Boost, then earn +4 per post (Boost) or +10 (Boost Plus). The first week earns no bonus |
| Earn 10 points for every qualifying referral | Yes after the handover (reviewed before it counts) |
| No need to like or comment to earn | Yes after the handover |

Proposed step 3 wording, the same length: **"Keep up with each creator in your
Clique every week to unlock bonus points."** The referral value is read from the
server's schedule, not written into the copy.

### UX-10 privacy

* Privacy Notice 1.1-interim: viewing signals are used "only to decide whether
  a view qualified. They are not used for ads, Discover, Home, creator insights
  or anything else." So **qualified viewers cannot be shown to creators** without
  a founder privacy decision and a new notice version. Recommendation: leave
  them out of this release; People reached, People engaged and Returning
  audience answer the creator's questions without them.
* No identifiable post-viewer list exists in any screen or function, and the
  notice says "Nobody sees who viewed a post." Recommendation: keep it that way.
* The post card view count (5 or more viewers) is covered by notice 1.1 and is
  one founder switch (`post_viewer_counts`).

## 7. Founder decisions

1. UX-01: approve rule `reading-v3` and the counting rules (section 3).
2. UX-13: retire the weighted Post Connection Score from member view in favour of "N meaningful connections" for the author.
3. UX-06: approve the corrected step 3 wording; confirm `loyalty-eb2-a` is in force and the handover recorded.
4. UX-11: a Privacy Notice line for others' follower and following lists, or keep them own-only.
5. UX-10: confirm qualified viewers stay out of creator analytics (recommended).
6. Switches (Production activation): `profile_reposts`, `profile_covers`, `post_viewer_counts` (**done Dec 5, accepted**); and `creator_profiles`, which brings the 22 topics to publishing and Discover once its consent and notice conditions are met (release package, line 132).
7. Consolidated design approval (`previews/`).
8. UX-09: admit uncategorized posts to For you for members without preferences (recommended).

## 8. Shortest path to Production

Each code step goes through the existing flow: PR into `staging` (six checks,
squash), staging acceptance, then the release PR into `main` (which deploys the
member frontend) and, for a migration, the member Production apply workflow.

| Step | Contents | Waits on |
|---|---|---|
| A. Done Dec 5 | Switches `profile_reposts`, `profile_covers`, `post_viewer_counts` on; Production acceptance passed | Complete |
| B. Frontend release 1 | UX-04 (done), UX-02 and UX-03 composer and topic sheet, UX-06 points, UX-07 Insights, UX-10 relabel, UX-08 For you post cards, People grid (bio or "why follow" as the value statement, covers once on), Topics grid, all Discover copy | Design approval |
| C. Migration 1 | UX-01 `reading-v3` and the server real-time credit check; UX-09 eligibility; the 22 topics in Discover; People posting topics and reason | Decisions 1 and 8 |
| D. Frontend release 2 | UX-01 client counting rules (ships with C) | C applied |
| E. Activation | `creator_profiles` for the 22 topics in publishing and Discover (its consent and notice conditions), `loyalty-eb2-a` in force if not already | Founder |

A, B and C can run in parallel. B does not wait for C: every new screen falls
back to what Production already serves (17 legacy topics, the current reasons).
