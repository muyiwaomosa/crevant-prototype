# UX-45: Post Connection Score (assessment)

SP-UX-002, read-only assessment, December 2, 2026. P1, pilot intelligence.
Baseline: `origin/claude/sp-ux-002-assessment` (Production schema to
`20261231600000`, rule version `gam2-v1`, rewards **paused**). Nothing was
changed: no app code, migration, database or setting.

**Founder concept.** Each post gets its own Connection Score: the meaningful
engagement and contributions it *generated*. This is distinct from the member
Connection Score, which counts contributions a member *made*. It counts
legitimate engagement only, credits the original post (including engagement
that arrives through reposts), ignores the Clique ×5 and every earning cap,
works while rewards are paused, follows reversals, moderation and integrity
decisions, never counts the author, and is **not** a currency: no points, no
rewards, no ranking of Home or Discover.

## 1. Summary

* **The ledger can't be the source.** While paused, `sim.award_core` returns
  before writing anything (`20261230000000:396`). There's no ledger row, no
  `sim.unrewarded` row, no verified share (the verification trigger fires
  only on those inserts, l.1090-1093), and video sessions that reach 90 % end
  as `not_qualified` (l.966-971). The ledger also ignores undo: an unsave or
  unrepost keeps its award (`repost-reversal-economics.md` section 2). Every
  contribution can be **derived from the social tables**, using the award
  rules but applied to current state.
* **Proposal.** Post CS = the sum, over distinct eligible members other than
  the author, of **fixed Post Connection Score weights** (save 2, meaningful
  comment 3, qualified video watch 3, repost 5, verified share 5; the same
  numbers as today's gam2-v1 base points, but defined inside the post score
  function and never read from `sim.point_rules`, the active rule version,
  Clique multipliers, earning caps, financial eligibility or the rewards pause;
  founder decision Dec 2) for each action they currently have on the post,
  once per member per action, over the post's lifetime. Likes count 0.
* **Build.** Compute it on read with a batch SQL function, like
  `app_post_viewer_counts`. One small, non-economic migration (**M6b**) with
  a `post_connection_scores` switch, created off. About 4.5 engineering days.
* **Launch (Dec 23).** The author sees the score and a breakdown in Post
  Insights. The public card indicator ships behind the switch and is turned
  on after notice v1.1, with a new line, is in force.

## 2. Data availability, per contribution type

| Type | Recorded independently of the ledger | Applying the award's eligibility | Reversal reflected? |
|---|---|---|---|
| Save | `social.saves (member_id, post_id, saved_at)`, PK per member and post; index `saves_by_post` | Once per member and post (PK); exclude the author; ineligible contributors (below) | **Yes, current state.** An unsave deletes the row; a redo is the same single row |
| Meaningful comment | `social.comments`; `comments_live_by_post` | `social.meaningful_comment(body)` (≥ 20 visible characters). Duplicate: the award excludes a comment when the same member wrote a comment with the same `sim.normalized_text` in the `duplicate_window` (7 days) before it, on any post, deleted or not (`capture_connection`, l.545-555). Reproduce that with `comments_by_author`. Count **at most once per member per post** (as the ledger does) | **Yes.** A deletion or moderator hide sets `deleted_at` (a hide sets `hidden_at` = `deleted_at`); filter `deleted_at is null`. If only one of a member's two eligible comments is deleted, the other still counts |
| Repost | `social.reposts (reposter_id, post_id)`; `reposts_by_post`. `social.repost_firsts` keeps the first time (history only) | `app_repost` refuses your own post. Once per member (PK) | **Yes.** `app_unrepost` deletes the row. Use `reposts`, never `repost_firsts` |
| Verified external share | `sim.share_links (member_id, post_id, token)` and `sim.share_opens (token, opener_id, opened_at)`. The *verification* exists only as a ledger or unrewarded row, so **none exist while paused** | Derive it: sharer S ≠ author; an opener O ≠ S and ≠ author who, **after** `opened_at`, has a current eligible save, meaningful comment, repost or qualified video watch on the post (`sim.share_verification`). Credit S once per post | **Yes, if derived** from the opener's current contributions. Needs an index on `share_links (post_id)` |
| Video watch-through | `sim.video_sessions (member_id, post_id, duration_ms, covered, outcome)`; indexed only by member | `duration_ms ≥ video_min_seconds × 1000` (10 s), and the merged `covered` length ≥ ceil(`duration_ms` × `video_required_share`) (90 %), from the intervals and **not** from `outcome` (which reads `not_qualified` while paused). Exclude `outcome = 'artificial'`. Once per member (while paused there can be several sessions: count distinct members) | Not reversible by design (a watch can't be undone). Needs an index on `(post_id)` |
| Like | `social.likes` | Earns 0 (`gam2-v1`); never verifies a share | Unlike deletes the row |
| Share tap (no open) | `social.shares` (append-only) | Earns 0; it's a tap, not a completed share | n/a |
| View / open | `social.post_views`, `social.post_opens` | Not a contribution: they feed viewer counts only | n/a |

**Contributor eligibility (applies to every type).** A contribution counts
only if the contributing member currently has a complete profile, active pilot
access (or is the official account), has no active `suspension` in
`ops.enforcements` (with no lift), and there's no block either way between
them and the **post author**. That's `social.visible_members` evaluated from
the author's side instead of the viewer's, so the score is the same for every
viewer. A restriction (no posting, commenting or reposting for 1 to 30 days)
blocks new actions but keeps past ones, so it removes nothing.

**Post eligibility.** Only live posts (`deleted_at is null`; a moderator's
hide also sets it). A hidden post has no score, and a restore brings the score
back, because nothing is stored.

**Integrity.** `sim.integrity_flags` are "a question, not a decision"
(table comment), so a flag alone excludes nothing. Integrity *decisions* are
`sim.award_holds`, which are per ledger row and only for economy awards, so
none exist while paused. A founder exclusion would need its own small table
(`ops.post_score_exclusions (member_id, post_id null, reason, by, at)`,
append-only with lifts). I recommend it, with a lift, for removing a member's
inflated contributions without suspending the account. The alternative is to
rely on suspension only.

**`analytics.events`** has every action and its undo (`post_reposted`,
`post_unreposted` and so on), whatever the points. It's the history source for
founder time series. The score itself reads current-state tables, which are
authoritative and already reflect undo.

**Two incidental findings (no change proposed here).**
`public.app_post_insights_detail` counts `verified_shares` from ledger and
unrewarded rows, so it reads 0 while paused. `social.post_viewer_counts`
counts a video session only by `outcome`, so a viewer whose watch-through
reached 90 % while paused isn't counted unless they also viewed or opened the
post (they normally have).

## 3. Proposed calculation (for founder approval)

```
Post CS(p) = Σ over members m ≠ author(p), m eligible:
     w(save)                [m has a current save of p]
   + w(meaningful_comment)  [m has ≥ 1 live, meaningful, non-duplicate comment on p]
   + w(video_completion)    [m has a qualified watch-through of p]
   + w(repost)              [m currently reposts p]
   + w(external_share)      [m's share link for p was opened by another eligible member
                             who then made a counted contribution above, and it still stands]
w(a) = fixed post-score weight: save 2, comment 3, video 3, repost 5, external_share 5
       (constants in the function; independent of sim.point_rules, rule version, Clique, caps, pause)
```

| Element | Recommendation | Why |
|---|---|---|
| Weights | Active rule version's **base** points (gam2-v1: save 2, comment 3, video 3, repost 5, verified share 5), applied to all contributions | It matches the Rules members know. Per-contribution historical versions aren't recorded outside the ledger. gam2-v2 keeps the values, so nothing moves. A future change of values re-weights every post at once, uniformly (state this) |
| Clique ×5, daily 200, per-action counts, 100 per creator | Ignored | Founder principle: the score measures the post, not earnings |
| Once per member per action | Yes. A member's maximum on one post is 2 + 3 + 3 + 5 = 13, plus 5 as a verified sharer = **18** | This is the only per-member cap needed. No further cap, because it's already bounded |
| Likes | **Excluded (weight 0)**; they stay visible as the like count | They earn 0 under the Rules, cost one tap and don't verify shares. A token weight would make the score drift toward like volume, the thing "meaningful" is meant to exclude |
| Reposts and distribution | Credit the original. `social.reposts` has no parent-repost column: a repost from a repost card is a row on the original `post_id`, and engagement through any repost card lands on the original. Chains are therefore attributed by construction | Matches "credited to the original post" |
| Author | Never counted, in any role (contributor, sharer, opener) | No self-inflation |
| Reversals | Current state: unsave, unrepost, comment deletion or hide, a block, a suspension, a post hide all remove the contribution; a redo restores it once | "Respects reversals" (unlike the gam2-v1 ledger) |
| Window | **Lifetime** of the live post | It's the post's lasting record. A rolling figure would fall over time, look like a loss and invite reposting games. Insights can add "last 7 days" later from `analytics.events` |
| Contributors | Also return `contributors` = distinct members contributing > 0 | Needed for the privacy threshold (section 5) |

**Repeated actions (exact treatment).** Each indicator above is a yes-or-no
per member and action, evaluated now. Repetition can't add anything:

| Repetition | Recorded as | Counts |
|---|---|---|
| Save, unsave, save again | One row in `saves` (PK), deleted and reinserted | 2 while the row exists, 0 while it doesn't; never 4 |
| Several comments by one member on the post | Several `comments` rows | 3 if **at least one** is live, meaningful and not a duplicate; otherwise 0. Never 6 or more |
| Repost, undo, repost again | One `reposts` row (PK), deleted and reinserted | 5 while it stands; never 10 |
| Several video sessions or watches | Several `video_sessions` rows | 3 if **any** non-artificial session reached 90 % (duration ≥ 10 s); never more |
| Several openers of one member's share link, or several links | One `share_links` row per member and post | 5 once per sharer per post |
| Like, unlike, like again | `likes` | 0 in every case |

**Unique meaningful contributors (author-only, Post Insights).** This
separates breadth from depth: a score of 20 from 10 savers is broad; 18 from
one member doing everything is deep.

* **Definition.** The number of distinct eligible members other than the
  author with at least one counted contribution above: a current save, a
  counted meaningful comment, a qualified watch-through, a current repost, or a
  verified share as the sharer. Likes, views, opens and share taps alone don't
  qualify. It's the `contributors` figure the score function already computes
  for the public threshold. Insights also shows the ratio "score per
  contributor" (depth).
* **Threshold.** Shown, with the breakdown, only when the post has ≥ 5 unique
  viewers (the existing Insights suppression, `social.post_insights_detail`).
  A count of 1 or 2 is then one figure among at least 5 viewers.
* **Identities.** Never returned: counts only, no ids, names or lists, as in
  every Insights figure.
* **Data.** Fully supported by existing tables (section 2). No new tracking,
  no new column and no client event. The only additions are the two indexes
  and the function in M6b.

**Example 1, a text post by A.** B saves (2), comments 26 characters (3) and
reposts (5) = 10. C saves (2) and comments "Nice!" (under 20 characters, 0) =
2. D likes it (0). A replies in the comments (author, 0). Score **12**, from 2
contributors. B has A in their Clique: still 10, not 50.

**Example 2, a repost chain on video V (60 s) by A.** B reposts (5). C sees it
on B's repost card, watches 56 s, 93 % (3), and reposts (5). D sees it on C's
repost card and saves (2). B also shares a link outside Splitpost. E opens it
signed in, then saves (2), which verifies B's share (5). F scrubs to the end
(coverage 20 %, 0); G's session is flagged `artificial` (0). Every row is on
V's `post_id`: 5 + 3 + 5 + 2 + 2 + 5 = **22**, from 4 contributors (B 10,
C 8, D 2, E 2). The same holds while rewards are paused.

**Example 3, reversals.** Start from example 1 (12). B undoes the repost
(−5 → 7). A moderator hides B's comment (−3 → 4). C is suspended (−2 → 2).
B reposts again (+5 → 7, once). B unsaves and saves again (unchanged, 7). C's
suspension is lifted (+2 → 9). Separately, B pastes the same 26-character
comment on another post within 7 days: it counts there for nothing (a
duplicate).

## 4. Computation approach

**Recommended: computed on read.** A maintained counter would need writes in
the save, comment, repost, video, share, block, enforcement, moderation and
rule-version paths. Several of those share transactions with `sim.award`, and
each would be a regression risk to the award path. Reading changes nothing,
writes nothing, and can't drift.

* `social.post_connection_scores(p_posts uuid[])`: security invoker, server
  only, returns `(post_id, score, contributors, saves, comments, videos,
  reposts, verified_shares)`. It's shaped like `social.post_viewer_counts`: one
  CTE per type, filtered by `post_id = any(p_posts)`, joined to the
  author-side eligibility, with the fixed weights as constants in the function (changing them is a separate, documented founder decision).
* `public.app_post_connection_scores(p_posts uuid[])`: at most 100, the
  caller's visibility rules (as in `app_post_viewer_counts`), returning
  `(post_id, score)` only, and only when `contributors ≥ 5`. Another member's
  post is returned only while `post_connection_scores` is on.
* `public.app_post_insights_detail`: add a `connection` object (total,
  contributors, and count and points per type, never a member id) for the
  author, under Insights' existing suppression below 5 unique viewers.
* **Feeds.** One batch call per page of visible cards, fetched alongside the
  viewer counts. Indexes to add: `video_sessions (post_id)` and
  `share_links (post_id)`. The rest exist. At pilot volume (a few hundred
  members), 30 posts take a few milliseconds. Check with `EXPLAIN` on staging.
* **Migration.** Yes. Use its own migration, **M6b**, at the next free
  timestamp after M5 (`20261231800000`) and M6. It's not economic and reads
  `sim.*` without writing, so it shouldn't ride with M5. I recommend **not**
  folding it into M4, so M4's staging verification (Dec 8) isn't reopened.
  Fold it into M4 only if M4 hasn't reached staging when this is approved. It
  widens the `ops.feature_switches` check with `post_connection_scores`,
  created **off**.

## 5. Privacy

| Risk | Example | Mitigation |
|---|---|---|
| A small total reveals actions | 5 = a repost or a verified share; **2 = a save, and saves are private** ("Private to that member", `social.saves`) | Public figure only at **≥ 5 distinct contributors**; below that, nothing is shown (never 0) |
| Differencing over time | Watching 40 become 42 after a friend says they looked | Inherent in any live aggregate. Accept it at ≥ 5 contributors and say it in the notice. No banding at pilot scale |
| Author learns of single saves | Score 2, contributor 1 | The author sees the score and breakdown when the post has ≥ 5 unique viewers (the Insights rule), so a single action is among at least 5 people. Never who |
| Read as points | "Connection Score" next to a member's CP | No "CP", no "+", no "points" wording (section 6) |

**Notice.** Public display needs a line: the score discloses aggregate saves,
which are otherwise private, and verified shares. Draft for notice v1.1
(section 5, beside N13 view counts): "Signed-in members who can see a post see
its Connection Score, a total of the saves, meaningful comments, video
watch-throughs, reposts and verified shares it received, once at least 5
different people have contributed. Nobody sees who contributed, and it isn't a
reward." Add it to "What changed" too. The drafts aren't published, so this
costs one round of counsel review, not a second acceptance round.

**Switch.** `post_connection_scores` mirrors `post_viewer_counts`: off; the
author's own data always available (subject to the threshold); the founder
switches it on with a recorded reason after v1.1 is in force. The two can be
turned on together.

## 6. Presentation constraints (for design)

* A compact, branded indicator, visually distinct from the member score chip
  (its own glyph and no CP unit). It sits in the card's meta area, near the
  viewer eye, **not in the action row**, so it doesn't read as a button or a
  reward for tapping.
* The same figure on the original card and on every repost card: the repost
  card shows the original post's score.
* No figure below the threshold; never "0". It's not tappable for others; for
  the author, tapping opens Post Insights → Connection.
* **Refresh.** It's a post metric, not part of the shared points store
  (`ConnectionProvider`). Re-read the post's score after the viewer's own
  confirmed save, comment, repost or watch-through on that card, and on card
  re-render or feed refresh. No realtime and no polling. No optimistic "+2",
  which would imply points.
* Accessible name: "Post Connection Score 42". No animation of the number.
* Never used by Home or Discover ordering (acceptance check below).

## 7. Dependencies, risks, acceptance, effort, schedule

**Dependencies.** The M2/M3 viewer-count pattern and Insights detail
(present). The notice v1.1 line (level 3) before the switch goes on. Optional
`ops.post_score_exclusions`. None on M5 or rewards being unpaused.

**Regression risks.** Feed latency (one more batch RPC; can be merged into the
viewer-count call later). Leaking saves below the threshold. Confusion with
CP. The video coverage arithmetic diverging from `app_video_session_report`
(share one helper). A ranking function starting to read the score.

**Acceptance criteria (staging, rewards both paused and unpaused).**
1. Examples 1 to 3 reproduce exactly. The score is identical paused and
   unpaused, and with the Clique and caps on or off.
2. The author's actions, likes, short or duplicate comments, sub-90 %, sub-10 s
   and `artificial` watches add 0.
3. Unsave, unrepost, comment deletion or hide, a block, a suspension: the score
   drops on the next read; a redo restores it once.
4. A verified share is derived with no ledger row while paused.
5. Switch off: others get nothing; the author's Insights show it (≥ 5
   viewers). Switch on: shown only at ≥ 5 contributors, identical on original
   and repost cards.
6. No member id in any output. No writes to `sim.*` or the ledger (pgTAP).
7. pgTAP: Home, Discover and resurfacing functions don't reference
   `post_connection_scores`.
8. `EXPLAIN` for 100 posts within budget on staging.
9. Repeated actions (the table in section 3) each add their weight at most
   once: save/unsave/save = 2, three comments = 3, repost/undo/repost = 5, two
   qualified watches = 3, any number of likes = 0.
10. Unique meaningful contributors in Insights: example 1 = 2, example 2 = 4,
    example 3 at its end = 2. Suppressed below 5 unique viewers. Likes or views
    alone never count. No member identity in the output.

**Effort.** SQL, indexes, switch and pgTAP: 2 days. Insights section and
client indicator: 1.5 days. Staging QA: 1 day. About **4.5 days**.

**Schedule.** Dec 8 verification is for M4/M5 and Package A; adding this to
them risks that date. Plan: approval by Dec 4; build Dec 9 to 12 after the
Dec 8 gate; staging Dec 15; included in Dec 17 to 19 acceptance. The Dec 23
launch is unaffected if it slips, since it is additive and switched.

**Recommendation.** Approve the calculation in section 3 (base weights,
current state, lifetime, likes excluded, ≥ 5 contributors for public
display), the repeated-action rules, and unique meaningful contributors
in Insights. Build it as M6b. At launch, compute it and show it to authors in
Post Insights, with the contributor count and the breakdown. Keep the public card indicator behind `post_connection_scores`
(off) until notice v1.1 with the new line is in force, then switch it on
alongside view counts.
