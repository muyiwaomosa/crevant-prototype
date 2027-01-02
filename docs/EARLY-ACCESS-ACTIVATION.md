# Controlled early access on member Production: activation

Status: **activation authorized by the founder (Nov 29, 2026); runbook in section e.** The code and migrations this path needs are on main and applied to member Production (Nov 29: 20261228000000 and 20261229000000, apply run 46222249115, check run 46223588554). External access is still closed. Every remaining step is the founder's, at the time. Legal governance follows the founder's proportionate approach for early access (`docs/LEGAL-GOVERNANCE.md`). Nothing unapproved is published, and nothing is activated.

**Target:** member Production only, Supabase project `brfdqkondnnzsguailcc`, app `https://app.splitpost.ca`.

**The founder's decision:**
* Who can join: external members by invitation and controlled referral only.
* Limits: 25 new members, at most 10 a day, and at most 2 a day through any one member's link.
* Eligibility: email verification and 18+ required.
* Members get the **complete core member experience**: text, photo and video posting, Discover, Following, Clique, engagement, sharing, Connection Points, simulated earnings, qualification goals, Support Intent and insights. The creator and supporter qualification goals stay as they are; full creator qualification may not be reachable within a 25-member cohort (founder decision, Nov 29). Every existing security, moderation, storage and usage safeguard stays.
* Stays off: the public waitlist (`docs/WAITLIST-PRODUCTION-READINESS.md`), unrestricted registration, external advertising campaigns, public previews and real financial transactions.
* Previews stay subject to legal clearance.

Controlled early access is **its own milestone**, separate from the formal 60-day pilot. It must be identifiable separately in intelligence and reporting: the acquisition cohort and pilot baseline (20261228000000) are applied.

This reuses existing evidence and approved requirements, and doesn't repeat completed tests.

## Summary

### What blocks invitation and shared post links today

| # | Setting | Where | Current value and evidence | Effect |
|---|---|---|---|---|
| 1 | `POLICIES_PUBLISHED` | Code, `src/public/policies/published.ts` (re-exported by `RegisterPage.tsx`) | `false` | `/register/<code>` shows "isn't open to new members yet" (`RegisterPage.tsx:80`), and `/p/...` shows the closed join actions (`src/public/PublicPostPage.tsx:128`). |
| 2 | Auth, **Allow new users to sign up** | Supabase dashboard | **Off.** Set by the founder on Nov 27 (`docs/ACCEPTANCE-CHECKLIST.md`, O1 item D1). | Auth refuses every sign-up. |
| 3 | `ops.member_launch_settings.external_access_approved` | Database, 20261129000000 | `false`. Run 46196192058: "external member access is closed (founder only)". | `ops.registration_check` returns `closed`, and the gate refuses any grant. |
| 4 | `ops.registration_settings.paused` | Database, 20261130000000:162 | Default `true`, and no change is recorded. The default limits are 200 total, 25 a day and 5 per referrer. | `registration_check` returns `paused`. |
| 5 | `invitationsApproved` | `config/member-production.json` | **`true`** since PR #170 (Nov 29). Check run 46223588554: "invitations approved". | No longer blocking. It changed nothing in the database. |
| 6 | `ops.public_preview_settings.enabled` | Database, 20261204000000 | `false`. Run 46196192058, check 038: "project switch false". | Visitors see "This post isn't available". |

**Not blocking:**
* Routing: `src/entry.ts:36-45` and the `vercel.json` rewrites.
* The member host's security policy (CSP).
* The Auth settings already in place: the Confirm email setting, the hook, the templates, the URLs and SMTP (O1 items D1 and B1).
* The Sharing switch: on by default (`20261212000000_privacy_and_switches.sql:29`).

**What can't be seen from the repository:** the Auth dashboard, the Vercel variables, the secrets, the registration and media setting values, and any existing links. Check them in one read-only place: the Supabase dashboard for `brfdqkondnnzsguailcc`. Run the state query (step 0) and work through the Auth readiness checklist (section e).

### No held migration is needed

Everything this path uses is already applied:
* registration, the hook, the claim and 18+ (20261130000000);
* the Control Center link tools (20261211000000);
* privacy requests and switches (20261212000000);
* the deletion register (20261216000000);
* progression (20261217000000 to 20261219000000);
* video (20261220000000);
* previews by default (20261222000000).

Run 46196192058 confirmed it: "Not yet applied: none", "0 skipped, 4 held".

Since then, the two migrations this path added were applied on their own, with the held ones left out (`supabase/members-independent-migrations.txt`):
* **20261228000000** (acquisition cohort and pilot baseline) and **20261229000000** (policy acceptance): apply run 46222249115 at `9fab3bd`, founder approved with the backup confirmed. The push applied exactly these two. A second apply (run 46223159781) found "Remote database is up to date".
* Check run 46223588554 at `9fab3bd`: "Not yet applied on member Production: none"; check 044 PASS ("start not set, joining now as early_access; members: 1 early access, 0 pilot"); check 045 PASS ("not required yet (no versions set); 0 acceptance record(s)"); "external member access is closed (founder only)"; "Member Production checks passed (0 skipped, 5 held)".
* Held, not applied: 20261223000000 to 20261227000000.

20261223000000 and 20261224000000 (BL-009) are the waitlist path, which founder links don't use. For the official account, see answer 5.

## (a) Mandatory before the first external member

M1 and M2 follow the interim approach (`docs/LEGAL-GOVERNANCE.md`); only M7, if previews go on, needs counsel. Everything else can be done now, in parallel.

| # | Requirement (source) | Exact action | Owner | Status |
|---|---|---|---|---|
| M1 | The founder approves the Interim Early Access Policies v1.0 (`docs/policies/interim-1.0/`, version `1.0-interim`; not legally reviewed) | 1. Fill every FOUNDER TO CONFIRM field (`docs/policies/interim-1.0/README.md`, section 4). 2. Confirm the class (a) items are handled (`docs/policies/interim-1.0/QUESTION-CLASSIFICATION.md`). 3. Accept uncertainties U1 to U8 in writing as residual risk. Record all three, dated, in `docs/LEGAL-GOVERNANCE.md`, section 7. The counsel package stays unchanged for later; class (b) questions still gate their features (27 for M7, 50 for BL-009, set B for advertisers). | Founder | Not done |
| M2 | The four interim documents (version `1.0-interim`) are published and accepted at registration (`docs/MEMBER-PRODUCTION.md`, opening step 1) | The publication infrastructure is merged (#169, via #168) and its migration 20261229000000 is applied; nothing is published or required yet. After M1: a reviewed PR fills the FOUNDER TO CONFIRM fields, then a reviewed PR sets `POLICIES_PUBLISHED = true`; deploy `main` and check the build tag; then require the versions in SQL (step 1b). Procedure: `docs/policies/PUBLISHING.md`. | Founder approves; engineering | Infrastructure done; publication waits for M1 |
| M3 | Invitations approved in config (`docs/MEMBER-PRODUCTION.md`, opening step 2) | `"invitationsApproved": true`, merged in PR #170. No database effect. | Founder merges | **Done** (Nov 29) |
| M4 | The founder's written authorization (opening step 3; checklist O7) | Add an evidence log row in `docs/MEMBER-PRODUCTION.md`: the date, the reason and "founder". Record the M5 deferral and the O2 deferral in the same row (answers 1 and 2). | Founder | Not done |
| M6 | Production Auth is ready for sign-ups | Work through the Auth readiness checklist (section e). Then turn on **Allow new users to sign up** at step 3. | Founder | **Done** (Nov 29); sign-ups stay off until step 3 |
| M8 | The first cohort is named and the invitation text approved, with the elements in `docs/LEGAL-GOVERNANCE.md`, section 4 (checklist O6, B5) | Make a list of up to 25 people, one single-use link each. | Founder | Not done |
| M9 | Early access is identifiable separately in intelligence and reporting (founder refinement 1) | Merged (#168) and applied (20261228000000, run 46222249115). Every membership is tagged `early_access` until the founder sets a pilot start. | Engineering; founder merges | **Done** (Nov 29) |
| M10 | Recovery: the minimum validation (answer 2) | At step 0, open Database, Backups for `brfdqkondnnzsguailcc`. Confirm a daily backup from the last 24 hours, and write down its time. | Founder | At activation |
| M7 | Only if previews go on: counsel's answer to question 27 (`docs/PREVIEWS.md`), or the founder's decision to go ahead under the interim approach with Privacy Notice 1.10 and Terms 1.2 (`docs/SHARED-POSTS.md`) | Otherwise previews stay off (table f). | Founder and counsel | Not needed for registration |

## Core member experience: switches and current Production state

| Capability | Switch or setting | Production state (evidence) | Action at activation |
|---|---|---|---|
| Text posts, Discover, Following, Clique, engagement, insights | None. They need active membership and 18+ (`social.current_access`, 20261130000000). Insights (`app_creator_insights`, `app_my_contribution_insights`, 20261210000000) have no switch. | Applied (run 46196192058, checks 005 to 027 pass) | None |
| Photo posting | `ops.media_settings.photos_enabled`, with the cap and both egress thresholds required (`ops.set_media_settings`, `20261127000000_post_photos.sql:296-298`) | **On.** Run 46196192058: "photo posting is on (approved)", so the cap and thresholds are set. Also done: six processing checks (checklist O5), the cleanup schedule (run 46053163571) and post-media v3 verified (run 46051971520). | None |
| Photo posting **audience** | `ops.media_settings.photos_audience` (`20261128000000_photo_audience.sql:25`) | **`founder`** (checklist O5; `docs/PHOTOS.md`, "Founder-only photos") | **Step 5b:** widen it to `members` |
| Photo storage limits | The cap and the egress review and pause thresholds | Not printed by the check. `docs/PHOTOS.md` step 9 set **1 GB, 5 GB and 10 GB**, "provisional, founder only". | **Step 5a:** read them, compare with the plan's Usage, and keep or raise them |
| Video uploads and playback | `video_posts` and `video_playback`, with the cap. `ops.videos_open` has no audience, so all members can upload once they're on. | **On.** Run 46196192058, check 036: "cap set true, uploads switch t, playback switch t" (50 GB, T4). | None |
| Sharing | `ops.feature_switches.sharing`, on by default | Not printed. Checklist O5 lists "confirm sharing stays at its default" as remaining. | Confirm it is **On** (step 0) |
| Connection Points | `sim.reward_settings.paused` | **Not paused.** Run 46196192058, check 021: "paused: f" | None |
| Simulated earnings, qualification goals | `ops.feature_switches.progression` | **Off.** Run 46196192058 (Nov 28, 22:25 UTC), check 033: "progression: switch off, creator goals set, consumer goals set". Checklist O5 says it was turned on on Nov 27, so it was turned off afterwards, or O5 is wrong. | **Step 5c:** turn **Progression** on |
| External advertising | `ops.feature_switches.ads`, on by default. Counsel set B (questions 20 and 21) gates external campaigns. | Not printed | **Step 5d:** turn **Advertising** off, and approve no advertiser |
| Public previews | `ops.public_preview_settings.enabled` | **Off** (check 038) | Stays off until M7 |
| Public waitlist | The waitlist project, and `waitlist_submissions` off here | **Closed** (run 46196192058, check 001) | None |
| Real money | None exists (checklist L3) | Not available | None |

## (b) Activation steps, in order

Run the SQL in the Supabase dashboard, project **`brfdqkondnnzsguailcc`**, SQL Editor. Every changing block stops unless the member Production identity marker is present. Start only when M1, M2 (up to publication), M4, M6 and M8 are done. M3 and M9 are done.

**Step 0. State query (read only), plus the backup check (M10).**

```sql
select s.paused, s.total_cap, s.daily_cap, s.per_referrer_daily_cap, s.updated_by, s.updated_at,
  (select count(*) from ops.registrations) as registered_total,
  (select count(*) from ops.registrations r
    where (r.claimed_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date) as registered_today,
  (select m.external_access_approved from ops.member_launch_settings m where m.id) as external_access,
  (select m.founder_user_id is not null from ops.member_launch_settings m where m.id) as launch_founder_set,
  (select p.enabled from ops.public_preview_settings p where p.id) as previews_on,
  (select pg_catalog.jsonb_object_agg(f.feature, f.enabled) from ops.feature_switches f) as switches,
  (select pg_catalog.to_jsonb(x) from (select photos_enabled, photos_audience, photo_storage_cap_bytes, egress_review_gb, egress_pause_gb,
     video_storage_cap_bytes from ops.media_settings where id) x) as media,
  (select count(*) from ops.invitations) as bl009_invitations,
  (select count(*) from ops.registration_links l where l.kind = 'invitation' and l.revoked_at is null
     and (l.expires_at is null or l.expires_at > now()) and (l.max_uses is null or l.uses < l.max_uses)) as open_invitation_links,
  (select count(*) from ops.member_access a where a.status = 'active' and (a.expires_at is null or a.expires_at > now())) as active_members,
  (select label from env_identity.marker) as database
from ops.registration_settings s where s.id;
```

Expected today:
* `paused` true, `external_access` false, `launch_founder_set` true and `previews_on` false;
* `switches`: sharing true and video_posts true;
* `media`: photos_enabled true and photos_audience `founder`;
* `bl009_invitations` 0, `active_members` 1, and `database` `splitpost-members-production`.

If `open_invitation_links` isn't 0, stop each unintended link: Control Center, **Invitation links**, **Stop this link**.

**Step 1. Publish (M2).** Merge the reviewed `POLICIES_PUBLISHED = true` PR and deploy `main`. Expected: View Source on `app.splitpost.ca`, in a private window, shows the merged commit as `splitpost-commit`. `/register/0000000000000000` shows the form with the four published documents and their versions.

**Step 1b. Require acceptance of those versions** (`docs/policies/PUBLISHING.md`):

```sql
select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim', 'Interim Early Access Policies v1.0 published');
```

Use exactly the versions the published files state. From then on, a sign-up or membership without acceptance of all four is refused, and each acceptance is recorded in `ops.policy_acceptances`.

**Step 2. Record M4.**

**Step 3. Turn on Auth, Allow new users to sign up.** Expected: `/register/0000000000000000` is refused with "This invitation or referral link isn't valid", and no account is created. An unknown code fails before any other check (`ops.registration_check`).

**Step 4. Open for the smoke test: test accounts only, with referrals refused.**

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
  -- Room for the three smoke test addresses (A, B and C). Referrals refused until step c4.
  s := ops.set_registration_settings('founder', 'Early access smoke test: test addresses only',
         false, (v_total + 3)::int, (v_day + 3)::int, 0);
  perform ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  raise notice 'OPEN for the smoke test: total cap %, daily cap %, per referrer 0; external access approved.', s.total_cap, s.daily_cap;
end $$;
commit;
```

Expected: the notice is shown. Both changes are recorded, in `ops.registration_setting_events` and `ops.member_launch_events`.

**Step 5. Complete the core experience.** Run these before the smoke test, so it covers them.

* **5a. Storage limits.** Compare `media` from step 0 with the plan's Billing and Usage figures. To raise them (example values; choose your own), run:

  ```sql
  select ops.set_media_settings('founder', true, <cap bytes>, <review GB>, <pause GB>);
  ```

  The review threshold must be lower than the pause threshold. Egress isn't enforced by the database: compare Usage, Egress weekly.
* **5b. Photo posting for all members.** Run:

  ```sql
  select ops.set_photo_audience('founder', 'members', 'OPEN PHOTO POSTING TO ALL MEMBERS');
  ```

  Expected: `select photos_enabled, photos_audience from ops.media_settings;` returns `t`, `members`. The change is recorded in `ops.media_admin_events`.
  * This needs `photos_enabled`, which is on, a cap set, which it is, and `photosApproved: true`, which it already is (`config/member-production.json`).
  * Undo it with `select ops.set_photo_audience('founder', 'founder');`.
* **5c. Progression.** Control Center, **Operations**, **Operational switches**: enter a reason, then choose **Turn progression on**. Expected: "Progression: On".
* **5d. Advertising.** In the same panel, enter a reason, then choose **Turn advertising off**. Expected: "Advertising: Off".

**Step 6. Smoke test** (section c). Expected: every check passes. The test accounts are then removed.

**Step 7. Open for the cohort.** Do it in Control Center, **Operations**, **Registration**:
1. Tick **Accept new registrations through invitation and personal links**.
2. Set **Total limit** to `registered_total` (from the state query, after the test accounts are removed) **+ 25**. See answer 3.
3. Set **Per day** to `10`.
4. Set **Per member's link per day** to `2`.
5. Enter a reason, then choose **Save registration settings**.

The equivalent in SQL:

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

Expected: the panel says "Registration is **open**; external access is **approved**", with the new limits.

**Step 8. Run the member database `check` workflow** (`deploy-db-members-production.yml`, mode `check`, at the current `main` commit). This is opening step 4 in `docs/MEMBER-PRODUCTION.md`. Expected:
* "invitations approved";
* "external member access is APPROVED";
* check 045: versions required, with acceptance records for the cohort;
* check 033 "switch ON";
* "0 skipped, 5 held".

**Step 9. Send the invitations.** In **Invitation links**, create one link per person:
* **People who can join**: `1`. The panel defaults to 25.
* **Days it lasts**: `14`.

Choose **Copy link** and send it in the approved text (M8).

**Step 10 (optional, only after M7).** Run:

```sql
select ops.set_public_previews('founder', true, 'Controlled early access: counsel answered question 27');
```

## (c) Minimal Production smoke test

**Not repeated:**
* the invitation, sign-up, confirmation, claim, onboarding, referral attribution and 18+ flow, covered in CI (`e2e/registration-journey.e2e.cjs`, against real Auth and email);
* previews (`e2e/preview-journey.e2e.cjs`), and the photo and video journeys;
* SP-UX-004 (18/18) and the official account (5/5) on staging (`docs/FOUNDER-ACCEPTANCE-2026-11-28.md`);
* Production SMTP delivery (O1 B1 at D5);
* founder photo and video posting on Production (O5, T4).

**New on Production:** sign-up through the hook, the confirmation template, the claim, a non-founder posting a photo, and the per-referrer limit. Use three test addresses you can read: your address with `+ea1` (A), `+ea2` (B) and `+ea3` (C).

1. **Invitation.** In Control Center, **Invitation links**, set **People who can join** to `1` and **Days it lasts** to `1`, then choose **Copy link**. On your phone, in a private window, open the link. Expect the form with the published documents.
2. **Register A.** Tick 18+, pass the CAPTCHA if one is shown, and create the account. Expect:
   * the email from Splitpost, "Confirm your email for Splitpost";
   * its button starts with `https://app.splitpost.ca/auth/confirm#token_hash=`. Long-press to check before opening.

   Open it. Expect to be signed in and the membership claimed. Finish the profile, and reach Home.
3. **A's experience.** As A:
   * post a text post, and a photo post with a caption;
   * open Discover, follow yourself (the founder), and like and comment;
   * open **My Split**. Expect Connection Points, simulated amounts marked simulated, the goals, and a personal referral link (copy it).
4. **Per-referrer limit (answer 4).** The activation block already set **Per member's link per day** to `1`. Then:
   * In a second private window, register **B** through A's referral link. It succeeds. Confirm B.
   * In a third private window, try **C** through the same link. Expect "This link has been used a lot today. Please try again tomorrow." No account is created.
   * Optional, read only: `select status from ops.registration_check('<A''s code>');` returns `referrer_limit`.
5. **Negative checks.** A's invitation link, opened again, says it isn't valid (1 of 1 used).
6. **State.** Run the state query, and `select count(*) from ops.policy_acceptances;` (one row each for A and B). Expect:
   * `registered_total` up by 2;
   * `active_members` 3;
   * `registered_today` up by 2.

   Then run:

   ```sql
   select kind, referrer_id is not null as referred from ops.registrations order by claimed_at desc limit 2;
   ```

   Expect B as `referral, true` and A as `invitation, false`.
7. **Remove A and B.** Do this for each:
   1. As the test account: Settings, privacy requests, **Delete my account**.
   2. As yourself: Control Center, **Operations**, **Privacy requests**. Complete it by typing the username (`public.app_founder_delete_member`).

   Expect:
   * `registered_total` and `active_members` (1) back to their earlier values;
   * `select count(*) from auth.users where email like '%+ea%';` returns 0.

   The deletion register records both, and check 032 confirms it at step 8.

## (d) Emergency pause and resume

**Pause.** This stops new registrations at once. Existing members are untouched.
1. In Control Center, **Registration**: untick **Accept new registrations through invitation and personal links**, enter a reason, and save.
   * The hook refuses every new sign-up ("paused").
   * `app_claim_access` refuses unclaimed accounts.
   * Pausing changes no membership, and the gate never narrows access.

   In SQL: `select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);`
2. For a leaking link, choose **Stop this link** on it. For every member's link at once, set **Per member's link per day** to `0`.
3. Hard stop, if needed: `select ops.set_external_access('founder', false);`. No phrase is needed, and nobody is revoked. You can also turn off Auth sign-ups.
4. If a feature is the problem, use the switch for that feature only:
   * Operational switches, for advertising, sharing, video and progression;
   * photos: `select ops.set_photo_audience('founder', 'founder');` or `ops.set_media_settings(..., false, ...)`. Existing photos stay.
   * previews: `select ops.set_public_previews('founder', false, '<reason>');`
5. Check: the state query shows `paused` true, a test registration is refused, and existing members still sign in.

**Resume.** Reverse only what you changed:
* tick Registration again, and set the per-member limit back to `2`;
* if access was closed: `select ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');`;
* turn Auth sign-ups back on;
* create replacement links.

Then run the state query and the `check` workflow.

## (e) Founder checklist

One list, in three categories, in the order to do them. [x] is done (don't repeat). Nothing here opens external access until you authorize it in writing (item 1.8).

**Already done (don't repeat):**
* Member Production activated, founder only, launch gate on (run 44989940477). Every migration except the five held ones is applied (apply run 46222249115; check run 46223588554: nothing pending, "0 skipped, 5 held", external access closed). Functions verified (avatar v1, post-media v3). Founder-only photos on, video on with a 50 GB cap, rewards not paused, moderator granted. Staging acceptance: SP-UX-004 18/18 and the official account 5/5.
* Policy code, cohort tagging, `invitationsApproved` and the policy preparation merged (#167 to #172).
* Founder configuration checks (Nov 29):
  * F1, F2, F4 and F5 confirmed; both inboxes active and monitored.
  * F8: Vercel configured region `iad1`, Washington, D.C. (Fluid Compute on; the app has no Vercel Functions). F9: Resend sending region United States, `mail.splitpost.ca` verified, click and open tracking not configured.
  * F10: Supabase CAPTCHA disabled and `VITE_AUTH_TURNSTILE_SITE_KEY` absent; kept so for early access. The Turnstile disclosure is removed.
  * Production Auth (M6): new sign-ups **off**, Confirm email on, anonymous sign-ins off, manual linking off, 30 emails an hour, 60 seconds between emails. Password settings reported done by the founder, not independently verified; the registration form also requires at least 10 characters (`src/public/auth/SetPasswordPage.tsx`).

### 1. Activation: the shortest safe sequence

Authorized by the founder on November 29, 2026 (`docs/LEGAL-GOVERNANCE.md`, section 7). Approvals recorded: the four policies and the acceptance wording (M1), the risk treatments, and the written authorization (M4). Invitations go out progressively and privately; the cohort isn't named in advance. **Don't run `ops.set_pilot_start`:** the pilot baseline stays unset.

1. [ ] **Backup and state** (read only, M10). Open https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/backups/scheduled and note the newest backup's time; it must be within the last 24 hours. Then run the step 0 state query (section b) in https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new. Expected: `paused` true, `external_access` false, `launch_founder_set` true, `previews_on` false, `bl009_invitations` 0, `open_invitation_links` 0, `active_members` 1, `database` `splitpost-members-production`. Also run `select count(*) from ops.policy_acceptances;` and expect `0`: nobody has accepted the earlier wording, so the amended texts keep version 1.0-interim (founder condition, Nov 29). If it isn't 0, stop and tell engineering.
2. [ ] **Activation block** (one paste, in https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new). It requires the policy versions, opens registration for the three smoke test accounts only (per member link 1, so step c4 needs no extra change), approves external access and opens photo posting to all members. It stops, changing nothing, unless this is member Production, the launch founder is set and the pilot baseline is unset.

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
     if (select starts_at from ops.pilot_baseline where id) is not null then
       raise exception 'STOP: a pilot baseline is set; it must stay unset for early access. Nothing was changed.';
     end if;
     perform ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim',
       'Interim Early Access Policies v1.0, approved by the founder on 2026-11-29');
     select count(*) into v_total from ops.registrations;
     select count(*) into v_day from ops.registrations r where (r.claimed_at at time zone 'America/Toronto')::date = v_today;
     s := ops.set_registration_settings('founder', 'Early access smoke test: three test addresses only',
            false, (v_total + 3)::int, (v_day + 3)::int, 1);
     perform ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');
     perform ops.set_photo_audience('founder', 'members', 'OPEN PHOTO POSTING TO ALL MEMBERS');
     raise notice 'ACTIVATED for the smoke test: policies 1.0-interim required; total cap %, daily cap %, per member link %; external access approved; photos for all members.',
       s.total_cap, s.daily_cap, s.per_referrer_daily_cap;
   end $$;
   commit;
   ```

   Expected: the ACTIVATED notice. If anything fails, nothing is changed.
3. [ ] **Auth sign-ups on.** https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/auth/providers, **Allow new users to sign up** on. Expected: `/register/0000000000000000` in a private window shows the form; submitting says the link isn't valid, and no account is created.
4. [ ] **Switches** in Control Center, **Operations**, **Operational switches**, each with a reason: **Turn progression on** (expected "Progression: On") and **Turn advertising off** (expected "Advertising: Off"). Storage limits (step 5a) stay as they are unless the state query shows usage near them.
5. [ ] **Production smoke test** (section c, steps 1 to 7; step 4's limit is already 1). This is the only new test: the Production sign-up, hook, confirmation email, claim, a non-founder photo, the per-link limit and policy acceptance. Everything else reuses existing evidence (section c, "Not repeated"). Expected: every check passes; two `ops.policy_acceptances` rows before deletion; counts back to their earlier values after deleting A and B.
6. [ ] **Open for real members.** Control Center, **Operations**, **Registration**: tick **Accept new registrations**, **Total limit** = `registered_total` (from the state query, after the smoke test) **+ 25**, **Per day** `10`, **Per member's link per day** `2`, a reason, **Save**. Expected: "Registration is **open**; external access is **approved**".
7. [ ] **Check workflow.** https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-members-production.yml, mode `check`, at the current `main` commit. Expected: invitations approved; external member access APPROVED; 033 switch ON; 044 pilot start not set; 045 versions required; "0 skipped, 5 held".
8. [ ] **Invite, progressively.** For each person: check the jurisdiction points (`docs/LEGAL-GOVERNANCE.md`, section 7: Quebec, age of majority, outside Canada) before inviting; then Control Center, **Invitation links**, People who can join `1`, Days it lasts `14`, **Copy link**, and send it yourself with the approved text (below).

   > Hi [name], I'd like to invite you to Splitpost's early access. It's a small, free, experimental group of up to 25 people. Earnings and points in it are simulated: no real money is paid or charged. Here is your personal link, which works once and lasts 14 days: [link]. The terms and privacy notice are shown before you register. Questions: support@splitpost.ca. If you'd rather I didn't contact you about Splitpost again, just say so. [Your name], Splitpost (1000859123 ONTARIO INC.)

**If anything goes wrong:** section d (pause: untick Registration; hard stop: `select ops.set_external_access('founder', false);`).

### 2. Mandatory before the formal 60-day pilot

- [ ] Staging: apply 20261228000000 and 20261229000000 (https://github.com/muyiwaomosa/crevant-prototype/actions/workflows/deploy-db-staging.yml, branch `main`, mode **apply**, then approve the staging environment). Run 46224117403 was mode plan. Expected: "Applying migration 20261228000000…", "…20261229000000…", checks 044 and 045 pass. In parallel; doesn't block item 1.
- [ ] Set the pilot start with `ops.set_pilot_start` (20261228000000). Early-access members carry into the pilot unchanged.
- [ ] Waitlist login rehearsal (M5; answer 1).
- [ ] Staging recovery exercise (O2) and a hosted restore drill (answer 2).
- [ ] Uptime checks (O1 B4).
- [ ] T7 tester session, check 8 unlock (R5), real-device speed (T5).
- [ ] Decision on releasing the held 20261223000000 to 20261227000000 (official account; answer 5, option B).
- [ ] Professional legal review at the triggers in `docs/LEGAL-GOVERNANCE.md`, section 3 (before the pilot and before raising the 25 cap), including the jurisdiction points in section 7.

### 3. Deferred until commercialization or wider public release

- [ ] Real payments, withdrawals or redemption (none exist; L3).
- [ ] External advertising campaigns: counsel set B (questions 20, 21) and advertising acceptance (R10).
- [ ] Public previews: counsel question 27 (M7, step 10).
- [ ] Public waitlist and automated waitlist onboarding (BL-009, `waitlist-bridge`): counsel question 50.
- [ ] Raising the 25 member limit.
- [ ] A copy of members' photos and videos (`docs/RECOVERY.md`).
- [ ] French versions, and other jurisdictions' requirements (GDPR and others) for a wider audience.
- [ ] Acceptance decisions 2, 3 and 5 (`docs/FOUNDER-ACCEPTANCE-2026-11-28.md`, section 8).

## Answers to the founder's questions

**1. Why the waitlist login rehearsal (M5)?**

`docs/MEMBER-PRODUCTION.md`, "Waitlist logins: CONNECTION LIMIT 0":
* The shared migration chain creates the `waitlist_writer` and `waitlist_admin` logins in member Production too, though it never uses them (`20261110000000_waitlist.sql:454-457`).
* `members-lock-waitlist-roles.sql` sets their connection limit to 0. NOLOGIN isn't possible because check 003 needs LOGIN.
* CI proves the limit directly and through PgBouncer. The hosted pooler is Supavisor, so the doc asks for a rehearsal "before any member signs up". The risk it guards against: if those roles ever gained a password, the pooler might not apply the limit.

**It is deferrable.**
* The roles were created **without a password**: an independent first lock. The limit is still 0 on every check (run 46196192058, check 001).
* Members never use database logins: they use Supabase Auth through the API.
* The roles can run only their own waitlist functions (check 003), and waitlist submissions are off.

Admitting 25 members changes none of this. The doc itself deferred the rehearsal "until external access is considered" (`docs/MEMBER-PRODUCTION.md:24`). Record the deferral with M4, and do it before the wider pilot (10 minutes).

**2. The minimum recovery validation.**
* Member Production is on Pro, with daily backups kept 7 days (`docs/RECOVERY.md:29-30`).
* Backups were in use as restore points on Nov 27, at 10:00:34 UTC, for both PB-2 and the video apply (evidence log in `docs/MEMBER-PRODUCTION.md`).
* The approved objectives are 24 hours of data loss and 4 hours to restore (`docs/RECOVERY.md:282`).
* A restore drill with reconciliation runs in every CI run.
* The deletion register works on Production (run 46196192058, check 032), so deleted accounts don't come back after a restore.
* No point-in-time recovery is proposed for the pilot.

**Minimum before admitting anyone:** M10. Confirm that Database, Backups lists a daily backup from the last 24 hours for `brfdqkondnnzsguailcc`, and record its time.

The staging restore exercise (O2) and a hosted restore drill come before the wider pilot. Record their deferral with M4, because O7 in the checklist lists O2.

**3. Cumulative or concurrent?**

**It counts registrations that currently exist, not cumulative admissions.**
* `ops.registration_check` (20261130000000:338; not redefined later) refuses with `full` when `count(*) from ops.registrations >= total_cap`, or when today's count reaches `daily_cap`. Today means the Toronto date of `claimed_at`.
* `ops.registrations.user_id` cascades on account deletion (20261130000000, `references auth.users on delete cascade`). So **deleting an account frees its place**, in the total and in that day's count. The smoke test accounts therefore stop counting once they're deleted.
* The count is taken when the account is created (the hook) and again when membership is claimed (under a lock). An account that never confirms takes no place.
* The founder's own account isn't in `ops.registrations`: it was activated by the workflow.

**To admit exactly 25 people:**
* set `total_cap = registered_total + 25` after the test accounts are removed (step 7);
* send single-use links;
* to keep 25 cumulative, lower **Total limit** by 1 in Control Center whenever an early-access member deletes their account.

**4. Verifying the per-member limit.**

Use smoke test step c4. It needs only test addresses, and their places are freed when they're deleted.
1. Set the per-member limit to `1`.
2. B registers through A's referral link and succeeds.
3. C is refused with "used a lot today", and no account is created.
4. Optional, read only: `select status from ops.registration_check('<code>')`, run as the owner (the function is STABLE), returns `referrer_limit`.

The cap allows for A, B and C (`+3` at step 4), so the total cap can't produce the refusal instead: the referrer check comes after the total. Setting the limit to `2` afterwards changes only the number; the CI journey covers the logic.

To clean up, delete A and B (step c7). C was never created.

**5. Can the official account (20261225000000, refined by 20261227000000) be released on its own?**

Not under the current rules.
* **25 doesn't depend on 23 or 24.** It never references the waitlist or `ops.invitations`. But `scripts/db/members-subset.sh:65` requires held migrations to be the newest ("nothing that would be pushed may be newer than a held migration"). Pushing 25 while 23 and 24 are held fails the workflow.
* **27 depends on 26.** Its `app_ad_for` is "its 20261226000000 definition" (`20261227000000_official_refinements.sql:9`), and it writes `ads.impressions.matched_category`, a column 26 adds (`20261226000000_ads_multi_category.sql:115`).
* **Releasing 23 is not dormant schema only.** It creates a new login role in this project, `waitlist_handoff`, with connection limit 3 (`20261223000000_waitlist_handoff.sql:366`). The member check doesn't cover that role, and the role lock runs only in `apply-foundation`. Releasing 23 would need those extended first.

The options:

| Option | What it takes | Assessment |
|---|---|---|
| A. Keep 23 to 27 held during early access | Nothing | **Recommended.** New members join without the welcome post, auto-follow and badge. The regression check found only those expected gaps (R3). Not a dependency for early access. |
| B. Then release 23 to 27 together, in order | One held-list PR removing all five. First, a code PR that locks `waitlist_handoff` to connection limit 0 and checks it. Then plan and apply. 24 stays inert: it doesn't redefine the hook, `registration_check` or the claim, and sending needs `waitlist-bridge`, which isn't approved. 26 stays inert with no external campaigns. | The cleanest release path: no out-of-order history. |
| C. Release 25 now, and 26 and 27 later | A code PR relaxing the newest-held rule in `members-subset.sh`. 23 and 24 would later be older than applied migrations, so their release would need an out-of-order push (`db push --include-all`). | Not recommended: it permanently splits the migration order to bring forward a feature early access doesn't need. |

## (f) Everything else

**Classes:**
* **2:** can stay disabled during early access.
* **3:** mandatory before the wider pilot.
* **4:** after the pilot.

| Item | Class | Why, and what stays in place |
|---|---|---|
| Public previews | 2 | Stay off until counsel answers question 27 (M7). While off, a shared `/p/<post>?r=<code>` link shows "This post isn't available" and still offers "Join with this invitation" once `POLICIES_PUBLISHED` is true. When on (eligibility in 20261222000000):<br>* Eligible: a live post with text, no open report and no switch-off by its creator, from a visible, active creator. There is no per-post private audience.<br>* Shown: the text, time, topic and creator's name. A photo or video post with a caption says "This post includes a photo or video. Members can see it on Splitpost". Posts without text aren't previewed.<br>* Rate limited: 600 a minute overall, 60 per post.<br>Tested in `e2e/preview-journey.e2e.cjs`. |
| BL-009 and the public waitlist (23, 24; `waitlist-bridge` not approved) | 2 | Held; the waitlist stays closed. Counsel question 50 applies. |
| Official account and multi-category ads (25 to 27) | 2 | Answer 5, option A. |
| External advertising | 2 | Advertising is off at step 5d. Counsel set B (questions 20, 21) and advertising acceptance (R10) come first. |
| Real payments and withdrawals | 2 | None exist (L3). |
| Waitlist login rehearsal (M5) | 3 | Answer 1. |
| Staging recovery exercise (O2) and a hosted restore drill | 3 | Answer 2. |
| Uptime checks (O1 B4) | 3 | Deferred by the founder to external pilot readiness. The health workflows and `check` stay available. |
| T7 tester session, check 8 unlock (R5), real-device speed (T5), advertising acceptance (R10) | 3 | The smoke test covers two non-founder accounts. Nothing locked unlocks without the founder's approval for each member. |
| Raising the 25 cap; BL-009 | 3 | Separate approvals. |
| Formal pilot baseline timestamp | 3 | The founder sets it at the start of the pilot with `ops.set_pilot_start` (20261228000000, applied). Activity before it isn't counted in the pilot's success metrics. Early-access members carry into the pilot with nothing reset. |
| A copy of members' photos and videos | 3 | `docs/RECOVERY.md`: accepted for the controlled pilot, with the composer's disclosure. Required before the wider commercial launch. |
| Acceptance decisions 2, 3 and 5 | 4 | Improvements (`docs/FOUNDER-ACCEPTANCE-2026-11-28.md`, section 8). |

**Already in place:**
* privacy requests and deletion (the deletion register, check 032);
* 18+ recorded (`ops.age_attestations`, wording `adult-v1`);
* blocked disposable email domains;
* the claim lock, so the caps hold under simultaneous claims;
* moderation (moderator granted, O5);
* per-member storage and upload limits on photo and video (checks 012 and 029).
