# Premium redesign (design_v3, with v8): Production release candidate

Status: **candidate, not approved.** Nothing here has been merged into `main`, deployed, applied to member Production or
switched on there. Every Production step below is the founder's, after the founder's separate explicit approval.

Prepared under docs/RELEASE-GOVERNANCE.md and docs/MEMBER-PRODUCTION.md, following the SP-PRODUCT-007 candidate
(docs/sp-product-007/PRODUCTION-RELEASE.md, muyiwaomosa/crevant-prototype#418, its release lists from #421): a branch
carrying the Staging work, as a draft pull request into `main`, with the member Production release lists changed for
exactly the migrations below.

**Snapshot:** the `staging` tree at bd77fc32 (#426, #429 to #436, #438 to #454) on top of `main` at 1a8980bf (#418 +
#427), minus the staging-only switch workflow (#407, kept out of `main` by the founder's Dec 23 decision, as in #418),
with `main`'s docs/sp-product-007/PRODUCTION-RELEASE.md and #427's Home Clique spacing (main only) kept. The branch is
cut from `main` at 1a8980bf. Anything merged into `staging` after bd77fc32 is not in this candidate.

## 1. What the release is

1. **Frontend.** Merging into `main` deploys the member app with the premium redesign and its v8 screens (#440 to
   #446, #449, #451) and the acceptance fixes (#452 to #454) to app.splitpost.ca. Every redesign screen is behind `design_v3`. Until the database step creates
   the switch, `app_features` does not name it and the app reads it as off (`designV3: r.design_v3 === true`); after it,
   the switch is created **off**. With it off, members see the app as today, except the one change listed in section 7
   (R2) that is not behind `design_v3`.
2. **Database.** Three migrations leave the hold and reach member Production through
   `release-db-members-production.yml`, in this order: **20270131000000**, **20270131100000**, **20270131300000**
   (section 2). Two v8 migrations stay held because they need held migrations (section 3).
3. **Switch.** The founder turns `design_v3` on in Control Center on Production when ready (and off to roll back).

No Edge Function deploy (no file under `supabase/functions/` changes). No switch default, economic rule, point,
ledger, award, balance, policy, identifier or secret changes.

## 2. Migrations released, in order

Member Production has applied, through the SP-PRODUCT-007 release run 51474235758 (success, Dec 24, 2026, at
6b6e589c), the member subset through 20270130900000. The ledger (`config/member-production-schema.json`
`appliedThrough`) still reads **20270129200000**: that run's ledger PR has not been made (note in section 8). The
applied set used below is `main`'s migrations up to 20270130900000 minus the held list (the independent list
included), which is what `members-subset.sh unheld` gives on `main`. Pending on `main` after this merge, exactly:

| # | Version | One line |
|---|---|---|
| 1 | **20270131000000** ux13_first_run_interests (#426) | `app_set_profile_details` as 20270116000000 wrote it, plus first-run interests reach My Interests while `ux13_my_interests` is on; **a one-time additive copy runs for every member** (adds missing interest rows, never removes). |
| 2 | **20270131100000** design_v3 | The `design_v3` switch, created **off**; `app_features` = 20270130500000's body plus `design_v3`. |
| 3 | **20270131300000** v8_small_reads (#447) | Four read-only member functions, each answering nothing unless `design_v3` is on: `app_member_since` (profile "Member since"), `app_insights_totals` (Insights tiles and chart), `app_activity_new_posts` (Activity "New posts", also needs `activity_centre` and `activity_feed`), `app_posts_takes` (first takes of up to 50 posts). Nothing stored, no function replaced, no new switch. |

Independence from every migration still held, each object checked against what member Production already has (the
hold guard `scripts/db/members-held-guard.mjs` R1 to R4; a per-object scan of every migration that creates, alters or
replaces each name; and a throwaway database built from the member subset alone):

* **20270131000000** uses `app_set_profile_details` (last defined by 20270116000000, applied), `taxonomy.nodes`,
  `taxonomy.active_version`, `taxonomy.selection_limit` (20270104000000, 20270108000000), `social.member_interest_nodes`
  and `social.member_interests_copy_legacy` (20270126000000), `social.member_topics`, `social.topics`,
  `social.profile_details` (released 2026 migrations), `social.official_onboarding_follow` (20261225000000, released out
  of order). No held migration defines or alters any of them. Guard: no finding.
* **20270131100000** names only switches created by released migrations (`feedback_recognition`,
  `community_champions` 20270126000000; the SP-005 program switches 20270129200000; `sequenced_mentions` 20270129800000;
  `visual_first` 20270130500000). Its only guard finding is the word `feedback_recognition`, which the held
  20270126400000 also adds as a point action: the reviewed value use (REVIEWED_VALUE_USES) every released
  `app_features` since 20270126000000 carries. The release test proves the body is 20270130500000's plus `design_v3`.
* **20270131300000** uses `public.profiles`, `social.posts`, `likes`, `comments`, `saves`, `reposts`, `follows`,
  `clique_members`, `mutes`, `profile_details`, `visible_members`, `post_media_json`, `current_member` (all released in
  2026), `social.reactions` and `public.app_post_takes` (20270127100000), `social.activity_read`, `activity_item_reads`
  and `activity_item_key` (20270129000000), `social.post_listable` (20270130500000), and the `design_v3`,
  `activity_centre` and `activity_feed` switch names (20270131100000 in this release; SP-PRODUCT-003;
  20270129000000). The one held migration touching any of these is 20270129580000 (reaction permanence), which only
  makes `social.reactions.original_creator_id` nullable: these reads compare it by equality, so the answer is the same
  with or without it. No held migration replaces `app_post_takes` (its only definition is 20270127100000), so
  `app_posts_takes` returns exactly Production's columns. Guard: no finding, no reviewed entry needed.
* Runtime proof (local throwaway database, member subset only: every unheld migration through 20270131300000, none of
  the held ones): `supabase/tests-local/99993_ux13_first_run_interests.sql`, `99994_design_v3.sql` and
  `99996_v8_small_reads.sql` all pass. `scripts/db/members-workflow-test.sh` applies the unheld set without the held
  ones and passes every member check with `--require-all`.
* The three do not depend on each other: the release test proves each would be accepted released alone.

Release list changes on this branch: `supabase/members-held-migrations.txt` (the three lines removed),
`supabase/members-independent-migrations.txt` (the three appended in order with their reasons: newer than held
migrations, so reviewed independent migrations), one REVIEWED_VALUE_USES entry in `scripts/db/members-held-guard.mjs`
(20270131100000; 20270131300000 needs none), the fixture `scripts/fixtures/members-before-design-v3-release` (the hold
before this release: `staging`'s lists at bd77fc32, unchanged since 462f8b1f), and the release tests (`scripts/members-workflows.test.mjs`,
`scripts/check-rpc-compat.test.mjs`). No guard rule changed. `config/rpc-ahead-of-production.json` unchanged: the four
entries of 20270131300000 stay until the apply is recorded (the ledger PR removes them).

## 3. Not released: two v8 migrations stay held

| Version | Why it cannot go | Evidence |
|---|---|---|
| **20270131200000** v8_reactions_data (#441) | `social.reaction_rank_counted` (Top reactions' ranking exclusion) calls `ops.champions_excluded`, which only the **held** 20270126500000 (SP-UX-002 v1.3 S7 Community Champions) creates. | Guard: `R2 20270131200000 uses ops.champions_excluded with no existence guard, which only the held 20270126500000 creates`. On the member-subset database the migration **fails to apply** (`reaction_rank_counted` is a SQL function, checked at creation: `function ops.champions_excluded(uuid) does not exist`). |
| **20270131400000** v8_champions_avatars (#448) | It rebuilds the Champions boards and opt-in, which exist only in held migrations. | Guard: R1 on `public.app_champions_set_show` (held 20270126500000), `sim.champions_period_board` (held 20270129400000, 20270129550000), `sim.champions_board` (held 20270129550000), `sim.champions_category_board` (held 20270130100000); R2 on `social.champion_preferences`, `sim.champions_settings`, `sim.champions_totals`, `ops.champions_excluded` and nine more. On the member-subset database: `relation "social.champion_preferences" does not exist`. |

The release test pins both: releasing either beside the three is refused by the guard.

How their screens degrade on Production (the client treats a missing function as null and hides the section; the
allowlist entries in `config/rpc-ahead-of-production.json` record each fallback):

* No Home **Reactions** rail and no Home **Top reactions** rail (`reactionsFeed` and `topReactions` return null; both
  rails render nothing). The full Top reactions page (`/app/top-reactions`, reachable from a post's "Top reactions"
  link while `reactions` is on) shows only "Top reactions isn't available right now." (since #452: the earlier second
  line, which said reactions were still on Home, is gone, as it was untrue on Production).
* Champions keeps today's opt-in wording, records no wording and offers no re-opt-in (`championsOptIn` null). On
  Production Champions is not shown at all today (section 4).

To release them later: 20270131400000 goes only with (or after) the Champions and SP-005 leaderboard migrations it
builds on. 20270131200000 could go alone only through a new forward migration (Staging first, founder review) that
does not use `ops.champions_excluded`; none is proposed here.

**Champions opt-in wording.** Production members keep today's Champions opt-in wording until 20270131400000 is
released there. The new wording ("Let other members see your display name, profile photo, main interest, ranking,
approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn
this off anytime.") is the founder-approved text (Dec 25, 2026: "Allow profile photos", "New wording, new opt-ins",
"Record the wording"); the app shows it only when the server reports the current wording version.

## 4. What members see on Production with `design_v3` on

Production switch values below come from the repository's own records, never from a Production query:
docs/sp-product-003/RELEASE-CLOSURE.md (Dec 13), docs/sp-product-004/RELEASE-CLOSURE.md (Dec 18),
docs/MEMBER-PRODUCTION.md (Dec 20 row), docs/sp-ux-002/v1.3/production/01-production-v13-activate-ab.sql (Groups A and
B, Dec 11), and the migrations' defaults (every new switch is created off). Where no record exists: **unknown**. The
founder confirms them with the read-only query below before step 7.

| v8 part | Needs | Production (record) | Result |
|---|---|---|---|
| Shell, header, tab bar, Home Today and Clique tiles, colour-block cards, Discover v8 (interest-led top, trending, search, interest page), Profile and Create v8, shared Sheet | `design_v3` (+ `design_v2`), `ux13_discover`, `ux13_my_interests` | `design_v2` on (Dec 18); `ux13_discover`, `ux13_my_interests` on (Dec 11) | **Full** |
| Home **Reactions** rail | `reactions` + `app_reactions_feed` (held 20270131200000) | `reactions` on (Dec 13) | **Falls back**: hidden |
| Home **Top reactions** rail and page | `reactions` + `app_top_reactions` (held) | as above | **Falls back**: rail hidden; page reads "Top reactions isn't available right now." |
| **Reaction strips** under cards, a post's reactions rail | `reactions` + `app_post_takes` (applied) | on | **Full** |
| **50/50 chip** (cards, Top reactions, profile) | `live_points` **and** `reaction_identity` | `reaction_identity` on, `live_points` **off** (Dec 20) | **Falls back**: no chip |
| **React sheet** (Record / Upload / Write) | `take_v2` | on (Dec 18) | **Full** (off would mean the old take page) |
| **My Split v8** (ring, How you earn, More) | `split_journey` (data in held 20270129400000, 20270130000000) | **off** (Dec 20) | **Falls back**: classic My Split in the redesign's tokens |
| **Community Champions** v8 (podium, photos, interests) | `community_champions` + `app_champions` (held 20270126500000); photos need held 20270131400000 | **off** (Dec 11 precondition, Dec 20 left off); `champions_periods` off | **Falls back**: not shown at all |
| Activity v8 and **New posts** filter | `activity_centre`, `activity_feed` + `app_activity_new_posts` (released here) | both on (Dec 13, Dec 20) | **Full** after the database step (the filter is offered only once its read answers, #452) |
| Insights v8 tiles and chart | `app_insights_totals` (released here) | n/a | **Full** after the database step (before it: today's Overview) |
| Profile "Member since" | `app_member_since` (released here) | n/a | **Full** after the database step |
| Profile Reactions tab | `profile_reactions` | on (Dec 20) | **Full** |
| Conversations sheet | `conversations`; v2 fields need held 20270130400000 | on (Dec 13) | The existing sheet in the v8 look |
| Listing under `visual_first` | `visual_first` (created off by 20270130500000; the founder turns it on, SP-007 step 12) | **unknown** (no record) | either value works |
| **Support prototype** | `supportPrototypeGate`: the Staging Supabase URL **and** the build-time Staging flag (`__CREVANT_STAGING_PREVIEW__`, never true in a Vercel Production build) | n/a | **Never on Production**; the v8 Support sheet head (`V8SupportHead`) is words only |

Read-only switch check before step 7 (SQL Editor, brfdqkondnnzsguailcc):

```sql
begin transaction read only;
select feature, enabled from ops.feature_switches
 where feature in ('design_v2','design_v3','reactions','reaction_identity','live_points','take_v2','profile_reactions',
                   'ux13_discover','ux13_my_interests','split_journey','community_champions','champions_periods',
                   'activity_centre','activity_feed','conversations','visual_first')
 order by feature;
rollback;
```

**Media before caption (FA-05), founder decision "Hybrid" (Dec 25, 2026; #453).** The feed keeps the approved v8 look
(light feed cards may show the big caption above the photo). On the post page the media comes first: the photo or
video fully first, the caption below it, nothing over the video's controls, and videos fill the width (landscape
videos no longer show as a thin strip).

## 5. Production compatibility (frontend against member Production as it is)

* `node scripts/check-rpc-compat.mjs` on this branch: clean (331 functions in 340 calls, checked against the ledger's
  20270129200000, stricter than what is applied; 29 calls ahead, each allowlisted with its fallback: the existing SP-005
  and SP-007 ones plus the seven v8 ones).
* With `design_v3` off or absent: no redesign markup, no `data-design-v3` attribute, the redesign CSS matches nothing.
* With `design_v3` on: the app also reads `design_v2` as on (already on in Production).

## 6. Founder steps, in order (each a separate approval)

The release workflow runs only from `main`, so this PR merges first; with `design_v3` absent the frontend is as today.

1. **Device review on Staging** with `design_v3` on (Home, Discover, Create, Profile, My Split, Activity, Insights at
   320, 360, 390, 430 px and desktop, light and dark), knowing section 4 (the Reactions rails, the 50/50 chip, My Split
   v8 and Champions do not appear on Production).
2. **Approve and squash merge this PR into `main`.** Vercel deploys app.splitpost.ca. Smoke check part 1 (section 7).
3. **Database plan and backup.** `deploy-db-members-production.yml`, mode `plan`, on `main`. `expected_commit` = the
   **full 40-character SHA of the squash merge commit of step 2**: `git fetch origin main && git rev-parse origin/main`
   (40 hex characters; never a short SHA, never a branch name, never this PR's head). It must list **exactly
   `20270131000000 20270131100000 20270131300000`**, in that order. Anything else: stop. Confirm a current backup or
   restore point (Supabase dashboard, Database, Backups). Optional: the read-only count of the interest rows #426 will
   add (section 9).
4. **Start `release-db-members-production.yml`** on `main` (Actions, Run workflow, branch `main`) with:
   * `expected_commit`: the same full 40-character `main` SHA as step 3 (it must equal the commit the run uses: if
     anything merged into `main` since, start again from step 3 at the new tip);
   * `confirm_project_ref`: `brfdqkondnnzsguailcc`;
   * `confirm_phrase`: `APPLY TO MEMBER PRODUCTION`;
   * `backup_confirmed`: ticked only once the backup of step 3 exists.

   **There is no reviewer pause** (required reviewers are disabled on `members-production`): **starting it authorises
   the whole run, apply included.** Its safeguards: owner only, `main` only, release gate (full commit, phrase, project
   reference, backup), verification on throwaway databases (approved checksums, the member sets, the hold guard R1 to
   R4, every migration and check `--require-all`), evidence, plan, apply refused unless what is pending equals the plan
   exactly, then every member and shared check (`143_ux13_first_run_interests.sql`, `144_design_v3.sql`,
   `146_v8_small_reads.sql` included; `145` and `147` reported held). Wait for success. A failed check after apply:
   escalate, do not re-run around it.
5. **Member database check**: `deploy-db-members-production.yml`, mode `check`, on `main` at its tip. It must pass:
   nothing pending, 143, 144 and 146 pass, the held ones (20270131200000 and 20270131400000 among them) reported held.
6. **Vercel build tag check**: app.splitpost.ca's build tag equals the `main` commit of step 2; signed in as a member,
   the app looks as today (`design_v3` off). Smoke check part 1 again.
7. **When ready, turn `design_v3` on** in Control Center on Production (switch `design_v3`), after reading the switch
   query of section 4. Smoke check part 2.
8. **Ledger PR** (Claude can prepare it after the run): `config/member-production-schema.json` `appliedThrough` to
   `20270131300000` (recording the SP-PRODUCT-007 run too, section 8), the four `20270131300000` entries removed from
   `config/rpc-ahead-of-production.json` (and the stale `app_my_videos_without_poster`), the evidence log entries for
   both release runs.
9. **Sync `main` back to `staging`** (docs/RELEASE-GOVERNANCE.md, "Keeping Staging in step with main's release
   records"): `git fetch origin main staging && node scripts/branch-drift.mjs`; if it reports release-record paths, a
   pull request into `staging` titled "Staging: bring main's release records back" takes `main`'s side for each (held
   and independent lists, fixture, release tests, this record, the ledger), keeps every staging-ahead change and the
   staging-only switch workflow (#407); squash merge on green; rerun the script: zero (b) and (c) paths.

## 7. Verification and smoke checks

Before merge (on this branch): `npx tsc -b`, `npx vitest run`, `node --test scripts/*.test.mjs`, `npm run build`,
`node scripts/check-rpc-compat.mjs`; CI on this PR (all required checks, including the Production compatibility job
and the real member Production bundle check). Staging acceptance passed on ed085d7d (ux13 run 51700190723, sp005 run
51700202978). For the v8 tree, the consolidated acceptance failures were fixed by #452 to #454: sp005 is green on
baa63121 (the tree of bd77fc32 except #454's hosted test wait); the ux13 re-run on bd77fc32 must be green before step 2.

Part 1 (after merge, `design_v3` off; phone and desktop, light and dark, no console errors): Home, Discover, Create,
Activity, Profile, My Split, Saved open with data exactly as before, with one known difference not behind design_v3:

* **R2, floating reaction window** (while `reaction_identity` is on): its videos fill the small window (cover), the
  original's sound button (full, lowered, muted), a clip without a poster shows its first frame.

Part 2 (after step 7): the v8 header, tab bar and Create; Home's Today, Clique tiles, colour-block cards and reaction
strips (no Reactions or Top reactions rail: expected); a post page with the media first and the caption below (FA-05
Hybrid); Discover v8; Profile v8 with Member since; Create v8; React
sheet; Activity with New posts; Insights tiles; My Split classic in the redesign's tokens; no Champions entry; Support
sheet without the prototype; dark mode.

## 8. Notes and open points

* **Ledger lag**: the SP-PRODUCT-007 apply (run 51474235758) is not yet recorded in `main`'s ledger (`appliedThrough`
  20270129200000; the stale `app_my_videos_without_poster` allowlist entry). The checks here assume less is applied,
  so it does not block this release. Record it in step 8 or a separate PR first.
* **Control Center text**: since #452 the `design_v3` card reads "v8 redesign (the whole app)" and describes the full v8
  redesign; nothing to change in Control Center beyond turning the switch on at step 7.
* D1 (decided Dec 24, 2026): 20270131000000 (#426) included. D2 (My Split on Production): the classic page in the
  redesign's tokens until `split_journey`'s data migrations are released.

## 9. 20270131000000 (#426): the one-time interests copy

A **data change on member Production** (runs whatever `ux13_my_interests` says; adds missing rows from
`social.member_topics`, never removes, skips an interest whose topics the member chose individually). Read-only count
before step 4 (SQL Editor, brfdqkondnnzsguailcc):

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

## 10. Rollback

* **Redesign**: turn `design_v3` off in Control Center on Production. The app looks as before at the next load; the
  small reads answer nothing; nothing was stored.
* **Frontend**: Vercel instant rollback to the current Production deployment (`main` at 1a8980bf). With the database
  ahead, the earlier app keeps working (it never reads `design_v3` or the small reads).
* **Database**: forward only on member Production; no down migration. A defect is fixed by a new reviewed forward
  migration through the same workflow. `scripts/db/staging-rollback-design-v3.sql`,
  `staging-rollback-v8-small-reads.sql` and `staging-rollback-ux13-first-run-interests.sql` are **Staging only** and
  must never be run against Production. The interests #426 added are the members' own and are kept.

## 11. Checklist

- [x] Release lists: exactly 20270131000000, 20270131100000, 20270131300000 leave the hold; 20270131200000 and
      20270131400000 stay held (held dependencies)
- [ ] Founder device review on Staging
- [ ] Founder approves this PR; squash merge; smoke check part 1
- [ ] Plan lists exactly 20270131000000 20270131100000 20270131300000; backup confirmed
- [ ] Release workflow succeeded (no reviewer pause)
- [ ] Member database check passed; Vercel build tag equals `main`
- [ ] Switch query read; `design_v3` turned on by the founder when ready; smoke check part 2
- [ ] Ledger PR
- [ ] `main` synced back to `staging`; branch-drift clean
