# External pilot launch: the one founder package

Dec 5, 2026. Goal: external pilot participants can register, publish, discover,
connect and earn simulated rewards at app.splitpost.ca.

Where things stand:
* The Wave 2 release is applied on member Production: apply #49, check #50,
  [run 47488668798](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47488668798),
  all checks passed, 0 skipped, 4 held.
* Every Wave 1 and Wave 2 switch is still off.
* Registration is still closed.

Claude never connects to Production. You run every step below.

## 1. Approvals: given Dec 5 and recorded

The founder approved A1 to A6 on Dec 5, recorded in `docs/LEGAL-GOVERNANCE.md`
section 7 (merged with PR #217):

* **A1.** Rules 1.2-interim and Privacy Notice 1.1-interim are published,
  effective December 5, 2026.
* **A2.** The pilot reassessment keeps the proportionate approach. There is no
  new blanket geographical restriction, and jurisdiction points are assessed
  per invitee as decided on Nov 29.
* **A3.** The coordinated Wave 1 and Wave 2 activation.
* **A4.** The official account and its welcome post.
* **A5.** 25 places after the smoke test; the pilot starts then.
* **A6.** The restore drill runs in parallel, without touching Production
  (section 8).

## 2. Outstanding policy, privacy and legal requirements

These are all that remain for external pilot access.

| # | Requirement | Status | Resolved by |
|---|---|---|---|
| L1 | Rewards Rules 1.2 and Privacy Notice 1.1 published and required before Wave 1 and Wave 2 go on | Approved; PR #217, and the script requires them | Steps 2 and 3 |
| L2 | Documented reassessment for the formal 60-day pilot | Recorded Dec 5 | Done |
| L3 | Jurisdiction points per invitee (Nov 29 decision; no blanket restriction). Quebec: the text is English only and Law 25 isn't handled. 19 is the age of majority in BC, NB, NS, NL, YT, NT and NU. EU and UK: GDPR isn't addressed | Practice, no code | Before inviting, ask where the person lives and assess the point that applies (LEGAL-GOVERNANCE section 7) |
| L4 | CASL: personal one-to-one invitations to people you know | Practice | Section 6 text |
| L5 | Breach procedure and provider DPAs | Done (LEGAL-GOVERNANCE section 5) | None |
| L6 | Interim Terms and Community Standards 1.0, acceptance recorded at sign-up, `adult-v2` | Done and published | None |
| L7 | Stay off, because each needs a targeted review first: advertising, public previews, the public waitlist and BL-009 invitations, real payments | Off | Unchanged |

Rewards decision D5 (Clique points in the score) was settled by the rewards
consolidation (F1), and Rules 1.2 states it.

## 3. Execution, in order (about 60 minutes)

**Step 1. Close the deployment record.** Merge
[PR #216](https://github.com/muyiwaomosa/crevant-prototype/pull/216) (squash,
CI green). It changes the recorded applied set, the RPC allowlist, tests and
docs only. The app bundle is unchanged.

**Step 2. Publish the policies.** Merge
[PR #217](https://github.com/muyiwaomosa/crevant-prototype/pull/217) (squash,
CI green). When Vercel finishes, open app.splitpost.ca/rewards-rules and
/member-privacy. The headers should read 1.2-interim and 1.1-interim, December 5, 2026.

**Step 3. Activate (SQL).**
1. Supabase, splitpost-members-production, Database, Backups: note the newest
   backup time. It must be within 24 hours.
2. In the SQL editor, paste all of
   [`sql/production-pilot-activate.sql`](sql/production-pilot-activate.sql)
   and run it. It refuses and changes nothing if any prerequisite is missing,
   and lists all of them at once.

Expected at the end:
* `reading_sessions`, `clique_loyalty`, `progression`, `creator_profiles`,
  `member_preferences`, `focus_areas` and `goal_discover` true;
* `ads` and every classification switch false;
* `loyalty-eb2-a`, handover recorded, rewards not paused, unified economy false;
* `dr-0.1-approved` active and approved, `tx-0.2` active;
* registration not paused, with caps of 3, 3 and 1;
* external access approved.

It's safe to run twice. Then open the app as yourself and accept the updated policies.

**Step 4. Official account.**
1. Supabase, Authentication, Users, Add user. Use an address kept only for the
   account, a long random password you don't keep, and Auto Confirm on. Copy the id.
2. In SQL: `select ops.setup_official_account('<that id>', 'founder');`
3. Check: `select action, occurred_at from ops.official_actions order by id;`
   should show `published` and `account_set_up`.
4. Control Center, Official announcements, the welcome post, Edit: use the text
   in section 5.

**Step 5. Sign-ups on.** Supabase, Authentication, Sign In / Providers: turn
**Allow new users to sign up** on.

**Step 6. Production smoke test (15 minutes).** This is the only new test: real
sign-up on Production with everything on. Use your address with `+ea1` (A),
`+ea2` (B) and `+ea3` (C).
1. Control Center, Invitation links: People who can join `1`, Days `1`, Copy
   link. Open it in a private window and register A. The four documents should
   be listed (Privacy 1.1, Rules 1.2). Confirm the email, finish the profile,
   choose a few things that matter to you, and reach Home.
2. As A, publish a post with a subject chip and a photo. Follow the founder and
   add the founder to the Clique.
3. As yourself, publish a new post. As A, open it and stay about 10 seconds:
   **"+4 Connection Points"**. My Split shows one Connection Points total.
4. Copy A's referral link. Register B with it: this succeeds. Then try C with
   the same link: you should see "This link has been used a lot today". The
   per-link limit is working.
5. Delete A and B (as each: Settings, Delete my account; as yourself: Control
   Center, Privacy requests, complete). Then
   `select count(*) from auth.users where email like '%+ea%';` should return 0.

A failure in steps 1 to 4 is a release blocker: send me a screenshot. Anything
else goes in the backlog.

**Step 7. Start the pilot and open the 25 places.**
1. In SQL: `select ops.set_pilot_start('founder', now(), 'Formal 60-day pilot starts (founder A5, Dec 2026)');`
   Members who join from now on are tagged `pilot`.
2. Control Center, Operations, Registration:
   * tick Accept new registrations;
   * Total limit: `registered_total` from the state query **+ 25**;
   * Per day `10`, Per member's link per day `2`;
   * add a reason and Save.

**Step 8. Read-only check.** Actions, Deploy database to member Production,
mode `check`, at the current `main` SHA. Expected:
* external member access APPROVED;
* 044 pilot start set;
* 045 versions required;
* 0 skipped, 4 held.

Send me the run link.

**Step 9. Invite, progressively.** For each person, check L3 first. Then
Invitation links: People `1`, Days `14`, Copy link, and send the section 6 text
yourself.

**Stop levers:**
* Registration pause: Control Center, Registration, untick.
* Hard stop on registration: `select ops.set_external_access('founder', false);`
* All earning: `app_founder_set_rewards(true)` as the founder (WAVE1-RUNBOOK W1.6).
* Loyalty earning only: `ops.set_loyalty_emergency_until('founder', '<reason>', true, false, null, null, null)`.
* Any feature: its switch, with a reason.

Balances and history are never removed.

## 4. Discover limitation during the pilot (PRB-1, accepted)

Members who chose what matters to them get the ranked For you feed, which shows
posts made with the subject chips. Members who chose nothing get the older
feed, which leaves those posts out, so their Discover can look empty.

Operational mitigation, no development needed: in your invitation follow-up,
ask participants to pick a few things that matter to them at onboarding.

Weekly check (SQL, read only):

```sql
select (select count(*) from social.posts where deleted_at is null and created_at > now() - interval '30 days' and topic is null) as subject_only_posts,
       (select count(*) from social.posts where deleted_at is null and created_at > now() - interval '30 days' and topic is not null) as legacy_topic_posts,
       (select count(distinct member_id) from focus.member_selections) as members_with_choices,
       (select count(*) from ops.member_access where acquisition_cohort = 'pilot') as pilot_members;
```

If `members_with_choices` stays well below `pilot_members`, the fix in
POST-RELEASE-BACKLOG PRB-1 moves up. Category browsing (PRB-2) stays deferred.

## 5. Welcome post (A4), updated for the consolidated rewards

> Welcome to Splitpost. Here is how it works:
>
> Discover: Find valuable content and people who share your interests.
> Connect: Add the creators you value most to your Clique.
> Create: Share your knowledge, creativity and experiences.
> Contribute: Help others grow through meaningful engagement and genuine referrals.
> Earn: Enjoy new posts from your Clique creators to earn simulated Connection Points. Points are not money and can't be redeemed.
>
> You follow Splitpost for updates. You can unfollow any time.

## 6. Invitation text (the approved early access text, updated for the pilot)

> Hi [name], I'd like to invite you to Splitpost's 60-day pilot. It's a small,
> free, experimental group of up to 25 people. Points and earnings in it are
> simulated: no real money is paid or charged. Here is your personal link,
> which works once and lasts 14 days: [link]. The terms and privacy notice are
> shown before you register. Questions: support@splitpost.ca. If you'd rather I
> didn't contact you about Splitpost again, just say so. [Your name], Splitpost
> (1000859123 ONTARIO INC.)

## 7. What stays off throughout

* Real settlement, payouts and redemption.
* Paid AI and AI classification (Wave 3).
* Advertising.
* The unified economy.
* Public previews.
* The public waitlist.
* The held migrations (20261223000000, 20261224000000, 20261226000000, 20261227000000).

## 8. Backup restore drill (A6, in parallel, Production untouched)

Restore a copy of member Production's backup into a separate, temporary
project. Production keeps running and is never written. Member Production uses
physical backups, so "Restore to a new project" is available.

1. Supabase, splitpost-members-production, Database, Backups: on the newest
   backup, choose **Restore to a new project**. Name it
   `splitpost-restore-drill`, in the same region. Note the start time.
2. When it's ready, note the finish time (the restore duration). In the
   drill project's SQL editor, run:

   ```sql
   select (select max(version) from supabase_migrations.schema_migrations) as latest_migration,
          (select count(*) from supabase_migrations.schema_migrations) as migrations,
          (select count(*) from auth.users) as accounts,
          (select count(*) from ops.member_access) as memberships,
          (select count(*) from social.posts) as posts,
          (select count(*) from ops.deletion_register) as deletions_registered;
   ```

   Run the same query in member Production. Every number should match, unless
   something changed after the backup time (activity since then is expected).
3. Delete the drill project: Settings, General, Delete project. Never point
   the app or a workflow at it. It carries Production's identity marker.
4. Send me the times and both result rows. I record the drill in
   `docs/MEMBER-PRODUCTION.md` and `docs/RECOVERY.md`.
