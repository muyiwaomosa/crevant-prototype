# Wave 2 release: the one staging acceptance session

Release branch `claude/wave2-release` (head in section 5). It holds the
integrated release: content alignment (creator subject, topics and purpose;
all 22 subjects), Discover For you, the rewards consolidation (one Connection
Points total, Clique points in the score, 10-point referrals with no caps,
monthly cutoff settlement that leaves the balance alone, supporter
qualification retired), D4, and the frontend for all of it. One migration:
`20270117000000_creator_post_labels.sql`. No Edge Function or workflow
changes. Nothing here touches member Production.

Throughout: paid AI, AI classification, advertising, the unified economy,
real settlement and external registration stay off.

## 1. Deploy to staging (about 15 minutes)

**S1. Merge the staging PR** (link in section 5). It is a squash merge into
the protected `staging` branch; CI must be green. Vercel then rebuilds the
staging app (https://splitpost-app-git-staging-crevant.vercel.app) from
`staging` by itself.

**S2. Database plan.** Actions,
[Deploy database to staging](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-staging.yml),
Run workflow, branch **`staging`**:
* mode: `plan`
* confirm_project_ref: `kpudeppgokpjhvaqrprn`

Expected: one pending migration, `20270117000000`. Anything else: stop and
send me the run link.

**S3. Database apply.** The same, mode `apply`. Approve the `staging`
environment when asked. Expected: 1 migration applied, every check passes.

**S4. Turn it on (SQL editor, staging only).** Supabase, project
`crevant-staging`, SQL editor: paste all of
`scripts/db/staging-wave2-activate.sql` and run it. It refuses and changes
nothing unless the release is applied, AI classification is off and the
unified economy is off. It resumes staging rewards, puts EB2 (the approved
copy, `loyalty-eb2-a`) in force, turns on `reading_sessions`,
`clique_loyalty`, `creator_profiles`, `focus_areas`, `member_preferences` and
`goal_discover`, and activates the Discover ranking `dr-0.1-approved`. Safe to
run twice. Expected at the end: those switches true, every classification
switch false, `loyalty-eb2-a`, `reading-v1`, handover recorded, rewards not
paused, unified economy false.

## 2. The session (about 45 minutes, two phones or a phone and a laptop)

You need two accounts: **A**, a creator (your founder account is fine), and
**B**, a new member you register during the session. Use a third address for
the referral step (C). Check each line; anything that does not match goes in
Feedback, or straight to me.

| # | Who | Do | Expect |
|---|---|---|---|
| 1 | B | Register through A's personal invite link, the way testers join staging today | Account created; the link is recorded |
| 2 | B | Choose interests and a life area or two | The 17 active subjects offered (the 5 proposed ones are for publishing only); suggestions shown, nothing forced; you can skip |
| 3 | A | Compose a post. Open the subject list | All 22 subjects offered; your declared ones first, none preselected. Your labels show again when you edit the post (they are not shown on cards) |
| 4 | A | Publish three posts: one with a subject, a topic and a purpose; one lifestyle or entertainment post; one with no category | All three publish; categories are optional |
| 5 | B | Discover, For you | A's labelled posts appear for matching interests, at most 2 per creator on a page; each card says why in plain words and never names a private aspiration. The uncategorised post is not in For you (matching needs a subject); it reaches B on Home once B follows A (step 7) |
| 6 | B | Change an interest in settings, return to For you | The results change |
| 7 | B | Follow A from Discover, then add A to your Clique | Follow and Clique confirmed |
| 8 | A | Publish a new post | |
| 9 | B | Open that post and stay on it for its reading time | "+4 Connection Points" appears; Connection shows A's earning slot |
| 10 | B | Like and save the post | No points for engagement |
| 11 | B | My Split | One Connection Points total, no levels, no Locked or Unlocked, no supporter goals; simulated earnings shown apart |
| 12 | C | Register through B's invite link and follow A (a creator other than B) | |
| 13 | A (founder) | My Split, Referrals and rewards (`/app/split/review`): approve C's referral | B gets one award of 10 points, shown in history |
| 14 | B | Connection | The score includes the Clique and referral points |
| 15 | A (founder) | `/app/split/review`: close **November** (only a finished month can close) | Closed once; closing November again is refused. B's points total is unchanged, and none of today's points are in November (they belong to December: the cutoff working). If November was already closed on staging, the close is refused as already closed, which is also correct |
| 16 | Any | Every screen above | No error screens; the same words for the same things everywhere (Connection Points, Clique, My Split) |

Step 15 calculates a simulated settlement only. Nothing is paid. December's points take part when December closes (from January 1); the automated journey proves that part with points confirmed before a cutoff.

## 3. After the session

* **Accepted:** tell me, and I open the Production release PR (section 4).
* **Defects:** I fix them on the release branch; you merge a follow-up staging
  PR and repeat only the affected rows.
* **Back out (staging only, if needed):** Control Center, turn the four Wave 2
  switches and `clique_loyalty` off with a reason. To remove the release
  itself: `scripts/db/staging-rollback-creator-post-labels.sql` and its typed
  phrase.

## 4. Production, prepared in parallel (nothing runs without your written authorization)

* **Deployment** (inactive): a PR of the same release into `main`, which takes
  `20270117000000` off the held list. Merging deploys the frontend; with every
  switch off and the handover not recorded, members see no change (all new UI
  is gated on `goal_discover` and `rewards_consolidated`; the RPC
  compatibility check passes, with the 6 new functions allowlisted with
  fallbacks). Then the member Production database workflow, plan then apply.
* **Activation** stays separate: Wave 1 (`WAVE1-RUNBOOK.md`, with W1.3 now
  putting `loyalty-eb2-a` in force: `select ops.set_loyalty_config('loyalty-eb2-a', 'founder', '<reason>');`)
  and Wave 2 switches, each after the policy texts are cleared and you
  authorize it.
* **External pilot access** is a third, separate step.

Points to confirm at the handover (no action needed for staging):
`reading-v2` values (20 open sessions, 600 qualifications a minute, 10,000
sessions an hour: technical limits, not earning limits); supporter allocations
locked before the handover unlock at the next close; the [COUNSEL] markers in
Rules 1.2 sections 5 and 11. (Privacy Notice 1.1 no longer describes the
observed summary; it returns with automatic labelling in Wave 3.)

## 5. Evidence and links

* Release: `claude/wave2-staging` 608314e, one signed commit on `staging` d4502a8 with the tree of `claude/wave2-release` 27667e4 (CI fully green).
* Staging PR: https://github.com/muyiwaomosa/crevant-prototype/pull/214 (replaces #213, which an unsigned commit inherited from main blocked)
* Local results on the merged release: typecheck pass; unit tests 1698
  passed; script tests 510/510; RPC Production compatibility pass; DB suite
  1168 pass; rollback 17/17. `staging-wave2-activate.sql` on a local stack:
  refuses with no active taxonomy; first run turns everything on; second run
  changes nothing.
* Integrated real-backend journey (`e2e/wave2-integrated-journey.e2e.cjs`):
  **112/112 pass**, no CSP violations or console errors, on a fresh local
  database after `rewards-journey` (29/29) and `loyalty-reading-journey`
  (44/44). It found one defect, now fixed (f879b57): once consolidated, the
  referral copy said 20 points; it now says the 10 the server awards.
* Settlement, substantive and independent of hosted staging's November: a past
  month the journey controls (2001-01), cutoff 2001-02-01 05:00 UTC (00:00
  Toronto), recorded apart from the close time. $100.00 content ad revenue gives
  a 2000 cent pool (exactly 20%). Eligible points 22: member M 18 (two reads
  before the cutoff, 4 + 4, and an approved 10 point referral), joiner R 4.
  M 2000 × 18/22 = 1636 cents, R 2000 × 4/22 = 363 cents, 1 cent stays in the
  pool. Out of the month: a read confirmed after the cutoff and an award held at
  the cutoff and released later (8 points, next period). The own-audience 10
  never takes part, though backdated before the cutoff. One settlement entry
  per eligible award; the close writes neither points ledger; closing again is
  refused ("That month is already closed."). M's balance, lifetime total and
  Connection Score are unchanged; My Split shows $16.36 simulated earnings and
  8 points this month.
