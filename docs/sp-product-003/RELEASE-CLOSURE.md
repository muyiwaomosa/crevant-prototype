# SP-PRODUCT-003 v3.1: final release record

**Status: closed.** The founder formally accepted SP-PRODUCT-003 v3.1 on member Production (app.splitpost.ca) on
December 13, 2026: "I formally accept SP-PRODUCT-003 v3.1 on Production. The existing build is approved."

Scope as released: Packages A to F, the Package E bell correction, IR-1's server half and the one release dependency
fix (`PRODUCTION-RELEASE.md` §1 and §2). Nothing else.

## 1. Activated feature switches

All eight are on member Production, turned on by the founder in Control Center, Operations, Operational switches, in
the dependency order of `PRODUCTION-RELEASE.md` §5, with the activation reason: "SP-PRODUCT-003 v3.1 Production
activation following successful database deployment, Staging acceptance and founder verification. Pilot economics
remain simulated."

| # | Switch | Package | What a member sees | Depends on |
| --- | --- | --- | --- | --- |
| 1 | `my_split_tabs` | A | My Split: Overview, How to Earn, History | none |
| 2 | `membership_interest` | A | Support options recorded as interest only; nothing is charged | none |
| 3 | `repost_mutes` | A | Mute reposts on a creator's profile | none |
| 4 | `shadow_engine` | B | Founder only: the isolated pilot economy simulation | none |
| 5 | `reactions` | C | Add your take, with persistent 50/50 attribution to the original | none |
| 6 | `conversations` | D | Threaded replies | none |
| 7 | `activity_centre` | E | The bell: Notifications, Conversations, My Activity | 5, 6 |
| 8 | `pilot_split` | F | My Split, Pilot preview: progressive points toward the simulated 2,500 CP threshold, no money value | 4 |

Not activated, and unchanged by this release: Groups C and D of SP-UX-002 v1.3 (inactive under their earlier
conditions), PTS-2 (held), and every switch outside this list.

## 2. Deployment evidence

| Step | Evidence | Result |
| --- | --- | --- |
| Release candidate | [PR #304](https://github.com/muyiwaomosa/crevant-prototype/pull/304), `7cfab73f` | Merged on the founder's approval; seven required checks green |
| Plan | [run 49062195144](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/49062195144) | Would push exactly the nine migrations; seven held |
| Apply, first attempt | [run 49065950232](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/49065950232) | Cancelled at the 45 minute verification limit before the Production job; nothing changed |
| Correction | [PR #306](https://github.com/muyiwaomosa/crevant-prototype/pull/306), `d90f8946` | Verification limit 90 minutes; test 720 independent of the time of day; nothing else (founder exception: no new plan) |
| Apply | [run 49115501072](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/49115501072) at `d90f8946` | Applied 20270126700000, 20270126900000, 20270127000000 to 20270127600000; list identical to the plan's |
| Records | [PR #308](https://github.com/muyiwaomosa/crevant-prototype/pull/308), `e6ae6e3a` | `appliedThrough` 20270127600000; 27 allowlist entries removed |
| Staging parity | [PR #307](https://github.com/muyiwaomosa/crevant-prototype/pull/307), `1ee0c8cd` | The PR #306 change on Staging too |

Still held on member Production: 20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000,
20270126500000, 20270126800000.

## 3. Verification results

| Check | Result | Basis |
| --- | --- | --- |
| Throwaway database verification in the apply run | Passed | Run 49115501072, job "Verify migrations on throwaway databases" |
| Member Production checks after the apply | Passed: 0 skipped, 5 held (039, 040, 042, 043, 102: tests of held migrations) | Run 49115501072 log |
| Release checks 101, 103 to 110 | Passed on member Production | Run 49115501072 log |
| CI on every merged PR | Seven required checks green | PR #304, #306, #307, #308 |
| Production baseline smoke test, switches off | Accepted | Founder |
| Ten-row final Production checklist (Home, My Split, membership interest, mute reposts, reactions, conversations, Activity Centre, pilot preview, rewards simulation, financial safeguards) | Accepted | Founder |

## 4. Outstanding verification items

Recorded so they are not mistaken for passes. None blocks the next development cycle.

| Item | Classification | Note |
| --- | --- | --- |
| Per-switch activation times and smoke test evidence | Insufficient data | The founder accepted the release; the individual times and screenshots were not given to Claude. Evidence stays private, outside the repository |
| 48 hours of Home errors and Supabase CPU after each switch (`PRODUCTION-RELEASE.md` §8) | Insufficient data | Not yet reported |
| Behaviour under real concurrent pilot traffic | Potential risk | Staging acceptance does not prove Production load |
| `app_home_feed_page` replaced without a switch (repost mutes) | Potential risk, mitigated | Same rows when nobody mutes anyone; covered by the database suite and Staging acceptance |
| Two other member workflows run the same end-to-end verification under shorter limits (out-of-order release 40 minutes, member access activation 30 minutes) | Potential risk | Backlog; the next run of either may need the same 90 minute limit |
| IR-1 affected-account procedure and reopening registration | Open, separate approval | Unchanged by this release |

No confirmed defects are open.

## 5. Economic restrictions, unchanged

No real cash redemption, payouts or membership charges. Membership interest records interest only. The progressive
rewards engine is a simulation isolated from live balances; 2,500 CP is a simulated threshold. Pilot preview shows
points only. Live Connection Points rules are unchanged. PTS-2 stays held.

## 6. Rollback

| Layer | How | Limit |
| --- | --- | --- |
| A feature | Turn its switch off in Control Center. Turn off `activity_centre` before `reactions` or `conversations`, and `pilot_split` before `shadow_engine` | Instant; data is kept |
| App | Vercel instant rollback to the previous deployment | Safe: every replaced function kept its signature |
| Database | None on Production (forward only). A defect is fixed forward through Staging, plan and apply | Every feature is inert behind its switch; IR-1 only refuses password-like names |
