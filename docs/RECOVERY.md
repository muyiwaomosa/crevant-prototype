# Backup and recovery

How Splitpost recovers from data loss during the pilot, using only what is
already in place: Supabase's own backups, the repository, Vercel and the
GitHub Actions workflows. No new system is added.

Applies to the staging project (`kpudeppgokpjhvaqrprn`, the pilot database
once testers join) and, with its own approvals, to member Production later.
Everything financial is simulated during the pilot.

> **Status (Nov 26):** staging moved into the Splitpost Production (Pro)
> organization on Nov 26, so it now gets daily backups (7 days) and 7-day
> logs. The objectives below are in force for staging from its first listed
> backup. The deletion safeguard is built, applied to staging and reporting
> there; it counts as complete once the recovery exercise has passed on
> staging (after that first backup).

## What protects what

| What | Where it lives | How it is recovered | Proposed recovery point (RPO) | Proposed recovery time (RTO) |
|---|---|---|---|---|
| **Database records** (accounts, profiles, posts, follows, comments, reports, moderation history, privacy requests, switches) | Supabase Postgres | Supabase daily backup, restored from the dashboard | **24 hours** (the last daily backup) | **4 hours** to restore, check and reopen |
| **Financial and rewards ledgers** (points, reviews, reversals, settlements, simulated revenue, campaign attributions) | The same database (`sim`, `ads`), append-only | The same backup, then the reconciliation must pass before reopening | **24 hours** | Included in the 4 hours |
| **Uploaded photos and videos** | Supabase Storage (`post-photos`, `post-videos`, `avatars`, `ad-creatives`) | **Not in database backups.** Storage keeps files durably (no loss from hardware failure), but a deleted file or bucket cannot be brought back | Files: none for deletions (see below). Their database rows come back with the backup | Affected posts show "This photo couldn't load" at once; no outage |
| **Security and access configuration in the database** (roles, grants, row level security, security definer functions, the account hook) | Migrations in this repository, applied by the approved workflow | In the backup, and rebuildable from the migrations; the restore drill proves they survive a restore | **0** (every change is a reviewed, recorded migration) | Checked in minutes by the staging checks run |
| **Settings outside the database** (Auth settings, Site and redirect URLs, the email sender, Storage upload limit, Edge Function secrets, Vercel variables) | Supabase and Vercel dashboards; written down in `docs/STAGING-ACCEPTANCE.md` section 2 and `docs/PILOT-ENVIRONMENT.md` | Re-entered from those steps; secrets re-issued (never restored from a copy) | **0** for the settings (documented); secrets are re-issued | **1 hour** |
| **The app itself** (front end, Edge Functions) | This repository; Vercel builds `staging`; Edge Functions are published from this repository by the reviewed workflow | Redeploy the last good commit | **0** | Minutes |

**Why 24 hours (approved Nov 26):** on Pro, Supabase takes a daily backup and keeps 7
days (member Production and the waitlist today; staging after its transfer). For a closed pilot with simulated money, losing at most a day of
activity is acceptable, and every ledger is append-only, so what is restored
always reconciles. Point-in-time recovery (an add-on, about 2 minutes RPO) is
**not** proposed for the pilot; it becomes worth its cost before real money or
a large cohort. Both are founder decisions with a cost.

**Why photos and videos have no copy (accepted for the pilot, Nov 26):** Storage is durable against hardware
loss; the remaining risk is deletion by mistake (a bucket, the project, or a
bug). Copying every file elsewhere would add a new system and, for video,
large storage costs. Proposed for the pilot: accept it, and reduce the risk
instead: only the founder can delete the project or buckets (organization
access is the founder only, with multi-factor authentication); files are
deleted only by the reviewed cleanup, which never deletes a live post's file
or held evidence (`docs/PHOTOS.md`). If members later depend on their media
(Production), revisit this with a copy of the photo bucket.

## Evidence that recovery works

* **Every CI run** (Browser job): after all 19 journeys, `scripts/db/restore-drill.sh`
  takes a full backup of the database, restores it into a new, empty database
  on its own throwaway server (a fresh container from the same image, data in
  memory, removed afterwards), and checks that every table has the same row
  count, that the financial and advertising reconciliation
  (`scripts/db/audit/reconciliation.sql`) passes and matches the original, and
  that the member authorization audit passes on the restored copy. It only
  reads the local stack, which the journeys and integration tests share, and it
  refuses any restore target that is not its own new throwaway server
  (`scripts/db/restore-drill-refusal-test.sh` proves each refusal changes
  nothing). It runs in about 5 seconds on a database holding every journey's
  data.
* **Reconciliation** can be run read-only on staging at any time (paste
  `scripts/db/audit/reconciliation.sql` into the SQL editor). Every row must say
  `ok = true`. It checks that each closed month allocates exactly its pool,
  settled points never exceed approved redeemable points, recognition points
  are never redeemed, the monthly cap held, ad clicks only follow views,
  placements are attributed correctly, frequency caps held, and every
  operational switch matches its recorded change.
* **Staging checks** (`deploy-db-staging.yml` in plan mode) rerun every
  security and separation check against the live project.

## Recovery procedure (staging, once testers are on it)

Time it from the moment the problem is noticed. Everything below is the
founder's, in the Supabase and Vercel dashboards, unless marked Claude.

1. **Stop changes** (5 minutes). Control Center, Operational switches:
   registration off, advertising off, sharing off, "Stop all video now" if
   videos are involved, each with the reason "Recovery". Members can still
   read; nothing new is written that a restore would then discard.
2. **Decide the restore point** (15 minutes). Supabase, Database, Backups:
   choose the newest backup from before the problem. Note its time. Claude
   can tell from the run logs and the reconciliation which day is clean.
   **Only backups up to 6 days old** are used: Edge Function logs (the
   fallback evidence in step 4) are kept 7 days on Pro, so an older backup
   could predate the oldest log line. If an older backup is the only clean
   one, step 4 can use only the live export; without it the app stays
   restricted (step 4, "Fails safe").
3. **Keep the deletion evidence, then restore** (10 minutes, then about 30
   to 60 minutes for a pilot-sized database).
   * **If the database still answers**, export its deletion register first,
     because it is the complete list. SQL editor, then download the result:
     `select json_agg(r order by r.id) from ops.deletion_register r where r.occurred_at > '<backup time>';`
     Keep the file outside Supabase.
   * Then restore the backup from the dashboard. The project is unavailable
     while it runs.
4. **Restrict, then re-apply what must not come back** (30 minutes;
   mandatory). A restore brings back anything deleted after the backup,
   including accounts deleted on a member's request, and it also puts the
   **operational switches back** as they were at the backup.
   * **First, restrict again:** Control Center, Operational switches:
     registration off, advertising off, sharing off, video off, reason
     "Recovery: reconciliation pending". The app stays like this until this
     step is complete.
   * **The evidence, in this order:**
     1. The live export from step 3, if it was taken. It is complete: use it
        as it is.
     2. Otherwise (the database itself was lost), the function log: Supabase,
        Logs, Edge Functions, `post-media`, filter `deletion_register` from
        the backup time to now, download, then Claude converts it:
        `node scripts/db/recovery/deletion-log-to-events.mjs <download> > events.json`.
   * SQL editor: `select ops.reapply_deletions('<the events>'::jsonb, '<backup time>');`.
     It deletes the accounts again, marks the posts and comments deleted
     again, re-applies later restores, and skips anything from before the
     backup. Running it again, or with both sources, changes nothing more.
     Each re-applied deletion is itself recorded in the restored register.
   * Then, once 20270104100000 is applied (SP-MVP-EXT-001 foundations), the
     same events again: `select ops.reapply_focus_deletions('<the events>'::jsonb, '<backup time>');`.
     For every member with a `focus_areas` / `changed` event after the backup
     it deletes their stored intents, focus areas and consent records again
     and pauses their personalisation, so nothing a member removed or paused
     comes back from the backup (the member chooses again). The event names
     only the member. `ops.reapply_deletions` skips these events.
   * Then, once 20270108000000 is applied (SP-MVP-EXT-001 round 2, P18), the
     same events again: `select ops.reapply_creator_signal_withdrawals('<the events>'::jsonb, '<backup time>');`.
     For every member with a `creator_signals` / `changed` event after the
     backup (a creator withdrew an opt-in to the use of their observed
     creator summary) it records a withdrawal again (source `restore`) of
     any opt-in the backup brought back, so a withdrawn opt-in never comes
     back. The event names only the member. The other two functions skip
     these events. (The `post-media` function reports `creator_signals` /
     `changed` rows from the version on this branch: redeploy it before
     20270108000000 reaches a hosted database, or those rows stay
     unreported, which the drain's checks show.)
   * Then, once 20270112000000 is applied (SP-MVP-EXT-001 round 3, stream T),
     the same events again: `select ops.reapply_discover_settings_withdrawals('<the events>'::jsonb, '<backup time>');`.
     For every member with a `discover_settings` / `changed` event after the
     backup (they turned behavioural Discover personalisation off, or cleared
     their Discover settings while it was on) it turns behavioural
     personalisation off again, so an opt-out never comes back from the
     backup. Chosen perspectives are left as restored (choices, not
     consents). The event names only the member. The other functions skip
     these events. (The `post-media` function reports `discover_settings` /
     `changed` rows from the version on this branch: redeploy it before
     20270112000000 reaches a hosted database.)
   * Check that none of the listed accounts exists and none of the listed
     posts or comments is visible (Claude runs this from the list).
   * **Fails safe.** Incomplete evidence keeps the restored app restricted
     until the gap is resolved. There is no time limit that makes it
     complete on its own: the 15-minute drain is a retry, not a guaranteed
     maximum, because the drain itself can fail.
     * **With the live export:** complete. Reopen after the checks in step 5.
     * **With the log only:** the evidence is complete only up to the
       **covered-until time**: the last successful scheduled drain (an
       invocation of `post-media/drain` with status 200 in the Edge Function
       logs) with no `deletion_register_read_failed` or
       `deletion_register_mark_failed` line after it. Then check the API
       logs (Supabase, Logs, API; kept 7 days outside the database) for calls
       to any of the eight functions that delete or restore (`app_delete_post`,
       `app_delete_comment`, `app_founder_delete_member`, `app_mod_hide`,
       `app_mod_restore`, `app_mod_enforce`, `app_mod_lift`,
       `app_mod_decide_appeal`) between the covered-until time and the loss.
       * None: the evidence is complete. Reopen after step 5.
       * Any: the app **stays restricted** until each one is resolved (below)
         and the founder records in the tracker that none is outstanding.
     * **With neither** (no export and no readable log): the app stays
       restricted. Account deletions are re-applied from the founder's
       request records and moderator actions from the moderation history;
       member deletions of their own posts and comments since the backup
       cannot be identified, so the founder resolves them with the members
       (below) before reopening.

   **Resolving an unconfirmed window** (log only, calls after the
   covered-until time):
   * founder account deletions: re-done from the founder's request records
     (each one is a recorded request);
   * moderator hides, restores and appeal decisions: re-done from the
     moderation queue history;
   * a member deleting their own post or comment: the request records do
     **not** cover these. The API log shows that a deletion was made and
     when, not what was deleted. While the app is still restricted, the
     founder asks the members who were active in that window (Auth logs) to
     confirm what they deleted, and re-deletes it. The app reopens only when
     each call in the window is accounted for.

   How likely this is: each completed deletion is reported at once (the app
   calls post-media right after it) and again by every scheduled drain until
   it is logged. A deletion is missing from the log only if its immediate
   report failed **and** no drain succeeded between it and the loss. A failed
   drain is not silent: the reconciliation flags any deletion not logged
   after 30 minutes.
5. **Check** (30 minutes; Claude). Run the staging checks
   (`deploy-db-staging.yml`, plan mode) and the reconciliation. Both must pass.
   Claude compares the migration history with the repository and, if a
   migration merged after the backup, reapplies it with the normal approved
   run.
6. **Login role passwords** (every restore; 10 minutes). Daily backups do not
   keep passwords for custom login roles. If the waitlist logins
   (`waitlist_writer`, `waitlist_admin`) were activated on this project, set
   new passwords in the SQL editor and update the secrets that use them
   (`docs/WAITLIST.md`). Never paste a password into chat or a file.
7. **Settings and secrets** (only if the project itself was lost; 1 hour).
   Re-enter the Auth, URL, sender and Storage settings from
   `docs/STAGING-ACCEPTANCE.md` section 2, issue new secrets (Resend key,
   drain key), and put them where the steps say. Never paste a secret into
   chat or a file.
8. **Reopen** (10 minutes). Turn the switches back on with the reason
   "Recovered from the backup of <time>". Tell testers that activity after
   that time (posts, likes, points) was lost and needs redoing; simulated
   points are not compensated with anything real.
9. **Record** it in `docs/DELIVERY-TRACKER.md`: what happened, the backup
   used, the time taken, and what was re-applied.

Photos and videos uploaded after the backup point stay in Storage without a
post; the cleanup leaves them alone, and they are removed at pilot close.
Posts restored whose file was deleted after the backup show "This photo
couldn't load"; their authors can delete and repost them.

## Staging recovery exercise (founder action 7; plan, Nov 26)

The deletion safeguard and the recovery objectives count as demonstrated only
after this passes on staging. **Recommended: restore staging in place**, which
exercises the real procedure end to end. "Restore to a new project" needs
physical backups (not used for a database this small) and adds a project's
cost, and a downloaded copy cannot be restored into another Supabase project
cleanly, so neither is proposed.

**Downtime:** the project is unavailable while the restore runs. Supabase
gives no fixed figure; it depends on the database size, and staging is small
(minutes, not hours). The exercise measures it (step 6).

**What is lost:** every change on staging between the backup and the restore.
So the exercise runs right after a daily backup, in a quiet window, with only
the steps below in between.

**Prerequisites** (all must hold before step 4):

* **Founder authorization.** The restore happens only after the founder has
  explicitly authorized this run, in writing (the tracker), having seen the
  backup time and the evidence export below. Claude never starts it.
* **The exact backup time** (T): Database, Backups, the newest daily backup,
  with its time zone, copied into the tracker.
* The backup is **after** today's device test results. SQL editor:
  `select device, passed, recorded_at from ops.video_device_tests order by recorded_at desc;`.
  Every row must be older than T. If any is newer, wait for the next daily
  backup; otherwise those results would be lost.
* **Acceptance evidence exported** before the restore (it survives whatever
  the restore does): the device test results above (download the result),
  the Control Center switch history and video readiness panel (screenshots),
  and the tracker's acceptance rows. Nothing else on staging is needed
  afterwards.
* **Contingency** (if the restore fails or the restored project misbehaves):
  1. Before step 6, the founder takes a full copy of staging as it is, on
     their computer: `supabase db dump --db-url "<staging connection string>" -f staging-before-restore.sql`
     plus `--data-only` into a second file (the connection string stays on
     the founder's computer, never in chat or a file in the repository).
  2. If the restore fails, retry it once from the dashboard; if it fails
     again, ask Supabase support (Pro plan) and keep the app restricted.
  3. If the restored project is unusable, staging can be rebuilt from the
     repository (every migration, then the functions at their ledger
     commits) and the data from step 1 reloaded; staging holds only the
     founder's test data, so this is slow but complete. Production is never
     involved.
* Nobody but the founder is using staging (true today).
* You know whether the waitlist logins (`waitlist_writer`, `waitlist_admin`)
  were activated on staging, and you can set their passwords (step 11).
* The drain key in Vault (`media_drain_key`) has not been changed since T. If
  it has, store the current value again after the restore.
* Claude is available for steps 3, 8, 9 and 10.

The SQL editor queries for steps 1, 3, 5, 8, 9 and 10 are ready in
`scripts/db/recovery/staging-exercise.sql`, with placeholders for the backup
time and the two ids.

1. **Backup** (founder). `crevant-staging`, Database, Backups: note the exact
   time of the newest daily backup (T, with its time zone) and confirm the
   device test prerequisite above.
2. **Deletions after the backup** (founder). On the staging app, delete one of
   your own test posts and one of your own test comments. Tell Claude.
3. **Evidence** (Claude). The staging checks: the two deletions have register
   rows (completeness) and reached the log (speed).
4. **Stop changes** (founder): procedure step 1, reason "Recovery exercise".
5. **Keep the evidence** (founder): procedure step 3, both sources: the live
   export (SQL editor, download the result) and the Edge Function log lines
   (Logs, Edge Functions, `post-media`, filter `deletion_register`, from T to
   now, download). Note the time: the exercise's clock starts here.
6. **Restore T in place** (founder). Database, Backups, Restore. Note when it
   finishes.
7. **Restrict again** (founder): the switches come back as they were at T.
8. **The danger, shown** (founder, SQL editor; Claude sends the exact query
   with the two ids): both items are visible again.
9. **Re-apply** (founder, SQL editor): `select ops.reapply_deletions('<live export>'::jsonb, '<T>');`,
   then the same with the events from the log (Claude converts them). The
   second run must change nothing.
10. **Verify** (founder runs Claude's queries, then Claude). Post-restore
    acceptance, all required:
    * both items are deleted again, and the re-apply's second run changed
      nothing;
    * the staging checks pass, including deletion completeness (each item
      matched to its own register row) and the reconciliation;
    * Verify Edge Functions passes for `post-media` and `avatar`;
    * the device test results are all present (the query above);
    * the cleanup job has run since the restore (the staging check shows
      its time);
    * you can sign in on the staging app, Home loads, and a photo post
      shows its photo.
11. **Login role passwords** (founder): procedure step 6, if the waitlist
    logins were activated on staging.
12. **Reopen** (founder): switches back on, reason "Recovery exercise
    complete". Claude records the times (restore duration, total against the
    4-hour objective) and the result here and in the tracker.

The rehearsal project is not used and stays until this has passed, its
dependencies are ruled out, and the founder explicitly approves deleting it.

## Decisions (founder, Nov 26)

* **Approved provisional pilot objectives:** RPO at most 24 hours of data
  loss; RTO restoration within 4 hours. These are pilot objectives, not
  guaranteed service commitments, and are not promised to members.
* **Accepted:** the existing database backup, restore drill, security
  verification and financial reconciliation approach.
* **Accepted for the controlled pilot only:** no separate copy of photos and
  videos, on these conditions:
  * **Disclosure to creators.** When a photo or video is attached to a post,
    the composer says: "Keep your original. During the pilot, Splitpost does
    not keep a separate backup of photos and videos." The pilot privacy notice
    draft says the same (`docs/policies/PRIVACY-NOTICE-MEMBER-DRAFT.md`).
  * **Creators keep their originals** (the same line encourages it; say it
    again in the pilot welcome).
  * **Unavailable media is handled gracefully:** a post whose photo file is
    missing shows "This photo couldn't load" with Try again, the rest of the
    feed is unaffected (the link service skips a missing file rather than
    failing the whole request), and the author can delete and repost it.
  * **Required before wider commercial launch:** a media backup and recovery
    approach (tracked in `docs/DELIVERY-TRACKER.md`, Production readiness).
* **Deleted accounts and content must not come back after a recovery.**
  Reconciling deletions is mandatory before reopening, and if it cannot be
  done reliably the restored app stays restricted (switches off, registration
  paused) until it is. See the last section: built and demonstrated locally; **complete**
  once demonstrated on staging after its transfer.
* **Infrastructure:** Vercel Pro and one Supabase Pro organization (founder).
  No further subscription or system is added for recovery.

## Deletions after a backup: the deletion register

A restore puts the database back as it was at the backup. Anything deleted
since then comes back unless it is deleted again, so recovery needs a list of
those deletions that **does not live in the restored database**.

**What existed before, checked Nov 26:**

| Record | Captures | Survives a restore? | Enough? |
|---|---|---|---|
| `ops.member_requests` and `ops.member_request_events` (the deletion request, its completion, who did it) | Founder deletions, with time | No: inside the database | No |
| `auth.audit_log_entries` | Auth API events | No: inside the database | No |
| Supabase **Auth logs** (Logs explorer) | Calls to the Auth service | Yes (7 days on Pro, 1 day on Free) | **No:** the founder deletion removes the account with a direct database delete (`app_founder_delete_member`), which never passes through the Auth service, so nothing is logged there |
| Supabase **Postgres and API logs** | Errors and requests; not statement contents by default | Yes (7 days on Pro) | No: they show that a deletion function was called, not which account or post |
| Post deletion (`app_delete_post`) | Marks the post deleted (`deleted_at`) | No: inside the database | No: a restore makes the post's text visible again (its photo file is gone for good) |
| Photo and video files (Storage) | Deleted for real by the cleanup | Yes (Storage is not restored) | Only for the files, not the posts or accounts |

Nothing existing reliably lists completed account and post deletions outside
the database, and failed deletions are not recorded anywhere (the function
either completes in one transaction or changes nothing).

**What was built (migration `20261216000000`, needs D7 approval when merged):**

1. `ops.deletion_register`: one row per completed deletion or restore of an
   account, post or comment (kind, id, deleted or restored, time). Written by
   triggers **in the same transaction** as the change, so it records exactly
   the deletions that completed, whichever function made them (member post
   deletion, moderator removal, founder account deletion). A deletion that
   fails rolls back and leaves no row. Ids and times only: no names, emails or
   content. Members cannot read it; history cannot be edited.
2. The existing 15-minute drain (the scheduled `post-media` call) writes each
   new row to the **Edge Function log** as a `deletion_register` line, then
   marks it reported. Supabase keeps those logs outside the database (7 days
   on Pro, the same as the backups), so a restore does not touch them.
   *Correction to the earlier proposal:* a private Storage copy was proposed
   first, but it would not survive a restore. Storage keeps its file index
   (`storage.objects`) in the database, so a restore would make a newer copy
   unreachable.
3. `ops.reapply_deletions(events, backup_time)`: run by the founder in the SQL
   editor (never members or the service key). It applies the logged events
   after the backup in order, skips older ones, and is safe to repeat.
4. Retention: register rows are removed by the drain 30 days after they are
   logged (four times the backup window); log lines expire after 7 days. The
   privacy notice draft names both.
5. **Reported at once:** after any member, moderator or founder call that
   deletes or restores an account, post or comment, the app asks
   `post-media` (`/deletions`, signed-in members only, no input, returns a
   count) to log the pending rows straight away. The 15-minute drain stays
   as the retry. Logging a row twice is harmless.
6. **Failed reporting is detectable:** a row not logged after 30 minutes
   fails the reconciliation (`scripts/db/audit/reconciliation.sql`, "every
   completed deletion reached the function log within 30 minutes") and shows
   in the staging checks (032). **Completeness** is checked too, not only
   speed: staging check 032 fails if any post or comment deleted since the
   register started has no register row, if any of the founder's completed
   account deletions has no register row of its own (each deletion and its row
   share the transaction time; the check counts per time, so two deletions
   that happen to share a time each still need a row; no extra identifier is
   kept), or if
   any row is not logged after 30 minutes. A failed read or mark is logged
   (`deletion_register_read_failed`, `deletion_register_mark_failed`).
   Unreported rows are those with `reported_at` empty.
7. **Private and auditable:** members cannot read the register or call its
   functions; only the service key reports it, and only the founder can run
   the reconciliation. Rows cannot be edited, and removed only 30 days
   after being logged. The log lines hold ids and times only.
8. **Residual risk** when only the log survives: see step 4 of the
   procedure.

**Demonstration (Nov 26, local Supabase; also every CI run):**
`scripts/db/recovery-exercise.sh` runs the real `post-media` drain in the Edge
runtime, creates two members and their posts, takes a full backup, then
deletes one account and the other member's post. The drain logs both. The
backup is restored into a new database, and the exercise shows that, without
reconciliation, the deleted account and post are back. It then reads the
deletions from the function's log (not the database), runs
`ops.reapply_deletions`, and checks that the account no longer exists (it
cannot sign in), is not visible, and neither its posts nor the deleted post
are visible. It also checks that the live register export names the
same deletions as the log, that running the reconciliation again from the
live export changes nothing, and that the re-applied deletions are recorded
in the restored register. Result: **passed**. The Edge test checks that a
member's post deletion is logged at once by `/deletions`. The database tests
(`supabase/tests-local/290_deletion_register.sql`) also cover rolled-back
deletions, later restores, older events, repeats and access.

**Still to do before it counts as complete:** the same exercise on staging
after its transfer to Pro, with the result recorded here.

## Founder actions this depends on

* **Move `crevant-staging` into the Splitpost Production (Pro) organization**
  (`docs/INFRASTRUCTURE.md`, section 2, item 9). Until then staging has no
  backups.
* **Approve migration `20261216000000` (D7)** when its pull request is ready, then redeploy `post-media` to staging (`docs/STAGING-ACCEPTANCE.md`, section 0).
* Keep the organization access to the founder only, with multi-factor
  authentication.
