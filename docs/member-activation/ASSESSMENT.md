# Member Activation & Content Seeding: consolidated assessment

Status: **assessment for founder review. Nothing here is implemented.** No product code, migration, policy text or Production setting changes until this assessment and the founder decisions in section 12 are approved.

Prepared 2026-12-06 against `main` after SP-UX-003 was accepted in Production. The workstream identifier is deliberately left neutral here; see [RECONCILIATION.md](RECONCILIATION.md), which also covers the registration capacity discrepancy. Both are handled separately, as directed.

Previews: [previews/previews.html](previews/previews.html) and the PNGs in [previews/](previews/README.md).

## Contents

1. Summary
2. Critical member acquisition defects
3. Registration: current journey, measured from the code
4. Registration: proposed journey, with the eight requirements
5. Contextual education and the first week
6. Sample creator ecosystem: the 22-creator coverage matrix
7. Content seeding and publishing plan
8. Simulated account provisioning and governance
9. Rewards and settlement integration
10. Genuine versus simulated analytics separation
11. Activation and retention measurement
12. Dependencies, risks, effort and founder decisions

---

## 1. Summary

New members today meet two problems before they ever see the product: registration can silently fail for a real person, and when it works it leads through up to five screens of setup into an empty Home. The proposal fixes the failures first, cuts first run to four steps (register, confirm email, optional interests, Discover), and fills Discover with 22 clearly labelled sample creators, one per approved topic, who run through the real economy rather than a copy of it.

What stays fixed throughout: genuine age attestation, genuine policy acceptance at the required versions, email verification, the membership claim and capacity checks, Turnstile, the reading-v3 and loyalty-eb2-a rules, the ledgers, and the Cobalt Signature design. Real payments, withdrawals, redemption, advertising and paid AI stay off.

Rough effort: about 22 to 32 development days plus 5 to 8 days of content writing and review, delivered in four packages so the defects can ship first (section 12).

## 2. Critical member acquisition defects

Both confirmed findings are classified as **critical member acquisition defects** inside the registration simplification work package. Each can lose a genuinely invited person permanently, and neither is visible in any current metric.

### Defect A: an existing or failed sign-up looks like success, and nothing arrives

* `src/public/auth/RegisterPage.tsx:225` sends every unrecognised error, including an address that already has an account, to the same "Check your email" screen. That is deliberate, to stop the page revealing which emails are registered, and that protection must stay.
* The trouble is what happens next. For an address that is already confirmed, Supabase returns an obfuscated success and sends no email at all. The person waits for a message that never comes, with no resend, no "wrong address" path and no hint that signing in or resetting a password would work.
* The sent screen also has no way to fix a typo in the email. The only way out is to start registration again, which re-asks for everything.

### Defect B: there is no way to get a new confirmation link

* `src/public/auth/ConfirmPage.tsx:111-113` tells someone with an expired or used link to "Sign in to get a new confirmation email."
* No code in `src` calls `auth.resend` (the only mention is a comment in `src/auth/captcha.tsx:6`), and the sign in page has no resend.
* Worse, signing in before confirming returns Supabase's `email_not_confirmed`, which `src/public/auth/SignInPage.tsx:53` turns into "That email and password don't match an account." The person is told their password is wrong when it is not.
* Links last one hour (`otp_expiry=3600`) and work once. Email scanners that pre-open links, a phone that opens the link in a different browser, or simply reading the email the next morning all end here.

### Why these are critical

Early access depends on a small number of personal invitations (25 recorded places, see the reconciliation). Each invited person who hits either defect is very likely to give up, the referrer's link has been spent on them, and nothing in `ops.registrations` or the founder dashboards records it, because claims are only written after verification.

## 3. Registration: current journey, measured from the code

Fastest path, someone who skips everything optional:

| # | Screen | What the person does | Required? | Notes |
|---|---|---|---|---|
| 1 | Register | Email, password (min 10), confirm password, 18+ checkbox, one combined policy checkbox, Turnstile (Production), Create account | All required | Confirm password adds effort without adding safety once a show-password toggle exists |
| 2 | Sent | Reads "Check your email" | | No resend, no change email, no sign in hint (defects A and B) |
| 3 | Email | Opens the message, taps the link | Required | Outside the active-effort budget |
| 4 | Confirm | Taps Continue | Required | Kept on purpose: it stops link scanners using up the one-time link |
| 5 | Claim | Automatic | Required | Can refuse late (NoPilotAccess) after the person has done everything |
| 6 | Welcome | 5 cards, or Skip | Optional in effect | Skip marks it done |
| 7 | Set up profile | Username (3 to 30, a-z 0-9 _) and display name | Both required | Labelled "Step 1 of 4" while the following flow has a different length |
| 8 | Details or Preferences | Interests, bio, picture, why follow, people; or intent (Learn / Connect / Create), what matters with sensitive consents, right now, share and expertise (creators), kinds of post, people, done | Mostly optional, but every screen needs a decision | Up to 8 steps |
| 9 | Home | Sees an empty feed for someone following nobody, plus a tour offer | | Discover For you can also be empty with little content |

Measured: about **18 interactions over 8 to 9 screens plus the email**, roughly 35 to 45 seconds of active effort on the fastest path. A person who answers the setup questions instead of skipping does two to three times that. The effort is not the main problem; the problems are the dead ends (section 2), the number of decisions asked before any value is shown, and the empty landing.

Duplicate education found in the code: Following versus Clique is explained in 5 places, how points work in 5, and Home versus Discover in 4. None of them appear at the moment the person actually follows someone or earns a point.

What is necessary versus what can wait:

| Item | Why it is needed now | Verdict |
|---|---|---|
| Email and password | Account | Keep |
| 18+ attestation | Legal eligibility, enforced by the sign-up hook | Keep, separate checkbox |
| Policy acceptance at the required versions | Legal, enforced by `public.hook_before_user_created` via `ops.policies_accepted` | Keep, one checkbox with four links |
| Turnstile | Abuse protection | Keep, use managed or invisible mode |
| Email verification | Security and abuse | Keep |
| Membership claim and capacity check | Pilot governance | Keep, but fail early (section 4.7) |
| Confirm password | Typo protection | Replace with a show-password toggle |
| Display name | Needed the moment the person appears anywhere | Move to the register screen (decision D3) |
| Username | Needed for a profile link | Auto-suggest from the name, editable later |
| Welcome cards and tour | Education | Remove from first run; keep in Help |
| Intent, expertise, aspirations | Creator tooling | Progressive (section 4.5) |
| What matters and sensitive consents | Better For you | Progressive, with consent asked in context |
| Bio, picture, why follow | Profile quality | Progressive, after the first post |

## 4. Registration: proposed journey

Previews 01 to 05, and the current versus proposed strip `00-journey-current-vs-proposed.png`.

1. **Register (one screen).** Email, password with show toggle, display name, "I'm 18 or older", one policy checkbox linking the Terms, Member Privacy Notice, Community Standards and Rewards Rules, managed Turnstile, Create account. The invite is acknowledged at the top so the person knows the link worked.
2. **Check your email.** Shows the address, a resend button with a visible cooldown, "Use a different email", and a sign in link. The same screen appears for every address.
3. **The email.** One tap opens the Confirm page, which signs the person in and claims access. Continue stays, for the scanner reason above.
4. **Interests (optional).** One screen with all 22 approved topics as compact pills. "Skip for now" is shown twice, top and bottom, and is never styled as second best.
5. **Discover.** Populated on arrival, from the person's interests or from a balanced sample when they skipped.

Active effort is about 8 to 11 interactions and 30 to 45 seconds, excluding opening the email. The target of under 60 seconds holds with room for a slow typist.

### 4.1 Requirement 1: enumeration protection with useful feedback

Keep the identical "Check your email" screen for every address. Make the email itself do the work, because only the mailbox owner can read it:

* New address: the normal confirmation link.
* Already confirmed: an email saying "You already have a Splitpost account" with Sign in and Reset password buttons.
* Registered but unconfirmed: a fresh confirmation link (Supabase already re-sends in this case, subject to rate limits).

The "already have an account" email needs Supabase's Send Email hook, or a small database function behind the sign-up hook that queues it. The on-screen help text says, truthfully, "If this address already has an account, the email we sent will help you sign in or reset your password instead."

### 4.2 Requirement 2: a working, rate-limited resend

* Resend on the Check email screen, the expired-link screen, and the sign in page when sign in fails with `email_not_confirmed` (preview 04).
* Uses `auth.resend({ type: 'signup' })` behind Turnstile, which Supabase already supports for resends.
* Cooldown shown on the button (60 seconds suggested), with Supabase's own per-address and project limits behind it. The hosted email rate limits are dashboard settings: the founder needs to confirm the current values (decision D6), because the local `email_sent=100` and `max_frequency=1s` in `supabase/config.toml` do not apply to Production.
* The same neutral reply whatever the address state, so resend cannot be used to probe for accounts.

### 4.3 Requirement 3: expired links recover without restarting

* The Confirm page offers "Send a new link" directly (preview 03). The address is remembered on this device from the register step and shown masked, so nothing has to be typed again.
* If the device does not remember it (new browser, different phone), the page asks for the email only, then sends.
* Sign in with an unconfirmed address now explains the situation and offers the link, instead of "don't match an account".

### 4.4 Requirement 4: clear paths for each situation

| Situation | Path |
|---|---|
| Typo in the email | "Use a different email" returns to the register screen with name and checkboxes kept; password must be re-entered |
| Already a member | "Sign in" on every auth screen; the already-registered email offers Sign in and Reset password |
| Forgot password | Existing reset flow, linked from sign in |
| Link expired or used | Send a new link in place |
| Opened on another device | "Already confirmed on another device? Sign in" |

### 4.5 Requirement 5: keep the referral and the valid details

* The invitation or referral code already travels in the sign-up metadata (`registration_code` in `RegisterPage.tsx:200`). A resend reuses the existing auth user and its metadata, so attribution is preserved without any new mechanism.
* "Use a different email" creates a new sign-up with the same referral code and the details kept in local state.
* Nothing about the referral is stored beyond what is stored today; no new personal data.

### 4.6 Requirement 6: no safeguards bypassed

Unchanged and still enforced server-side: the 18+ attestation and the required policy versions in `public.hook_before_user_created`, email confirmation (`enable_confirmations=true`), Turnstile, `ops.registration_check` (paused, closed, full, referrer limit), the invitation rules and the claim in `app_claim_access`. The new screens change what the person sees and can do next; they do not change who is allowed in.

### 4.7 Fail early instead of late

Today a person can finish everything and then be refused at the claim step. Proposed: check `ops.registration_check` when the invite link is opened and again on submit, and say plainly when early access is full or the invite has reached its daily limit, before they type a password. The claim still re-checks; this only moves the bad news earlier. It reveals nothing about any email.

### 4.8 Requirement 7: funnel observability without unnecessary personal data

A new `ops.registration_events` table, written by the hook, the claim and small client calls:

| Event | Key | Extra |
|---|---|---|
| link_opened | invitation or referral id, random session id | none |
| submitted | session id | none |
| refused | session id | reason code (paused, full, referrer_limit, policy, age, captcha, rate_limit, invalid_email) |
| sent / resent | session id | count |
| confirmed | auth user id | minutes since submit |
| link_expired | auth user id if known | none |
| claim_ok / claim_refused | auth user id | reason |
| setup_done, first_discover, first_follow, first_clique, first_points | member id | none |

No email addresses, IP addresses or user agents. Random session ids, deleted or aggregated after 90 days (decision D7). A founder dashboard view shows the funnel by day and by invite link, with refusals by reason. This also finally makes hook refusals visible; today they leave no trace.

### 4.9 Requirement 8: validated against the real backend

* Staging: real Resend SMTP to controlled mailboxes (several providers, including one with link scanning), for new, existing confirmed, existing unconfirmed, expired link, resend cooldown, change email, and capacity full. No mocks.
* Production: one real invitee run end to end by the founder, plus one deliberate expired-link recovery, recorded in the production acceptance record. This also closes the open "registration after the policy update" validation from SP-UX-003.
* Unit and end-to-end tests are added as usual, but they do not count as the validation.

### 4.10 Progressive onboarding (what moved, and where it reappears)

| Moved item | Appears when |
|---|---|
| Creator intent (Learn / Connect / Create) | First tap on Create |
| Expertise and "what I share" | First post, or profile edit |
| Aspirations | After the third post (this prompt already exists) |
| What matters and sensitive consents | A "Tune For you" card in Discover after a few sessions, with consent asked there |
| Bio, picture, why follow | Gentle prompt after the first post, and on the profile |
| Username | Auto-suggested; change in Account settings |
| Welcome cards and tour | Help, not first run |

The taxonomy (tx-0.2), the intelligence tables and their consents are untouched; only the moment of asking changes.

### 4.11 The four evaluation dimensions

| Dimension | Today | Proposed |
|---|---|---|
| Simplicity | 8 to 9 screens, many decisions before value, empty landing | 4 steps, one optional, populated landing |
| Reliability | Silent non-delivery for existing addresses; late claim refusal | Every address gets a useful email; capacity checked up front |
| Recoverability | No resend; expired link is a dead end; misleading sign in error | Resend everywhere it is needed; recovery in place; truthful sign in message |
| Observability | Nothing before the claim is recorded | Full funnel by stage and refusal reason, no personal data |

## 5. Contextual education and the first week

Teach each idea once, at the moment it becomes real, in the visual language already approved.

| Moment | What the person sees | Preview |
|---|---|---|
| Arrives on Discover | One dismissible line: follow anyone you like, their posts show in Home | 06 |
| Sees a sample creator | "Sample creator" badge on every post and card; a short disclosure on the profile | 06, 07 |
| First follow | A one-time sheet: Following means Home; Clique means closest creators and loyalty points; "Add to my Clique" or "Not now"; the no monetary value line | 08 |
| First Clique addition | Small confirmation on the seafoam Clique pill; nothing more | |
| First qualifying points | A one-time toast with the amount, the reason, the Boost idea in one line, the disclosure, and How points work | 09 |
| Coming back | Home shows "From your Clique" first, then Following, and one quiet weekly progress line | 10 |

Home stays simple: no cards stacked above the feed, no tour, at most one line of guidance at a time. The other places that currently repeat these explanations are trimmed to links to the one Help article.

## 6. Sample creator ecosystem: the 22-creator coverage matrix

One fictional creator per approved tx-0.2 topic. All are labelled "Sample creator, run by Splitpost" everywhere they appear. Names are invented and must be checked against real public figures before use (decision D10). Avatars and covers are illustrated, not photographs of people. Each has 10 posts: 6 initial and 4 reserved, 132 and 88 in total.

| # | Topic (id) | Sample creator | Handle | Persona and voice | Format | Cadence | Sensitivity and guardrails | Initial 6 | Reserved 4 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Food & cooking (food) | Rosa Delgado | @rosacooks | Warm, practical home cook on a budget | Text with dish photos | Twice weekly | Standard; no health claims about food | One-pan weeknight dinners | Leftover rescues |
| 2 | Money & business (money) | Kwame Mensah | @kwamemoney | Calm first-job money basics, no jargon | Text, simple tables | Weekly | Standard; no investment advice, no products | Budgeting from payday | Small habits that add up |
| 3 | Tech (tech) | Lin Zhao | @linfixes | Patient plain-English tech helper | Text with screenshots | Twice weekly | Standard; no brand endorsements | Phone settings worth changing | Privacy basics |
| 4 | Learning (learning) | Hannah Okoro | @hannahlearns | Curious adult learner sharing what works | Text | Weekly | Standard | Learning a skill at 30 | Study routines |
| 5 | Music (music) | Jules Moreau | @julesplays | Bedroom producer, playful | Text with short clips | Weekly | Standard; only original or licensed audio | Practice routines | Weekend listening |
| 6 | Film & TV (film) | Sam Iqbal | @samwatches | Friendly, spoiler-free picks | Text | Weekly, Fridays | Standard; no spoilers, no pirated content | What to watch this weekend | Underrated classics |
| 7 | Comedy (comedy) | Benny Cruz | @bennyjokes | Gentle everyday observation | Short text | Twice weekly | Standard; no punching down | Office and family life | Seasonal bits |
| 8 | Gaming (gaming) | Ayo Adebayo | @ayoplays | Cozy and indie games fan | Text with screenshots | Weekly | Standard; no gambling or loot box promotion | Short games for busy weeks | Couch co-op |
| 9 | Art & design (art) | Noor Haddad | @noorsketches | Encouraging sketchbook keeper | Photos of own drawings | Fortnightly | Standard; original artwork only | Drawing for beginners | Ten-minute sketches |
| 10 | Fashion & beauty (style) | Camille Laurent | @camillewears | Budget capsule wardrobe | Photos, flat lays | Weekly | Standard; no body-shaming, no medical skincare claims | Ten pieces, thirty outfits | Care and repair |
| 11 | Books & writing (books) | Elena Petrova | @elenareads | Thoughtful reader, short reviews | Text | Fortnightly | Standard | Books to start the year | Writing prompts |
| 12 | Fitness (fitness) | Marcus Reid | @marcusmoves | Beginner home workouts, no kit | Text, short clips | Twice weekly | Standard; no medical or weight-loss claims; "check with a professional" line | Ten-minute routines | Rest and recovery |
| 13 | Sports (sports) | Diego Alvarez | @diegoplays | Amateur league player and fan | Text | Weekly | Standard; no betting | Weekend league stories | Watching with friends |
| 14 | Health & wellness (wellness) | Grace Mwangi | @gracewell | Gentle everyday wellbeing habits | Text | Weekly | **High.** No diagnosis or treatment advice, signpost to professionals and crisis lines, no supplements | Sleep, walks, screen breaks | Small reset routines |
| 15 | Faith & Spirituality (faith) | Daniel Osei | @danielreflects | Reflective, welcoming to all traditions | Text | Weekly | **High.** Respectful, never disparaging other beliefs, no proselytising pressure, founder reviews the voice | Gratitude and stillness | Faith in ordinary days |
| 16 | Travel (travel) | Aiko Tanaka | @aikowanders | Budget weekend explorer | Photos with text | Weekly | Standard; no paid placements | Cheap weekends | Packing light |
| 17 | Family & parenting (family) | Tom Fischer | @tomathome | Dad of two, routines and small wins | Text | Weekly | **Elevated.** No children's faces, names or locations, even fictional | Morning routines | School-year tips |
| 18 | Relationships & dating (relationships) | Imani Carter | @imanitalks | Kind, practical communication | Text | Weekly | **Elevated.** No therapy claims, nothing sexual, safety signposting | Friendship and first dates | Healthy boundaries |
| 19 | Career & work (career) | Raj Malhotra | @rajatwork | Experienced, honest about first jobs | Text | Weekly | Standard; no employer endorsements | Interviews and CVs | First manager |
| 20 | Personal growth (growth) | Sofia Rossi | @sofiagrows | Small habits, journaling | Text | Weekly | Standard; no clinical claims | Habit starters | Monthly reflection |
| 21 | Community & giving back (community) | Kofi Asante | @kofihelps | Local volunteer, practical | Text with photos | Fortnightly | Standard; no fundraising links | Easy ways to help nearby | Neighbourhood projects |
| 22 | Life moments & stories (stories) | Ruth Abernathy | @ruthremembers | Short, warm life stories | Text | Fortnightly | Standard; clearly fictional stories, no real events or people | First jobs, first homes | Small kindnesses |

Cadences give three distinct rhythms (4 twice weekly, 14 weekly, 4 fortnightly), which also exercises Boost differently: weekly posters let genuine members build Boost and Boost Plus in the normal way, and the Rewards Rules already count the latest 3 posts when a creator posts fewer than 3 times in a week.

## 7. Content seeding and publishing plan

**Writing and review.**

* Posts are written by the Splitpost team, or drafted with tools the founder approves (decision D9; paid AI is disabled in the product, so any outside drafting tool is an operational choice, not a product feature). Every post is human reviewed against the Community Standards and the guardrails above.
* "Relatable" means the everyday, specific and modest kind of post a real member might write. No fake achievements, testimonials, earnings claims or claims about Splitpost itself.
* Sensitive topics (wellness, faith, family, relationships) get a second review.

**Initial 132 posts.**

* Published in a seeding week before invitations resume, spread across the 7 days so timestamps are genuine and varied. No backdating.
* Each creator's 6 initial posts cover different angles of their topic, so Discover For you has variety from day one.

**Reserved 88 posts.**

* Published at each creator's cadence through a publishing queue.
* Coverage from the reserve alone: twice-weekly creators about 2 weeks, weekly creators about 4 weeks, fortnightly creators about 8 weeks.
* **Gap to flag:** a 60-day pilot at these cadences needs about 126 more posts. The founder chooses between a second batch written in week 3, slowing cadences after week 4, or retiring some creators as genuine creators arrive (decision D8).

**Publishing tools needed** (none exist today):

* A founder-only "post as sample creator" console with preview, topic and the normal composer rules.
* A scheduled publishing queue: posts with a planned time, published by a scheduled job, with pause and cancel, audited.

**Moderation.** Sample posts go through the same reporting and human moderation as any post. Comments from genuine members on sample posts are moderated normally. Sample creators do not reply automatically; any reply is written by a person and labelled by the same badge.

## 8. Simulated account provisioning and governance

**Classification.**

* A new registry, `ops.managed_accounts (user_id, kind = 'sample_creator', created_by, created_at, retired_at, reason)`, plus a new cohort value `sample` so every existing cohort-based exclusion picks it up.
* One SQL helper, `ops.is_sample(user_id)`, used everywhere instead of repeating conditions.

**Provisioning.** Modelled on the existing official account pattern (`ops.setup_official_account`):

* An owner-only, audited function `ops.provision_sample_creator(actor, auth_user_id, topic, reason)`.
* Each account is a real Supabase auth user on a Splitpost-controlled mailbox (for example on the `mail.splitpost.ca` domain) and is genuinely email-verified.
* Sign in is disabled (`banned_until`, as for the official account), so the accounts cannot be used interactively; posting goes through the console and queue.
* Policy acceptance is recorded honestly as an operator record (source `operator`, with the operator and reason), not made to look like a member's own registration acceptance.
* They never pass through `/register`, never tick a false 18+ box, never consume invitation places, referral limits or registration capacity, and are not counted in the 25 places.

**Rules the database enforces** (following the official account's `points_ledger_not_official` trigger):

* Sample accounts cannot earn points, cannot refer, cannot be counted toward any creator's followers for qualification, and cannot follow, view or Clique each other or genuine creators.
* Their profile, posts, People card and Discover cards always render the badge, driven by the registry rather than by profile text a person could edit.

**Disclosure and policies** (published together with the required versions, under release governance rule 6):

* Terms: a carve-out saying Splitpost operates clearly labelled sample creator accounts, which is not the "fake or extra accounts" that members are forbidden to create.
* Member Privacy Notice: sample creators alongside the official account (today only the official account is disclosed at line 77), and the funnel events in section 4.8.
* Rewards Rules: points earned reading sample creators are ordinary points; sample creators earn nothing; plus the pilot disclosure: "Points and earnings during early access have no monetary value and cannot be redeemed. Future redemption is subject to separate eligibility requirements and terms." The current text already says redemption is a separate decision (lines 10 to 13, 111, 113); the new wording makes it explicit and must never suggest pilot points will convert automatically.
* An "About sample creators" Help page, linked from every badge.
* Because the Terms, Privacy Notice and Rewards Rules change, members will be asked to accept the new versions. That re-acceptance is genuine and uses the existing flow.

**Retirement.**

* Retire by revoking (`ops.revoke_member_access`) and marking `retired_at`, not by deleting. Posts are hidden from Discover; genuine members keep every point they earned.
* Deleting a sample account with `app_founder_delete_member` would reverse points tied to its posts and is therefore not the retirement path.
* A suggested rule: retire a topic's sample creator once that topic has at least two active genuine creators (decision D11).

## 9. Rewards and settlement integration

No separate rewards engine. Everything below uses the approved rules and ledgers as they are.

| Flow | Genuine member reading a sample creator | Sample creator |
|---|---|---|
| Qualified views (reading-v3) | Earns as normal | Never earns (own posts never count anyway; plus the new trigger) |
| Clique loyalty (eb2-a) | Base +4 per eligible new Clique post, Boost +4 and Boost Plus +10 weekly, 100 point weekly bonus budget, 25 earning creators | Earns nothing; creators never earn loyalty points today either |
| Referral | Unchanged | Cannot refer |
| Fan pool (simulated settlement) | Confirmed Clique points from sample creators count like any other, so the settlement run is exercised end to end | Not a candidate (no points) |
| Creator earnings (40% of ad revenue, ads off) | n/a | Not eligible; excluded from creator qualification (20 posts, 3 weeks, 100 followers, 5 Clique, 5 returning supporters) |
| Creator insights | n/a | Shown to the founder on each sample profile, so the insights pipeline is exercised; marked simulated |

**Integrity.**

* `sim.integrity_scan` keeps running. Seeded posts may trip `repetitive_content` if the writing is formulaic; that is a useful content quality check, not something to suppress.
* No automated likes, views, follows, comments or reposts by any account. Engagement on sample posts comes only from genuine members, which is what makes class 2 metrics meaningful.

**Open design question for the founder (decision D5).** Should genuine members' points from sample creators carry the same weight in the simulated fan pool as points from genuine creators? Recommended yes: the pool is simulated, has no monetary value, and treating them differently would mean two rule sets. Class 2 reporting keeps the share visible.

## 10. Genuine versus simulated analytics separation

Three reporting classes, applied to every founder metric:

| Class | Meaning | Expected |
|---|---|---|
| 1 | Genuine member to genuine creator | The number that matters for product decisions |
| 2 | Genuine member to sample creator | Real behaviour, but on seeded content; tells us whether seeding activates people |
| 3 | Sample account to sample creator | Should be zero because the database forbids it; reported to prove it stays zero, plus any founder or tester QA activity |

**Changes needed.**

* Today's exclusions use `cohort in ('tester','founder')` (in `app_founder_activation`, the economy overview and `sim.founder_points_mix`). Add `sample` through the shared helper.
* Every engagement fact (view, follow, Clique, points entry) is tagged at query time with the author's class, so the same views produce all three numbers.
* Reward and settlement reports (`sim.eligible_member`, `sim.close_month_consolidated` outputs) are not filtered by cohort today. They stay unfiltered for computation and gain a class 1 / class 2 breakdown in reporting.
* `app_creator_insights` gets a class flag. Genuine creators' insights must not include any sample account as an audience member (already guaranteed by the "cannot follow or view" rule).
* Headline numbers shown anywhere to members (follower counts, views) count genuine members only; sample accounts never inflate a genuine creator's counts.

## 11. Activation and retention measurement

Definitions, all reported for class 1 and class 2 separately and in total:

| Measure | Definition |
|---|---|
| Registration conversion | link_opened to confirmed, by invite link and by refusal reason |
| Recovery rate | expired or resend events that end in confirmed |
| Time to value | confirmed to first Discover view, and active seconds on the register screen |
| Activated (7 days) | Within 7 days of joining: at least one follow and at least one qualified view |
| Clique adoption | Share of activated members with at least one Clique creator within 14 days |
| First points | Share earning a qualifying point within 7 days |
| Return | Returned on a later day in week 1; active in week 2; active in week 4 |
| Boost reached | Share of Clique pairs reaching Boost or Boost Plus |
| Genuine creation | Share of members posting within 14 days, and share of follows going to genuine creators over time (seeding should become less important) |

Targets are for the founder to set after the first cohort; the dashboard shows them with counts, because 25 places are too few for percentages alone.

## 12. Dependencies, risks, effort and founder decisions

### Dependencies

* Approval of this assessment and the decisions below.
* Policy updates (Terms, Privacy Notice, Rewards Rules) published together with the required versions, under release rule 6.
* Supabase Send Email hook or an equivalent for the "already have an account" email.
* Confirmation of hosted Auth rate limits and the Resend sending limits.
* Mailboxes on a Splitpost domain for the sample accounts.
* Content written and reviewed before the seeding week.
* The capacity reconciliation settled first (see RECONCILIATION.md), since invitations resume after seeding.

### Risks

| Risk | Mitigation |
|---|---|
| Members feel misled by sample creators | Badge everywhere, profile disclosure, Help page, policy text; no fake engagement; retire as genuine creators arrive |
| Seeded content feels generic | Distinct voices, specific everyday posts, second review, use `repetitive_content` as a check |
| Sensitive topics cause harm | High and elevated guardrails, second review, signposting |
| Points are read as money | Disclosure at first points, first follow and in Rewards Rules; no wording suggesting conversion |
| Analytics contaminated | Registry-based class flag, database rules, class 3 proven zero |
| Reserve runs out mid-pilot | Decision D8 before week 3 |
| New funnel table becomes personal data | No email, IP or user agent; 90-day retention |
| Moving setup later loses data the For you ranking uses | Balanced sample feed for skippers; Tune For you card; measure For you engagement for skippers versus pickers |
| Policy version mismatch again | Rule 6 and the `versions_match` check in PUBLISHING.md |

### Effort (development days, rough)

| Package | Scope | Days |
|---|---|---|
| P1 Registration defects and recovery | One-screen register, resend, expired-link recovery, sign in message, change email, already-registered email, early capacity check, funnel events, real-backend validation | 8 to 11 |
| P2 First run simplification | Interests screen, progressive onboarding moves, welcome removal, Discover arrival | 3 to 4 |
| P3 Sample creators | Registry and cohort, provisioning function, database rules, badge and disclosure UI, publishing console and queue, analytics classes, retirement | 8 to 12 |
| P4 Contextual education | First follow sheet, first points toast, Home return line, trimming repeated explanations | 3 to 4 |
| Measurement | Dashboard views for section 11 | 2 to 3 |
| Policies | Drafting and release of the three policy updates | 1 to 2 |
| Content | 220 posts, persona sheets, illustrations, reviews | 5 to 8 (writing, not development) |

Recommended order: P1 first and on its own, because it protects every invite from now on; then policies and P3 with the seeding week; then P2 and P4 together; measurement alongside.

### Founder decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | Workstream identifier | See RECONCILIATION.md: new identifier, keep SP-UX-004 for the accepted work it already names |
| D2 | Registration capacity: re-assess or restore recorded limits | See RECONCILIATION.md |
| D3 | Ask for display name on the register screen (username auto-suggested) | Yes |
| D4 | Keep 18+ and policy acceptance as two checkboxes | Yes, two |
| D5 | Points from sample creators count fully in the simulated fan pool | Yes, reported as class 2 |
| D6 | Confirm hosted Auth email rate limits and resend cooldown | 60 second cooldown in the UI |
| D7 | Funnel event retention | 90 days, then aggregate only |
| D8 | Covering the reserve gap for a 60-day pilot | Second batch written in week 3 |
| D9 | Who drafts sample content, and with which tools | Team written, founder approved tools, human review always |
| D10 | Names, handles and personas in section 6, including the faith voice | Approve or amend; check names against real public figures |
| D11 | When to retire a sample creator | When a topic has two active genuine creators |
| D12 | Exact disclosure wording on badges, profile and first points | As in previews 07 to 09 |
| D13 | Approve the policy updates in section 8 and the re-acceptance they trigger | Yes, released under rule 6 |
| D14 | Delivery order | P1 first, on its own |

---

**Status update (2026-12-06).** Adopted as **SP-ACT-001**. The founder's decisions, including changes to sections 6, 7 and 9 (45-day simulation at two posts a day per creator, 2,112 posts, automated publishing for managed accounts, simulated creator earnings for sample creators, retirement criteria), are in [docs/sp-act-001/DECISIONS.md](../sp-act-001/DECISIONS.md). Where this assessment and that record differ, the record wins.
