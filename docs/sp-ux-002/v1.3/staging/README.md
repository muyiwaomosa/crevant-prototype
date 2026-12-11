# SP-UX-002 v1.3 on Staging: your SQL steps

Your authorization of December 9 covers SP-UX-002 v1.3 on Staging only (project `kpudeppgokpjhvaqrprn`). Everything you need to run yourself is in two files, run once each, in the Supabase SQL editor of the **Staging** project. A third file undoes the review content. Nothing here touches Production, publishes a policy, changes a reward rule or anyone's financial eligibility, or spends money.

| File | What it is | Who runs it |
|---|---|---|
| `01-staging-v13-activate.sql` | Load and activate taxonomy tx-0.3, schedule the three nightly jobs, turn the ten v1.3 switches on | You (SQL editor) |
| `02-staging-v13-review-seed.sql` | Review content on test accounts only | You (SQL editor) |
| `03-staging-v13-review-seed-remove.sql` | Removes what 02 made | You, when you are done |
| `07-staging-baseline-check.sql` | Read only: confirms Staging is back to its baseline after acceptance (media settings, switches, jobs, no review or fixture data left) | You, last |
| `tx-0.3-load.sql` | The tx-0.3 load statement on its own (the exact output of `node scripts/taxonomy/load.mjs --sql`). Already inside 01: you don't run it. | Reference |

Each file is one transaction: it does everything it lists or nothing. Each one refuses, changing nothing, anywhere but Staging. Running one a second time is harmless. Every step was rehearsed on a throwaway database shaped like Staging by `scripts/db/staging-v13-founder-test.sh`, with the real fixture script and genuine members whose points, eligibility and policy acceptances are checked byte for byte before and after.

## Execution order

| Step | Who | What | Where |
|---|---|---|---|
| 1 | Claude | Runbook steps 1 to 3 (10-STAGING-READINESS.md §3): merge into `staging`, `deploy-db-staging` plan, apply, check; frontend deployed | GitHub (standing authorization) |
| 2 | **You** | Run `01-staging-v13-activate.sql` | Staging SQL editor |
| 3 | Claude | Staging review fixture: GitHub Actions, "Staging review fixture", branch `staging`, mode **remove** (if a fixture from an earlier session is still there), then mode **seed** with journey **loyalty** | GitHub (standing authorization) |
| 4 | **You** | Run `02-staging-v13-review-seed.sql` | Staging SQL editor |
| 5 | **You** | Set the passwords of the two review accounts (below) with **Forgot password** on the Staging site | Staging app |
| 6 | Claude, then you | Visual comparison and browser journeys, then your acceptance session (10-STAGING-READINESS.md §4) | Staging app |
| 7 | **You** | When you are done: `03-staging-v13-review-seed-remove.sql`; Claude then runs the fixture with mode **remove** | Staging SQL editor, GitHub |
| 8 | **You** | `07-staging-baseline-check.sql` (read only) and send Claude the one-line result. Expected: `video_posts_on` false, `photos_enabled` false, `v13_switches_on` 10, `scheduled_jobs_active` 5, and 0 for every review, fixture and test-account count | Staging SQL editor |

To run a file: Supabase dashboard, the **crevant-staging** project, SQL Editor, New query. Open the file from the repository (branch `staging`), copy all of it, paste, Run. The editor shows the result of the last statement: the summary below. File 01 is large (about 400 KB, nearly all of it the tx-0.3 seed). If the editor will not take it, run it with psql instead: `psql "<Staging connection string>" -X -v ON_ERROR_STOP=1 -f 01-staging-v13-activate.sql`.

### Step 2: 01-staging-v13-activate.sql

Refuses, changing nothing, unless all of these hold: not member Production (no `env_identity.marker`); the six v1.3 migrations recorded (they are held from member Production, so only Staging has them); exactly one founder account, who is the launch founder; you are the owner (SQL editor); pg_cron enabled; tx-0.2 active (or tx-0.3 already, from an earlier run).

Then, in order: loads tx-0.3 as a draft (skipped if already stored); the activation copy (176 new topics made active, each recorded); activates tx-0.3 as the owner with the reason "SP-UX-002 v1.3 tx-0.3 (approved Dec 9, 2026)" (tx-0.2 retired); schedules the three jobs, replacing any of the same name; runs the Home measurement once now, so suggestions don't wait for the first night; turns on ux13_navigation, ux13_post_layout, ux13_layout, ux13_three_topics, ux13_my_interests, ux13_discover, ux13_feedback, ux13_home_suggestions, feedback_recognition and community_champions through `app_founder_set_switch` as you, each recorded with the reason "SP-UX-002 v1.3 on Staging only (approved Dec 9, 2026)". Turning ux13_my_interests on also copies members' existing interests, as designed.

Expected result (one row, `staging_v13_activation`):

```
"taxonomy": { "active_release": "tx-0.3", "interests": 22, "topics": 257, "selectable_topics": 254,
              "deprecated_topics": 3, "tx_0_2": "retired", "active_version_id": <id> },
"cron_jobs": [ ux13-champions-refresh  53 5 * * *  select sim.champions_refresh()   active true,
               ux13-home-daily-check   47 5 * * *  select ops.home_daily_check()    active true,
               ux13-home-measure       23 5 * * *  select analytics.home_measure()  active true ],
"home_measurement_healthy": true,
"switches": { all ten: true },
"switch_changes_recorded": 10,
"other_switches_on": [ the switches that were already on before; unchanged ],
"committed": true
```

`switch_changes_recorded` is less than 10 if you had already turned some of them on in Control Center (those are left alone). A second run shows the same summary and changes nothing. Any refusal reads `refused, nothing changed: ...` and says what to do.

### Step 3: the review fixture accounts (Claude)

02 uses the staging review fixture's own test accounts (docs/STAGING-REVIEW-FIXTURE.md), which the fixture workflow makes under the standing authorization. Journey **loyalty** makes only the accounts: the fixture supporter and 15 supporting accounts, all in the tester cohort, no posts and no follows, so the established member starts clean. If a supporter-journey fixture from an earlier session is still there, Claude runs **remove** first.

### Step 4: 02-staging-v13-review-seed.sql

Refuses, changing nothing: anywhere but Staging (same checks as 01); before 01 (tx-0.3 not active or a switch off); without the fixture accounts; if any account it would act on is not a fixture tester (an account with a review fixture name or address that the fixture did not make); within 10 minutes of the fixture supporter's last feedback (the member limit, which applies to the seed too).

It acts on test accounts only. Every member action goes through the app's own member functions as that fixture account, refused for any other account; status changes go through your own feedback functions, as you.

* **@review_fixture_new**, "Review fixture new member": made here, a tester given exactly as the fixture gives one (the launch gate's own recorded switch, opened and closed inside the one transaction; it stays closed for everyone else). No follows, no Clique, no interests. Home shows the welcome, the empty Clique hint and only labelled "Picked for you" posts with Follow.
* **@review_fixture_supporter**: the established member. Follows c01 to c04, with c01 to c03 in its Clique; sees c01's repost of a c07 post; My Interests Football (Soccer), Personal finance, Digital art and AI, so its Home mixes in labelled suggestions (at most 1 in 5). Help Shape Splitpost: three items (recognised, building, new). The recognised one is awarded through `sim.feedback_recognition_award`, the real award function: 50 recognition points, not redeemable, outside the Connection Score, on this test account only. (Control Center's Recognise button refuses test accounts by design, so you can see a recognition only this way on Staging.)
* **@review_fixture_c01 to c10**: 30 posts in all, each labelled with 1 to 3 tx-0.3 topics across Sports, Fitness, Food, Tech, Money, Music, Travel, Books, Film and Art. c09 and c10 post once each, so they count as new creators (3 posts or fewer in 30 days). The others count as new too while their accounts are under 14 days old. c01 sends one item (accepted), c02 one (linked as a duplicate of the supporter's "dark mode" item).
* **Champions**: the supporter and the ten creators opt in, then `sim.champions_refresh()` runs. Test accounts are never counted or shown in Community Champions (team and test accounts are excluded by design, as approved), so on Staging the rankings stay empty for them. You can check the screen, the Weekly, Monthly and All-time tabs and **Show me**, but no test account will ever appear in a ranking.

Before committing it checks that nothing changed for any genuine member (points in both ledgers, membership, policy acceptances, qualification, rewards eligibility and simulated earnings) or in any rule, that everything written belongs to a fixture account, and that the launch gate is exactly as it began.

Expected result (one row, `staging_v13_review_seed`): `sign_in` (the two review accounts, no address shown), then one entry per account: c01 to c06 `posts: 4`, c07 and c08 `posts: 2`, c09 and c10 `posts: 1`, each with `labelled_posts` equal to `posts` and `new_creator: true` for at least c09 and c10; `review_fixture_new` with `follows: 0, clique: 0, interests: 0, signs_in: true`; `review_fixture_supporter` with `follows: 4, clique: 3, interests: 4, feedback: [building, new, recognised]` (in any order), `recognition: {"awards": 1, "points": 50}`, `redeemable_recognition_points: 0`, `champions_opt_in: true`, `champions_rows: 0`; then `champions` with `ranking_rows_test_accounts: 0`, `genuine_members_unchanged: true`, `committed: true`. A second run shows the same and adds nothing.

### Step 5: who to sign in as

| Account | Use it for | Address | Password |
|---|---|---|---|
| You (the Staging founder) | Control Center panels: Home recommendations, coverage, feedback, switches | your own | your own |
| `@review_fixture_supporter` | Journeys 1 to 10 and 12 (established member), the recognition on My Split | the address you chose for the Staging environment secret `STAGING_FIXTURE_MEMBER_EMAIL` when the fixture was first set up (GitHub keeps the value hidden; it is never printed anywhere) | **Forgot password** on the Staging sign-in page |
| `@review_fixture_new` | Journey 11 (new member) | the same address with `+v13new` before the `@` (for example `name+v13new@example.com`). The email arrives in the same mailbox if your provider supports plus addresses. | **Forgot password** on the Staging sign-in page |

The ten creators and five referral accounts can't sign in (reserved `.invalid` addresses, blocked in Auth).

### Step 6: the photo and video composer checks (founder acceptance, Dec 10)

**Video (automated).** Run `04-staging-video-check-on.sql` in the Staging SQL editor. It sets the 50 GB video storage cap if none is set (docs/VIDEO.md) and turns `video_posts` on, both as you and recorded. Expected last row: `t | 50`. Tell Claude; Claude runs the hosted journeys, whose VIDEO row attaches a 3 second synthetic test pattern from the repository, publishes it as an acceptance account, checks the player shows, and deletes the post. Then run `05-staging-video-check-off.sql` (expected: `f`). The cap stays; it only limits uploads.

**Photos (you, as the founder).** On Staging, photo posting keeps its own gates untouched: six passing processing checks, egress thresholds, and, on Staging only, an audience of the founder. That Staging audience is not the pilot configuration: on member Production, genuine member photo and video publishing was approved and enabled under Gate 4, and nothing here changes Production media permissions. Widening the Staging audience to test accounts would need its own approval phrase, so this Staging check is yours; the composer and publishing path are the same code for any member. On Staging, only if photos are off: Moderation › Photo storage › Run processing check six times; then in the SQL editor `select ops.set_media_settings('founder', true, 1073741824, 5, 10);`. In Create, Add photo, check the photo sits above the caption, pick a topic, Publish, open the post (photo above the caption), then delete it. Turn photos off again: `select ops.set_media_settings('founder', false, 1073741824, 5, 10);`.

## Undo

At any point, in this order, only as far as you need:

1. **Review content**: run `03-staging-v13-review-seed-remove.sql`. It reverses the recognition through the normal reversal path (the award, its reversal and that one item stay as history, the item back to verified), deletes the other review feedback, has the creators delete the 30 posts, removes the supporter's seed follows, Clique places and interests and every fixture account's Champions opt-in, refreshes Champions, and deletes @review_fixture_new as an account deletion. Expected: `review_posts_left: 0, review_feedback_left: ["verified"], new_review_member_left: false, live_recognition_points_on_test_accounts: 0, champions_opt_ins_of_test_accounts: 0, committed: true`. After that, Claude runs the fixture workflow with mode **remove** to delete the fixture accounts themselves (it deletes @review_fixture_new too, if it is still there). To seed again, wait 10 minutes after 03 (the feedback limit), then run 02.
2. **Switches**: Control Center, Operational switches, turn the ten off (immediate; the app is then exactly as before). Or in the SQL editor, as you:
   ```sql
   select set_config('request.jwt.claims', json_build_object('sub', (select user_id from ops.member_access where cohort = 'founder'), 'role', 'authenticated')::text, false);
   set role authenticated;
   select public.app_founder_set_switch(f, false, 'SP-UX-002 v1.3 Staging undo')
   from unnest(array['community_champions', 'feedback_recognition', 'ux13_home_suggestions', 'ux13_feedback', 'ux13_discover',
                     'ux13_my_interests', 'ux13_three_topics', 'ux13_layout', 'ux13_post_layout', 'ux13_navigation']) f;
   reset role;
   ```
3. **Nightly jobs**:
   ```sql
   select cron.unschedule(jobid) from cron.job where jobname in ('ux13-home-measure', 'ux13-home-daily-check', 'ux13-champions-refresh');
   ```
4. **Taxonomy**: run `scripts/db/taxonomy-rollback-to-tx02.sql` (tx-0.2 active again, tx-0.3 retired, no post, label or interest touched). To return, run `scripts/db/taxonomy-roll-forward-to-tx03.sql`, not 01: after a rollback 01 refuses and says so.
5. **Migrations**, only if needed: the guarded rollbacks newest first (`scripts/db/staging-rollback-ux13-*.sql`, 10-STAGING-READINESS.md §3).

Steps 2 to 4 together were rehearsed after 01 and left every other switch and every genuine member unchanged.

## Notes

* The fixture's own approved exception for the launch gate (Nov 28, 2026: opened and closed inside one uncommitted transaction for one designated fixture account, never committed open) is used here once more, for @review_fixture_new. Running 02 is your approval of that one extra account. `scripts/db/test-guards.sh` pins 02 to exactly that pattern.
* Regenerate the tx-0.3 statement (in `tx-0.3-load.sql` and 01) with `node scripts/db/staging-v13-founder-sql.mjs`; `--check` fails if either file differs from what the seeds give today.
