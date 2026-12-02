# SP-UX-002 founder handover

Prepared under delegated implementation authority while the founder was away.
Nothing here is a founder approval. Production is unchanged: `main` e302159,
rewards paused, unified economy off, advertising off, registration closed, no
Production database applies, no new policies published.

## 1. Where things stand

| Priority | Scope | State |
|---|---|---|
| 1 | M4 Home feed and UX-43, UX-44 lists, M5 pilot settings, package A, UX-41 live points, six-stop tour, UX-46 toast, default cover | Built, integrated, verified |
| 2 | UX-45 Post Connection Score (M6b) | Built, switch off |
| 3 | UX-47 founder-managed advertising, lifecycle A and B | Built on the existing engine, ads off |
| 4 | UX-42 messaging | Database layer prepared on its own branch, switch off, no UI |
| Extra | M6 Discover affinity and member controls | Built, switch off |

Integrated build: branch `claude/sp-ux-002-impl` at 723fe41, open as draft PR #193
marked do not merge, CI green on every check. Local verification: rollback chain
201/0, member workflow 101/0, integration 135/0, guards 154/0, node 314/0,
vitest 1351, 26 of 26 browser journeys, 108 screenshot scenarios at 360 to 1440
with accessibility checks, restore drill and recovery exercise. The December 8
integrated verification target is met.

## 2. What needs you, in order

1. **Member Production check-mode run (DD-16).** The new ads safeguard stops every
   member workflow if the ads switch is on while ads are not approved. Migration
   20261212000000 created that switch on, and no release record printed its value.
   If the check stops on ads, switch advertising off in the Control Center.
2. **Staging environment approval (DD-08)** so the five migrations can be applied
   and checked on hosted staging.
3. **Review the delegated decisions** that ask for ratification (DD-01, 06, 07, 09,
   12, 16, 18 in DELEGATED-DECISIONS.md).
4. **Founder-reserved decisions** FR-01 to FR-08: Discover rules, repost reversal
   details, the post score calculation and indicator, Rules 1.2 and notice v1.1,
   advertising policy and activation, follow-list notice line, messaging D1 to D11.
5. **Release gates:** database applies to member Production, then the frontend
   merge of PR #193, then any switch or economic activation. Each is yours to
   authorize.

## 3. Things to know

- The repo's ads check was renumbered 054 to 057 during integration.
- With `discover_affinity` on, For you shows the server order in one grid with
  exploration posts mixed in at positions 7, 14, 21 and 28.
- Known gaps carried from before: Post Insights shows 0 verified shares while
  points are paused, and viewer counts miss video watches completed while paused.
  Both need replacing approved M2 functions, so they wait for you.
- Messaging recommends: a message from someone the recipient follows goes straight
  in, anyone else's arrives as a request; Realtime Broadcast on private channels
  carrying only a conversation id, with polling as the fallback. Realtime quota
  figures should be checked on the billing page before launch.

## 4. Schedule

December 8 integrated verification: done. December 17 to 19 acceptance and
December 23 launch: no new implementation risk. The critical path is your
approvals, the hosted staging run, and the policy and counsel items.

See STATUS.md and DELEGATED-DECISIONS.md for detail.
