# Controlled early access on member Production: activation

Status: **preparation only.** Nothing in this document has been carried out. Every step is the founder's, at the time.

Target: member Production only (Supabase project `brfdqkondnnzsguailcc`, app `https://app.splitpost.ca`). Founder decision: external members by invitation and controlled referral only, 25 new members, at most 10 a day, at most 2 a day through any one member's link, email verification and 18+ required, Connection Points and simulated earnings on, real payments off, public waitlist closed (`docs/WAITLIST-PRODUCTION-READINESS.md`), public previews switched separately from registration.

This document reuses existing evidence and approved requirements. It does not repeat completed tests.

## Summary

### What blocks invitation and shared post links today

| # | Setting | Where | Current value and evidence | Effect |
|---|---|---|---|---|
| 1 | `POLICIES_PUBLISHED` | Code, `src/public/auth/RegisterPage.tsx:31` | `false` | On `app.splitpost.ca`, `/register/<code>` shows "Splitpost isn't open to new members yet" (`RegisterPage.tsx:80`). A shared `/p/...` page shows the closed join actions (`src/public/PublicPostPage.tsx:128`). Only a reviewed PR changes it, once the documents are published. |
| 2 | Auth, **Allow new users to sign up** | Supabase dashboard | **Off.** The founder configured it on Nov 27 (`docs/ACCEPTANCE-CHECKLIST.md`, O1 item D1) | Supabase Auth refuses every sign-up before the hook runs. |
| 3 | `ops.member_launch_settings.external_access_approved` | Database (20261129000000) | `false`. Run 46196192058: "the launch gate is enabled; external member access is closed (founder only)" | `ops.registration_check` returns `closed`, so the hook refuses. The gate trigger refuses any grant to anyone but the launch founder. |
| 4 | `ops.registration_settings.paused` | Database (20261130000000, line 162) | Defaults to `true`. The check run doesn't print it, and nothing records a change. Defaults: total 200, daily 25, per referrer 5 | `registration_check` returns `paused` (checked before `closed`). |
| 5 | `invitationsApproved` | Config, `config/member-production.json` | `false` | If external access opens while this is false, check `001_member_production.sql:116` fails and every member workflow stops. |
| 6 | `ops.public_preview_settings.enabled` | Database (20261204000000) | `false`. Run 46196192058, check 038: "previews: project switch false" | `public.app_public_post` raises `not_available`, so a signed-out visitor sees "This post isn't available". |

These are not blocking:
* Routing: `/register/<code>` and `/p/<uuid>` are member-host paths (`src/entry.ts:36-45`), and `vercel.json` rewrites them to the app.
* The app's security policy (CSP) allows the member project.
* Auth is already configured on Production (O1 item D1): **Confirm email** on, **Before User Created** hook on (`public.hook_before_user_created`), three templates, and Site URL and redirect set to `app.splitpost.ca`. Custom SMTP is on and delivery was verified (O1 item B1, at D5).
* The **Sharing** switch defaults to on (`20261212000000_privacy_and_switches.sql:29`).

What can't be seen from the repository is the Auth dashboard, Vercel variables, secrets, the registration settings values and any existing invitation links. **One read-only place to check them all:** the Supabase dashboard for `brfdqkondnnzsguailcc`.
* Run the **state query** (step 0 below) in the SQL Editor.
* Then look at **Authentication**: Sign In / Providers, Auth Hooks, Emails (SMTP and Templates), Rate Limits, and Attack Protection.

### Is any held migration needed?

**No.** Everything controlled early access uses is already applied on member Production:
* registration links, settings, the hook, the claim and the 18+ record (20261130000000);
* invitation link creation and revocation in Control Center (20261211000000);
* privacy requests and switches (20261212000000);
* the deletion register (20261216000000);
* progression (20261217000000 to 20261219000000);
* video (20261220000000);
* previews on by default (20261222000000).

Run 46196192058 reports "Not yet applied: none" and "0 skipped, 4 held". The holds don't affect this path:
* **20261223000000 and 20261224000000** (BL-009) are the waitlist to member path. Founder invitation links (`ops.registration_links`) don't use them.
* **20261225000000 to 20261227000000** are the official account and multi-category ads. Without them, new members don't get the `@splitpost` welcome post or the auto-follow. The Production regression check found "0 regressions, only expected gaps from held features" (`docs/FOUNDER-ACCEPTANCE-2026-11-28.md`, section 8, R3).

## (a) Mandatory before the first external member

| # | Requirement (source) | Exact action | Owner | Done? |
|---|---|---|---|---|
| M1 | Counsel answers the set A blocking questions (`docs/policies/LEGAL-REVIEW-QUESTIONS.md`, summary; checklist L1). Not yet with counsel. | Send `docs/policies/COUNSEL-PACKAGE.md`. The questions needed for this path are 1 to 5, 12 to 15, 49, 23 (CASL: invitation emails and referral links), 26, 31, 32, 35, 36 and 46. Two are outside it: **27** (previews) gates only M7, and **50** (waitlist copy) belongs to the held BL-009 path. | Founder and counsel | No |
| M2 | The member documents are approved and published, and shown at registration (`docs/MEMBER-PRODUCTION.md`, "Opening external access", step 1; `RegisterPage.tsx:26`). The documents are the Terms, the Member Privacy Notice, the Community Standards and the Rewards Rules; all are at v0.1 (`docs/policies/README.md`). | A reviewed PR does four things:<br>* publishes the final texts in the app;<br>* links them from `/register`;<br>* sets `POLICIES_PUBLISHED = true`;<br>* records which versions each new member accepted, if counsel requires that (M1, question 1).<br>Today only the 18+ wording is recorded (`ops.age_attestations.wording_version`, `adult-v1`). The version can travel in the sign-up metadata, beside `registration_code`, with no migration. The founder then deploys `main` to `app.splitpost.ca` and checks the build tag. | Claude prepares; founder approves and merges | No |
| M3 | Invitations approved in config (`docs/MEMBER-PRODUCTION.md`, step 2) | A reviewed PR sets `"invitationsApproved": true` in `config/member-production.json` and updates the assertions in `scripts/members-workflows.test.mjs:169` and `scripts/functions-workflows.test.mjs:89`. It changes nothing in the database. | Claude prepares; founder merges | No |
| M4 | The founder's written authorization of the opening (`docs/MEMBER-PRODUCTION.md`, step 3; checklist O7) | Add a row to the evidence log in `docs/MEMBER-PRODUCTION.md` with the date, the reason and "founder". | Founder | No |
| M5 | Waitlist login rehearsal on the real project, "before any member signs up" (`docs/MEMBER-PRODUCTION.md`, "Rehearsal on the real project"). No evidence row records it yet. | Follow that section: give `waitlist_writer` a temporary password, try the pooler and the direct host, expect `too many connections for role` on both, then `alter role waitlist_writer password null`. Record it in the evidence log. **If it was already done, record the date instead of repeating it.** | Founder | Not recorded |
| M6 | Production Auth is ready for sign-ups | In the dashboard:<br>1. Confirm the **Before User Created** hook is still enabled.<br>2. Confirm **Rate Limits** allow the confirmation emails (staging uses 30 an hour).<br>3. Confirm **Attack Protection, CAPTCHA** matches the Turnstile key in the app's Production build (`src/auth/captcha.tsx`).<br>4. Only then turn on **Allow new users to sign up** (activation step 3). | Founder | Hook, SMTP, templates and URLs done (O1 item D1). Sign-ups still off |
| M7 | Only if previews go on at launch: counsel's answer to question 27 (`docs/PREVIEWS.md`, last section) | Otherwise, previews stay off (see table (f)). | Founder and counsel | No |
| M8 | The first cohort is named, and the invitation text is approved, with the CASL elements from M1 (checklist O6, B5) | Make a list of up to 25 people. Each gets their own single-use link. | Founder | No |

## (b) Activation steps, in order

Run the SQL in the Supabase dashboard, project **`brfdqkondnnzsguailcc`**, SQL Editor. Every changing block stops unless the database holds the member Production identity marker. Start only when M1 to M6 and M8 are done.

**Step 0. State query (read only, run it any time).**

```sql
select s.paused, s.total_cap, s.daily_cap, s.per_referrer_daily_cap, s.updated_by, s.updated_at,
  (select count(*) from ops.registrations) as registered_total,
  (select count(*) from ops.registrations r
    where (r.claimed_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date) as registered_today,
  (select m.external_access_approved from ops.member_launch_settings m where m.id) as external_access,
  (select m.founder_user_id is not null from ops.member_launch_settings m where m.id) as launch_founder_set,
  (select p.enabled from ops.public_preview_settings p where p.id) as previews_on,
  (select count(*) from ops.invitations) as bl009_invitations,
  (select count(*) from ops.registration_links l where l.kind = 'invitation' and l.revoked_at is null
     and (l.expires_at is null or l.expires_at > now()) and (l.max_uses is null or l.uses < l.max_uses)) as open_invitation_links,
  (select count(*) from ops.member_access a where a.status = 'active' and (a.expires_at is null or a.expires_at > now())) as active_members,
  (select label from env_identity.marker) as database
from ops.registration_settings s where s.id;
```

Expected today:
* `paused` true;
* `external_access` false;
* `launch_founder_set` true;
* `previews_on` false;
* `bl009_invitations` 0;
* `active_members` 1;
* `database` `splitpost-members-production`.

Note `registered_total`; it is expected to be 0, because the founder joined through the activation workflow, not a link. If `open_invitation_links` is not 0, stop each of those links (Control Center, **Invitation links**, **Stop this link**) unless you made them on purpose.

**Step 1. Merge M2 and M3, and deploy.** Expected:
* in a private window, View Source on `app.splitpost.ca` shows `splitpost-commit` equal to the merged `main` commit;
* `/register/0000000000000000` shows the form with the published documents. It no longer says "isn't open to new members yet".

**Step 2. Record M4.** Expected: the evidence log row exists.

**Step 3. Auth: turn on Allow new users to sign up (M6).** Expected: registration through `/register/0000000000000000` is refused with "This invitation or referral link isn't valid". The hook refuses an unknown code before it checks anything else (`ops.registration_check`). A real code would be refused with "Registration is paused right now", because the database still has registration paused and access closed. No account is created.

**Step 4. Open the smoke test window (one registration only, referrals refused).**

```sql
begin;
do $$
declare
  s ops.registration_settings;
  v_today date := (now() at time zone 'America/Toronto')::date;
  v_total bigint; v_day bigint;
begin
  if to_regclass('env_identity.marker') is null
     or not exists (select 1 from env_identity.marker where label = 'splitpost-members-production') then
    raise exception 'STOP: this is not member Production. Nothing was changed.';
  end if;
  if (select founder_user_id from ops.member_launch_settings where id) is null then
    raise exception 'STOP: no launch founder is set. Nothing was changed.';
  end if;
  select count(*) into v_total from ops.registrations;
  select count(*) into v_day from ops.registrations r where (r.claimed_at at time zone 'America/Toronto')::date = v_today;
  s := ops.set_registration_settings('founder', 'Early access smoke test: one test registration, referrals refused',
         false, (v_total + 1)::int, (v_day + 1)::int, 0);
  perform ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  raise notice 'OPEN for one registration: total cap %, daily cap %, per referrer 0; external access approved.', s.total_cap, s.daily_cap;
end $$;
commit;
```

Expected: the notice. In the state query:
* `paused` false;
* `total_cap` equals `registered_total` + 1;
* `external_access` true.

Both changes are recorded, in `ops.registration_setting_events` and `ops.member_launch_events`.

**Step 5. Smoke test** (section c). Expected: every check passes. Then remove the test account.

**Step 6. Open for the cohort.** Prefer Control Center, **Operations**, **Registration**:
1. Tick **Accept new registrations through invitation and personal links**.
2. Set **Total limit** to the `registered_total` from the state query plus 25. Run the state query after the test account is removed: deleting an account removes its registration, so it frees its place.
3. Set **Per day** to `10`.
4. Set **Per member's link per day** to `2`.
5. Give a reason, then choose **Save registration settings**.

The SQL equivalent:

```sql
begin;
do $$
declare s ops.registration_settings; v_total bigint;
begin
  if to_regclass('env_identity.marker') is null
     or not exists (select 1 from env_identity.marker where label = 'splitpost-members-production') then
    raise exception 'STOP: this is not member Production. Nothing was changed.';
  end if;
  if not (select external_access_approved from ops.member_launch_settings where id) then
    raise exception 'STOP: external access is closed; run step 4 first. Nothing was changed.';
  end if;
  select count(*) into v_total from ops.registrations;
  s := ops.set_registration_settings('founder', 'Controlled early access: 25 new members, 10 a day, 2 per member link a day',
         false, (v_total + 25)::int, 10, 2);
  raise notice 'OPEN: total cap % (% registered now), daily cap %, per referrer %.', s.total_cap, v_total, s.daily_cap, s.per_referrer_daily_cap;
end $$;
commit;
```

Expected: the Registration panel says "Registration is **open**; external access is **approved**", with the new limits. The total and daily caps count every registration, invitation and referral alike (`ops.registration_check`).

**Step 7. Run the member database `check` workflow** (`deploy-db-members-production.yml`, mode `check`, at the current `main` commit). This is the step 4 check that `docs/MEMBER-PRODUCTION.md` requires after opening. Expected:
* "invitations approved";
* "external member access is APPROVED";
* "0 skipped, 5 held".

**Step 8. Issue the invitations.** In Control Center, **Invitation links**, create **one link per person**:
* **People who can join**: `1`. The default is 25; change it, so a forwarded link can't admit others.
* **Days it lasts**: `14`.
* Add a creator's username only for a creator's own audience.

Choose **Copy link**, and send the link in the approved invitation text (M8). Expected: each link reads "0 joined · 0 of 1 used".

**Step 9 (optional, only after M7).** Turn on previews:

```sql
select ops.set_public_previews('founder', true, 'Controlled early access: counsel answered question 27');
```

There is no Control Center control for this switch. Expected: check 038 in the next `check` run reports "project switch true".

## (c) Minimal Production smoke test

This covers only what CI and staging can't. These are already covered, so don't repeat them:
* the full flow in CI: invitation link, sign-up, email confirmation, automatic sign-in, claim, profile, Home, referral attribution, the 18+ gate (`e2e/registration-journey.e2e.cjs`, against real Auth and email);
* previews (`e2e/preview-journey.e2e.cjs`);
* SP-UX-004, accepted 18/18, and the official account, accepted 5/5, on staging (`docs/FOUNDER-ACCEPTANCE-2026-11-28.md`, sections 3 and 4);
* Production SMTP delivery (O1 item B1).

What has never been tested on Production: sign-up through the hook, the Production confirmation template, and the claim.

1. In Control Center, **Invitation links**, create a link with **People who can join** `1` and **Days it lasts** `1`, then **Copy link**.
2. On your phone, in a private window, open the link. Expect the registration form with the published documents.
3. Register with a test address you can read, for example your own address with `+ea1`. Tick 18+, pass the CAPTCHA if shown, and create the account. Expect "Check your email".
4. The email arrives from Splitpost with the subject "Confirm your email for Splitpost". Before opening it, long-press the button: the link must start with `https://app.splitpost.ca/auth/confirm#token_hash=`, not `...supabase.co/auth/v1/verify`.
5. Open the link. Expect to be signed in, with membership claimed. Finish the profile setup and reach Home.
6. Open **My Split**. Expect Connection Points, simulated amounts marked simulated, and a personal referral link.
7. Negative checks, in another private window. Each one must create no account:
   * the same invitation link must say the link isn't valid (1 of 1 used);
   * the test account's referral link, with a second address, must be refused ("full", because the total cap is reached).
8. Run the state query. Expect `registered_total` up by 1 and `active_members` 2. In the Invitation links panel, expect "1 joined".

**Remove the test account.**
1. As the test account: **Settings**, then the privacy requests, then **Delete my account**, and submit.
2. As yourself: Control Center, **Operations**, **Privacy requests**. Open the request and complete the deletion by typing the test username (`public.app_founder_delete_member`).
3. Expect the state query to show `registered_total` back to its earlier value and `active_members` 1.
4. Check that this returns no rows:
   ```sql
   select 1 from auth.users where email = '<the test address>';
   ```

The deletion register records the deletion. Check 032 confirms it in the step 7 `check` run.

## (d) Emergency pause and resume

**Pause.** This stops all new registrations immediately and leaves existing members untouched.
1. Control Center, **Operations**, **Registration**: untick **Accept new registrations through invitation and personal links**, give a reason, and choose **Save registration settings**.
   * The hook then refuses every new sign-up with "Registration is paused".
   * `app_claim_access` refuses claims by accounts that confirmed but haven't claimed yet.
   * Existing members are unaffected: the gate only blocks giving or widening access, and pausing changes no membership.

   SQL equivalent:
   ```sql
   select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);
   ```
2. If a link is leaking: in **Invitation links**, choose **Stop this link**. To stop every member's referral link, set **Per member's link per day** to `0`.
3. If you need a hard stop as well: `select ops.set_external_access('founder', false);` (no phrase needed). This stops any new membership being granted; it revokes nobody. Optionally also turn off Auth **Allow new users to sign up**.
4. Shared post previews: `select ops.set_public_previews('founder', false, 'EMERGENCY PAUSE: <reason>');`. This is independent of registration.
5. Check: the state query shows `paused` true. A test registration is refused, and existing members still sign in.

**Resume.** Reverse only what you changed:
* tick the Registration box again, and restore the per-member limit to `2`;
* if access was closed, run `select ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');`;
* turn Auth sign-ups back on;
* create replacement links as needed.

Then run the state query, and the `check` workflow.

## (e) Founder checklist

**Already done, don't repeat:**

* [x] Member Production activated, with the founder only and the launch gate on (activation run 44989940477, Nov 22).
* [x] Foundation and all migrations through 20261222000000 applied:
  * PB-2 run 46050706596;
  * video run 46064254403;
  * apply run 46100546944;
  * check run 46196192058: nothing pending, 4 held, all checks passed.
* [x] Production Auth configured: Confirm email, the hook, the templates, Site URL and redirects, SMTP delivery (O1 items D1 and B1). The avatar and post-media functions are verified (runs 46051975445 and 46051971520).
* [x] Progression on, video on, photo posting on for the founder only (checklist O5 and T4). Rewards not paused (check 021 "paused: f").
* [x] Staging acceptance: SP-UX-004 18/18 and the official account 5/5 (Nov 29), and the Production regression check (R3).

**Blockers to clear first:**

* [ ] M1: counsel answers set A, without 50, and without 27 unless previews go on.
* [ ] M2: documents published, with the `POLICIES_PUBLISHED` PR merged and deployed.
* [ ] M3: the `invitationsApproved` PR merged.
* [ ] M4: the written authorization recorded.
* [ ] M5: the waitlist login rehearsal, recorded (or its earlier date recorded).
* [ ] M6: Auth hook, rate limits and CAPTCHA confirmed.
* [ ] M8: the cohort list and the invitation text.

**Activation:**

* [ ] Step 0: the state query.
* [ ] Step 1: deploy.
* [ ] Step 3: Auth sign-ups on.
* [ ] Step 4: open for one registration.

**Smoke test:**

* [ ] Section (c), steps 1 to 8.
* [ ] Remove the test account.

**Then:**

* [ ] Step 6: caps set to registrations + 25, 10 a day, 2 per member link.
* [ ] Step 7: the `check` run.
* [ ] Step 8: one single-use link per invited person.
* [ ] Step 9 (optional): previews, after M7.

**Wider pilot, not needed now:** see table (f), class 3.

## (f) Everything else

Classes: **2** can stay disabled during early access; **3** mandatory before the wider pilot; **4** after the pilot.

| Item | Class | Why, and what stays in place |
|---|---|---|
| Public previews (project switch) | 2 | Off until counsel answers question 27 (M7). Registration doesn't depend on it.<br>While previews are off, a shared `/p/<post>?r=<code>` link shows "This post isn't available". It still offers "Join with this invitation" through the sharer's referral code once `POLICIES_PUBLISHED` is true.<br>When previews are on, the eligibility rules are in `20261222000000`. A post is eligible if it is live (not deleted or hidden), has text and has no open report, and its creator is a visible active member who hasn't switched previews off. There is no per-post private audience.<br>A visitor sees the text, time, topic and creator name. For photo or video posts with a caption, the page says "This post includes a photo or video. Members can see it on Splitpost". Media is never shown. Photo or video posts without a caption aren't previewed.<br>Rate limits: 600 a minute overall, 60 a minute per post. Tested in `e2e/preview-journey.e2e.cjs`. |
| BL-009 waitlist invitations (20261223000000, 20261224000000; `waitlist-bridge` not approved) | 2 | Stays held. The public waitlist stays closed. Counsel question 50 belongs here. |
| Official account and multi-category ads (20261225000000 to 20261227000000) | 2 | Stays held. The only gaps are the expected ones (R3). |
| Photo posting by members (`photos_audience` founder) | 2 | Members can view photos and post text and video (`ops.videos_open` has no audience). Widening needs `ops.set_photo_audience` with its phrase: a founder decision, not a safety blocker. |
| Advertising with external advertisers | 2 | Counsel set B (questions 20 and 21) gates external campaigns. Advertising acceptance (R10) is pending. Create no campaign, or turn **Advertising** off in **Operational switches**. |
| Real payments and withdrawals | 2 | Nothing in the product moves money (checklist L3). |
| Staging recovery exercise and a hosted restore drill (O2; `docs/RECOVERY.md`) | 3 | These are a dependency of O7 in the checklist. Deferring them for 25 invited members is a founder decision to record with M4.<br>What is in place meanwhile: daily Pro backups, approved recovery objectives (24 h data loss, 4 h restore), and a restore drill in every CI run. |
| Uptime checks (O1 item B4) | 3 | Deferred to external pilot readiness by the founder. The health workflows and the member `check` stay available. |
| Staging tester session (T7), check 8 qualification unlock (R5), advertising acceptance (R10), real-device speed (T5) | 3 | The smoke test covers a second account on Production. No member's locked amount unlocks without the founder's per-member approval. |
| Raising the 25 cap, the waitlist, BL-009 | 3 | Separate approvals (`docs/WAITLIST-PRODUCTION-READINESS.md`). |
| Profile filters, the "Published content" count, campaign category limits (acceptance decisions 2, 3 and 5) | 4 | Improvements (`docs/FOUNDER-ACCEPTANCE-2026-11-28.md`, section 8). |

**Already in place, not an issue:**
* the deletion and privacy request flows (Control Center **Privacy requests**, the deletion register, check 032 passing);
* 18+ self-attestation, recorded (`ops.age_attestations`, required by `social.current_access`);
* blocked disposable email domains;
* the claim lock, so caps hold under simultaneous claims;
* moderation (moderator granted, O5).
