# SP-PRODUCT-004A and 004B: final release record

**Status: closed, pending the founder's formal acceptance in this PR.** On December 18, 2026 the founder reported: "All
11 switches on, smoke tests passed."

Scope as released: the combined SP-PRODUCT-004A and 004B release, including PRs #357 (simplified composer and the
animated Splitpost upload badge) and #359 (badge visibility). Nothing else. Approval A (December 17) covered the code,
the 13 migrations and post-media; Approval B (December 18) covered the switches below.

## 1. Activated feature switches

All eleven are on member Production, turned on by the founder in Control Center, Operational switches, one at a time
in this order, each followed by its smoke test.

| # | Switch (panel name) | Key | Smoke test |
| --- | --- | --- | --- |
| 1 | New visual system | `design_v2` | Home, Profile, Create, Settings in light and dark; no sideways scroll on a phone |
| 2 | Your posts on Home | `home_own_posts` | A new post stays on Home after a refresh and on another device |
| 3 | Profile grid | `profile_grid` | A profile with photos shows the grid |
| 4 | Simplified composer | `composer_v2` | Compact composer; the badge shows under Post while publishing; text, photo and video publish |
| 5 | Creator styling for text posts | `creator_styling` | The Aa panel styles a text post; the style shows on Home |
| 6 | Live camera | `live_camera` | The camera is asked for once; a photo and a video publish; denying it leaves Library |
| 7 | Video autoplay (muted) | `video_autoplay` | Plays muted in view, pauses away; scrolling past or watching earns no Connection Points |
| 8 | Stronger reaction screen | `take_v2` | React to this opens the full-screen reaction screen; Write works |
| 9 | Record a reaction with the camera | `take_capture` | Record, pause, resume, undo, share; plays with the original primary (post-media v9) |
| 10 | Sequenced reactions | `take_sequencing` | A sequenced reaction plays as one video |
| 11 | Recorded mentions | `mentions` | Clique first in suggestions; only members who accepted Privacy 1.4 are notified |

Already on and unchanged: `reactions`, `video_posts`, `video_playback`. Not activated, and unchanged by this release:
Groups C and D of SP-UX-002 v1.3, PTS-2 (held), and every switch outside this list.

## 2. Deployment evidence

| Step | Evidence | Result |
| --- | --- | --- |
| Release | [PR #358](https://github.com/muyiwaomosa/crevant-prototype/pull/358), `1d3a1f9b` | Merged on Approval A; seven required checks green; tree identical to the approved bcaa2517 |
| Plan | [run 50132136446](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50132136446) | Would push exactly the 13 migrations; seven held |
| Apply | [run 50148628215](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50148628215) | Applied 20270127700000 to 20270128900000; checks 111 to 123 passed |
| Check after the apply | [run 50160292777](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50160292777) | Nothing pending; identity marker passed |
| post-media | deploy record on `1d3a1f9b` (v9), [verify run 50180251688](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/50180251688) | 456 passed, 0 failed; source exact match |
| Policy requirements | `ops.set_policy_requirements`, event 2026-12-18 00:01:00.982243+00 | Terms 1.1, Privacy 1.4, Standards 1.0, Rewards 1.5, effective December 17, 2026 |
| Records | [PR #360](https://github.com/muyiwaomosa/crevant-prototype/pull/360), `af1aea15` | `appliedThrough` 20270128900000; 6 allowlist entries removed; post-media v9 ledger entry; policy record |

Still held on member Production: 20261223000000, 20261224000000, 20261226000000, 20261227000000, 20270126400000,
20270126500000, 20270126800000.

## 3. Verification results

| Check | Result | Basis |
| --- | --- | --- |
| Throwaway database verification (plan, apply, check runs) | Passed | The three runs above |
| Member Production checks after the apply | Passed: 0 skipped, 5 held | Runs 50148628215 and 50160292777 |
| post-media served build | 1d3a1f9b...044858ba..., the Staging v16 source | Verify run 50180251688, from GitHub's runner |
| post-media before the deploy | The approved v6 build was still served (the platform counted v7 and v8 for it) | Public verifier, 456 of 456 against db1ef754 (`docs/function-evidence-log.md`) |
| Live app bundle | Carries Privacy 1.4, Rewards 1.5 and the reacceptance screen | Checked on app.splitpost.ca, December 17 |
| CI on every merged PR | Seven required checks green | PR #358, #360 |
| Staging device acceptance | Accepted | Founder, December 17 |
| Eleven switch smoke tests on Production | Passed | Founder report, December 18 |

## 4. Outstanding verification items

Recorded so they are not mistaken for passes.

| Item | Classification | Note |
| --- | --- | --- |
| Per-switch activation times and smoke test evidence | Insufficient data | The founder reported all eleven passed; individual times and screenshots were not given to Claude. Evidence stays private, outside the repository |
| 48 hours of Home errors, post-media errors and Supabase CPU after activation | Insufficient data | Not yet reported |
| Reaction recording and commentary audio across real member devices | Potential risk | Accepted on the founder's devices; wider device variety is unproven |
| A brief flash of the previous design after sign-in (FA-05) | Potential risk | Seen on Staging before; watch for it on Production |
| Members who have not yet accepted Privacy 1.4 get no mention record until they do | By design | Not a defect; the policy update screen asks every member on their next visit |
| Platform version counters can move without a code change | Potential risk, mitigated | Ledger and verify versions only ever come from deploy.mjs's posted record; rollback is by commit |

No confirmed defects are open.

## 5. Economic restrictions, unchanged

No change to point rules or reward economics. The 50:50 reaction attribution and zero-earning reposts are unchanged.
Video autoplay earns nothing. The 25-creator Clique limit applies to new memberships only; existing memberships are
untouched. No emails or announcements, and no location tracking.

## 6. Rollback

| Layer | How | Limit |
| --- | --- | --- |
| A feature | Turn its switch off in Control Center. Turn off `creator_styling` before `design_v2` or `composer_v2`, and `take_capture` and `take_sequencing` before `take_v2` | Instant; data is kept |
| post-media | `scripts/functions/deploy.mjs rollback` to `db1ef754` (ledger v6, verify run 48328038988), then Verify Edge Functions | Keep `take_capture` and `take_sequencing` off first |
| Policy requirements | `ops.set_policy_requirements` back to Privacy 1.3 and Rewards 1.4 | Acceptances already given stay recorded |
| App | Vercel instant rollback to the previous deployment | Every changed call degrades when missing |
| Database | None on Production (forward only); fix forward through Staging, plan and apply | Every feature is inert behind its switch |
