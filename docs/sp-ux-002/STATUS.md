# SP-UX-002 implementation status

Updated: Dec 5, 2026. **R5 closed (founder, Dec 5): final check run 47452907530
passed at `main` 7a1ee2e, 0 skipped, 4 held.** Member Production: RC d4502a8, the
15 EXT migrations applied, every EXT switch off, rewards paused, unified economy
off, ads off, registration closed. Next: feature activation, `ACTIVATION-PLAN.md`.

## Production release (Dec 4)

- PR-A #209 merged by the founder (squash) as `main` 9b1ab72, tree identical to the RC d4502a8 (8190be5). Vercel Production build for splitpost-app succeeded. **Founder Production frontend acceptance: PASS, all nine manual checks.** No migration applied yet; every switch off.
- PR-B rebuilt on 9b1ab72: `claude/production-release-recording-m1` (5204d23, no PR until after the out of order apply). Members workflows 71/71, RPC compat 12/12, out of order 68/68, subset verify, 76 migrations approved. `<DATE>` takes the R5 statement's date.
- **R5 statement given Dec 4, about 18:09 UTC** (after the PR-A merge at 17:53:34 UTC; deviation recorded in `R5-AUTHORIZATION.md` section 8, not backdated). Backup point: scheduled physical backup Dec 4 10:00:24 UTC (database only; Storage not included; later changes not included). Two-factor on GitHub and Supabase confirmed. Step 3 done: database check run 47394951214 passed at 9b1ab72 (0 skipped, 29 held); post-media v5 deployed to member Production (founder; source exact match); verify run 47398402856 passed (456/0, build 9b1ab728...43ad4fbf). Ledger entry, evidence log and pinned tests on `claude/production-release-c` (PR-C, opened after the apply). Step 4 done: verify run 47399518835 ("can be applied out of order now", nothing changed; 3 active members, 15 posts) and apply run 47402825438 ("24 objects created, 7 definitions replaced, nothing else changed"; 041 ran; checks passed, 0 skipped, 28 held). Founder's read-only queries: recorded once (1 statement), next 20261228000000; official account tables all 0 (not set up); 7 guard triggers; no other held or EXT migration recorded. PR-B opened as #210 (releases exactly the 16; 4 stay held). Inventory: 76 migrations, 57 recorded, 19 not = 4 held + 15 to apply. The "29 held" of the check run counted test files, not migrations. Next: merge PR-B once green, then step 6 plan (exactly 15).
- PR-B #210 merged (`main` 20e96f5, tree = PR-B head). Plan run 47411347054: exactly the 15. Apply run 47427361115 cancelled before touching member Production: the throwaway database verification hit its 15 minute limit on a slow runner (96 checks passed, none failed). PR #212 (CI only: verify job timeout 15 to 30 minutes in the two member workflows that run the same scripts) merged as `main` 7d1c075. Plan run 47437666488: "Not yet applied" and "Would push" exactly the 15, 4 held.
- **Step 7 done: apply run 47441635158 at 7d1c075 passed.** 20270104000000 to 20270116000000 applied; "Every migration is applied."; `--require-all` checks passed (133 checks, 0 failed, 0 skipped, 4 held). **Founder post-apply acceptance:** all 12 SP-MVP-EXT-001 switches false; `sim.legacy_handover.retired_at` null; the 4 held untouched. PR-C #211 merged as `main` 7a1ee2e (records only; all checks green). Next: the final `check` at 7a1ee2e.

## Clique loyalty on staging (Dec 4)

- Loyalty engine active on staging (20270116000000, EB2 provisional values, staging only). Production unchanged.
- PR #203 fixed the reading journey that earned nothing on hosted staging. **Founder validated the primary earning journey on hosted staging** (H1 to H4).
- **Hosted staging loyalty acceptance passed (founder run, Dec 4):** `LOYALTY ACCEPTANCE: PASS (29 rows; nothing kept)`, then `ROLLBACK`. Hosted ledger reconciled in the same run (J6, H9, H10, LC7, LC8 all pass; rolled back, so the staging ledger is unchanged). **LC9 PASS on the phone (founder, Dec 4): points keep accumulating across qualifying Clique posts, no daily limit messaging, My Split shows confirmed points. Staging acceptance closed.** Final authorization package: `R5-AUTHORIZATION.md` (RC d4502a8).
- Definition of done now requires real backend evidence for critical journeys (`docs/RELEASE-GOVERNANCE.md`, PR #204). Open gaps from the audit: loyalty paused and pending chips in a browser; publishing progress and Discover ranking journeys not in CI; legacy paused state and "+X" float; no browser evidence for reversals and member deletion; loyalty reconciliation is SQL only.
- Merged into staging by the founder on 4 December 2026, CI green on each (none changes the database): PR #204 (acceptance v2 on the review fixture's accounts, no guard changed), #205 (member wording "Earn points by keeping up with your Clique"), #206 (Windows staging config, taxonomy truncation and restore drill fixes), #207 (real backend browser journeys: loyalty paused and pending, legacy paused and "+X" float, publishing, reversal and deletion), #208 (Production release package, doc 40). Nothing reached Production.
- Audit gaps now closed by #207, except Discover "For you" ranking: the app does not call it yet (switch off); API-level evidence only. Loyalty reconciliation stays SQL only (page deferred by the founder).
- PR-B (release recording) is a draft on `claude/production-release-recording` (773d0f5, no PR): tests re-pinned on a fixture of the hold before the release; members workflows 71/71, RPC compat 12/12, out of order 68/68, guards 158. Merge only after the out of order apply (doc 40 step 7).
- Founder decision package: `FOUNDER-DECISIONS-DEC4.md`. Deployment needs only the R5 authorization; product decisions gate activation.

## Branches

| Package | Branch | State |
|---|---|---|
| Package A (UX-34, 35, 38 grid, 39, repost copy) + UX-46 | `claude/sp-ux-002-ui` | Done, in impl |
| Six-stop tour (UX-30/31) | `claude/sp-ux-002-tour` | Done, in impl |
| UX-41 live Connection Points | `claude/sp-ux-002-points` | Done, in impl |
| Default cover option A (UX-37) | `claude/sp-ux-002-cover` | Done, in impl |
| M5 pilot economy configuration (20261231800000) | `claude/sp-ux-002-m5` | Done, in impl |
| Test and tooling fixes (CI port flake, verify version check, screenshots) | `claude/sp-ux-002-maint` | Done, in impl |
| M4 Home feed, UX-43, UX-44 (20261231700000) | `claude/sp-ux-002-m4` | Done, in impl |
| M6b Post Connection Score (20261231910000, switch off) | `claude/sp-ux-002-m6b` | Done, in impl |
| UX-47 ads lifecycle A+B (20261231920000, ads off) | `claude/sp-ux-002-ads` | Done, in impl |
| M6 Discover affinity and controls (20261231900000, switch off) | `claude/sp-ux-002-m6` | Done, in impl |
| UX-42 messaging (20261231930000, switch off; database only, no UI) | `claude/sp-ux-002-dm` | Prepared, separate from impl; all suites green |
| Integration | `claude/sp-ux-002-impl` | **Integrated at 723fe41.** Full local suite green; CI green on draft PR #193 (do not merge) |

## Production frontend (Dec 2)

The founder merged PR #193 (frontend live on app.splitpost.ca at 0a5ea36) and then
PR #194 (dddcfc9), which hides the own-profile Followers/Following links and the ads
delivery limit until their migrations are applied. A full page check against a
database in member Production's state passed after #194. The five migrations are
still not applied to member Production; switches stay off.

## Integrated verification (local, Dec 3)

| Check | Result |
|---|---|
| test.sh on empty Postgres 16; integration.sh | pass; 135/0 |
| rollback-test.sh (newest-first chain to 600000) | 201/0 |
| Guards; approved-migration check | 154/0; pass (five migration files unchanged) |
| activation-test; members-workflow-test | 38/0; 101/0 |
| node --test; tsc -b; build | 314/0; pass; pass |
| vitest | 1351 pass |
| Signature harness, 108 scenarios at 360 to 1440 | all pass (axe, no sideways scroll) |
| auth-journey.sh | 26 of 26 journeys |
| Restore drill; recovery exercise | pass |

Fresh reset ends at 20261231920000 (61 migrations). Held migrations untouched.

## Round 3 integration (local, Dec 3)

`claude/ext-integration-3` 08517e3. tsc pass; Vitest 1594; node 493; guards
158; members workflow 101; DB suite 74 migrations, 79 checks; integration 135;
rollback chain 240; compat 136/136; out of order rehearsal 53; journeys 26+44
twice; publishing 57/57; loyalty sim 42; taxonomy 48. Staging dry run applies
exactly the 13 held migrations. Package: docs/sp-mvp-ext-001/29.

## Round 2 integration (local, Dec 3)

Branch `claude/ext-integration-2`, head B 020faff. tsc pass; Vitest 1559;
node 353; taxonomy 48; loyalty sim 35; guards 154; members workflow 101;
DB suite 71 migrations, 73 checks; rollback chain 231/0; Production compat
136/136; staging dry run applies exactly 20270104000000 to 20270111000000;
mvp-ext-journey 26+34; publishing-journey 57/57. Package: docs/sp-mvp-ext-001/19.

## Next

1. Integrated database release: DATABASE-RELEASE.md (staging apply, Production check, Production apply; founder gates G1 to G3). Staging frontend moved to `main` dddcfc9 (8167c9e).
2. Release governance and automated compatibility checks on `claude/release-compat-guard`, then a CI-only PR.
3. After deployment: decisions in HANDOVER.md section 4.

## Schedule

Dec 8 integrated verification on local stacks: on track. Hosted staging database
verification depends on the founder's return (environment approval). Dec 17 to 19
acceptance and Dec 23 launch: no new risk from implementation; policy and counsel
items remain the critical path.

See DELEGATED-DECISIONS.md for decisions taken and those reserved.


## UX-48 (Dec 3)

Superseded by the revised loyalty strategy (founder decision). Production rewards stay paused; gam2-v1 is not activated. Immediate, server-confirmed points recognition carries into the new loyalty model as a mandatory requirement. The activation plan `UX-48-POINTS-ACTIVATION.md` (on PR #196's branch) is kept for reference only and will not be executed.


## Release closed (Dec 3)

Founder accepted all ten Production checks; PR #196 merged (271fdf5) and deployed by Vercel at 14:23 UTC. UX-49 and UX-51 accepted; UX-50 implemented, activation and functional acceptance pending Privacy Notice 1.1; UX-48 superseded by SP-MVP-EXT-001. Main reopened under release governance. See RELEASE-CLOSURE.md.

## SP-MVP-EXT-001 integration (Dec 3)

Streams A, B and C integrated on `claude/ext-integration` (8d76188). Built, not deployed or activated. Six migrations held from member Production. Verification: (a) partial, (b) supported, (c) partial (removal only; replacement designed), (d) supported, (e) partial, (f) supported. Tests: vitest 1453, node 338, guards 154, DB 991, journey 26/26, Production compat 136/136. No real AI processing; D03 pending.
