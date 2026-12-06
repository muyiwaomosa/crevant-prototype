# SP-ACT-001 founder review package

Prepared 2026-12-06 for the founder. One place for everything that needs your eyes before Release 1 and 2 can reach member Production. Building continues in parallel under the standing authorization; nothing here waits on you unless it says so.

| # | Section | What you do |
|---|---|---|
| 1 | [Policy changes requiring approval](#1-policy-changes-requiring-approval) | Approve, edit or reject three drafts and answer four questions |
| 2 | [Persona matrix and content samples](#2-persona-matrix-and-representative-content) | Approve the 22 personas (D10) and the sample batch |
| 3 | [Publishing schedule and operational setup](#3-publishing-schedule-and-operational-setup) | Approve the account setup approach, then run it on staging |
| 4 | [Staging database apply and acceptance](#4-staging-database-apply-and-acceptance) | Run the apply, then the acceptance checks |
| 5 | [Remaining decisions and release blockers](#5-remaining-material-decisions-and-release-blockers) | Decide the open items |

Confirmed by the founder on Dec 6 and now being built (no further approval needed): no compulsory first-run tour; creator intent asked on Create without blocking; the dismissible Tune For you prompt after three visits; Not now remembered per device; interests kept when a member skips; the intended destination kept through registration; optional questions reachable from Settings; sample creators cannot comment or reply during the pilot.

---

## 1. Policy changes requiring approval

Full before and after text: [policy-drafts/CHANGES.md](policy-drafts/CHANGES.md). Publication steps: [policy-drafts/PUBLICATION-PLAN.md](policy-drafts/PUBLICATION-PLAN.md). Not reviewed by legal counsel. **No economic parameter changes** in any of them.

| Document | Change | Why |
|---|---|---|
| Terms of Service 1.0 to **1.1-interim** | New "What changed" section. Section 6 gains a "Sample creators" paragraph: fictional, labelled, run by Splitpost, reviewed and scheduled; members can follow, Clique, read, like, comment, save, share and report; sample creators don't comment or reply; Splitpost can pause or retire them. States they are not the "fake or extra accounts" members may not create (sections 5 and 8 unchanged). | D10, D12 |
| Member Privacy Notice 1.2 to **1.3-interim** | Registration funnel steps (random per-tab id, no account, email, device or IP; 90 days then counts only); sample creators visible like members; Splitpost's own test activity kept separate; retention row; changes entry. | D7, D12, R1.8 |
| Rewards Rules 1.3 to **1.4-interim** | Read this first gains the D12 sentence: "Points and earnings during early access are simulated, have no monetary value and cannot be redeemed. Any future redemption would be subject to separate eligibility requirements and the terms that apply at launch." Section 2: sample creators' posts earn exactly like any creator's. Section 6: pausing or retiring a sample creator never costs points. Section 9: sample creators may show simulated creator earnings from the creator's share, never the fan pool; Splitpost's controlled test activity never enters the fan pool or changes any member's share. | D5, D12, R3.1, R3.2 |
| Community Standards | No change, stays 1.0-interim | |

**Questions only you can answer** (from the publication plan, updated):

1. **Approve the texts**, including the exact D12 sentence above.
2. **Timing against Release 1.** The registration funnel switch is created off and stays off until you turn it on. Recommendation: release Release 1 to Production with the switch off, and turn it on in the same sitting as the policy publication. That removes any ordering risk.
3. **Sample creators and creator qualification goals.** The drafts say sample creators may show simulated creator earnings (D5) and say nothing about qualification goals. Recommendation: keep sample creators out of creator qualification review (they never apply, and are never "Qualified"). R3 builds earnings only, so this needs no change unless you want otherwise.
4. **Rewards section 11** says balances "don't carry over unless new terms that you accept say so." Not a promise, but you may prefer "end too and don't carry over." Left unchanged to keep the drafts minimal.

Resolved since the drafts, no decision needed:

* **Funnel events and account deletion.** Funnel events never hold an account id, email, device or IP, so there is nothing to unlink when a member deletes their account. The random id lives in the browser's per-tab session storage and is cleared after sign-up (tested in `src/public/auth/auth-pages.test.tsx`).
* **Policy acceptance for sample accounts.** No acceptance is written for a fictional account, because `ops.policy_acceptances` records a person's own acceptance. The operator record in `ops.sample_actions` (actor, reason, time) serves instead. Sample accounts never sign in and never pass the member gate, the same as the official account. The publication plan is corrected to match.

## 2. Persona matrix and representative content

Full personas, voices, guardrails and series: [content/PERSONAS.md](content/PERSONAS.md). 45-day plans: [content/plans/](content/plans/). Review process and self-review record: [content/REVIEW.md](content/REVIEW.md).

| # | Topic | Name | Username | Sensitivity | Recurring series |
|---|---|---|---|---|---|
| 1 | Food & cooking | Rosa Delgado | @rosacooks | Standard | The One-Pan Plan; Leftover Rescue; Pantry Roll Call |
| 2 | Money & business | Kwame Mensah | @kwamemoney | Standard (adjacent to advice) | Payday Reset; Small Leaks; Money Words, Plainly |
| 3 | Tech | Lin Zhao | @linfixes | Standard | Settings Worth Changing; Scam Spotter; Ask Lin |
| 4 | Learning | Hannah Okoro | @hannahlearns | Standard | Learning Log; Method Test; Curious Corner |
| 5 | Music | Jules Moreau | @julesplays | Standard | Ten-Minute Practice; Listening Homework; Track Diary |
| 6 | Film & TV | Sam Iqbal | @samwatches | Standard | Watch Like a Nerd; Genre Starter Kit; Couch Verdict |
| 7 | Comedy | Benny Cruz | @bennyjokes | Standard | Small Injustices; Benny vs. the Appliances; The Group Chat |
| 8 | Gaming | Ayo Adebayo | @ayoplays | Standard | Short Games for Busy Weeks; Couch Co-op Night; Cozy Mechanics |
| 9 | Art & design | Noor Haddad | @noorsketches | Standard | Ten-Minute Sketch; Sketchbook Confessions; Materials on a Budget |
| 10 | Fashion & beauty | Camille Laurent | @camillewears | Standard | Ten Pieces, Thirty Outfits; Care and Repair; Closet Questions |
| 11 | Books & writing | Elena Petrova | @elenareads | Standard | Reading Habits; Writing Prompt; Shelf Talk |
| 12 | Fitness | Marcus Reid | @marcusmoves | Standard (adjacent to health) | Ten-Minute Floor Session; Rest Day Notes; Form Check |
| 13 | Sports | Diego Alvarez | @diegoplays | Standard | Rec League Diaries; Watching With Friends; Rules, Explained |
| 14 | Health & wellness | Grace Mwangi | @gracewell | High | Small Reset; Walk Notes; Wind-Down |
| 15 | Faith & Spirituality | Daniel Osei | @danielreflects | High | Morning Stillness; Gratitude Notes; Questions Worth Sitting With |
| 16 | Travel | Aiko Tanaka | @aikowanders | Standard | Cheap Weekend Playbook; Pack Light; Tourist in My Own City |
| 17 | Family & parenting | Tom Fischer | @tomathome | Elevated | Small Wins; Morning Routine Lab; Dad Questions |
| 18 | Relationships & dating | Imani Carter | @imanitalks | Elevated | Say It Kindly; Friendship Files; Boundaries, Gently |
| 19 | Career & work | Arjun Bhatt | @arjunatwork | Standard | First Job Field Notes; Interview Rehearsal; Manager Decoder |
| 20 | Personal growth | Sofia Rossi | @sofiagrows | Standard | Habit Starter; Page a Day; The Look Back |
| 21 | Community & giving back | Kofi Asante | @kofihelps | Standard | Easy Ways to Help; Neighbourhood Notebook; Volunteer Basics |
| 22 | Life moments & stories | Ruth Abernathy | @ruthremembers | Standard | Firsts; Small Kindnesses; Kitchen Table Stories |

One rename for you to confirm: Career's "Raj Malhotra" became **Arjun Bhatt**, because the original is a well-known film character name (alternative: Nikhil Rao). Each name still gets the D10 search before publication.

**Disclosure everywhere.** Every post, card and profile carries the sample creator badge; each profile links to an About sample creators page (R2.5). Posts are written in a natural first-person voice and never claim a real person, credential, testimonial, statistic, earning or real event. No posts mention points, rewards or the Clique, or ask to be followed.

**Inventory and progress**

| Batch | Posts | Status |
|---|---|---|
| Opening posts (`seed-1.json`) | 132 (6 per creator) | Drafted, self-reviewed, awaiting your approval |
| Days 1 and 2 (`days-01-02.json`) | 88 | Drafted, self-reviewed, awaiting your approval |
| Days 3 to 14 (`days-03-07`, `days-08-14`) | 528 | Drafted, self-reviewed, awaiting your approval (#236) |
| Days 15 to 28 (`days-15-21`, `days-22-28`) | 616 | Drafted, self-reviewed, awaiting your approval (#239) |
| Days 29 to 45 (`days-29-35`, `days-36-42`, `days-43-45`) | 748 | Drafted, self-reviewed, awaiting your approval (#241) |
| **Total** | **2,112** | **All drafted.** Every batch has `approved_by` null, so the loader refuses it until you approve |

Every batch passes the content checker (no banned claims, no near duplicates: the highest similarity in the whole inventory is 0.147). The loader plans every batch in full for a Monday start and across both 2027 clock changes. [content/REVIEW.md](content/REVIEW.md) lists, per batch, the facts worth a second look (cooking times, money terms, phone settings, sports rules) and the few judgement calls.

**Post length.** Posts from day 15 run a little longer than the first two weeks: a median of about 495 characters against the plan's 480, never over 600. Longer posts read as more considered and give readers a reason to stay (the reading points need time on a post). Recommendation: keep them. If you want them shorter, say so with the batches to trim and I'll cut them before you approve.

The pilot doesn't wait for all 2,112. Publishing can start once the opening posts and the first 14 days are approved; the queue warns when any creator has under 7 days left (`buffer_low`).

### Representative samples

Nine posts across the riskiest and most varied voices, verbatim from the batches.

**food-s01** (Food, opening post)

> Who's cooking, then. I feed two people on a tight budget, I own exactly one good pan, and most weeknights I am tired. Everything I post comes out of a small rented kitchen with a fridge that hums too loudly.
>
> Expect one-pan dinners, leftovers that turn into something new, and strong opinions about onions.

**wellness-s02** (Grace (Wellness), opening post)

> Small Reset: the one-minute doorway pause.
>
> Before I walk into a new room or a new task, I stop in the doorway. One breath in, one breath out. Shoulders down. Then I go in.
>
> It sounds tiny because it is. But it puts a little gap between one thing and the next, and that gap is often where I notice I'm tense, hungry or rushing.

**faith-s03** (Daniel (Faith), opening post)

> Gratitude Notes: today I'm thankful for the bus driver who waited when he saw me running.
>
> He didn't have to. He'll never know that I was late for something important, or that his small patience changed my morning. I hope someone does the same for him.
>
> What's one small kindness you received recently?

**money-s02** (Kwame (Money), opening post)

> Payday Reset, the version I run now. It takes about twenty minutes.
>
> 1. Check what actually landed, not what I expected.
> 2. Move the money for bills into a separate account the same day, before I can touch it.
> 3. Look at the date of the next pay, divide what's left by the number of days, and write that number down.
>
> That last number is my daily spendable. Some days I go over, some days I'm under. It's the only number I check on an ordinary day, and it's been the difference between calm and toast.

**comedy-s04** (Benny (Comedy), opening post)

> Settle something for me.
>
> My housemate puts the empty milk carton back in the fridge. Empty. Back. In the fridge. He calls it 'deciding later'. I call it a cruel trick on the next person who wants tea.
>
> Is this a crime, or am I being dramatic? I will accept either verdict. I will only agree with one.

**relationships-d01-1** (Imani (Relationships), day 1, slot 1)

> Say It Kindly: 'I'd love to see you more.'
>
> Asking a friend for more time together can feel needy. It isn't. Try:
>
> 'I really enjoy our time together and I miss you when it's been a while. Could we find something regular, even a walk once a month?'
>
> Saying what you value first makes it an invitation, not a complaint. If they can't right now, that's information too, and it's not necessarily about you.

**family-d02-2** (Tom (Family), day 2, slot 2)

> The daily sock hunt.
>
> Every morning in our house, at least one person needs a matching pair of socks and cannot find one. There are dozens of socks. None of them are friends.
>
> My new policy: all the kids' socks are now the same colour. It feels like defeat. It's actually the best idea I've had all year.

**tech-d01-1** (Lin (Tech), day 1, slot 1)

> Settings Worth Changing: notification triage.
>
> Open your phone's settings, find notifications, and go down the list of apps. For each one, ask: is this a person, or something genuinely time-sensitive? If not, turn it off or set it to silent. Games and shopping apps first.
>
> For the apps you keep, most phones let you pick how they notify you: sound, banner, badge. My setup: people get sound. Email gets a badge only, so I look when I choose. Everything else waits quietly in the list.
>
> Five minutes, and your phone stops interrupting you quite so much.

**stories-d02-1** (Ruth (Stories), day 2, slot 1)

> Kitchen Table Stories: why there was always an extra chair.
>
> My father had a rule: there was always one more chair at the table than there were people in the family. 'In case,' he'd say.
>
> In case of a friend who stayed too late. A neighbour whose house was cold. A cousin between places. Over the years, that chair held more people than I can remember. I keep an extra one at my table now. In case.

## 3. Publishing schedule and operational setup

### Schedule

Every creator posts exactly twice a day for 45 days, in Toronto time, inside its own weekday and weekend windows. Each post lands at the window's middle moved by a deterministic jitter of up to 40 minutes, seeded by the post key, so the same batch always gives the same times. The loader refuses two posts of one creator under 4 hours apart and two creators within 3 minutes of each other. Machine-readable source: [content/schedules.json](content/schedules.json).

| Creator | Weekday slot 1 | Weekday slot 2 | Weekend slot 1 | Weekend slot 2 |
|---|---|---|---|---|
| Rosa (Food) | 10:40 to 11:30 | 17:05 to 18:00 | 09:50 to 10:40 | 16:20 to 17:20 |
| Kwame (Money) | 07:25 to 08:15 | 19:10 to 20:10 | 10:15 to 11:05 | 18:35 to 19:30 |
| Lin (Tech) | 12:05 to 12:50 | 19:45 to 20:40 | 10:55 to 11:45 | 17:40 to 18:30 |
| Hannah (Learning) | 06:50 to 07:40 | 20:20 to 21:10 | 09:20 to 10:10 | 15:45 to 16:40 |
| Jules (Music) | 11:15 to 12:10 | 21:25 to 22:20 | 12:35 to 13:30 | 20:50 to 21:45 |
| Sam (Film & TV) | 12:45 to 13:30 | 19:25 to 20:30 | 11:40 to 12:35 | 19:55 to 21:00 |
| Benny (Comedy) | 08:05 to 08:55 | 17:50 to 18:45 | 11:20 to 12:10 | 19:05 to 20:00 |
| Ayo (Gaming) | 12:25 to 13:10 | 20:35 to 21:40 | 10:35 to 11:30 | 19:35 to 20:40 |
| Noor (Art) | 09:40 to 10:30 | 20:05 to 21:00 | 09:05 to 10:00 | 15:35 to 16:30 |
| Camille (Fashion) | 07:55 to 08:40 | 18:20 to 19:15 | 10:25 to 11:20 | 17:15 to 18:10 |
| Elena (Books) | 07:10 to 08:00 | 21:05 to 22:00 | 09:35 to 10:30 | 20:10 to 21:05 |
| Marcus (Fitness) | 06:05 to 06:50 | 12:20 to 13:00 | 07:40 to 08:30 | 15:05 to 16:00 |
| Diego (Sports) | 07:35 to 08:20 | 18:50 to 19:45 | 09:10 to 10:00 | 16:50 to 17:45 |
| Grace (Wellness) | 07:00 to 07:45 | 20:45 to 21:30 | 08:35 to 09:25 | 17:25 to 18:15 |
| Daniel (Faith) | 06:20 to 07:05 | 18:05 to 19:00 | 07:50 to 08:40 | 19:20 to 20:15 |
| Aiko (Travel) | 12:10 to 12:55 | 19:00 to 19:50 | 08:20 to 09:15 | 17:55 to 18:50 |
| Tom (Family) | 06:35 to 07:15 | 20:55 to 21:45 | 08:50 to 09:40 | 19:40 to 20:35 |
| Imani (Relationships) | 12:50 to 13:35 | 20:25 to 21:20 | 11:05 to 12:00 | 20:00 to 20:55 |
| Arjun (Career) | 07:45 to 08:30 | 17:35 to 18:25 | 10:05 to 11:00 | 18:15 to 19:05 |
| Sofia (Growth) | 08:15 to 09:00 | 21:15 to 22:05 | 08:05 to 09:00 | 18:45 to 19:40 |
| Kofi (Community) | 11:50 to 12:35 | 18:40 to 19:30 | 09:55 to 10:50 | 16:10 to 17:05 |
| Ruth (Stories) | 10:20 to 11:10 | 19:50 to 20:45 | 11:30 to 12:20 | 18:25 to 19:20 |

Day posts fall on `start_date + day - 1`; the 6 opening posts fall on the 3 days before the start date. That gives 44 posts a day across the platform, spread from about 6 a.m. to 10 p.m., with later, looser weekend mornings.

### Do sample accounts need individual mailboxes?

**No.** Recommendation: one Splitpost-controlled mailbox with plus-addressed aliases, accounts created with Auto confirm.

Why individual mailboxes aren't needed:

* Provisioning (`ops.provision_sample_creator`) requires only a confirmed `auth.users` row. Ticking **Auto confirm** in the Supabase dashboard confirms it without sending any email.
* Sign-in is disabled for good (`banned_until` 2999). Nobody signs in, so no password reset, magic link or new-device email is ever needed.
* Sample accounts can't comment, reply, follow or refer, and get no member notifications by email.
* The only email that could ever be sent is one somebody requests by typing the address into a reset form. Even then the account still can't sign in.

Why the address must still be on a domain Splitpost controls: if an alias ever received an email (for example a stray reset request), it should land in a Splitpost inbox, never a stranger's. A made-up domain could later be registered by someone else.

**Steps (founder, R2.F1, about 20 minutes for 22 accounts; no new expenditure):**

1. Pick one existing Splitpost mailbox that supports plus addressing (most hosted providers do). Example: `ops+sample-food@<splitpost domain>`. Use one alias per topic, `ops+sample-<topic>@…`. Check plus addressing works by sending one test email to an alias from another account.
2. Supabase dashboard (staging first), Authentication, Users, **Add user**, **Create new user**. Enter the alias. Click **Generate** for the password (a strong random one) and don't store it. Tick **Auto confirm user**.
3. Copy the user id and run `ops.provision_sample_creator` as in [SAMPLE-CREATORS.md](SAMPLE-CREATORS.md) section 2, with the name, username and bio from PERSONAS.md.
4. After all 22, run `select * from ops.sample_queue_status;` and check 22 rows.

Rejected alternatives: 22 real mailboxes (cost, more credentials to protect, no benefit); unroutable or invented domains (risk above); a provisioning script using the service role key (a new privileged path to review, for a one-off 22-row task).

### Operational setup on staging, in order (after the apply in section 4)

1. Create and provision the 22 accounts (above).
2. Install the worker job: [SAMPLE-CREATORS.md](SAMPLE-CREATORS.md) section 6 (check, then apply with `SCHEDULE SAMPLE PUBLISHING`). Nothing publishes yet; the queue starts paused.
3. Generate and load the approved batches with `scripts/db/sample-content-load.mjs` (section 4 of the guide), opening posts first, with a `start_date` a few days ahead.
4. Check `select * from ops.sample_queue_status;`: 22 creators, nothing failed, buffer days as expected.
5. Start: `select ops.sample_queue_resume('founder', 'staging simulation start');`.
6. Watch for one day: `ops.sample_daily_shortfall(current_date)` returns no rows, `ops.sample_publish_log` shows no failures.

The member Production start date is yours to set (Production feature activation).

## 4. Staging database apply and acceptance

One apply covers everything merged so far: Release 1, the Release 2 database, referral visibility (R2.9) and Release 3's sample economics and isolation (R3.1 to R3.4). Full steps: [STAGING-APPLY.md](STAGING-APPLY.md).

## 5. Remaining material decisions and release blockers

### Decisions reserved to you

**Decided December 6 (F1 to F13 and the safeguard):** see [DECISIONS.md](DECISIONS.md). Where a decision differs from the recommendation below, the decision applies. In particular:
* F4: the two SP-UX-003 migrations were already on member Production, so only the SP-ACT-001 migrations are pending.
* F10: sample creators go through the ordinary qualification journey.
* F13: founder activity is separately identifiable.

The table is kept as the record of what was asked. The path from here: [ACCEPTANCE-PACKAGE.md](ACCEPTANCE-PACKAGE.md).

| # | Decision | Recommendation | Blocks |
|---|---|---|---|
| F1 | Approve the three policy drafts (section 1) | Approve as drafted | Publishing; sample posts and funnel recording on Production |
| F2 | Approve the 22 personas and the opening and day 1 to 2 batches (D10) | Approve; confirm Arjun Bhatt | Loading content |
| F3 | Mailbox approach (section 3) | One mailbox, plus-addressed aliases, Auto confirm | Provisioning |
| F4 | Release the held migrations to member Production: 20270118000000 (reading v3) and 20270118100000 (Discover eligibility) from SP-UX-003, and 20270119000000 to 20270123000000 from SP-ACT-001 (R3 is 20270122000000, R2.9 is 20270123000000) | Release together with Release 1 and 2, after staging acceptance | Production release |
| F5 | Simulation start date | After the policy sitting, with at least 14 approved days queued | Production activation |
| F6 | Turn on the registration funnel switch on Production | In the policy publication sitting (question 2) | Funnel measurement |
| F7 | Hosted Auth and Resend limits checked against the 60 s resend cooldown (R1.F1) | Read both dashboards and record the values | Release 1 sign-off |
| F8 | Registration count verification for D2 | Run the count query in the reconciliation note | D2 sign-off |
| F9 | Official account on member Production (R2.1) | Run the existing audited script | Release 2 on Production |
| F10 | Sample creators and creator qualification (question 3) | Keep them out of qualification review | Nothing now. R3 adds an owner-run refresh (`ops.sample_creator_earnings_refresh`) that calls the existing qualification check so simulated earnings can unlock; nothing runs it automatically and your decision step is unchanged. If you approve F10 as recommended, it is simply not run |
| F11 | Fan pool share of simulated sample creator revenue (R3) | Keep it in the same 20% fan pool as all revenue, unchanged, so genuine members share it (D5: genuine members earn normally) | Reading the simulation's settlement figures |
| F12 | Weight of points genuine members earn on sample creators (R3) | Same weight as points earned on genuine creators, as built and as D5 implies | Nothing now; confirm |
| F13 | Who counts in reporting class 3 (R3) | Synthetic fans, sample accounts acting, test accounts and the official account. Your own behaviour stays in classes 1 and 2, as founder-dependent figures already are | Nothing now; confirm |

**For your awareness: one narrowed safeguard in R3.** Test `067_viewed_state` checks that nothing outside the social core reads which posts a member has viewed. R3 names two exceptions, both owner only and both returning counts and times with no points or money: `ops.creator_insights` (creator insights computed once, for the member's own insights page and your view of a sample creator) and `analytics.activation_member_rows` (the "first view" activation measure). Every other function is still checked, and the test still fails if viewed state carries points, money or reward data. If you'd rather the activation measure not read viewed state at all, the "first view" step can be dropped from R3.4.

### Release blockers (not decisions)

| Blocker | Owner | State |
|---|---|---|
| Staging apply and acceptance of everything merged (one apply) | Founder | Ready to run ([STAGING-APPLY.md](STAGING-APPLY.md)) |
| R2.5 badge and disclosure | Claude | On staging (#235) |
| R2.8 education, R2.9 referral visibility | Claude | On staging (#238) |
| R3.1 to R3.4 earnings, isolation, reporting classes, activation views | Claude | On staging (#240); see [SAMPLE-ECONOMICS.md](SAMPLE-ECONOMICS.md) on `staging` |
| Content approval (all 2,112 drafted) | Claude under F2 delegation | Approved (#243); start date open (F5) |
| Integrated acceptance on a real backend (R3.5) | Claude (group A), then founder on staging (group B) | Package ready ([ACCEPTANCE-PACKAGE.md](ACCEPTANCE-PACKAGE.md)) |
| Policy publication sitting | Founder | F1 approved in principle; final texts in ACCEPTANCE-PACKAGE.md section 10; funnel switch in the same sitting (F6) |

Real payments, redemption, withdrawals, live advertising and paid AI stay disabled throughout.
