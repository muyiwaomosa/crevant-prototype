# SP-ACT-001 staging database apply and acceptance (Releases 1 to 3)

Claude runs the apply under the standing staging authorization ([RELEASE-GOVERNANCE.md](../RELEASE-GOVERNANCE.md)); the founder does the user experience acceptance. One apply and one acceptance pass for everything merged into `staging` so far: Release 1 (R1.1 to R1.10), Release 2 (R2.2 to R2.5, R2.8, R2.9) Release 3's sample economics and isolation (R3.1 to R3.4), F13 founder identifiability and the viewed-state safeguard fix. Touches the staging project only (`crevant-staging`, `kpudeppgokpjhvaqrprn`). Member Production is not involved.

The staging frontend already runs the merged code. Until the apply, the new screens fall back safely (for example, the register page skips the early capacity check), so nothing is broken in the meantime.

## What the apply adds

| Migration | Items | What it does | Switch after apply |
|---|---|---|---|
| `20270119000000_registration_journey` | R1.6 to R1.8 | Finish joining for an account without membership; early capacity check for a registration link (one coarse word, nothing personal); registration funnel events and their 90-day retention | `registration_funnel` **off** |
| `20270120000000_required_policy_versions` | R1.9 | `app_required_policies()`: the register page offers the versions the database requires. Stores nothing | none |
| `20270121000000_sample_creators` | R2.2 to R2.4 | Sample creator registry and guards, owner-only provisioning and retirement, the publishing queue and worker, monitoring views | queue **paused** |
| `20270122000000_sample_economics_isolation` | R3.1 to R3.4 | Owner-run simulated earnings refresh for sample creators, a synthetic settlement rehearsal that always rolls back, three reporting classes across founder metrics and creator insights, activation and retention views ([SAMPLE-ECONOMICS.md](SAMPLE-ECONOMICS.md) on `staging`). No rate, cap, split or rule changes | none |
| `20270123000000_referral_visibility` | R2.9 | `app_my_referral_visibility()`: who joined through your own link and places left on it today. Read only, stores nothing | none |
| `20270124000000_founder_reporting_identity` | F13 | Both founder reports gain `founder_activity`: what the founder did, what happened on the founder's content, and everything excluding the founder. Classes, the North Star and rewards unchanged | none |
| `20270124100000_creator_insights_thresholds` | Viewed-state safeguard | `app_creator_insights` applies the app's own minimums on the server, so a direct call can't reveal a single follower's view | none |

R1.1 to R1.5, R1.10, R2.5 and R2.8 are frontend only. If more SP-ACT-001 work merges into `staging` before you run this, the plan lists those migrations too. Each is reviewed, tested in CI and on the approved list, and this same procedure applies them.

## 1. Apply

GitHub, Actions, **Deploy database to staging**, **Run workflow**:

1. Branch: **`staging`** (the workflow refuses any other branch, and refuses unless the run's commit is the branch tip).
2. Mode: **`plan`**. Confirm project reference: `kpudeppgokpjhvaqrprn`. Approve the `staging` environment when asked.
3. Read the plan. Expect exactly the pending migrations in the table above (plus any later SP-ACT-001 ones merged since). If it lists anything else, stop and send me the list.
4. Run again with mode **`apply`**, same inputs. It applies the migrations, then runs every read-only check in `supabase/tests/`, including the new catalog checks `087_registration_journey`, `088_required_policy_versions`, `089_sample_creators`, `090_sample_economics_isolation`, `091_referral_visibility`, `092_founder_reporting_identity` and `093_creator_insights_thresholds`.
5. Optional: mode **`check`** afterwards gives a clean read-only confirmation.

If apply fails part way, the migrations before the failing one stay applied. Send me the log; the fix is a new reviewed migration, then plan and apply again. Staging-only rollback scripts exist for each migration (`scripts/db/staging-rollback-registration-journey.sql`, `...-required-policy-versions.sql`, `...-sample-creators.sql`, `...-sample-economics.sql`, `...-referral-visibility.sql`), newest first, each guarded by a typed phrase and refusing if anything was recorded under it.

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
| 10 | R1.10 | Pick two interests, then Skip for now | The picks are kept (Settings shows them) (#237) |
| 11 | R1.10 | Register from a shared post link | After confirming and the first run, you land on that post (#237) |
| 12 | R1.10 | Open Create | Creator intent and sharing questions appear in place, never blocking posting. Not now is remembered on this device |
| 13 | R1.10 | Open Discover on four separate visits | From the third visit, a dismissible Tune For you line |
| 14 | R1.8 | With the switch on, register once; then SQL: `select event, count(*) from analytics.registration_funnel_events group by 1;` | Counts per step. No account, email or address anywhere in the table |
| 15 | R2.2, R2.3 | Provision one sample creator (section 2) | `ops.sample_actions` records `provisioned`. Sign-in as it fails. It does not count as a member: `select count(*) from ops.member_access` unchanged |
| 16 | R2.2 | As the tester, follow it, add it to your Clique, read a post | All work, and you earn points normally |
| 17 | R2.4 | Load a small test batch with a `start_date` of tomorrow, resume, wait for the first due post | One post per due row; `ops.sample_publish_log` shows `published`; rerunning the worker never makes a second post. Pause stops publishing at once |
| 18 | R2.4 | `select * from ops.sample_queue_status;` | One row per creator with today's counts and buffer days |
| 19 | R2.5 | Open a sample creator's post, card and profile | A Sample creator badge on each; the profile links to About sample creators; Help has an entry |
| 20 | R2.8 | As a new tester, follow someone for the first time | A one-time panel explains following; Got it or Close dismisses it for good |
| 21 | R2.8 | Read a post long enough to earn your first points | A one-time panel explains points; Got it or Close dismisses it for good. Coming back on a later day, Home shows one Welcome back line |
| 22 | R2.9 | My Split, Referrals, after someone joins through your link | Their display name, and the places left on your link today |
| 23 | R3.2 | SQL Editor or psql: `scripts/db/staging-sample-economics-acceptance.sql` (needs the launch founder and one active sample creator) | Ends with `SAMPLE ECONOMICS ACCEPTANCE: PASS`. Everything is rolled back; genuine settlements and metrics are identical with and without synthetic activity |
| 24 | R3.3 | `select * from public.app_founder_reporting_classes(30);` as the founder | Figures split into class 1 (genuine creators), class 2 (genuine members with sample creators) and class 3 (synthetic, 0 outside a rehearsal). `founder_activity` splits each class into by the founder, on the founder's content and excluding the founder (adding up to the class), and this week's North Star pairs into founder dependent and excluding the founder (F13) |
| 25 | R3.4 | `select public.app_founder_activation_measures();` as the founder | The section 11 activation measures for class 1, class 2 and the total, and `founder_activity`: class 1 members engaging with the founder's content, follows to the founder, and activation within 7 days with and without the founder (F13) |
| 26 | Safeguard | As a creator with fewer viewers than the app's minimum, `select public.app_creator_insights();` | The small counts come back hidden, as the Insights screen already shows them; your own counts at or above the minimum are unchanged |

Record the results in `docs/ACCEPTANCE-CHECKLIST.md` under SP-ACT-001, or send them to me with a priority (P0 to P2) for anything that's off, and I'll fix it.

Every row can run once the apply is done.

## Automated evidence already green

* CI on every staging merge: App (unit), Database (every migration on a fresh database plus `supabase/tests-local/700`, `710` and `720`), Integration (rollback chain, including each new rollback), Browser (registration, recovery, onboarding and social journeys against a local Supabase, at 320, 390 and 1280 px, with axe), Production compatibility (the app works against member Production's schema without these migrations).
* Local runs before merge: vitest 1,820 passing; 523 script tests.

The consolidated path from this apply to member Production, and which checks Claude runs without you: [ACCEPTANCE-PACKAGE.md](ACCEPTANCE-PACKAGE.md).
