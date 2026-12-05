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

## 1. Your approvals, in one message

Copy, edit if needed, and send. Every item is something only you can decide.

> **A1. Policies.** I approve Rewards Rules 1.2-interim and Member Privacy
> Notice 1.1-interim as in PR #217, with the marker resolutions listed there,
> effective December 6, 2026, under the proportionate interim approach (not
> reviewed by counsel; residual risk accepted).
>
> **A2. Pilot reassessment** (LEGAL-GOVERNANCE section 3, trigger "the formal
> 60-day pilot"). I have reassessed the risks for the formal 60-day pilot. The
> conditions are unchanged:
> * at most 25 registrations, at most 10 a day and 2 a day per member's link;
> * adults only (`adult-v2`) with a verified email;
> * invitation and member referral only;
> * free, with simulated points and earnings only;
> * advertising, public previews, the public waitlist and real payments stay off.
>
> The new processing (viewing signals, Clique points, what matters to you,
> creator profiles, Discover For you) is disclosed in Privacy Notice 1.1, with
> separate consent for sensitive areas. I find no material legal risk that
> wording, a restriction or an existing control can't handle, so no
> professional review is commissioned now. Jurisdiction points stay checked
> per invitee: no Quebec, EU or UK residents in this cohort.
>
> **A3. Activation.** I authorize the coordinated Wave 1 and Wave 2 activation on
> member Production with `production-pilot-activate.sql`:
> * the loyalty handover and simulated rewards resumed;
> * EB2 (`loyalty-eb2-a`);
> * the tx-0.2 taxonomy and Discover ranking `dr-0.1-approved`;
> * progression on;
> * advertising and AI classification off;
> * the unified economy and real settlement stay off.
>
> I accept the Discover limitation (PRB-1) for the pilot.
>
> **A4. Official account.** Set it up, and use the updated welcome text in section 5.
>
> **A5. Pilot start.** The formal 60-day pilot starts when the 25 places open
> (step 7).
>
> **A6. Recovery.** For a 25-member simulated pilot I accept daily backups
> (checked at step 3) in place of a restore drill before launch. A hosted
> restore drill is done in the pilot's first two weeks.

## 2. Outstanding policy, privacy and legal requirements

These are all that remain for external pilot access.

| # | Requirement | Status | Resolved by |
|---|---|---|---|
| L1 | Rewards Rules 1.2 and Privacy Notice 1.1 published and required before Wave 1 and Wave 2 go on | Ready: PR #217 (held), and the script requires them | A1, then steps 2 and 3 |
| L2 | Documented reassessment for the formal 60-day pilot | Drafted above | A2 |
| L3 | Jurisdiction check per invitee. Quebec: French text and Law 25 not handled. 19 is the age of majority in BC, NB, NS, NL, YT, NT and NU. EU and UK: GDPR not addressed | Practice, no code | Ask each invitee where they live before inviting; leave Quebec, EU and UK out of this cohort |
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

**Step 2. Publish the policies.** After sending A1, merge
[PR #217](https://github.com/muyiwaomosa/crevant-prototype/pull/217) (squash,
CI green). When Vercel finishes, open app.splitpost.ca/rewards-rules and
/member-privacy. The headers should read 1.2-interim and 1.1-interim, December 6, 2026.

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
