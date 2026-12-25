# Premium redesign (design_v3): Production release candidate

Status: **candidate, not approved.** Nothing here has been merged into `main`, deployed, applied to member Production or
switched on there. Every Production step below is the founder's, after the founder's separate explicit approval.

Prepared under docs/RELEASE-GOVERNANCE.md and docs/MEMBER-PRODUCTION.md, following the SP-PRODUCT-007 candidate
(docs/sp-product-007/PRODUCTION-RELEASE.md, muyiwaomosa/crevant-prototype#418, its release lists from #421): a branch
carrying the Staging work, as a draft pull request into `main`, with the member Production release lists changed for
exactly the migrations below.

**Snapshot:** the `staging` tree at e2bf49c9 (#436) on top of `main` at 1a8980bf (#418 + #427), minus the staging-only
switch workflow (#407, kept out of `main` by the founder's Dec 23 decision, as in #418), with `main`'s
docs/sp-product-007/PRODUCTION-RELEASE.md and #427's Home Clique spacing (main only) kept. The branch is cut from
`main` at 1a8980bf. Anything merged into `staging` after e2bf49c9 is not in this candidate.

## 1. What the release is

1. **Frontend.** Merging into `main` deploys the member app with the premium redesign to app.splitpost.ca. Every
   redesign screen is behind `design_v3`. Until the database step creates the switch, `app_features` does not name it
   and the app reads it as off (`designV3: r.design_v3 === true`); after it, the switch is created **off**. With it off,
   members see the app as today, except the two changes listed in section 6 (R1, R2) that are not behind `design_v3`.
2. **Database.** Two migrations leave the hold and reach member Production through
   `release-db-members-production.yml`, in this order: **20270131000000_ux13_first_run_interests** (#426, founder
   decision Dec 24, 2026: "Include 426"; section 3) and **20270131100000_design_v3**.
3. **Switch.** The founder turns `design_v3` on in Control Center on Production when ready (and off to roll back).

No Edge Function deploy (no file under `supabase/functions/` changes). No switch default, economic rule, point,
ledger, award, balance, policy, identifier or secret changes.

## 2. Migrations

Member Production has applied, through the SP-PRODUCT-007 release run 51474235758 (success, Dec 24, 2026, at
6b6e589c): the member subset through 20270130900000 (20270129800000, 20270130500000, 20270130600000, 20270130700000,
20270130900000 were its last five). The ledger (`config/member-production-schema.json` `appliedThrough`) still reads
20270129200000: that run's step 14 ledger PR has not been made (see section 7, item D4). Pending on `main` after this
merge, exactly:

| Version | What | Rollback |
|---|---|---|
| 20270131000000 ux13_first_run_interests (#426) | `app_set_profile_details` as 20270116000000 (applied on member Production) wrote it, plus: while `ux13_my_interests` is on, the member's interests are also added to `social.member_interest_nodes`. **One-time additive copy for every member** (a data change, section 3). No table, switch, point, ledger or policy change. | forward only on member Production; rows added are the members' own interests and are kept. scripts/db/staging-rollback-ux13-first-run-interests.sql is Staging only (restores the function). |
| 20270131100000 design_v3 | adds `design_v3` to the switch list (dynamic widening of the check constraint, as every switch migration since 20270126000000), creates it **off** (`on conflict do nothing`), and recreates `public.app_features` as 20270130500000 (applied on member Production) wrote it, plus `'design_v3'`. Nothing stored, nothing read or written beyond the switch. | turn `design_v3` off (seconds); member Production is forward only (no down migration): a defect is fixed by a forward migration through the same workflow. scripts/db/staging-rollback-design-v3.sql is **Staging only** (its header: never against Production). |

Dependencies, checked by the hold guard (`scripts/db/members-held-guard.mjs`, rules R1 to R4) and pinned in
`scripts/members-workflows.test.mjs` ("the premium redesign (design_v3) member Production release"):

* **20270131000000** depends on **no held migration**: it uses `taxonomy.*` and `social.member_interest_nodes` from the
  released 20270126300000 and `ops.feature_on`; no held migration defines or replaces `app_set_profile_details` (its
  later held definitions, 20270108000000 and 20270116000000, were released long ago). The guard has no finding for it.
* **20270131100000** depends on **no held migration**. Every switch its `app_features` names is created by a released migration
  already on member Production (`feedback_recognition` and `community_champions` by 20270126000000; `live_points`,
  `split_journey`, `founder_intelligence` and the other SP-005 program switches by 20270129200000;
  `sequenced_mentions` by 20270129800000; `visual_first` by 20270130500000). The only guard finding is the word
  `feedback_recognition`, which the held 20270126400000 also adds as a point action: the same reviewed value use
  (REVIEWED_VALUE_USES) every released `app_features` since 20270126000000 carries. The test proves the body equals
  20270130500000's plus `design_v3` and nothing else.
* No held migration defines or replaces `public.app_features` or rewrites the switch constraint statically (R1, R4).
* The two do not depend on each other: the release test proves each would be accepted released alone.
* Still held, unchanged: BL-009, UX-004, Group D (20270126400000, 20270126500000), PTS-2 (20270126800000), every
  SP-PRODUCT-005 waitlist, engine, split journey, leaderboard, permanence, dashboard and wave migration (20270129100000
  to 20270130300000 except 20270129800000), Conversations v2 (20270130400000).

Release list changes on this branch: `supabase/members-held-migrations.txt` (the two lines removed),
`supabase/members-independent-migrations.txt` (20270131000000 then 20270131100000 appended with their reasons: newer
than held migrations, so reviewed independent migrations), one REVIEWED_VALUE_USES entry in `scripts/db/members-held-guard.mjs`, the
fixture `scripts/fixtures/members-before-design-v3-release` (the hold before this release), and the release tests.
No guard rule changed. `config/rpc-ahead-of-production.json` unchanged (neither adds a function).

## 3. 20270131000000 (#426): included (founder decision, Dec 24, 2026)

First-run interests reach My Interests: `app_set_profile_details` also adds the member's interests to
`social.member_interest_nodes` while `ux13_my_interests` is on, and **the migration runs a one-time additive copy for
every member** (adds missing interest rows from `social.member_topics`; never removes; skips an interest whose topics
the member already chose individually).

* Independent: the guard passes with it released beside design_v3 (proved in the release test); its function body is
  20270116000000's (applied on member Production) plus the guarded insert; it uses only `taxonomy.*` and
  `social.member_interest_nodes` from released migrations.
* It is a **data change on member Production** (the one-time copy runs whatever `ux13_my_interests` says). Read-only
  count of rows it will add, worth running before step 4 (Production SQL Editor, brfdqkondnnzsguailcc):

```sql
begin transaction read only;
select count(*) as rows_to_add, count(distinct t.user_id) as members
  from social.member_topics t
  join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.kind = 'interest' and n.legacy_slug = t.topic
   and n.status <> 'deprecated'
 where not exists (select 1 from social.member_interest_nodes x where x.member_id = t.user_id and x.node_id = n.id)
   and not exists (select 1 from social.member_interest_nodes x
                   join taxonomy.nodes c on c.version_id = n.version_id and c.id = x.node_id and c.parent_id = n.id
                   where x.member_id = t.user_id);
rollback;
```

* With it, members who completed first run after `ux13_my_interests` went on get their interests in My Interests, so
  the design_v3 Discover pills and hero Follow reflect them. Including it in the candidate does not approve the merge,
  the database run or any switch: each is still the founder's separate approval.

## 4. Production compatibility (frontend against member Production as it is)

* `node scripts/check-rpc-compat.mjs` on this branch: clean (324 functions in 333 calls; checked against the ledger's
  20270129200000, stricter than what is applied; the 22 calls ahead are the existing allowlisted SP-005 ones, each with
  its fallback).
* Every RPC the design_v3 code adds a call to exists on member Production: `app_member_posts_kind_page`
  (20270129000000, 20270130500000), `app_discover_topic_posts` (20270118100000, 20270130500000), `app_set_my_interests`,
  `app_discover_creators`, `app_my_interests` (20270126300000), `app_popular_posts` (20270126300000, 20270130500000),
  `app_discover_feed`, `app_member_follow_list` (20261231700000), `app_conversation` (20270127200000), `app_comments`.
  Each call still degrades on a missing function (`isMissingFunction`).
* With `design_v3` off or absent: no redesign markup, no `data-design-v3` attribute, `designV3.css` matches nothing.
* With `design_v3` on: the app also reads `design_v2` as on (already on in Production).

What members see with `design_v3` on depends on Production switches that are **not** changed by this release:

| Redesign part | Needs on member Production | If off |
|---|---|---|
| Shell, header, tab bar, Home (Today, Clique capsule), cards | `design_v3` (and `design_v2`, on) | as today |
| Home reactions rail | `reactions` | no rail |
| Discover interest-led concept (pills, hero, creator tiles) | `ux13_discover` | the tabbed Discover with the redesign's colours only |
| Discover hero Follow, interest pills from My Interests | `ux13_my_interests` (#426 repairs members who joined after it went on) | no Follow; For you and catalog pills |
| Profile Reactions tab | `profile_reactions` | Posts and Saved only |
| **My Split restructure (ring, How you earn, More)** | `split_journey`, whose data (`app_my_points_by_source`, `app_my_connections`, `app_my_qualification`) is in the **held** 20270129400000 and 20270130000000 | the classic My Split with the redesign's tokens: **the founder's My Split concept does not appear on Production** (D2) |
| Conversations sheet details | `conversations`; v2 fields need the held 20270130400000 | the existing sheet |

Read-only switch check before step 6 (SQL Editor, brfdqkondnnzsguailcc):

```sql
begin transaction read only;
select feature, enabled from ops.feature_switches
 where feature in ('design_v2','design_v3','reactions','reaction_identity','profile_reactions','ux13_discover',
                   'ux13_my_interests','ux13_navigation','ux13_layout','conversations','split_journey','visual_first')
 order by feature;
rollback;
```

## 5. Founder steps, in order (each a separate approval)

The release workflow runs only from `main`, so this PR merges first; with `design_v3` absent the frontend is as today.

1. **Device review on Staging** with `design_v3` on (Home, Discover, Create, Profile, My Split at 320, 360, 390, 430 px
   and desktop, light and dark), knowing section 4's table (My Split and Discover on Production depend on other
   switches). Decide D2 and D3 (section 7). **Release readiness also needs the Staging acceptance rerun to pass**
   (section 6).
2. **Approve and squash merge this PR into `main`.** Vercel deploys app.splitpost.ca. Smoke check part 1 (section 6).
3. **Database dry run and backup.** `deploy-db-members-production.yml`, mode `plan`, on `main`, `expected_commit` = the
   full merge commit SHA of step 2 (`git rev-parse origin/main` after `git fetch origin main`; 40 hex characters, never a
   short SHA, never a branch name). It must list **exactly `20270131000000 20270131100000`**. Anything else: stop. Confirm a current backup or restore point (Supabase dashboard,
   Database, Backups).
4. **Start `release-db-members-production.yml`** on `main` (Actions, Run workflow, branch `main`) with:
   * `expected_commit`: the same full 40-character `main` SHA reviewed in step 3 (it must equal the commit the run uses:
     if anything merged into `main` since, start again from step 3 at the new tip);
   * `confirm_project_ref`: `brfdqkondnnzsguailcc`;
   * `confirm_phrase`: `APPLY TO MEMBER PRODUCTION`;
   * `backup_confirmed`: ticked only once the backup of step 3 exists.

   **Required reviewers are disabled on the `members-production` environment: there is no pause between plan and
   apply; starting it authorises the whole run, apply included.** Its own safeguards still hold: owner only, `main`
   only, release gate (commit, phrase, reference, backup), verification on throwaway databases (approved checksums,
   the member sets, the hold guard R1 to R4, every migration and check `--require-all`), evidence, plan, apply refused
   unless what is pending equals the plan exactly, then every member and shared check (`143_ux13_first_run_interests.sql` and `144_design_v3.sql` included).
   Wait for success. A failed check after apply: escalate, do not re-run around it.
5. **Member database check**: `deploy-db-members-production.yml`, mode `check`, on `main` at its tip. It must pass, and
   `143_ux13_first_run_interests.sql` must pass and `144_design_v3.sql` must report `design_v3` present and `app_features` naming it.
6. **Vercel deploy verification**: app.splitpost.ca's build tag equals the `main` commit; signed in as a member, the
   app looks as today (design_v3 off). Smoke check part 1 again.
7. **When ready, turn `design_v3` on** in Control Center on Production ("Premium redesign (shell, Home and cards)", switch `design_v3`). Smoke check part 2.
8. **Ledger PR** (Claude can prepare it after the run): `config/member-production-schema.json` `appliedThrough` to
   `20270131100000` (with the SP-PRODUCT-007 run recorded too, D4), the evidence log entries for both release runs.

## 6. Verification and smoke checks

**Staging acceptance is not passed.** The final hosted runs failed (ux13, run 51686512030; sp005, run 51686522840),
only on My Split sections the suites expect to see directly. A separate fix is being merged into `staging` and both
suites will be rerun; release readiness depends on that rerun passing (and this branch then refreshed if the fix
changes product code).

Before merge (on this branch): `npx tsc -b`, `npx vitest run`, `node --test scripts/*.test.mjs`, `npm run build`,
`node scripts/check-rpc-compat.mjs`; CI on this PR (all required checks, including the Production compatibility job and
the real member Production bundle check).

Part 1 (after merge, design_v3 off; phone and desktop, light and dark, no console errors): Home, Discover, Create,
Activity, Profile, My Split, Saved open with data exactly as before, with two known differences not behind design_v3:

* **R1, top comments in feeds**: a feed card with comments shows up to two comments and "View all N comments" (one
  read per card as it nears the screen, `app_conversation`, else `app_comments`). Visible to every member on merge.
* **R2, floating reaction window** (while `reaction_identity` is on): its videos fill the small window (cover), the
  original's sound button (full, lowered, muted), a clip without a poster shows its first frame.

Part 2 (after step 7): the redesign's header, tab bar with the split and Create, Home's Today and Clique capsule, cards
and reactions rail; Discover per section 4's table; Profile's three tabs; Support sheet; My Split (classic content in
the redesign's tokens unless `split_journey` is on); dark mode; no text-only regression with `visual_first` as it is.

## 7. Open founder decisions

* **D1 (decided Dec 24, 2026)**: 20270131000000 (#426) is included ("Include 426").
* **D2**: My Split. The restructure the founder approved renders only with `split_journey` on, which on Production has
  no data functions (they are in held SP-005 migrations). Options: accept the classic My Split in the redesign's tokens
  on Production for now; or a separate frontend change (Staging first) that renders the ring, How you earn and More on
  the classic page from data Production already has. No migration is needed for the second option, and none is
  proposed here.
* **D3**: R1 (top comments) ships to every member on merge, not behind `design_v3` (Control Center's design_v3 text lists top comments as part of the switch and says "Off: the app looks exactly as before", which is not exact). Accept, or gate it on `design_v3`
  in a small Staging PR first and refresh this branch.
* **D4**: the SP-PRODUCT-007 release apply (run 51474235758) is not yet recorded in `main`'s ledger
  (`appliedThrough` 20270129200000; the stale `config/rpc-ahead-of-production.json` entry for
  `app_my_videos_without_poster`). Record it in the step 8 ledger PR or a separate one first. The checks here are
  stricter for it (they assume less is applied), so it does not block this release.

## 8. Rollback

* **Redesign**: turn `design_v3` off in Control Center on Production. The app looks as before at the next load; nothing
  was stored.
* **Frontend**: Vercel instant rollback to the current Production deployment (`main` at 1a8980bf). With the database
  ahead, the earlier app keeps working (it never reads `design_v3`).
* **Database**: forward only on member Production; no down migration. The switch row and `app_features` entry are
  harmless while off. If the migration itself had to go, that would be a new reviewed forward migration through the same
  workflow (restoring 20270130500000's `app_features`); scripts/db/staging-rollback-design-v3.sql is for Staging only and
  must never be run against Production.
* **20270131000000**: forward only; the interests it added are the members' own and are kept (the Staging
  rollback script restores the function only).

## 9. Checklist

- [ ] Staging acceptance rerun (ux13 and sp005 hosted suites) passed after the My Split fix
- [ ] Founder device review on Staging; D2 to D4 decided
- [ ] Founder approves this PR; squash merge; smoke check part 1
- [ ] Plan mode lists exactly 20270131000000 20270131100000; backup confirmed
- [ ] Release workflow succeeded (no reviewer pause)
- [ ] Member database check passed; Vercel build tag equals `main`
- [ ] `design_v3` turned on by the founder when ready; smoke check part 2
- [ ] Ledger PR
