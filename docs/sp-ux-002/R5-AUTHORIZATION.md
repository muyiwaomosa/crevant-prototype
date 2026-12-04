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
| **LC9 on the phone** (no daily limit messaging) | **open: founder** |

Section 1 of the run (the hosted totals printed before the rows) was not
pasted. It is not needed for the result, because J6, H9, H10, LC7 and LC8
assert the same reconciliation. Paste it from the same window if you want the
totals in the record. Nothing needs to be run again.

## 3. The authorization (give it once LC9 is checked)

> I accept the staging release of `d4502a8c3ccf7b061c94d7d6b116b8aae7acfc00` and authorize its deployment to member Production with every SP-MVP-EXT-001 switch off: the merge of PR-A into `main` (frontend to app.splitpost.ca); post-media to member Production at that commit; the out of order release of 20261225000000 (schema only, the official account not set up); PR-B; the member Production apply of the 15 migrations 20270104000000 to 20270116000000; PR-C. 20261223000000, 20261224000000, 20261226000000 and 20261227000000 stay held. `clique_loyalty` stays off, so the legacy handover is not recorded and legacy points work as today; activating it later needs its own authorization. No switch is turned on, no reward is made real, no paid AI is called, no policy is published and external registration is not changed by this authorization. A current backup point is confirmed.

**What it does not authorize:** turning on any switch (`clique_loyalty`,
`reading_sessions`, `goal_discover` and the rest), the legacy handover, real
rewards, paid AI, publishing the Rules or Privacy Notice 1.1, advertising, or
opening registration. Those are the activation decisions in
`FOUNDER-DECISIONS-DEC4.md` section 2. None of them holds deployment.

## 4. What remains, in order

| # | Step | Who | State |
|---|---|---|---|
| 1 | LC9 on the phone | Founder | open |
| 2 | The statement in section 3 | Founder | open |
| 3 | Backup point (Supabase, Database, Backups) and 2FA on GitHub and Supabase | Founder | open |
| 4 | PR-A: open from `staging` at the RC into `main`; check `git diff` RC to PR-A head is empty and CI is green | Claude | ready, opened on the founder's word (opening it does not deploy; merging does) |
| 5 | Merge PR-A, then the doc 40 section 5 steps 2 to 8: frontend checks, post-media, out of order 20261225000000, PR-B, plan shows exactly 15, apply, PR-C, final check | Founder, with Claude checking each result | PR-B ready on `claude/production-release-recording` (to be rebased on the PR-A merge); PR-C prepared after the apply |

Point of no return: the apply of the 15 (doc 40 step 7). Before it, each step
has its own rollback (doc 40 "Rollback by step"). After it, every switch stays
off and any fix goes forward through a reviewed migration.
