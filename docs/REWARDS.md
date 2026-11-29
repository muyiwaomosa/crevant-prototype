# Contributions and rewards (IP-6): review guide

Migration: `supabase/migrations/20261205000000_rewards.sql` (merged, PR #110). Everything is **simulated**: no money is collected, held or paid, Connection Points have no cash value, and all of it lives in the `sim` schema, apart from `intent` and any future `finance`.

| Capability | How | Requirements |
|---|---|---|
| Connection Points | One append-only ledger (`sim.points_ledger`), one platform-wide balance per member, awarded only by server triggers on the authoritative tables | RWD-01, RWD-05 |
| Approved point table (D6) | Versioned (`sim.point_rules`, `d6-v1`): meaningful comment 2, save 2, repost 5, external share 5, qualified referral 100; follow, Clique, like and advertising 0. Every entry names its rule version | RWD-02 |
| Recognized versus redeemable | Only qualified referrals are redeemable (financially eligible, simulated). Everything else is recognized contribution | RWD-02, founder decision |
| No rewards for consuming ads | `ad_view` is 0 and awards nothing | founder decision |
| Qualified referrals | A member who joined through someone's referral link (first touch), confirmed adult, verified email, then makes their own first follow. Never self, once per referred member. Held for the founder's review | RWD-04, GOV-C07 |
| Integrity | One award per source (dedup key), never for your own content, daily caps per action, monthly budget for redeemable points, a pause switch, reversals as new rows (a deleted comment reverses its points) | RWD-06, RWD-12 |
| Simulated pool | Simulated net revenue: content-associated ads split 40% creator, 20% fan rewards pool, 40% Splitpost (whole cents; the three always add up); general feed ads 100% Splitpost. Recorded by the founder until IP-7 records it from campaigns | RWD-07 |
| Valuation | Open pool divided by approved redeemable points outstanding | RWD-08 |
| Simulated month close | Allocates the open pool to approved redeemable points in whole cents and refuses unless the lines equal the pool exactly; one close per month, only after the month ends | RWD-09, GOV-C08 |
| My Split | Overview: recognized, redeemable (approved and waiting), estimated value marked Simulated, the disclosure. History: newest first, with reversals. Opportunities: the referral link | RWD-10 |
| Creator earnings | The creator's simulated share by month on their profile (Money, marked Simulated) | RWD-11 |
| Founder | My Split, "Founder: review referrals and rewards": approve or reject qualified referrals, the simulated reconciliation, record simulated revenue for a month (content advertising names the creator; feed advertising is Splitpost's), and close a finished month | GOV-C07, GOV-C08 |
| Restorations and caps (20261209000000) | A restoration corrects an earlier entry and is not a new contribution, so restored entries don't count toward daily caps. Duplicate prevention, the monthly redeemable budget and the append-only ledger are unchanged | Founder decision |
| Moderation and rewards | Points earned on hidden content are reversed; when the content is restored (by a moderator or a successful appeal) the legitimate points come back as compensating entries, once (`docs/GOVERNANCE.md`) | RWD-12 |

The allocation percentages are kept out of member-facing text by the existing claims guard (`src/public/landing/claims.test.ts`) until the Rewards Rules are legally reviewed; screens say "creator share" and "fan rewards pool".

## Evidence (local)

* Browser journey `e2e/rewards-journey.e2e.cjs` (29 checks): points from real contributions, likes and own content earn nothing, no double award, My Split and History, a reversal, a referral through a real referral link with email confirmation and the referred member's own first follow, founder review, simulated content and feed revenue with the 40/20/40 reconciliation, the referrer's simulated valuation, the creator's simulated share without percentages, the month close reconciling to the cent and only once.

Database suite with `021_rewards.sql` and `170_rewards.sql` (awards once each, own content and likes earn nothing, reversal, append-only, daily caps, pause, ads earn nothing, qualified referral and review, 40/20/40 split adds up, month close reconciles and runs once, My Split and creator earnings), the rollback test `rollback-rewards-test.sh`, unit tests for My Split, History, the founder review and creator earnings.

## Economic transparency

Members are told everything is simulated and how points become eligible. The allocation rules (40% creator, 20% fan rewards pool, 40% Splitpost for content advertising; feed advertising to Splitpost) are enforced and reconciled by the database but stay off member screens until the Rewards Rules are legally reviewed. Once approved, they are shown in My Split; the claims guard (`src/public/landing/claims.test.ts`) is the switch to change.

## Referrals and creators (founder decision, Nov 25)

One identity: creators earn Connection Points as members, under the same
rules. When someone joins through a member's personal link and first follows
another creator, the member earns the qualified referral (100 redeemable
points after founder review). When the person's first follow is the referrer
themselves (their own profile and content), the referrer earns
**recognition** instead: 20 points, never redeemable, at most 5 a day. Either
way it happens once per referred member, only for the direct referrer (no
downstream recruitment rewards), never for yourself, and only for adults with
a verified email.

The 20 points and the limit of 5 a day are **pilot parameters** (founder,
Nov 26), kept until economic validation. They live in the `sim.point_rules`
row for `own_audience_referral` in the current rule version, not in code, so
changing them is a new rule version (an economic change, which needs founder
approval and a reviewed migration) with no code change. Recognition points and
redeemable referral points stay separate: recognition never enters the
redeemable pool or a settlement.

## SP-GAM-002: unified connection and rewards progression (20261230000000)

Migration: `supabase/migrations/20261230000000_connection_progression.sql`.
Staging only for now: **held for member Production**
(`supabase/members-held-migrations.txt`) until the founder approves it there.
Checks: `supabase/tests/046_connection_progression.sql` (staging-safe) and
`supabase/tests-local/400_connection_progression.sql` (behaviour). Staging
rollback: `scripts/db/staging-rollback-connection-progression.sql` (refuses once
any award was written under the new version: fix forward).

**Strategy (founder, Nov 29).** One Connection Points system. The target is a
single 20 CP qualified referral award whose financial eligibility the founder
decides before Production. For compatibility, staging keeps the existing 100
reward-eligible referral award (a rule value in `sim.point_rules`, unchanged)
beside the new 20-point recognition. That is temporary and must not become the
permanent member-facing model. Referral approval stays manual (founder review);
automated qualification is a future direction, not built.

### The recognition schedule (`gam2-v1`, now the active rule version)

| Action | General | Clique (5x) | Daily limit |
|---|---|---|---|
| Like | 1 | 5 | 50 (new, pending founder approval) |
| Save | 2 | 10 | 20 |
| Meaningful comment (20 visible characters) | 3 | 15 | 20 |
| Repost | 5 | 25 | 10 |
| Eligible external share | 5 | 25 | 10 |
| Original post | 10 | none | 5 (new, pending founder approval) |
| Qualified referral (recognition) | 20 | none | follows the referral's own limit (5) |

* All of these are recognition: never redeemable, never in the pool or a
  settlement. The reward-eligible qualified referral (100, pending review) and
  own-audience recognition (20) are carried into `gam2-v1` unchanged.
* `d6-v1` and every historical ledger row are untouched: no repricing, no
  reset, no backfill. Referrals approved before the migration get no
  retrospective recognition.
* Every ledger row names its `rule_version` and whether the Clique multiplier
  applied (`clique`, false for every earlier row).

### Integrity

* **Clique multiplier**: exactly 5x (`sim.connection_rules.clique_multiplier`,
  and each Clique rate is checked to be 5x the general rate), when the post's
  author is in the engaging member's Clique at the time of the contribution
  **and that membership is at least 24 hours old** (`clique_min_age`, default
  pending founder approval). Add, engage, remove earns nothing extra.
* **Self-engagement**: never for your own post.
* **Duplicates**: one award per source key: `like:<member>:<post>`,
  `save:`, `repost:`, `share:` per member and post, `comment:<id>`,
  `post:<id>`, `referral-recognition:<referral award>`. Unlike and like again,
  unsave and save, unrepost and repost, sharing on another channel never award
  again.
* **Daily limits** per action, on the America/Toronto day (the d6-v1 version
  keeps the server day), counting every award, kept or reversed, so posting and
  deleting can't farm points. Restorations don't count (20261209000000).
* **Per-pair limit** against reciprocal farming: at most 10 awarded
  interactions a day from one member on one author's posts
  (`pair_daily_cap`, default pending founder approval).
* **Original posts**: only a live post by a member with active access; the
  author deleting it reverses the 10 points; a moderator's hide reverses and a
  restore restores them through the existing moderation path.
* **Referral recognition**: written by a trigger when the founder approves the
  reward-eligible referral; reversed if that referral is rejected or reversed.
  First-touch, adult, verified email, first-follow and anti-abuse rules are
  those of the existing referral.
* **Corrections** are reversal rows; nothing is edited. The rules, settings and
  levels are append-only: a change is a new version.

### Connection Score and levels

* **Score** = cumulative recognition points net of reversals
  (`sim.connection_score`). Reward-eligible points, reviews and settlements are
  never part of it, so redemption or settlement never reduces it.
* **Levels** (`sim.connection_levels`, versioned): 1 Member 0, 2 Connector 100,
  3 Contributor 500, 4 Influencer 2500, 5 Ambassador 10000, 6 Champion 25000.
* **Qualification target 2500** is display only: it changes no qualification,
  eligibility or financial state, and nothing but the two display functions
  reads it (check 046).
* The score never affects feed, discovery, ranking or advertising (check 046:
  nothing else reads it). No leaderboards.

### API (members only; security definer, empty search path)

| Function | Returns |
|---|---|
| `app_connection_progress()` | `score`, `today` (recognition awarded today, Toronto), `level`, `level_name`, `next_level`, `next_name`, `next_threshold`, `remaining`, `progress_pct`, `qualification_target` (2500), `clique_multiplier` (5), `levels` |
| `app_points_schedule()` | `[{action, label, general, clique, daily_limit}]`; the referral recognition is listed as `qualified_referral` |
| `app_latest_award(p_post, p_action)` | `{status: recognized, pending_review or none, points, clique}` for the caller's own award (like, save, meaningful_comment, repost, external_share, original_post), so the app shows only server-confirmed points |
| `app_member_connection(p_member)` | `{score, level, level_name, next_threshold, progress_pct}` of another visible active member, or null; null while `profile_scores` is off (the default). See `docs/CONNECTION-SCORE-PRIVACY.md` |
| `app_my_referral_journey()` | counts only: `registered`, `email_verified`, `pending_qualification`, `qualified_pending_review`, `points_awarded`, `rejected` |
| `app_founder_connection_overview()` | founder: settings, awards by action (Clique awards, reversals, net points) and active members by level, testers and the founder excluded |

### Pending founder decisions

* Clique minimum age 24 hours; per-pair limit 10 a day; likes 50 a day; original
  posts 5 a day (defaults, recorded in `sim.connection_rules.source`).
* Whether the single 20 CP referral award is reward-eligible before
  Production (and retiring the 100 reward-eligible award).
* Turning on `profile_scores` after the privacy note.
* Releasing 20261230000000 to member Production, and publishing Rewards Rules
  1.1 (`docs/policies/interim-1.0/REWARDS-RULES-1.1-DRAFT.md`, a draft).
