# SP-PRODUCT-003 v3.1, Packages A to F: member Production release

Founder Staging acceptance and Production release authorization, December 13, 2026. Scope frozen: Packages A to F, the
Package E bell correction, IR-1's server half and one release dependency fix. Nothing else.

Not in this release and not changed by it: real cash redemption, paid memberships, live rewards economy changes, PTS-2
(held, under its diagnostic review), Groups C and D of SP-UX-002 v1.3 (inactive under their existing conditions),
IR-1's affected-account procedure and reopening registration (each needs its own founder approval), and SP-PRODUCT-004
(backlog only).

## 1. What ships

| Migration | What it is | Behind a switch? |
| --- | --- | --- |
| `20270126700000_ir1_registration_name_guard` | IR-1: sign-up and profile saves refuse a display name that looks like a password. Changes no data | No (a security fix; an unchanged existing name is never refused) |
| `20270126900000_pkga_my_split_interest` | Package A: earning rules read, membership interest (interest only, nothing charged), repost mutes | `my_split_tabs`, `membership_interest`, `repost_mutes` |
| `20270127000000_pkgb_shadow_engine` | Package B: isolated progressive rewards simulation (2,500 CP simulated threshold; never touches live balances) | `shadow_engine` |
| `20270127100000_pkgc_reactions` | Package C: reactions and persistent 50/50 attribution | `reactions` |
| `20270127200000_pkgd_conversations` | Package D: threaded conversations | `conversations` |
| `20270127300000_pkge_activity` | Package E: Activity Centre behind the bell | `activity_centre` |
| `20270127400000_pkgf_pilot_split` | Package F: pilot view of My Split, points only | `pilot_split` |
| `20270127500000_pkge_bell_count` | Package E correction: the bell counts each thing once | Read only by the Activity Centre paths |
| `20270127600000_pkga_earning_rules_compat` | Release dependency (below) | Read only by `my_split_tabs` |

Every new switch is created **off**. Member Production is applied through `20270126600000` today.

Stay held on member Production: `20261223000000`, `20261224000000`, `20261226000000`, `20261227000000` (waitlist and
UX-004), `20270126400000` and `20270126500000` (Group D), `20270126800000` (PTS-2).

## 2. The one release dependency found, and its fix

Package A's `app_earning_rules` read PTS-2's video playback limit (`sim.video_attention_policy`) with no existence
guard. PTS-2 stays held, so on member Production How to Earn would have failed. The hold guard caught it (rule R2).

Fix: `20270127600000` replaces `app_earning_rules` with the same body, except that it reads the playback limit only
when PTS-2 exists, and answers `video_max_rate: null` otherwise. Same signature, every other value the same, nothing
written. It went to Staging first (PR 303, CI, Staging deploy), so Staging and the release candidate are the same code.

The guard accepts the earlier unguarded read only through a new, mechanically checked entry
(`REVIEWED_SUPERSEDED_USES` in `scripts/db/members-held-guard.mjs`): the superseding migration must be released in the
same set, be the newest definition of the function, and use the object only behind a guard, and the earlier migration
may not use it anywhere else. `scripts/members-workflows.test.mjs` proves the guard still refuses when any of those is
false. Five more reviewed entries (`REVIEWED_VALUE_USES`) cover the word `feedback_recognition` in `app_features`,
which is the released switch name, not the held Group D point action, as the existing v1.3 entry already records.

## 3. Deployment sequence

New features stay off throughout. Each step needs the one before it.

| # | Step | Who | Production change? |
| --- | --- | --- | --- |
| 1 | Release candidate PR into `main`; CI's seven required checks green | Claude | No |
| 2 | Merge the PR. Vercel deploys app.splitpost.ca | Claude, **only on your approval** | App only. With the migrations absent, each new call falls back (the Production compatibility check proves every one is allowlisted with its fallback), and every switch reads off |
| 3 | **Plan**: `deploy-db-members-production`, mode `plan`, at the merge commit | **You** | No. Dry run: lists what apply would push |
| 4 | Review the plan against §4 | You and Claude | No |
| 5 | **Apply**: same workflow, mode `apply`, same commit, phrase, project ref, `backup_confirmed`, then the `members-production` environment approval | **You** | Database: the nine migrations, then every member check |
| 6 | Records PR: `appliedThrough` to `20270127600000`, the released calls leave `config/rpc-ahead-of-production.json` | Claude | No |
| 7 | Switches on, in dependency order (§5), each followed by its smoke test | **You**, Control Center | Yes, one feature at a time |

Workflow: https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml
(Run workflow, branch `main`).

Exact inputs:

| Input | Plan | Apply |
| --- | --- | --- |
| `mode` | `plan` | `apply` |
| `expected_commit` | the full merge commit SHA on `main` | the same SHA |
| `confirm_project_ref` | the member Production project reference | the same |
| `confirm_phrase` | empty | `APPLY TO MEMBER PRODUCTION` |
| `backup_confirmed` | unticked | ticked, only once a fresh backup or restore point exists |

## 4. What the plan must show

The pending list, in this order and nothing else:

```
20270126700000_ir1_registration_name_guard.sql
20270126900000_pkga_my_split_interest.sql
20270127000000_pkgb_shadow_engine.sql
20270127100000_pkgc_reactions.sql
20270127200000_pkgd_conversations.sql
20270127300000_pkge_activity.sql
20270127400000_pkgf_pilot_split.sql
20270127500000_pkge_bell_count.sql
20270127600000_pkga_earning_rules_compat.sql
```

and "Held for member Production:" naming exactly `20261223000000 20261224000000 20261226000000 20261227000000
20270126400000 20270126500000 20270126800000`. Anything different: stop, do not apply.

`20270126700000` is older than the held `20270126800000`; that is expected and already how the hold works (the held
one is left out of the folder the CLI sees, so nothing is out of order).

After apply, the workflow runs every member check for what is applied: `101`, `103` to `110` for this release (`102`,
PTS-2's, is skipped because its migration is held).

## 5. Switch activation, in dependency order

All in Control Center, Switches. Each is independent to turn off again.

1. `my_split_tabs`, `membership_interest`, `repost_mutes` (Package A; no dependencies).
2. `shadow_engine` (Package B; simulation only, isolated from live balances).
3. `reactions` (Package C).
4. `conversations` (Package D).
5. `activity_centre` (Package E; reads reactions and conversations, so after 3 and 4).
6. `pilot_split` (Package F; reads the shadow engine's simulation, so after 2).

Not turned on: anything of Groups C and D, PTS-2, or any switch outside this list.

## 6. Smoke tests and acceptance checklist

After the apply, before any switch:
* [ ] Apply run green, every member check passed.
* [ ] Home, a post and a profile load on app.splitpost.ca; no member-facing change.
* [ ] Sign-up with a password-like name is refused (IR-1); a normal name passes.

After each step of §5:
* [ ] A: My Split shows Overview, How to Earn, History; How to Earn loads without error (with PTS-2 held it has no
  playback speed sentence, by design); Support shows the interest amounts labelled "Interest only"; Mute reposts appears on a profile menu.
* [ ] B: Insights, Operations, Pilot economy simulation runs; live points and balances unchanged.
* [ ] C: reactions on a post; Add your take; attribution shown.
* [ ] D: reply to a comment and to a reply; both thread correctly.
* [ ] E: the bell counts a comment on your own post once; opening Notifications clears it.
* [ ] F: My Split, Pilot preview shows points only, no money value.

Pass: all ticked. Fail: any member-facing error. A failure means that switch off, not a fix forward on the day.

## 7. Rollback

| Layer | Rollback | Limit |
| --- | --- | --- |
| Features | Turn the switch off in Control Center | Instant, none |
| App | Vercel instant rollback to the previous deployment | Safe: every replaced function keeps its signature |
| Database | None on Production (forward only, existing governance) | Every feature is inert behind its switch; IR-1 only refuses password-like names. A defect is fixed forward |

## 8. Risks, stated plainly

* **Confirmed, fixed:** the PTS-2 dependency in §2.
* **Potential risk:** two changes are not behind a switch: IR-1's refusal (intended) and Package A's replacement of
  `app_home_feed_page` for repost mutes, which returns the same rows when nobody has muted anyone. Both are covered by
  the full database suite and Staging acceptance.
* **Insufficient data:** none of this has run under real concurrent pilot traffic. Staging acceptance does not prove
  Production load. Watch Home errors and Supabase CPU for 48 hours after each switch.
* No new infrastructure, services or spending.

## 9. Release record

| Step | Evidence | Result |
| --- | --- | --- |
| 1, 2 | PR #304, merge commit `7cfab73f7a00b37be822b3e790f2f6d755377db8` | Merged on the founder's approval; seven required checks green |
| 3, 4 | Plan run 49062195144 | Would push exactly the nine migrations of §1; seven held |
| 5, first attempt | Apply run 49065950232 | Cancelled at the 45 minute verification limit before the Production job; nothing changed |
| Correction | PR #306, merge commit `d90f8946b03d1a70cb733ac2729260ed5c699493` | Verification limit 90 minutes; test 720 independent of the time of day. The only difference from the plan's commit, so no new plan (founder exception) |
| 5 | Apply run 49115501072 at `d90f8946` | Applied the nine migrations; would-push list identical to the plan's; checks 101 and 103 to 110 passed; member checks passed (0 skipped, 5 held) |
| Baseline | Founder smoke test with every new switch off | Accepted |
| 6 | PR #308, merge commit `e6ae6e3a621825b637e5d9ef2928ff8ca232e9e4` | `appliedThrough` 20270127600000; 27 entries left the allowlist; Group D's 5 and the waitlist's 3 stay; seven required checks green |
| 7 | Switch activation (§5), all eight switches, by the founder in Control Center | Activated and accepted by the founder on December 13, 2026 (per-switch times and smoke evidence were not given to Claude; see `RELEASE-CLOSURE.md` §4) |
| Close | Founder acceptance, December 13, 2026 | **Release closed.** Final record: `docs/sp-product-003/RELEASE-CLOSURE.md` |
