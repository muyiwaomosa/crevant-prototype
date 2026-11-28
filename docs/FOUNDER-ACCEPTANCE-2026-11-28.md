# Founder acceptance: Nov 28, 2026 (one checklist)

Everything left for you today, in order. Nothing here touches Production, external access on Production, invitations on Production or any real money: every amount stays simulated.

Two workflow runs are already queued and only need your approval (**Review deployments**, tick the environment, **Approve and deploy**):

| Run | What it does | Approve |
|---|---|---|
| [Staging review fixture, seed](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/46180414488) | Prepares the check 8 test supporter | `staging` |
| [Member database check](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/46181135329) | Read only: proves member Production is unchanged (invitations off, external access closed, every check passing) | `members-production` |

## A0. Staging Auth settings (one pass, before A and B)

**Why the reset email was wrong.** The email you received used Supabase's built-in template (a `/auth/v1/verify?token=pkce_...` link), not the one in the dashboard.
* Since June 3, 2026, free projects on Supabase's built-in sender can't customise auth templates: the built-in ones are used as they are.
* Customisation works again only with custom SMTP, which staging didn't have until today.
* Supabase doesn't say whether a template saved before the switch takes effect. So save each template again now that SMTP is on, then request a **new** email. Any email sent before carries the old link.

**Why that link can't work, by design.** A `/auth/v1/verify` link uses up its token the moment anything opens it, including an email scanner. It then hands the app a `?code=` that the app deliberately doesn't accept. The app only accepts the code after `#` in a link to its own page, and spends it only when you press Continue. That's the scanner-safe design, and it isn't changed. CI's browser journey proves the whole flow (reset, invitation and sign-up confirmation) against a local Supabase using the repository's templates.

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

## A. Check 8 (SP-UX-003)

1. Approve the seed run above. Its log ends with `status under_review` and `Committed.`
2. Set the fixture's password with the reset test in A0 (the good link).
3. **Give the fixture a real locked amount, using your own Control Center tools** (simulated only). Sign in as yourself and go to My Split, **Simulated revenue and month close**:
   1. Month: a **finished month that isn't closed yet** (try October 2026; if the close says it's already closed, use September 2026). Kind: **Content advertising (shared)**. Creator: `review_fixture_c01`. Amount: **50.00**. Note: `Staging review fixture: test data (check 8)`. Choose **Record simulated revenue**.
   2. **Close the month (simulated)** for that same month.
   * This is the normal pilot rule: 20% of content revenue goes to the supporter pool, shared by approved points. The fixture holds 500 approved points, from its five reviewed referrals.
   * If other staging testers also hold approved points, they get their proportional simulated share too. The result message shows how many members received a share.
   * Nothing is paid. The amounts are simulated and test data.
4. Sign in as the fixture supporter: My Split shows **Under review**, with a **nonzero locked** amount.
5. Sign in as yourself: Control Center, **Qualification review**, approve `@review_fixture_supporter`.
6. Sign in as the fixture again: one "Qualified as a supporter" message, the badge reads **Qualified**, and the same amount now shows **unlocked**.
7. Record check 8 in `docs/ACCEPTANCE-CHECKLIST.md`. **Before** running the fixture workflow with mode **remove**, merge [#151](https://github.com/muyiwaomosa/crevant-prototype/pull/151). It makes remove close the fixture's simulated balances the same way an account deletion does.

## B. BL-009 end to end on staging (approved: a temporary, controlled window)

**Test addresses.** Use three addresses you can read, for example your own address with `+bl9a`, `+bl9b` and `+bl9c`. Only these are invited or registered.

**How the window is restricted.** The OPEN block below:

* opens external access on staging only (it stops on member Production);
* allows at most **2** new registrations (A and B), through the caps;
* refuses **every referral link** (the per-referrer cap is 0), so only BL-009 invitations can register anyone;
* records everything: the launch gate's history, and the registration settings history with the values from before.

The CLOSE block reads those earlier values back and restores them exactly, closes external access again, and lists every account that registered during the window. Both blocks were tested on a local copy of the schema. That test covered open, a refused second open, a referral refused, a BL-009 link valid, close, exact restore and a refused second close.

Run each block in Supabase, the **staging** project, SQL Editor.

### B1. Open the window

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

### B2. The tests (Control Center unless said)

1. **Join and verify:** join the staging waitlist with A, B and C. Each gets the verification email; open each link and it says confirmed.
2. **Import:** **Import verified applicants**. All three appear.
3. **Approve:** select **A and B only**, choose a cohort, **Approve selected**. Leave C undecided.
4. **Send:** **Send approved invitations**, then confirm. The result says 2 sent, and A and B each get an email with a `/register/<code>` link.
5. **Delivery:** the panel shows **Accepted by the email provider** 2, then **Delivery confirmed** 2 once Resend reports delivery.
6. **Register and onboard (A):** register through A's link and finish onboarding. The panel shows **Invitation accepted** 1 and **Onboarded** 1.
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

### B3. Close the window and restore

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

### B4. Production unchanged

Approve the **Member database check** run above; it must pass. Record BL-009 in `docs/ACCEPTANCE-CHECKLIST.md`.

## C. Ledger PR #148: the evidence in your stashes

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

## D. SP-UX-004 on staging (one session)

**Deploy, in this order:**
1. **Merge [#158](https://github.com/muyiwaomosa/crevant-prototype/pull/158), the SP-UX-004 integration.** This also updates your founder-only Production app. Its two new migrations are held from Production, and the new screens stay hidden there until they are released.
2. **Run Actions, Deploy database to staging**, from `main`, and approve `staging`. This applies the official account and sponsored category migrations to staging only.
3. Claude then moves the staging app to `main`. Check the staging page's build tag: View Source, `splitpost-commit`.
4. **Set up the official account, once:**
   * In the staging dashboard, Authentication, Add user: an email used only for this account, a long random password you don't keep, and **Auto Confirm** on.
   * Copy its user id. In the SQL Editor, run `select ops.setup_official_account('<user id>', 'founder');`

**Check, as a new tester (phone and laptop):**

| # | Area | Expect |
|---|---|---|
| 1 | Welcome and Home | Setup says you'll follow Splitpost and can unfollow. A "From Splitpost" welcome post sits above the feed, with the five principles and **Take the app tour**. A **Take the tour** entry stays on Home after you dismiss it. |
| 2 | Tour | Five stops: Discover, Connect, Create, Contribute, Earn. Earn explains the steps to a split. Skip, Back, Next and Escape all work. |
| 3 | Discover | **For you** shows posts only. **People** lists people you don't follow yet first. **Topics** opens a topic's posts. The search box and the tabs stay put. |
| 4 | Profile links | Tapping a profile picture, name or @username opens that profile on Home, Discover, post pages and comments. A repost shows the reposter and the original author separately. |
| 5 | Profile | Your profile and another member's look the same, with Followers, In Cliques, Active supporters and Published content. Yours has **Edit profile** and an "Only you see this" section. Theirs has Follow, Join Clique and Support. There's no "See as others do". |
| 6 | Official account | `@splitpost` shows an **Official** badge and offers Follow or Unfollow only. Unfollowing removes official items from Home. |
| 7 | My Split | One page: total, locked and unlocked, Connection Points, **Your Splitpost Journey** (Connect, Create, Contribute, Earn), next actions, **How My Split works** (its topics open), then achievements. Supporter earnings and creator earnings each have their own status, and there's no combined percentage. |
| 8 | Control Center | **Official posts**: publish to everyone, or by cohort, membership age or onboarding status, then edit and withdraw. Shows counts only. **Advertising**: a campaign can pick several categories, and sensitive ones are refused. |

**Decisions for you** (each has a recommended default; I'll apply it unless you say otherwise):
1. **"5 goals" vs 6 supporter measures.** The engine counts six supporter measures; the approved text says "all 5 goals". *Suggested:* "meeting all supporter goals", with no number.
2. **Profile filters.** No "supported content" filters exist anywhere today. *Suggested:* Posts, Photos and Videos, as a small follow-up, if you want them.
3. **"Published content" count.** It includes posts hidden by moderation. *Suggested:* leave hidden posts out of the count.
4. **Excluding one ad category.** This hides the whole campaign from that member. *Suggested:* keep it, as it's the more protective option.
5. **Campaign categories.** *Suggested:* limit them to the categories the advertiser chose at onboarding.
6. **Official items at the top of Home.** They stay 14 days, or until dismissed. *Suggested:* keep.
7. **Display names containing "Splitpost".** These are refused for members, to stop impersonation. *Suggested:* keep.
8. **Unfollowing Splitpost.** This also hides official announcements. Any must-see notices would need a separate channel. *Suggested:* accept for the pilot.
9. **Existing members.** They aren't auto-followed; only new members are. *Suggested:* keep.
10. **Website copy gaps.** These are listed in #152 (G1 to G7). They need your wording; nothing was rewritten.
11. **Website hero.** Approve the new hero in #152, then merge it to publish.
12. **Production release** of the two held migrations. This follows the normal release governance, later.
