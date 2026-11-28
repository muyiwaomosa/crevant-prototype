# Founder acceptance session: SP-UX-004, check 8 and BL-009 (staging)

One session, in order. It never touches Production data, Production registration, external access on Production or real money. Every amount stays simulated.

## 0. Where things stand (checked Nov 28, 22:20 UTC)

| | Commit | Status |
|---|---|---|
| `main` | `118328b` | #158 (SP-UX-004) and #151 (fixture remove fix) merged |
| `staging` branch | `118328b` | Fast forwarded by Claude; the staging app builds from it |
| Production app `app.splitpost.ca` | `118328b` | Serving main (founder-only app) |
| Public site `www.splitpost.ca` | `118328b` | Unchanged content: the website work isn't on main (section 6) |
| Staging database | 20261224 | 20261225 (official account) and 20261226 (sponsored categories) are waiting for your approval |
| Member Production database | unchanged | 20261223 to 20261226 are held and are never pushed there |

## 1. Approve two runs (one click each)

Open each run, choose **Review deployments**, tick the environment, then **Approve and deploy**. Claude started both from `main` at `118328b`.

| Run | What it does | Approve |
|---|---|---|
| [Deploy database to staging, apply](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/46195975773) | Applies 20261225 and 20261226 to staging, then runs the staging security and separation checks. The throwaway database check before it already passed. | `staging` |
| [Member database check](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/46196192058) | Read only. Shows what member Production has applied, lists the four held migrations, confirms nothing would be pushed and runs every member Production check. It replaces the older run from `06286c9`, which Claude cancelled. | `members-production` |

Claude reads both logs and reports. If the staging apply fails, nothing else in this session starts until it's fixed.

## 2. Staging Auth settings (skip if you already did this pass)

Supabase only uses the repository's email templates once custom SMTP is on, so save the templates again after SMTP and request a **new** email.

**The approved staging values** (from `docs/STAGING-ACCEPTANCE.md`, setup steps B and C). Check each one in the Supabase dashboard, and make sure the address bar shows project `kpudeppgokpjhvaqrprn`:

| # | Where | Must be |
|---|---|---|
| 1 | Authentication, URL Configuration | Site URL `https://splitpost-app-git-staging-crevant.vercel.app`; Redirect URLs include exactly `https://splitpost-app-git-staging-crevant.vercel.app/auth/confirm` (you did this) |
| 2 | Authentication, Emails, SMTP Settings | Custom SMTP on: sender `noreply@mail.splitpost.ca`, name `Splitpost`, host `smtp.resend.com`, port `465`, username `resend` (you did this) |
| 3 | Authentication, Emails, Templates | Paste each file's **whole** contents again and **Save**, even if it already looks right:<br>* **Confirm signup**: subject `Confirm your email for Splitpost`, file `supabase/templates/confirmation.html`. **BL-009 registration sends this one.**<br>* **Invite user**: subject `You're invited to Splitpost`, file `supabase/templates/invite.html`.<br>* **Reset password**: subject `Reset your Splitpost password`, file `supabase/templates/recovery.html`. |
| 4 | Authentication, Sign In / Providers | Email provider on; **Allow new users to sign up** on; **Confirm email** on; minimum password length **10** |
| 5 | Authentication, Auth Hooks | **Before User Created**: Postgres, schema `public`, function `hook_before_user_created`, **enabled**. Without it, BL-009 registration skips the 18+ and invitation checks |
| 6 | Authentication, Rate Limits | Emails per hour `30` |
| 7 | Resend, Domains, `mail.splitpost.ca` | **Click tracking off** and **open tracking off**. Tracking rewrites links, and then neither the Supabase emails nor the BL-009 invitations work |

Nothing else needs a dashboard setting. The BL-009 invitation link is built in code from the staging address, and the waitlist verification address (`WAITLIST_VERIFY_ORIGIN`) is already verified.

**Test it without spending a link.** On the staging app, choose **Forgot password** and request a reset for the fixture address. Before clicking, hover over or long-press the button in the new email:
* **Good:** the link starts with `https://splitpost-app-git-staging-crevant.vercel.app/auth/confirm#token_hash=`. Open it; it asks you to press Continue, then to choose a new password.
* **Still wrong:** it starts with `https://kpudeppgokpjhvaqrprn.supabase.co/auth/v1/verify`. Don't open it. Check row 3 again (right project, right template, saved), wait a minute and request another.

## 3. Official Splitpost account (staging, once, after run 1 succeeds)

**The account.**
* **Email:** one used only for this account and never for anything else, for example `official@splitpost.ca`. It doesn't need to receive mail.
* **Password:** long and random. Don't keep it. Setup blocks sign-in for this account permanently, so nobody ever signs in as it. You publish official posts from Control Center as yourself.
* **Must not be:** your account, a tester, a fixture account, or anyone who has posted, followed or held pilot membership. Setup refuses all of these.

**Steps.**
1. Supabase, the **staging** project (`kpudeppgokpjhvaqrprn`), **Authentication, Users, Add user, Create new user**. Enter the email and password, and turn **Auto Confirm User** on. The registration hook doesn't apply to accounts added here, so this works with staging registration closed. Auto Confirm creates the profile.
2. Copy the new user's **UID**.
3. **SQL Editor**, staging:

```sql
select ops.setup_official_account('PASTE-THE-UID', 'founder');
```

It returns the welcome post's id. Running it again for the same account is harmless; it only refreshes the name.

**If it refuses**, the message says why, and nothing changes:

| Message | Fix |
|---|---|
| `no confirmed account with that id` | Auto Confirm was off, or the id is wrong |
| `the account has no profile yet` | Same cause: the user isn't confirmed |
| `is or was a pilot member` / `already has activity` | Use a brand new account |
| `username splitpost is taken` | Tell Claude; another staging profile holds it |

**Verify (SQL Editor, staging).** Every column should read as shown:

```sql
select
  (select o.username from social.official_account o) as username,                                       -- splitpost
  (select p.display_name from public.profiles p join social.official_account o on o.user_id = p.id) as name,  -- Splitpost
  (select u.banned_until > now() + interval '900 years' from auth.users u join social.official_account o on o.user_id = u.id) as sign_in_blocked, -- true
  (select count(*) from social.official_posts w where w.kind = 'welcome' and w.withdrawn_at is null) as welcome_posts, -- 1
  (select string_agg(a.action, ', ' order by a.id) from ops.official_actions a) as audit;              -- published, account_set_up
```

Then, in the staging app: Control Center, **Official posts**, shows the account and the welcome post. `@splitpost` has the **Official** badge and offers Follow or Unfollow only.

## 4. SP-UX-004 checks (phone and laptop)

Rows 1, 2 and 6 need a **new** member, so they're checked with test address A in step 6. Existing accounts aren't auto-followed by design. Check the rest now as yourself and as a fixture account.

| # | Area | Expect |
|---|---|---|
| 1 | Welcome and Home (new member) | Setup says you'll follow Splitpost and can unfollow. A "From Splitpost" welcome post sits above the feed, with the five principles and **Take the app tour**. A **Take the tour** entry stays on Home after you dismiss it. |
| 2 | Tour (new member) | Five stops: Discover, Connect, Create, Contribute, Earn. Earn explains the steps to a split. Skip, Back, Next and Escape all work. |
| 3 | Discover | **For you** shows posts only. **People** lists people you don't follow yet first. **Topics** opens a topic's posts. The search box and the tabs stay put. |
| 4 | Profile links | Tapping a profile picture, name or @username opens that profile on Home, Discover, post pages and comments. A repost shows the reposter and the original author separately. |
| 5 | Profile | Your profile and another member's look the same, with Followers, In Cliques, Active supporters and Published content. Yours has **Edit profile** and an "Only you see this" section. Theirs has Follow, Join Clique and Support. There's no "See as others do". |
| 6 | Official account (new member) | `@splitpost` shows an **Official** badge and offers Follow or Unfollow only. Unfollowing removes official items from Home. |
| 7 | My Split | One page: total, locked and unlocked, Connection Points, **Your Splitpost Journey** (Connect, Create, Contribute, Earn), next actions, **How My Split works** (its topics open), then achievements. Supporter earnings and creator earnings each have their own status, with no combined percentage. |
| 8 | Control Center | **Official posts**: publish to everyone, or by cohort, membership age or onboarding status, then edit and withdraw. Shows counts only. **Advertising**: a campaign can pick several categories, and sensitive ones are refused. |

## 5. Check 8 (SP-UX-003)

The fixture was seeded earlier (run 46180414488: `under_review`, 16 accounts). Don't seed again.

1. Set the fixture's password with the safe reset test in section 2 (the good link).
2. **Give it a real locked amount, using your own Control Center tools** (simulated only). Sign in as yourself, My Split, **Simulated revenue and month close**:
   1. Month: a **finished month that isn't closed yet** (try October 2026; if the close says it's already closed, use September 2026). Kind: **Content advertising (shared)**. Creator: `review_fixture_c01`. Amount: **50.00**. Note: `Staging review fixture: test data (check 8)`. Choose **Record simulated revenue**.
   2. **Close the month (simulated)** for that same month.
   * This is the normal pilot rule: 20% of content revenue goes to the supporter pool, shared by approved points. The fixture holds 500 approved points from five reviewed referrals. Other staging testers with approved points get their proportional simulated share too. Nothing is paid.
3. Sign in as the fixture supporter: My Split shows **Under review**, with a **nonzero locked** amount.
4. Sign in as yourself: Control Center, **Qualification review**, approve `@review_fixture_supporter`.
5. Sign in as the fixture again: one "Qualified as a supporter" message, the badge reads **Qualified**, and the same amount now shows **unlocked**.

The fixture remove step is now safe (#151 merged). Run it only after acceptance is recorded.

## 6. BL-009 end to end (approved: a temporary, controlled window)

Do this after section 3, so that test address A also proves the new member rows (4.1, 4.2 and 4.6).

**Test addresses.** Use three addresses you can read, for example your own address with `+bl9a`, `+bl9b` and `+bl9c`. Only these are invited or registered.

**How the window is restricted.** The OPEN block below:

* opens external access on staging only (it stops on member Production);
* allows at most **2** new registrations (A and B), through the caps;
* refuses **every referral link** (the per-referrer cap is 0), so only BL-009 invitations can register anyone;
* records everything: the launch gate's history, and the registration settings history with the values from before.

The CLOSE block reads those earlier values back and restores them exactly, closes external access again, and lists every account that registered during the window. Both blocks were tested on a local copy of the schema. That test covered open, a refused second open, a referral refused, a BL-009 link valid, close, exact restore and a refused second close.

Run each block in Supabase, the **staging** project, SQL Editor.

### 6.1 Open the window

```sql
-- BL-009 staging acceptance window: OPEN (staging only; one transaction).
begin;
do $$
declare
  s ops.registration_settings;
  v_today date := (pg_catalog.now() at time zone 'America/Toronto')::date;
  v_total bigint;
  v_day bigint;
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'STOP: this is the member Production database. These steps are for staging only.';
  end if;
  if (select founder_user_id from ops.member_launch_settings where id) is null then
    raise exception 'STOP: no launch founder is set on this database.';
  end if;
  if exists (select 1 from ops.registration_setting_events e
             where e.reason = 'BL-009 staging acceptance: window opened'
               and not exists (select 1 from ops.registration_setting_events c
                               where c.reason = 'BL-009 staging acceptance: window closed' and c.id > e.id)) then
    raise exception 'STOP: a BL-009 acceptance window is already open. Run the CLOSE block first.';
  end if;
  if (select external_access_approved from ops.member_launch_settings where id) then
    raise exception 'STOP: external access is already open on staging; this block expects it closed. Nothing was changed.';
  end if;
  select count(*) into v_total from ops.registrations;
  select count(*) into v_day from ops.registrations r where (r.claimed_at at time zone 'America/Toronto')::date = v_today;
  -- At most 2 new registrations (the two test addresses), and no referral link works at all.
  s := ops.set_registration_settings('founder', 'BL-009 staging acceptance: window opened',
         false, (v_total + 2)::int, (v_day + 2)::int, 0);
  perform ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  raise notice 'OPEN: external access approved; registration open for at most 2 new accounts (total cap %, daily cap %); referral links refused.', s.total_cap, s.daily_cap;
  raise notice 'Other unexpired invitation links not made by BL-009 (also limited by the caps): %',
    (select count(*) from ops.registration_links l where l.kind = 'invitation' and l.revoked_at is null
       and (l.expires_at is null or l.expires_at > pg_catalog.now()) and (l.max_uses is null or l.uses < l.max_uses)
       and l.created_by <> 'waitlist-bridge');
end $$;
commit;
```

### 6.2 The tests (Control Center unless said)

1. **Join and verify:** join the staging waitlist with A, B and C. Each gets the verification email; open each link and it says confirmed.
2. **Import:** **Import verified applicants**. All three appear.
3. **Approve:** select **A and B only**, choose a cohort, **Approve selected**. Leave C undecided.
4. **Send:** **Send approved invitations**, then confirm. The result says 2 sent, and A and B each get an email with a `/register/<code>` link.
5. **Delivery:** the panel shows **Accepted by the email provider** 2, then **Delivery confirmed** 2 once Resend reports delivery.
6. **Register and onboard (A):** register through A's link and finish onboarding. The panel shows **Invitation accepted** 1 and **Onboarded** 1. **As A, check rows 4.1, 4.2 and 4.6** (auto-follow, welcome post, tour, official account).
7. **Replacement (B).** A delivered invitation can only be replaced once it has expired, so this marks B's as expired. Run in the SQL Editor, with B's address typed in:

```sql
-- BL-009 staging acceptance: let the replacement test run without waiting 14 days.
-- Marks ONE open BL-009 invitation, for the test address you type, as expired. Staging only.
do $$
declare
  v_email text := lower(btrim('TEST-ADDRESS-B'));   -- replace with your second test address
  n integer;
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'STOP: this is the member Production database. These steps are for staging only.';
  end if;
  update ops.invitations i
     set expires_at = i.created_at + interval '1 second'
   where i.email = v_email and i.waitlist_id is not null and i.accepted_at is null and i.revoked_at is null
     and i.created_at < pg_catalog.now() - interval '2 seconds';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'STOP: expected exactly one open BL-009 invitation for that address, found %; nothing was changed.', n;
  end if;
  raise notice 'The invitation for that address now counts as expired. In Control Center choose Send a new invitation.';
end $$;
```

   Then **Send a new invitation** for B. The old email's link now says the link isn't valid; the new email's link registers B. **Invitation accepted** becomes 2.
8. **Deletion (C):** **Delete a waitlist applicant by email** with C. C disappears from review, and after the next **Import** C does not come back.
9. **Simulated only:** A's and B's My Split show simulated amounts only.

### 6.3 Close the window and restore

```sql
-- BL-009 staging acceptance window: CLOSE and restore (staging only; one transaction).
begin;
do $$
declare
  e ops.registration_setting_events;
  b jsonb;
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'STOP: this is the member Production database. These steps are for staging only.';
  end if;
  select * into e from ops.registration_setting_events x
  where x.reason = 'BL-009 staging acceptance: window opened' order by x.id desc limit 1;
  if e.id is null or exists (select 1 from ops.registration_setting_events c
                              where c.reason = 'BL-009 staging acceptance: window closed' and c.id > e.id) then
    raise exception 'STOP: no BL-009 acceptance window is open; nothing was changed.';
  end if;
  b := e.before;
  perform ops.set_external_access('founder', false);
  perform ops.set_registration_settings('founder', 'BL-009 staging acceptance: window closed',
    (b ->> 'paused')::boolean, (b ->> 'total_cap')::int, (b ->> 'daily_cap')::int, (b ->> 'per_referrer_daily_cap')::int);
  if (select external_access_approved from ops.member_launch_settings where id)
     or (select pg_catalog.to_jsonb(s) - 'updated_at' - 'updated_by' from ops.registration_settings s where s.id)
        is distinct from (b - 'updated_at' - 'updated_by') then
    raise exception 'FAIL: the settings did not return to their values before the window; nothing was changed.';
  end if;
  raise notice 'CLOSED: external access closed; registration settings restored to their values from before the window (paused %, total cap %, daily cap %, per referrer %).',
    b ->> 'paused', b ->> 'total_cap', b ->> 'daily_cap', b ->> 'per_referrer_daily_cap';
end $$;
commit;
-- Audit: every account that registered while the window was open. Expect only your two test addresses.
select u.email, r.kind, r.claimed_at
from ops.registrations r join auth.users u on u.id = r.user_id
where r.claimed_at >= (select x.changed_at from ops.registration_setting_events x where x.reason = 'BL-009 staging acceptance: window opened' order by x.id desc limit 1)
order by r.claimed_at;
```

Expect `CLOSED: ... restored`, and the audit list showing only A and B.

## 7. Record and close

1. Record SP-UX-004 rows 1 to 8, check 8 and BL-009 in `docs/ACCEPTANCE-CHECKLIST.md`, or tell Claude the results and Claude records them.
2. **Scope freeze:** reinstated the moment you accept. After that, only verified defects are fixed before the Production release.

## 8. What blocks the Production release, and what doesn't

**Release blockers** (all must pass):

| # | Blocker | Owner | State |
|---|---|---|---|
| R1 | Staging apply run succeeds, with checks passing | You approve, Claude verifies | Waiting for approval |
| R2 | Member Production check passes at `118328b` | You approve, Claude verifies | Waiting for approval |
| R3 | Production regression check: today's app against a database shaped like member Production (held migrations absent), running the existing browser journeys | Claude | Running; result in the PR thread |
| R4 | SP-UX-004 rows 1 to 8 pass on staging | You | Section 4 |
| R5 | Check 8 passes | You | Section 5 |
| R6 | BL-009 passes, the window is closed and settings are restored | You | Section 6 |
| R7 | Decision 1: the qualification copy says "all 5 goals", but the engine counts six supporter measures. Members would see wrong text. | You decide; Claude applies | Default: "meeting all supporter goals" |
| R8 | BL-009 only: the function evidence ledger (#148) is complete before `waitlist-bridge` goes to Production | You paste, Claude records | Section 9 |

**Not blocking** (improvements, after release if wanted):
* Decision 2, profile filters (Posts, Photos, Videos). Nothing like this exists today, so nothing regresses.
* Decision 3, "Published content" counting hidden posts. It's only a number; no hidden post is shown. *Suggested:* leave hidden posts out, as a small fix.
* Decision 5, limiting campaign categories to the advertiser's onboarding choices.

**Business validation** (confirm the default; no code needed):
* Decision 4: excluding one ad category hides that whole campaign from the member. *Default:* keep.
* Decision 6: official items stay at the top of Home for 14 days, or until dismissed. *Default:* keep.
* Decision 7: display names containing "Splitpost" are refused for members. *Default:* keep.
* Decision 8: unfollowing Splitpost also hides official announcements. *Default:* accept for the pilot.
* Decision 9: existing members aren't auto-followed. *Default:* keep.

**Governed separately, not part of this session:**
* Decision 12: releasing the four held migrations to member Production follows the normal release governance after acceptance.
* Decisions 10 and 11: the website (section 10).

## 9. Ledger PR #148: the evidence in your stashes

The six rows never reached me, and I won't reconstruct them. What they must be:

* On staging, `scripts/functions/deploy.mjs` writes evidence only for `waitlist-bridge`. `join-waitlist` and `waitlist-handoff` are deployed with the plain Supabase command, which writes no rows.
* Each attempt writes exactly **two** rows: `deploy started`, then one of `deployed, unverified`, `deploy FAILED` or `deploy FAILED VERIFICATION`. Six rows means three attempts.
* You reported the v3 attempt (started 05:38:09.990Z, completed 05:38:14.489Z). The other four rows are the two earlier attempts, which will also show where v2 came from.

In your local repository folder, in PowerShell, run these and paste **all** the output:

```powershell
git stash list
```

```powershell
git stash show --stat 'stash@{0}'
```

```powershell
git stash show -p 'stash@{0}' -- docs/function-evidence-log.md
```

```powershell
git stash show --stat 'stash@{1}'
```

```powershell
git stash show -p 'stash@{1}' -- docs/function-evidence-log.md
```

```powershell
git diff -- docs/function-evidence-log.md
```

The last one catches rows that were never stashed (the v3 attempt may be there). The evidence log holds no secrets by design, but glance before pasting. Keep both stashes until #148 merges.

## 10. Website work, kept separate

* The hero illustration and copy work (UX-004-01) is on branch `claude/ux004-website`, unchanged. GitHub shows #152 as merged only because the integration branch took its commits in and then removed the files. Its content isn't on `main`, and the live site is unchanged.
* To finish: approve the hero, and give your wording for copy gaps G1 to G7 (listed in #152). Claude then opens a fresh website PR from that branch. Nothing on the site changes until you merge that PR.
