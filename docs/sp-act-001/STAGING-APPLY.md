# SP-ACT-001 staging database apply and acceptance (Release 1 and the Release 2 database)

Founder action. One apply and one acceptance pass for everything merged into `staging` so far: Release 1 (R1.1 to R1.10) and the Release 2 database (R2.2 to R2.4). Touches the staging project only (`crevant-staging`, `kpudeppgokpjhvaqrprn`). Member Production is not involved.

The staging frontend already runs the merged code. Until the apply, the new screens fall back safely (for example, the register page skips the early capacity check), so nothing is broken in the meantime.

## What the apply adds

| Migration | Items | What it does | Switch after apply |
|---|---|---|---|
| `20270119000000_registration_journey` | R1.6 to R1.8 | Finish joining for an account without membership; early capacity check for a registration link (one coarse word, nothing personal); registration funnel events and their 90-day retention | `registration_funnel` **off** |
| `20270120000000_required_policy_versions` | R1.9 | `app_required_policies()`: the register page offers the versions the database requires. Stores nothing | none |
| `20270121000000_sample_creators` | R2.2 to R2.4 | Sample creator registry and guards, owner-only provisioning and retirement, the publishing queue and worker, monitoring views | queue **paused** |

R1.1 to R1.5 and R1.10 are frontend only. If more SP-ACT-001 work merges into `staging` before you run this (R2.9, R3), the plan lists those migrations too. Each is reviewed, tested in CI and on the approved list, and this same procedure applies them.

## 1. Apply

GitHub, Actions, **Deploy database to staging**, **Run workflow**:

1. Branch: **`staging`** (the workflow refuses any other branch, and refuses unless the run's commit is the branch tip).
2. Mode: **`plan`**. Confirm project reference: `kpudeppgokpjhvaqrprn`. Approve the `staging` environment when asked.
3. Read the plan. Expect exactly the pending migrations in the table above (plus any later SP-ACT-001 ones merged since). If it lists anything else, stop and send me the list.
4. Run again with mode **`apply`**, same inputs. It applies the migrations, then runs every read-only check in `supabase/tests/`, including the new catalog checks `087_registration_journey`, `088_required_policy_versions` and `089_sample_creators`.
5. Optional: mode **`check`** afterwards gives a clean read-only confirmation.

If apply fails part way, the migrations before the failing one stay applied. Send me the log; the fix is a new reviewed migration, then plan and apply again. Staging-only rollback scripts exist for each migration (`scripts/db/staging-rollback-registration-journey.sql`, `...-required-policy-versions.sql`, `...-sample-creators.sql`), each guarded by a typed phrase and refusing if anything was recorded under it.

## 2. Hosted setup on staging (after the apply)

1. **Registration funnel, to test R1.8:** Control Center, switches, turn **Registration funnel** on with a reason, for example "staging acceptance R1.8".
2. **Funnel retention job (optional on staging):** SQL Editor, `select cron.schedule('registration-funnel-retention', '41 4 * * *', 'select analytics.registration_funnel_retention()');`
3. **Sample creators:** follow [FOUNDER-REVIEW-PACKAGE.md](FOUNDER-REVIEW-PACKAGE.md) section 3. For acceptance, one or two creators are enough; all 22 can wait for content approval.

## 3. Acceptance checks

Use a phone (about 390 px) and a laptop, a fresh tester email, and an invitation or referral link.

| # | Item | Do this | Expect |
|---|---|---|---|
| 1 | R1.1 | Open the link in a private window | One screen: display name, email, password with Show, no confirm password, separate 18+ and policy checkboxes. The username is suggested from the display name |
| 2 | R1.7 | Open a full or paused link (or a referrer at their daily limit) | You're told before the password. Submitting still re-checks |
| 3 | R1.2 | Register | Check your email screen: Resend (60 s cooldown, counted down), Change email, Sign in |
| 4 | R1.3 | Open an old or used confirmation link | A send a new link option in place; the invitation and your details are kept |
| 5 | R1.4 | Before confirming, sign in | A clear "confirm your email" message with Resend, not "wrong password" |
| 6 | R1.5 | Register again with an address that already has an account | The same screen as a new address. The existing address gets a sign-in email |
| 7 | R1.6 | An account that confirmed but never finished joining signs in | Finish joining: link, 18+, current policies. Acceptance recorded at that time, referral kept |
| 8 | R1.9 | Private window, `/register/<code>` | The policy links show the versions the database requires (`select ops.required_policies();`) |
| 9 | R1.10 | Confirm and continue | Step 1 of 2 (name and username), Step 2 of 2 (interests, Skip for now), then Discover. No welcome cards or tour. New member reaches Discover in 4 steps |
| 10 | R1.10 | Pick two interests, then Skip for now | The picks are kept (Settings shows them) *(lands with the follow-up now in progress)* |
| 11 | R1.10 | Register from a shared post link | After confirming and the first run, you land on that post *(follow-up in progress)* |
| 12 | R1.10 | Open Create | Creator intent and sharing questions appear in place, never blocking posting. Not now is remembered on this device |
| 13 | R1.10 | Open Discover on four separate visits | From the third visit, a dismissible Tune For you line |
| 14 | R1.8 | With the switch on, register once; then SQL: `select event, count(*) from analytics.registration_funnel_events group by 1;` | Counts per step. No account, email or address anywhere in the table |
| 15 | R2.2, R2.3 | Provision one sample creator (section 2) | `ops.sample_actions` records `provisioned`. Sign-in as it fails. It does not count as a member: `select count(*) from ops.member_access` unchanged |
| 16 | R2.2 | As the tester, follow it, add it to your Clique, read a post | All work, and you earn points normally |
| 17 | R2.4 | Load a small test batch with a `start_date` of tomorrow, resume, wait for the first due post | One post per due row; `ops.sample_publish_log` shows `published`; rerunning the worker never makes a second post. Pause stops publishing at once |
| 18 | R2.4 | `select * from ops.sample_queue_status;` | One row per creator with today's counts and buffer days |

Record the results in `docs/ACCEPTANCE-CHECKLIST.md` under SP-ACT-001, or send them to me with a priority (P0 to P2) for anything that's off, and I'll fix it.

Rows 10 and 11 depend on the R1.10 follow-up PR, and the sample creator badge (R2.5) is a separate frontend change. Run those rows once they show on staging; everything else can run now.

## Automated evidence already green

* CI on every staging merge: App (unit), Database (every migration on a fresh database plus `supabase/tests-local/700`, `710` and `720`), Integration (rollback chain, including each new rollback), Browser (registration, recovery, onboarding and social journeys against a local Supabase, at 320, 390 and 1280 px, with axe), Production compatibility (the app works against member Production's schema without these migrations).
* Local runs before merge: vitest 1,820 passing; 523 script tests.
