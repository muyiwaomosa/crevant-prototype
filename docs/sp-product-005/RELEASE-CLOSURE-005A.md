# SP-PRODUCT-005A (Option A): final release record

**Status: closed, pending the founder's formal acceptance in this PR.** On December 20, 2026 the founder reported: "All
four SP-PRODUCT-005A switches are enabled in Production. All four smoke tests passed."

Scope as released: Option A of SP-PRODUCT-005A (founder scope decision of December 19, Approval A of December 20). That
means the front end of PR #375, and the two migrations 20270129000000 (interface foundations) and 20270129200000
(program switches). Nothing else. No Edge Function was deployed and no policy requirement changed.

## 1. Activated feature switches

All four are on member Production. The founder turned them on in Control Center, Operational switches, one at a time
in this order, and ran each smoke test before the next.

| # | Key | What a member sees | Smoke test | Depends on |
| --- | --- | --- | --- | --- |
| 1 | `reaction_identity` | The reaction split card, "Name reacted to Name", Original and Reaction labels | Split card and labels on Home and on the post | `reactions` (already on) |
| 2 | `profile_reactions` | Profile tabs Posts, Reactions, Reposts, Saved (own); Posts and Reactions (others) | Tabs and counts; no post in both Posts and Reactions | none |
| 3 | `activity_feed` | One Activity feed with filters, per-item unread state and Mark all as read | Read state works; the bell count still agrees | `activity_centre` (already on) |
| 4 | `guide_v2` | The interactive guide in My Split, reading today's rules | 4 CP per qualified view, Boost +4, Boost Plus +10, referral 10; no revised engine wording | none |

Left off, unchanged by this release: `live_points` (the revised points engine), `split_journey`,
`reaction_permanence`, `champions_periods`, `community_champions`, `founder_intelligence` and `feedback_recognition`.
Every other switch is as it was. Groups C and D of SP-UX-002 v1.3 stay inactive under their earlier conditions, and
PTS-2 stays held.

## 2. Deployment evidence

| Step | Evidence | Result |
| --- | --- | --- |
| Release | [PR #375](https://github.com/muyiwaomosa/crevant-prototype/pull/375), `c6017065` | Merged on Approval A; seven required checks green; tree identical to the reviewed 1fd9b91c; Vercel Production deployment succeeded |
| Plan, first attempt | [run 50651142307](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50651142307) | Stopped at the 90 minute verification limit; never reached member Production |
| Pipeline | [PR #378](https://github.com/muyiwaomosa/crevant-prototype/pull/378), `d0cd2aad` | One release run with two approval stages; faster subset script; seven required checks green |
| Release run | [run 50672434432](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50672434432) | Verification passed; plan listed exactly 20270129000000 and 20270129200000; apply pushed exactly those two; every check passed |
| Records | this PR | `appliedThrough` 20270129200000; the 5 allowlist entries of 20270129000000 removed |

Still held on member Production (19): 20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000,
20270126500000, 20270126800000, 20270129100000, 20270129300000, 20270129400000, 20270129550000, 20270129580000,
20270129600000, 20270129700000, 20270129800000, 20270130000000, 20270130100000, 20270130200000, 20270130300000.

## 3. Verification results

| Check | Result | Basis |
| --- | --- | --- |
| Throwaway verification, member sequence | Passed: 158 passed, 0 failed | Run 50672434432, verify-members |
| Throwaway verification, empty database | Passed | Run 50672434432, verify-empty |
| Verification evidence | Valid: same commit and run, inputs unchanged, 75 seconds old at apply | Run 50672434432, plan and apply |
| Drift check before the push | "Pending now, exactly as planned: 20270129000000 20270129200000" | Run 50672434432, apply |
| After the push | Every migration recorded; identity marker passed; member checks passed, 0 skipped, 17 held | Run 50672434432, apply |
| New switches | All nine created off; no existing switch changed (`on conflict do nothing`) | The two migrations; `scripts/members-workflows.test.mjs` |
| CI on every merged PR | Required checks green on main | PR #375 (`c6017065`), #378 (`d0cd2aad`) |
| Staging device acceptance | Accepted | Founder report before Approval A |
| Four switch smoke tests on Production | Passed | Founder report, December 20 |

## 4. Founder decisions recorded with this release

* **Approval stages did not pause.** The `members-production` environment has no Required reviewers, so release run
  50672434432 went from plan to apply without waiting (each stage started about seven seconds after it was queued, and
  GitHub recorded no approval). The founder accepted the completed deployment as the intended release outcome and
  decided, on December 20, to leave Required reviewers disabled for now. A member Production run still needs the
  founder's explicit authorization before anyone starts it, and every technical safeguard in the workflow still refuses
  on its own. Documented in `docs/MEMBER-PRODUCTION.md`.
* **split_journey stays off** for this release (founder decision, December 20).

## 5. Outstanding verification items

Recorded so they are not mistaken for passes.

| Item | Classification | Note |
| --- | --- | --- |
| Per-switch activation times and smoke test evidence | Insufficient data | The founder reported all four passed; individual times and screenshots were not given to Claude. Evidence stays private, outside the repository |
| 48 hours of app errors and Supabase CPU after activation | Insufficient data | Not yet reported |
| Activity read state at scale (many unread items, Mark all as read) | Potential risk | Covered by tests and Staging; Production volume is unproven |
| Reaction video picture-in-picture at 320 px | Potential risk, minor | Handle placement noted for the backlog; not a release blocker |
| An automatic plan to apply with no pause | Potential risk, accepted | Founder decision above; the drift check, evidence and identity checks still refuse any unplanned change |

No confirmed defects are open.

## 6. Economic restrictions, unchanged

No change to point rules, balances, earning rules or reward economics. `live_points` stays off, so the revised engine
and its wording stay hidden; the guide reads today's rules. Points stay simulated with no cash value. The 50:50
reaction attribution and zero-earning reposts are unchanged. Scrolling past a video earns nothing. No emails or
announcements, and no location tracking.

## 7. Rollback

| Layer | How | Limit |
| --- | --- | --- |
| A feature | Turn its switch off in Control Center. Turn off `activity_feed` before `activity_centre` | Instant; data is kept |
| App | Vercel instant rollback to the previous deployment | The previous build works on this schema: the two migrations only add functions, tables and switches |
| Database | None on Production (forward only); fix forward through Staging, plan and apply | Every feature is inert behind its switch |
