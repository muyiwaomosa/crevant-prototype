# R5: final Production authorization package

Dec 4, 2026. Prepared under delegated implementation authority. Nothing here
is a founder approval until the founder gives the statement in section 3.
Full procedure, per step checks and rollback: `docs/sp-mvp-ext-001/40-PRODUCTION-RELEASE-PACKAGE.md`
section 5 (on `staging`). This page only fixes the release candidate, records
the evidence and lists what is still open.

## 1. Release candidate

| | |
|---|---|
| RC (staging tip, the tree PR-A copies) | `d4502a8c3ccf7b061c94d7d6b116b8aae7acfc00` (PR #208 merge) |
| Production `main` today | `cf0d9919fd00601672d3e12e9d325946a36ec2f8` |
| CI on the RC tree | all seven checks green (PR #208 head f5ffaa0, identical tree 8190be5), Production compatibility on today's member Production schema included |
| Since the RC named in doc 40 (6ef1834) | PRs #204 to #208. No migration, no Edge Function, no config. Frontend: the "Earn points by keeping up with your Clique" wording (#205), shown only with `clique_loyalty` on or after the handover, so members see no change at deployment. The rest is tests, scripts and documents |

## 2. Evidence for acceptance

| Item | Result |
|---|---|
| Hosted staging loyalty acceptance (`staging-loyalty-acceptance.sql`, founder run Dec 4) | **`LOYALTY ACCEPTANCE: PASS (29 rows; nothing kept)`, then `ROLLBACK`.** The script prints PASS only when every row passed and at least 29 ran |
| Hosted ledger reconciliation | Passed inside the same run on hosted staging data: J6 (`sim.loyalty_reconcile` ok with controls off), H9 (displayed total = legacy + loyalty, no double count), H10 (founder overview = ledger, base and bonus), LC7 (legacy rows and legacy points unchanged by every group), LC8 (no legacy content award since the handover, no post in both engines). The run rolled back, so the committed staging ledger is exactly as before |
| What the 29 rows cover | uncapped base earning (LC2, LC3, LC5), no duplicate base (H5, LC4), weekly boost as its own entry (H7, LC6), one balance (H8), reciprocal Clique earns without a hold (H11), pending holds, release and decline (H12, J1), pause, bonus pause and ceilings (J2 to J5), switch off and restore refusal (X1 to X4), legacy preserved and no overlap (LC7, LC8) |
| Primary earning journey on hosted staging | founder validated after PR #203 (H1 to H4) |
| Critical journeys with a real backend | in CI from PR #207 (loyalty paused and pending, points feedback, publishing, reversal, account deletion) |
| LC9 on the phone (founder, hosted staging, Dec 4) | **PASS.** Points keep accumulating across qualifying Clique posts, no obsolete daily limit messaging appears, and My Split reflects confirmed points. Staging acceptance is closed |

Section 1 of the run (the hosted totals printed before the rows) was not
pasted. It is not needed for the result, because J6, H9, H10, LC7 and LC8
assert the same reconciliation. Paste it from the same window if you want the
totals in the record. Nothing needs to be run again.

## 3. Before the authorization (founder)

The statement in section 4 confirms a current backup point, so these come first:

1. LC9 on the phone: **done, PASS (Dec 4)**.
2. A fresh backup or restore point: Supabase, member Production project
   `brfdqkondnnzsguailcc`, Database, Backups. Note its time.
3. Two-factor sign-in confirmed on GitHub and on Supabase.

## 4. The authorization (give it once section 3 is done)

> I accept the staging release of `d4502a8c3ccf7b061c94d7d6b116b8aae7acfc00` and authorize its deployment to member Production with every SP-MVP-EXT-001 switch off: the merge of PR-A into `main` (frontend to app.splitpost.ca); post-media to member Production at that commit; the out of order release of 20261225000000 (schema only, the official account not set up); PR-B; the member Production apply of the 15 migrations 20270104000000 to 20270116000000; PR-C. 20261223000000, 20261224000000, 20261226000000 and 20261227000000 stay held. `clique_loyalty` stays off, so the legacy handover is not recorded and legacy points work as today; activating it later needs its own authorization. No switch is turned on, no reward is made real, no paid AI is called, no policy is published and external registration is not changed by this authorization. A current backup point is confirmed.

**What it does not authorize:** turning on any switch (`clique_loyalty`,
`reading_sessions`, `goal_discover` and the rest), the legacy handover, real
rewards, paid AI, publishing the Rules or Privacy Notice 1.1, advertising, or
opening registration. Those are the activation decisions in
`FOUNDER-DECISIONS-DEC4.md` section 2. None of them holds deployment.

## 5. What follows the authorization

| # | Step | Who | State |
|---|---|---|---|
| 1 | PR-A ([#209](https://github.com/muyiwaomosa/crevant-prototype/pull/209)): branch `claude/pr-a-release-d4502a8`, head cd25f82: a merge of `main` into the RC whose tree is exactly the RC tree 8190be5 (main's only missing commits, #197, were carried forward and extended on staging by #198 to #200). **All seven checks green, Production compatibility included; mergeable; `main` still cf0d991.** Opened for CI only; merging it is the deployment | Claude checks CI and that the head is still the RC | open, not to be merged before section 4 |
| 2 | Doc 40 section 5 steps 0 to 8: preflight, merge PR-A (squash), post-media, out of order 20261225000000, PR-B, plan shows exactly 15, apply, PR-C, final check | Founder, with Claude checking each result | PR-B ready on `claude/production-release-recording` (rebased on the PR-A merge); PR-C prepared after the apply |

## 6. Recovery: what each step can and cannot undo

A correction to the earlier summary, which said every step before the apply
can be rolled back. That holds only with the conditions below.

| Step | How it is undone | Until | Limits |
|---|---|---|---|
| 2 Frontend (PR-A) | Vercel, `splitpost-app`, Instant Rollback to the previous Production deployment, or a revert PR | always | the earlier frontend works on every later schema in this release |
| 3 post-media | `deploy.mjs rollback --target member-production --function post-media --commit a49e48c7...` with its phrase | 20270104100000 is recorded (step 7) | afterwards the older function would not know the new deletion kinds |
| 4 Official account schema (20261225000000) | section 7 | step 5 without a revert, step 7 at the latest | section 7 |
| 5 PR-B | revert PR (lists and tests only; Vercel rebuilds the same frontend) | step 7 | none before step 7 |
| 7 Apply of the 15 | **not reversible by procedure.** Switches stay off; fix forward by a new reviewed migration. A database restore is the last resort and loses member data written after the restore point | n/a | this is the point of no return |
| 8 PR-C | revert PR (it only records) | always | none |

## 7. The official account migration (20261225000000): rollback and its limits

**Procedure.** Actions, workflow "Release a held migration to member
Production out of order" (`deploy-db-members-production-out-of-order.yml`),
run by the repository owner from `main`, with the `members-production`
environment approval:

1. mode `rollback-verify`: rehearses the removal inside a transaction on member
   Production and rolls it back. Changes nothing. Reports "Rollback check passed"
   or the refusal.
2. mode `rollback`, phrase `REMOVE 20261225000000 FROM MEMBER PRODUCTION`: in one
   transaction removes the 24 objects the migration created, restores the 7
   definitions it replaced (`app_feed_items_page`, `app_set_profile_details`,
   `app_founder_overview`, `app_founder_activation`, `ops.connections`,
   `social.visible_members`, `social.listed_members`) exactly as the earlier
   migrations wrote them, and deletes its history row. It then re-reads the
   database and fails loudly if any object or record remains or any definition
   differs.

**It refuses, changing nothing, when:**

- any of `social.official_account`, `social.official_posts`,
  `social.official_deliveries`, `social.official_auto_follows` or
  `ops.official_actions` holds a row (the official account was set up or used;
  this release never sets it up);
- any migration newer than 20261225000000 is recorded that was not already on
  member Production before it, so the first of the 15 applied in step 7 ends
  the window;
- `main` carries the PR-B lists. The procedure plans against the lists of the
  commit it runs at, and at the PR-B commit it refuses every mode. Revert PR-B
  first (a merge to `main`; the frontend is unchanged), then run steps 1 and 2;
- any replaced function on the database differs from what its last migration
  wrote (drift), or the history is not what it verified.

**Limits.**

- The practical window is between step 4 and step 5. After step 5 it needs a
  PR-B revert first. After step 7 it is impossible by design: fix forward.
- It has never been run against member Production itself. The evidence is the
  rehearsal the workflow runs on a throwaway database before every real run
  (`scripts/db/members-out-of-order-release-test.sh`): apply, `rollback-verify`,
  rollback, schema equal to the pre-release dump byte for byte with data and
  history unchanged, and both refusals above. Run locally at the RC on Dec 4: **53 passed, 0
  failed** (apply, idempotent re-apply, rollback-verify, rollback byte for byte,
  refusal once set up, refusal once a dependent migration is recorded, same
  schema as a version order build). Step 1 is the check on the real database.
- While it is applied, setting a username or display name that reads as
  "splitpost" is refused. Those refusals leave no record; after a rollback such
  names are allowed again. Names that already read that way are never touched.
- Member activity during the window (posts, follows, profile edits) is kept. The
  replaced readers return the same rows while no official account exists, and
  the rollback does not touch member data.
- It does not undo steps 2 or 3. Each has its own row in section 6.

## 8. Authorization record

**Founder R5 statement received in the session on December 4, 2026 at about
18:09 UTC**, word for word as section 4, for RC
`d4502a8c3ccf7b061c94d7d6b116b8aae7acfc00`. With it the founder confirmed:

- Production project `brfdqkondnnzsguailcc`.
- Backup point: the scheduled physical backup of December 4, 2026, 10:00:24 UTC.
- Two-factor sign-in enabled on GitHub and on Supabase.
- Production frontend acceptance passed (nine manual checks).

**Deviation, recorded as it happened.** PR-A (#209) was merged by the founder
at 17:53:34 UTC as `main` 9b1ab72, about 15 minutes **before** this statement
was given. The statement is dated when it was given, not backdated. The merge
changed only the frontend; its tree is exactly the RC, CI on it is green, the
founder's Production frontend checks passed, and no database step ran before
the statement. Nothing else was affected. Every later step runs under the
statement.

**Recovery window of the backup point.** The 10:00:24 UTC backup restores the
member Production database as it was at that moment. It does not include
Storage objects (photos and videos stay in Storage as they are, so a restore
could leave rows and files out of step), and anything written to the database
after 10:00:24 UTC (posts, follows, profile edits, points) would be lost by a
restore. That is acceptable for this release because a restore is not the
recovery plan: each step before the apply of the 15 has its own procedural
undo (section 6), and after the apply the plan is fix forward with every switch
off. The backup is the last resort for a failure none of those can handle, and
the wider the gap since 10:00 UTC, the more member activity such a restore
would lose.

## 9. Step evidence

| Step | Evidence | Result |
|---|---|---|
| 2 Frontend | PR-A #209 merged 17:53:34 UTC as 9b1ab72 (tree = RC); CI green on `main`; founder's nine manual checks | pass |
| 3 post-media | database check run 47394951214 (0 skipped, 29 held test files); deploy v5 by the founder, source exact match; verify run 47398402856 (456/0, build 9b1ab728...43ad4fbf) | pass; ledger record on `claude/production-release-c` (PR-C) |
| 4 Out of order 20261225000000 | verify run 47399518835; apply run 47402825438 (24 objects created, 7 definitions replaced; 041 ran; 0 skipped, 28 held); founder queries: 1 statement, official tables 0, 7 triggers, no other held or EXT version recorded | pass; official account not set up |
| 5 PR-B | #210: releases exactly 20261225000000 and the 15; 4 stay held. Inventory 76 = 57 recorded + 4 held + 15 to apply. Merged as `main` 20e96f5 (tree = PR-B head) | pass |
| 6 Plan | run 47411347054 at 20e96f5: exactly the 15. Repeated as run 47437666488 at 7d1c075 (after the CI fix below): "Not yet applied" and "Would push" exactly the 15, in order; 4 held, not pending | pass |
| 7 Apply | run 47427361115 at 20e96f5 cancelled before the apply job: the throwaway verification hit its 15 minute limit on a slow runner (96 checks passed, none failed; nothing changed on member Production). PR #212 (CI only, verify job timeout 30 minutes) merged as 7d1c075. Run 47441635158 at 7d1c075: the 15 applied, "Every migration is applied.", `--require-all` checks passed (133, 0 failed, 0 skipped, 4 held). Founder post-apply queries: 12 switches false, `sim.legacy_handover.retired_at` null, 4 held untouched | pass; accepted by the founder |
| 8 PR-C | #211: records the apply (appliedThrough 20270116000000, 32 allowlist entries resolved, post-media ledger, evidence). All seven checks green; squash merged as `main` 7a1ee2e (tree = PR-C head) | pass |
| 9 Final check | Run 47452907530 at 7a1ee2e, reported by the founder Dec 5: passed, 0 skipped, the 4 intended held migrations held | pass |

**R5 closed, Dec 5, 2026 (founder).** Member Production runs RC d4502a8 with the 15 SP-MVP-EXT-001 migrations and 20261225000000 applied, every EXT switch off, `clique_loyalty` off, legacy handover not recorded, and 20261223000000, 20261224000000, 20261226000000, 20261227000000 held. Feature activation is a separate track: `ACTIVATION-PLAN.md`; nothing is activated without the founder's explicit authorization.
