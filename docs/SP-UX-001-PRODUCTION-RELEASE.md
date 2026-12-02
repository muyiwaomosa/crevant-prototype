# SP-UX-001 Production release (founder and test accounts only)

The shortest safe release of the SP-UX-001 refined build (the staging build
`972eb71`, tree-identical to `claude/sp-ux-001-r2` at `ba793bc`) to
app.splitpost.ca and member Production (`brfdqkondnnzsguailcc`), for
**acceptance by the founder and authorized test accounts only**. Registration
stays as it is, covers stay off, and nothing economic changes.

Prepared December 1, 2026 from read-only evidence (GitHub runs, logs and
statuses; the repository). Nothing was triggered, applied or deployed.
"Evidenced" means a run log, status or file shows it; "assumed" means a
document says so but no machine evidence was read. Gate 1 confirms every
assumed item.

## Release record (Dec 1, 2026)

**Gate 1 passed.** Production `main` `a49e48c7229f569927ef745061bf2e935ed324e8`. Scheduled backup
2026-12-01 10:00:25 UTC. Founder's local backups (native pg_dump 17, no Docker): full custom-format
dump 1,877,780 bytes (2,969 TOC entries, the five critical table-data entries, migration history to
20261231300000) and schema-only 1,386,483 bytes; no full restore. State query as expected (48 migrations,
3 accounts, 2 of 3 registrations, 0 invitation links, pilot not started, previews off, rewards paused,
unified economy off). Main CI 46713241844 and frontend CI 46719587038 green. Check run 46736418764
(#34), plan run 46737834015 (#35): exactly 20261231400000, 20261231500000, 20261231600000 pending,
the five held excluded.

**Gate 2 passed.**
* post-media v4 at `a49e48c`, build `a49e48c….fec520bf…`, verify run 46743426995.
* avatar v4 at `a49e48c`, build `a49e48c….885b46b8…`, verify run 46744550950. The platform version
  before the deploy was v3, not the recorded v1: reconciled in `docs/function-evidence-log.md`
  (v2 served one founder-attributed upload on Nov 26; v3 served the approved `d2784151` build from
  Nov 27 18:47 UTC; the earlier "v1" verify labels were typed, not measured). Founder security
  checks (upload attribution, organization members, access tokens) passed.
* Ledger (`config/function-deployments.json`): member Production post-media v4 and avatar v4, staging
  post-media v10 and avatar v11 (verify runs 46699006587, 46699081203), approved Dec 1.
* Database apply run 46747311185 (#37): the three migrations applied at 21:29:08 UTC, every member
  check passed (051, 052, 053), the five held untouched. Verification: 51 migrations, latest
  20261231600000; M 6 of 6, M2 10 of 10, M3 5 of 5 fields as expected; `profile_covers` and
  `post_viewer_counts` off; accounts 3, registrations 2; rewards paused; unified economy off; pilot not
  started.
* Media cleanup: schedule `*/15`, five successful scheduler runs 21:00 to 22:00 UTC (three of them,
  21:30, 21:45 and 22:00, after the apply), 0 pending and 0 retrying deletions.

**Follow-up (not release-blocking):** have `verify-functions.yml` compare `deployed_version` with the
platform's version, so a typed number can't stand in for evidence. Addressed on branch
`claude/sp-ux-002-maint` without a new secret: the deploy script records the platform version it
observed as a commit status, and the workflow fails when `deployed_version` differs
(`docs/FUNCTIONS-DEPLOYMENT.md`, "Deployment version evidence").

**Gate 3 (frontend) record.**
* PR #191 ("SP-UX-001 refined build to Production", `claude/sp-ux-001-r2`) merged into `main` as
  `e302159e740525cd58987004069cc9b0ce8d2e60` (Dec 1, 22:15 UTC).
* Vercel `splitpost-app` Production deployment for `e302159`: success.
* app.splitpost.ca serves `e302159`.
* Public smoke checks passed: S1 (build tag `e302159`; `/rewards-rules` shows 1.1-interim) and
  founder sign-in. The remaining smoke checks (S2 to S14) and the step 4 record in
  `docs/MEMBER-PRODUCTION.md` are not recorded here.
* S12's expectation is corrected below: the invalid-link message appears after submitting the
  Join form, not on load.

## 1. Production state today

| Layer | State | Basis |
|---|---|---|
| Frontend | app.splitpost.ca builds `main` at **`d15e148`** (PR #190 merge, Dec 1 16:59 UTC). `main` hasn't moved since. Its UI calls none of M's or M2's functions (M's API methods exist in `api.ts` but no screen uses them), so applying M and M2 changes nothing members see until Gate 3. | Evidenced: the `Vercel – splitpost-app` status on `d15e148` (deployment `ErxdVBqVrxtwyTQVHGwiWYRW7DCL`); `git grep` at `d15e148` |
| Migrations applied | 48 recorded, latest **20261231300000**. Last apply: run 46327825527 (Nov 30 00:15 UTC, `167ef56`) pushed 20261230000000 to 20261231300000, then "Every migration is applied". The held five (20261223000000 to 20261227000000) aren't applied. | Evidenced: plan run 46326094799 and apply run 46327825527 logs |
| Pending now | Exactly **20261231400000** (M) and **20261231500000** (M2). They are the only migration files added since `167ef56`, both are listed in `supabase/members-independent-migrations.txt`, and the held list is unchanged. | Computed from the repository with the subset logic (unheld set minus applied) |
| Edge Functions | **post-media v3** at `1fa2e7a` (verify run 46051971520, Nov 27) and **avatar v1** at `d278415` (verify run 46051975445). Both are in the ledger (`config/function-deployments.json`), so both are rollback targets. waitlist-bridge isn't approved for member Production (`waitlistBridgeFunctionApproved: false`). | Evidenced: verify runs and the ledger |
| Photo cleanup | `post-media-drain` runs every 15 minutes, installed and verified Nov 27 (run 46053163571). Its last run before the Nov 30 apply was at 00:15:00 UTC (check 032). | Evidenced |
| Switches (Nov 30 00:15) | progression **on**; video uploads and playback **on**; previews off; profile_scores off; photos on (approved); waitlist submissions off; launch gate enabled with external access **approved**. ads and sharing weren't printed. | Evidenced: apply run checks 001, 014, 033, 036, 038 and 046 |
| Rewards | gam2-v1, unified economy **off**, original posts in pool off, **paused** (SP-GAM-003 step 4; step 11 not done). Policies: rewards **1.1-interim** (step 8), the other three 1.0-interim. Pilot baseline unset; 3 early-access members. | Paused and economy off are evidenced by check 046 and the progress record. Policy versions after step 8 are assumed (founder report) |
| Registration | Assumed at the smoke-test limits (activation step 2) and not raised (activation step 6 not done). Assumed: no open invitation links. | Assumed (`docs/EARLY-ACCESS-ACTIVATION.md`); Gate 1 confirms it |

## 2. Outstanding items from earlier releases

| Item | Relation to this release |
|---|---|
| SP-GAM-003 step 9 (test member journey), step 10 (progression off, economy on), step 11 (resume points) | **Independent of Gate 2. Recommended before Gate 3**, so the smoke test sees the economy members will see; while points are paused, Boost your score shows rules but nothing earns. The r2 UI handles both economy states (`unifiedEconomy` checks), so this isn't a technical blocker. |
| SP-GAM-003 step 12 (section 10 acceptance and the record) | **Same gate as Gate 3**: the same test accounts A and B, one sitting. |
| Evidence log rows for the Nov 29 and 30 runs in `docs/MEMBER-PRODUCTION.md`; the step 12 record | Independent (documentation PR) |
| PB-1 operations (SMTP, drain key, health checks) | Independent; it blocks PB-4, not this release |
| PB-2 (M and M2 on member Production) | **This release** (it brings forward the planned Dec 10 and Dec 16 gates) |
| Photo cleanup schedule | Done (Nov 27); Gate 1 checks it again |
| Function ledger: staging v10 and v11 aren't recorded yet; the new Production versions after Gate 2 | Independent PR; needed only to make the new versions future rollback targets |
| Staging recovery exercise (O2) | Deferred by the founder to before the formal pilot (Nov 29); doesn't block |
| M1 and privacy notice v1.1 (F2) | **Block** covers going on, and view counts on other members' posts for any wider cohort (section 4). They don't block this release. |
| Held migrations 20261223000000 to 20261227000000, BL-009 | Stay held; untouched |

## 3. Release content

| Order | Item | Identity |
|---|---|---|
| 1 | post-media from `d15e148` (adds profile-covers deletion to the drain; it can't delete anything outside the drain) | Expected **v4** on member Production. Use the number the script prints. Staging v10 was verified from the same commit (run 46699006587). |
| 2 | avatar from `d15e148` (cover routes; image re-encoding) | Expected **v2**. Staging v11 was verified (run 46699081203). |
| 3 | `20261231400000_ux_baseline.sql` (M) | sha256 `23b54d12386b723b3c51b2d633fae52ca0a4fe2d9f9ede2589950ea0486c4e10` |
| 4 | `20261231500000_ux_refinement.sql` (M2) | sha256 `7349ccc6d3ec05c093b72f1844c99c2127e0b43ce827d332b2711ff46026b3c1` |
| 5 | Frontend: merge `claude/sp-ux-001-r2` into `main` | The merge commit's tree must be `13378b0def06f248aea7d08905d7730aa449484d` (= staging `972eb71` = `ba793bc`) |

* Both checksums are in `supabase/approved-migrations.sha256` on `main`.
* Between the Production deploy commits and `d15e148`, the only source change
  in either function is M2's commit `47e060b`. The shared `policy.ts` also
  gained BL-009's `bridgeTargets` export, which neither function calls. Other
  functions changed too (join-waitlist, waitlist-handoff and waitlist-bridge),
  but none is deployed to member Production.
* `d15e148`..`ba793bc` touches no file under `supabase/`, `scripts/` (except
  one e2e journey list), `config/` or `.github/`. So the database and functions
  ship from **`d15e148`** (`main` now), before the frontend merge.

## 4. Privacy gating

**Finding.** No switch governs view counts.
* `app_post_viewer_counts` (M2) gives any signed-in member the unique-viewer
  count of every post they may see, at 5 viewers or more.
* `PostViewsButton` (`src/app/postInsights.tsx`) shows the eye with that
  count on other members' posts whenever one is returned.
* `app_features` exposes no such switch.

So keeping counts creator-only by switch isn't possible without a change.

**Why it's safe for this release, without a change.** It holds by
arithmetic, not by a control:
* A count needs 5 unique viewers other than the author.
* Every viewer source (views, opens, comments, saves, reposts, shares, video
  sessions) is deleted with its account (`on delete cascade`).
* So nothing is ever returned while at most 5 accounts can exist.

Gate 1's query computes this as `viewer_counts_inert`: today's accounts, plus
the registration places left while registration isn't paused, must be 5 or
fewer.

**Condition (binding):** don't raise the registration limits (activation step
6) or admit anyone else until one of these is done:
* notice v1.1 is published and required (F2); or
* the gate below is applied.

**Recommended gate (server side, small).** A new migration,
`20261231600000_viewer_counts_switch.sql`:
1. Add `post_viewer_counts` to the `ops.feature_switches` check and insert it
   **off**.
2. Replace `app_post_viewer_counts` with one added condition: `and (s.author_id
   = v_uid or ops.feature_on('post_viewer_counts'))`.

What the gate needs and leaves alone:
* **Client:** no change. The client already shows the eye only where a count
  comes back, and your own posts keep theirs. Optionally, add the switch to
  `SwitchFeature` so Control Center lists it.
* **Held migrations:** the function is M2's, so no held migration is involved,
  and the migration qualifies for the independent list.
* **Effort:** about half a day. That covers the migration, a behaviour test,
  staging check 053, a staging rollback with its test, the independent-list
  entry and D7 approval. Then a staging apply and a member Production apply
  under these same gates.

A client-only filter (request counts for your own posts only, about 1 hour)
hides the number, but a direct API call still gets it. It isn't a privacy
control and isn't recommended. Tying the eye to `profile_covers` isn't
recommended either: it couples two unrelated decisions.

**Other M and M2 capabilities, checked for Production:**

| Capability | Production-safe state |
|---|---|
| Covers | Every cover function and `svc_cover_commit` refuse while `profile_covers` is off. M2 creates it off. The avatar cover routes go through the same functions. **Keep it off** (privacy notice draft not approved). |
| Reposts tab | Your own profile only, in the UI (`pages.tsx`) and on the server (`app_member_shares_page`: "only the member themselves") |
| Post Insights detail and top posts | Author only, suppressed below 5 viewers |
| Tour progress | Own row only (`app_mark_tour_step`, `app_my_tour_progress`); functional data, no notice line needed |
| Boost your score | Reads your own data and the rule tables only |
| Discovery repost signal | Server-only ranking input; reveals no identities |

## 5. Backup and recovery

* **Required.** The apply mode refuses without `backup_confirmed`. M10 and
  SP-GAM-003 step 1a: a daily backup from the last 24 hours, with its time
  recorded.
* **What the plan provides.** Pro: daily backups kept 7 days. **No
  point-in-time recovery** (`docs/RECOVERY.md`; objectives RPO 24 h, RTO 4 h).
  The last member Production backups used were Nov 29 10:00:34 UTC (SP-GAM-003)
  and Nov 27 10:00:34 UTC (PB-2).
* **Drills.** The restore drill and the recovery exercise run in every CI run
  (`scripts/e2e/auth-journey.sh`, Browser job; green on `d15e148`, run
  46697813609). The hosted staging recovery exercise (O2) hasn't been done
  (deferred).
* **Fresh backup before apply (founder action).** Pro has no on-demand
  snapshot.
  1. Open [Backups](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled)
     and record the newest daily backup time T. Run Gate 2 the same day, after
     T.
  2. Also take a logical copy on your own computer, with the connection string
     kept off chat and the repository:
     ```
     supabase db dump --db-url "<member Production connection string>" -f members-before-sp-ux-001.sql
     supabase db dump --db-url "<member Production connection string>" --data-only -f members-before-sp-ux-001-data.sql
     ```

## 6. Rollback by layer

| Layer | Rollback |
|---|---|
| Frontend | Vercel `splitpost-app`, Deployments: promote the `d15e148` Production deployment (`ErxdVBqVrxtwyTQVHGwiWYRW7DCL`), about 1 minute. Then a revert PR on `main`, so the next push doesn't redeploy r2. `d15e148` works with M and M2 applied, because the database changes are additive. |
| Edge Functions | `node scripts/functions/deploy.mjs rollback --target member-production --function post-media --commit 1fa2e7aa4b243019d69ec8ded901a1a40b3117c8 --db-check-run <check run at current main> --operator founder --reason "<why>" --confirm "ROLL BACK post-media ON brfdqkondnnzsguailcc TO 1fa2e7aa4b24"`. For avatar: `--commit d2784151ef162e5967851f9d7a8849b7c8a617ef`, phrase `... TO d2784151ef16`. Both are ledger entries with verify runs, so rollback is allowed. Then run Verify Edge Functions. The old post-media can't delete cover files, but none exist while covers are off. |
| Database | **No rollback script on Production.** `staging-rollback-ux-baseline.sql` and `staging-rollback-ux-refinement.sql` are staging only ("never Production"), and they refuse once members record milestones or tour steps. Production is fixed forward: a reviewed migration, or the frontend rollback (the new functions are then simply unused). A backup restore is for catastrophic corruption only, with the deletion-register reconciliation (`docs/RECOVERY.md`). It loses activity after T. |
| Switches | Every switch change in this release is "none". `profile_covers` stays off. Emergency controls are unchanged (SP-GAM-003 section 8; registration pause in `docs/EARLY-ACCESS-ACTIVATION.md` section d). |

## 7. Switch plan for Production acceptance

| Switch or setting | Target | Change in this release |
|---|---|---|
| `profile_covers` | **off** (created off by M2) | none |
| `post_viewer_counts` | doesn't exist; counts are inert by arithmetic (section 4) | none |
| `ads` | off (activation step 4); 0 campaigns | none; Gate 1 confirms |
| `profile_scores` | off | none |
| `sharing` | on (default) | none |
| `video_posts`, `video_playback` | on, on (Nov 30 evidence) | none |
| `progression`, unified economy, rewards paused | Per SP-GAM-003: on, false, true until steps 10 and 11; then off, true, false | founder's SP-GAM-003 steps only |
| Policy requirements | rewards 1.1-interim, others 1.0-interim | none |
| Previews | off | none |
| Pilot baseline | unset | none |
| Registration | unchanged: smoke-test limits or paused; no step 6 | none |

**External registration stays closed.** Several things keep it closed, none of
them changed here:
* Sign-up needs a valid invitation or referral link
  (`ops.registration_check`; an unknown code is refused).
* Registration is paused or held at the smoke-test limits.
* There are no open invitation links.
* The public waitlist is closed (`waitlist_submissions` off, check 001), and
  BL-009 is held (20261223000000 and 20261224000000; waitlist-bridge isn't
  approved).

The launch gate itself is already approved (Nov 30), so it isn't what keeps
registration closed.

## 8. Founder checklist

Links:
* [DB workflow](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml)
* [Verify Edge Functions](https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/verify-functions.yml)
* [SQL Editor](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new)
* [Backups](https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled)
* [Vercel deployments](https://vercel.com/crevant/splitpost-app/deployments)

**Stop rule:** if any result differs from what's expected, stop and send it to
me. Don't rerun a failed step.

### Gate 1: read-only confirmation and backup

1. **Commit.** `main` is `d15e148`, full SHA
   `d15e14829c44b18ff303c4ed0e907247a86b77e2`. View Source on app.splitpost.ca
   shows it as `splitpost-commit`. If `main` has moved, stop: I re-check the
   release content.
2. **Backup.** Section 5: record T, and take the two dump files.
3. **State query.** Paste it in the SQL Editor; it changes nothing.

```sql
begin read only;
select
  (select label from env_identity.marker) as database,
  (select count(*) from supabase_migrations.schema_migrations) as migrations_recorded,
  (select max(version) from supabase_migrations.schema_migrations) as latest_applied,
  (select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations
    where version between '20261223000000' and '20261227999999') as held_applied,
  (select string_agg(version, ' ' order by version) from supabase_migrations.schema_migrations
    where version >= '20261231400000') as ux_applied,
  (select jsonb_object_agg(feature, enabled order by feature) from ops.feature_switches) as switches,
  (select to_jsonb(x) from (select rule_version, paused, unified_economy, original_posts_in_pool, updated_by
     from sim.reward_settings where id) x) as rewards,
  (select jsonb_object_agg(document, version order by document) from ops.policy_requirements) as policies,
  (select to_jsonb(x) from (select paused, total_cap, daily_cap, per_referrer_daily_cap, updated_by
     from ops.registration_settings where id) x) as registration,
  (select count(*) from ops.registrations) as registered,
  (select external_access_approved from ops.member_launch_settings where id) as external_access,
  (select starts_at from ops.pilot_baseline where id) as pilot_start,
  (select enabled from ops.public_preview_settings where id) as previews_on,
  (select count(*) from ops.registration_links l where l.kind = 'invitation' and l.revoked_at is null
     and (l.expires_at is null or l.expires_at > now()) and (l.max_uses is null or l.uses < l.max_uses)) as open_invitation_links,
  (select count(*) from auth.users) as accounts,
  (select count(*) from ops.member_access a where a.status = 'active' and (a.expires_at is null or a.expires_at > now())) as active_members,
  -- Viewer counts need 5 unique viewers other than the author, and viewer rows go with a deleted account,
  -- so no count can be shown while at most 5 accounts can exist (today's accounts plus the places registration still allows).
  (select (select count(*) from auth.users)
          + case when s.paused then 0 else greatest(0, s.total_cap - (select count(*) from ops.registrations)) end
   from ops.registration_settings s where s.id) <= 5 as viewer_counts_inert,
  (select to_jsonb(x) from (select photos_enabled, photos_audience, video_storage_cap_bytes from ops.media_settings where id) x) as media,
  (select jsonb_agg(jsonb_build_object('schedule', schedule, 'active', active)) from cron.job where jobname = 'post-media-drain') as drain_job,
  (select count(*) from ops.media_deletions where deleted_at is null) as files_waiting,
  (select count(*) from ops.media_deletions where deleted_at is null and attempts > 0) as files_retrying,
  to_regclass('social.member_milestones') is not null as m_objects,
  to_regprocedure('public.app_post_viewer_counts(uuid[])') is not null as m2_objects,
  exists (select 1 from storage.buckets where id = 'profile-covers') as covers_bucket;
rollback;
```

   I ran it on a local database built from the migrations, before and after M
   and M2. Expected:
   * **Database and migrations:** `database` `splitpost-members-production`;
     `migrations_recorded` 48; `latest_applied` 20261231300000;
     `held_applied` and `ux_applied` empty.
   * **Switches:** ads false, profile_scores false, sharing true, video_posts
     true, video_playback true. Progression is true until SP-GAM-003 step 10.
     There's no `profile_covers` key yet.
   * **Rewards:** `rewards.rule_version` gam2-v1. Until steps 10 and 11,
     `unified_economy` is false and `paused` is true.
   * **Policies:** rewards 1.1-interim, the others 1.0-interim.
   * **Registration and access:** `registration` as you left it (not raised).
     `external_access` true, `pilot_start` empty, `previews_on` false.
     `open_invitation_links` 0, or only links you issued to test accounts.
   * **Accounts:** `accounts` is only the founder and the authorized test
     accounts; write down the number. `viewer_counts_inert` must be
     **true**.
   * **Media:** photos enabled, audience `members`. `drain_job`
     `[{"active": true, "schedule": "*/15 * * * *"}]`. `files_retrying` 0.
   * **No M or M2 objects yet:** `m_objects`, `m2_objects` and
     `covers_bucket` false.

   **Stop if** `viewer_counts_inert` is false. That's a privacy decision
   (section 4): build the gate, or publish notice v1.1 first. Also stop on any
   migration or object mismatch.
4. **Check run (read only).** DB workflow, Run workflow:
   * branch `main`;
   * mode `check`;
   * expected_commit `d15e14829c44b18ff303c4ed0e907247a86b77e2`;
   * confirm_project_ref `brfdqkondnnzsguailcc`;
   * no phrase, backup box unticked.

   Then approve the environment. Expected:
   * "Database identity verified";
   * every check passes, 0 skipped, 5 held.

   Keep the **run id**: it's the deploy evidence, valid for 24 hours.
5. **Plan run (read only).** The same inputs with mode `plan`. Expected:
   * "Not yet applied on member Production: 20261231400000 20261231500000";
   * "Held for member Production: 20261223000000 20261224000000 20261225000000 20261226000000 20261227000000";
   * "Would push these migrations:" listing exactly
     `20261231400000_ux_baseline.sql` and
     `20261231500000_ux_refinement.sql`.

   **Stop** if anything else is pending.

Rollback for Gate 1: nothing to roll back.

### Gate 2: Edge Functions, then the database

Start within 24 hours of step 4, the same day as T. Use a clean checkout of
`main` at `d15e148` on your computer, with the pinned CLI 2.122.1 and Node 22.

1. **post-media:**
   ```
   node scripts/functions/deploy.mjs deploy --target member-production --function post-media --commit d15e14829c44b18ff303c4ed0e907247a86b77e2 --db-check-run <step 4 run id> --operator founder --confirm "DEPLOY post-media TO brfdqkondnnzsguailcc"
   ```
   Expected:
   * deployment result A passes, serving build `d15e148…`;
   * the source check C1 is an exact match;
   * the version is printed (expected 4).

   Then run Verify Edge Functions with:
   * target `member-production`;
   * function `post-media`;
   * mode `deployed`;
   * expected_commit the full SHA;
   * deployed_version the printed number.

   Expected: success, 0 failed. **Stop** on any failure. Rollback: section 6,
   then verify.
2. **avatar:** the same with `--function avatar` and `DEPLOY avatar TO
   brfdqkondnnzsguailcc` (expected version 2), then verify the same way.
   Stop and roll back as in step 1. Before M2, the cover routes answer
   `unknown`, which the app treats as "no covers".
3. **Apply.** DB workflow, the step 4 inputs with:
   * mode `apply`;
   * confirm_phrase `APPLY TO MEMBER PRODUCTION`;
   * **backup_confirmed ticked**.

   Expected:
   * exactly the two applied;
   * "Every migration is applied";
   * every member check passes, including `051_ux_baseline.sql` and
     `052_ux_refinement.sql`;
   * the held five are untouched.

   **Stop** on failure: don't rerun. I diagnose it. Fixes are forward only;
   the frontend is still `d15e148`, which doesn't use M or M2.
4. **Verify (read only).** Run the Gate 1 query again. Expected:
   * `migrations_recorded` 50;
   * `latest_applied` 20261231500000;
   * `ux_applied` `20261231400000 20261231500000`;
   * `switches` now include `"profile_covers": false`;
   * `m_objects`, `m2_objects` and `covers_bucket` true;
   * everything else unchanged.

   Then run the two verify queries in `docs/SP-UX-001.md` ("Migration M
   release" and 10.7). Each value equals its comment: M `recorded 1`,
   `member_functions 8`, `table_open false`; M2 `recorded 1`,
   `member_functions 12`, `service_functions 2`, `covers_on false`, the rest
   true, `tables_open false`.
5. **Drain still works.** After the next quarter hour, `files_retrying` is
   still 0.

### Gate 3: frontend, then smoke test

Recommended first: SP-GAM-003 steps 9 to 11 (section 2).

1. **Pull request.**
   [Open the PR](https://github.com/muyiwaomosa/crevant-prototype/compare/main...claude/sp-ux-001-r2?expand=1)
   "SP-UX-001 refined build to Production".
   * Expected: every CI check green (CI hasn't run on `ba793bc` yet; the PR
     starts it).
   * I confirm the PR's files equal staging `972eb71`.
2. **Merge** (a merge commit). Vercel `splitpost-app` Production shows
   **Ready** for the merge commit. View Source on app.splitpost.ca shows it.
   I confirm the merge commit's tree is `13378b0d…`.
   * Rollback: promote `ErxdVBqVrxtwyTQVHGwiWYRW7DCL`, then a revert PR.
   * **Stop and roll back** if sign-in or Home fails for the founder.
3. **Smoke test.** Founder and test accounts A and B only. Don't open,
   follow, report or change any other member's account or content.

| # | Check | Expected |
|---|---|---|
| S1 | Build tag; `/rewards-rules` | The merge commit; 1.1-interim |
| S2 | Founder signs in; Home, Discover (For you, People, Topics), Profile, My Split, Control Center | Each loads with no error screen; Control Center switches as in section 7 |
| S3 | Header Insights and Settings icons; bottom sheets close by swiping down | They work |
| S4 | A's own post: the eye opens Post Insights | Opens; suppressed below 5 viewers |
| S5 | B views A's post | **No eye** on A's post for B (`post_viewer_counts` is off, M3) |
| S6 | A's profile: covers | No "Add cover" (covers off); B sees no cover controls and no Reposts tab on A's profile |
| S7 | B reposts A's post | It appears in B's own Reposts tab; it resurfaces once only |
| S8 | Boost your score (B) | gam2-v1 rules; Like earns 0. While points are paused, nothing is added |
| S9 | Tour from Help: two steps, then reload | Resumes at the step; the demo creates no post, like or follow |
| S10 | A posts a photo, then deletes it | Posts and deletes. Within 15 minutes, `select count(*) from ops.media_deletions where deleted_at is null and attempts > 0;` is 0 |
| S11 | B changes the profile picture | Uploads (avatar new version) |
| S12 | `/register/0000000000000000` in a private window: fill in the Join Splitpost form and submit it (Create account) | The form loads normally (the link isn't checked on load); **after submitting**, "This invitation or referral link isn't valid. Ask the person who shared it for a new one."; no account created |
| S13 | Anywhere | Nothing says payment, cash or withdrawal; amounts say Simulated |
| S14 | The Gate 1 query once more | Unchanged from Gate 2 step 4 (`profile_covers` and `post_viewer_counts` false) |

   If step 12 of SP-GAM-003 is due, run its section 10 with the same accounts
   now.
4. **Record.** I add the run ids, versions, the merge commit and T to
   `docs/MEMBER-PRODUCTION.md`, and the new function versions to the ledger,
   in one reviewed PR.

### Not in this release

* Covers on, view counts for a wider cohort, raising registration,
  `profile_scores`, ads, the held migrations and the pilot baseline: each
  needs its own decision.
* Fast-forwarding `staging` to the new `main`: it already has the same tree.
