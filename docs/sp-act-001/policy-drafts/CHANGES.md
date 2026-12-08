# SP-ACT-001 policy drafts: what changes

**Status: drafts for founder approval.** Nothing here is published. The app reads only `docs/policies/interim-1.0/`, which is unchanged. Not reviewed by legal counsel (`docs/LEGAL-GOVERNANCE.md`).

Sources: founder decisions D5, D7, D12 and D13 (`docs/sp-act-001/DECISIONS.md`), the 45-day simulation (`SIMULATION-45-DAY.md`), and the assessment, sections 4.8, 8, 9 and 10 (`docs/member-activation/ASSESSMENT.md`).

| Document | Now | Proposed | Full text |
|---|---|---|---|
| Terms of Service | 1.0-interim | **1.1-interim** | [TERMS-OF-SERVICE.md](TERMS-OF-SERVICE.md) |
| Member Privacy Notice | 1.2-interim | **1.3-interim** | [MEMBER-PRIVACY-NOTICE.md](MEMBER-PRIVACY-NOTICE.md) |
| Community Standards | 1.0-interim | **1.0-interim (no change)** | not drafted |
| Rewards Rules | 1.3-interim | **1.4-interim** | [REWARDS-RULES.md](REWARDS-RULES.md) |

Each draft carries "Effective date: [to be set on publication]". **No economic parameter changes:** no point value, cap, Boost rule, slot, cooldown, qualified view threshold, limit or calculation changes. Section numbers are unchanged in all three, so existing references (for example "Terms section 14") stay valid.

How to read this: **Before** is the current published text, **After** the proposed text. Added words are in the After block only; nothing is removed unless shown.

---

## 1. Terms of Service, 1.0-interim to 1.1-interim

### 1.1 Label and header

Before:
> \> **Interim Early Access Policy v1.0. Not reviewed by legal counsel.**
>
> Version: 1.0-interim | Effective date: November 29, 2026 | Operator: ...

After:
> \> **Interim Early Access Policy v1.1. Not reviewed by legal counsel.**
>
> Version: 1.1-interim | Effective date: [to be set on publication] | Operator: ...

### 1.2 New "What changed" section (after the opening paragraph)

The Terms have had no such section. It is added so the in-app **Updated Splitpost policies** step (`src/app/policyUpdate.tsx`, which shows the bullets of a "What changed" section) has something to show for the Terms.

Before: *(nothing)*

After:
> ## What changed in version 1.1
>
> * **Sample creators:** during early access, Splitpost runs clearly labelled, fictional sample creator accounts that post on a schedule. You can follow and interact with them like any creator. They are not the fake or extra accounts members may not create, and that rule hasn't changed for members (section 6).
> * **Early access balances:** points and simulated earnings from early access don't carry over automatically into any balance that can be redeemed (section 4).
> * **Nothing else changes.**

### 1.3 Section 6, new paragraphs at the end

Before (last paragraph of section 6, unchanged):
> **Not available during early access:** ... We will publish a new version of these documents before turning any of these on.

After (added below it):
> **Sample creators.** During early access, Splitpost runs a small number of sample creator accounts so there is something worth reading from the start. They are fictional: the names, personas and stories are made up, and no real person is behind them. Each one is clearly labelled as a Splitpost-managed sample creator. Splitpost prepares their posts, a person reviews each one, and they are published on a schedule. You can follow them, add them to your Clique, and read, like, comment on, save, share and report their posts, as with any creator. They don't comment, reply or follow anyone. We can pause or retire them at any time.
>
> These accounts are run openly by Splitpost, so they are not the "fake or extra accounts" that section 8 and the Community Standards forbid. Those rules haven't changed: they apply to every member, and you have one account only (section 5).

**Unchanged on purpose:** section 5 ("You have one account only"), section 8 ("create fake or extra accounts") and the Community Standards. The carve-out sits in section 6 and only describes Splitpost's own accounts.

### 1.4 Section 4, last bullet (founder decision F1)

Before:
> * **Taking part creates no entitlement to future payments**, earnings, rewards or a place in any future program. If a real payment program is ever offered, it will need new terms that you choose to accept separately.

After:
> * **Taking part creates no entitlement to future payments**, earnings, rewards or a place in any future program. If a real payment program is ever offered, it will need new terms that you choose to accept separately. Points and simulated earnings from early access don't carry over automatically into any balance that can be redeemed.

F1: pilot points and earnings must not carry over automatically into redeemable launch balances. Section numbering is unchanged.

---

## 2. Member Privacy Notice, 1.2-interim to 1.3-interim

### 2.1 Label and header

Before:
> \> **Interim Early Access Policy v1.2. ...**
>
> Version: 1.2-interim | Effective date: December 5, 2026 | ...

After:
> \> **Interim Early Access Policy v1.3. ...**
>
> Version: 1.3-interim | Effective date: [to be set on publication] | ...

### 2.2 "What changed" section (replaced)

Before:
> ## What changed in version 1.2
>
> * **Followers and Following:** members who can see your profile can see who you follow and who follows you (section 5).
>
> The changes made in version 1.1 are listed in section 11; the 1.1 text is kept on file.

After:
> ## What changed in version 1.3
>
> * **Sample creators:** Splitpost runs clearly labelled, fictional sample creator accounts. Following or interacting with one works as with any creator, and Splitpost, which runs them, sees what a creator sees (section 5).
> * **Registration steps:** we record the stages of joining, such as a link being opened or a confirmation email being sent, without your email address, IP address or device identifier. We keep them for 90 days, then only totals (sections 2, 7 and 10).
> * **Measuring early access:** how members engage with sample creators is measured separately from how they engage with genuine creators (section 3).
>
> The changes made in versions 1.1 and 1.2 are listed in section 11; the earlier texts are kept on file.

### 2.3 Section 2 (What we collect), new paragraph after "Privacy requests and moderation"

Before: *(nothing)*

After:
> **Registration steps:** to find out where joining goes wrong, we record the stages of joining: an invitation or referral link was opened, the sign-up form was submitted, a sign-up was refused (with a short reason code, for example registration paused, no places left, the link's daily limit reached or a required confirmation missing), a confirmation email was sent or sent again, your email was confirmed, a confirmation link expired, your membership was claimed (or refused, with a reason code), and your first steps in the app (finishing setup, first visit to Discover, first follow, first Clique creator, first points). Before your account exists, these stages are linked only by a random session identifier created for that sign-up. Once it exists, the later stages are linked to your account. We don't store your email address, IP address or any device identifier in these records.

Matches the event list in assessment section 4.8 (`ops.registration_events`, implementation item R1.8).

### 2.4 Section 3 (How we use it)

Before:
> * To measure early access, in totals and trends. Splitpost staff see viewing signals only as totals (for example qualified views by format), never as a list of what you viewed.

After:
> * To measure early access, in totals and trends. Splitpost staff see viewing signals only as totals (for example qualified views by format), never as a list of what you viewed. **How members engage with sample creators (section 5) is measured separately from how they engage with genuine creators, so seeded content never inflates the figures we use to judge Splitpost.**
> * **To see where joining goes wrong and fix it, using the registration steps (section 2), in totals by day and by link.**

### 2.5 Section 5 (Who can see what), new bullet after the official account (current line 77)

Before (unchanged):
> * **The official Splitpost account** is run by Splitpost. ... It never earns or gives points.

After (added below it):
> * **Sample creators** are fictional creator accounts run by Splitpost during early access, clearly labelled as Splitpost-managed on their profile and posts. No real person is behind them. Splitpost prepares and schedules their posts. Interacting with one works as with any creator: if you follow one, it appears in your Following list and in its Followers list, and your comments are seen by the members who can see the post. Because Splitpost runs these accounts, Splitpost staff see what any creator would see about its audience, such as its followers, comments and insights in groups. Reading their posts earns points under the Rewards Rules. You can unfollow, mute or block them at any time.

### 2.6 Section 7 (How we protect it)

Before:
> ... Administrative actions, consents and point decisions are recorded. Registration, posting, ...

After:
> ... Administrative actions, consents and point decisions are recorded. **Registration step records can be read only by Splitpost's operators (the founder and Splitpost's own server functions), not by members or creators.** Registration, posting, ...

D7: "founder and service role only".

### 2.7 Section 10 (retention table), new row after "Activity records"

Before: *(no row)*

After:
> | Registration steps (no email address, IP address or device identifier) | 90 days. After that only aggregated counts are kept (for example sign-ups per day or per link), with no session or account identifier |

### 2.8 Section 11 (Changes), new entry

After (added below the 1.2-interim entry):
> **Version 1.3-interim ([to be set on publication]):** adds Splitpost's sample creators (section 5), the registration steps we record and how long we keep them (sections 2, 3, 7 and 10), and separate measurement of engagement with sample creators (section 3).

**Not changed:** section 6 (providers). Funnel events and sample accounts live in the same Supabase database; no new provider.

---

## 3. Rewards Rules, 1.3-interim to 1.4-interim

### 3.1 Label and header

Before:
> \> **Interim Early Access Policy v1.3. ...**
>
> Version: 1.3-interim | Effective date: December 5, 2026 | ...

After:
> \> **Interim Early Access Policy v1.4. ...**
>
> Version: 1.4-interim | Effective date: [to be set on publication] | ...

### 3.2 Read this first, new last bullet (D12 pilot disclosure)

Before (last bullet, unchanged):
> * Nobody pays to join, refer, or earn points.

After (added below it):
> * **Points and earnings during early access are simulated, have no monetary value and cannot be redeemed. They don't carry over automatically into any balance that can be redeemed at launch. Any future redemption would be subject to separate eligibility requirements and the terms that apply at launch.**

Worded as a limit, not a promise. Nothing in the drafts says or implies that pilot balances will convert.

### 3.3 "What changed" section (replaced)

Before:
> ## What changed in version 1.3
>
> * **A qualified view now needs real attention, not a passing glance.** ... (section 5).
> * **Nothing else changes.** Point values, Boost, referrals, slots, limits and simulated rewards are as in version 1.2. Points you already have stay exactly as they are.
>
> The changes of version 1.2 (December 5, 2026), which moved earning to new posts from your Clique, are kept in the archived text.

After:
> ## What changed in version 1.4
>
> * **Sample creators:** points you earn by reading the posts of Splitpost's sample creators are ordinary points, under the same rules as any creator's posts (section 2).
> * **Sample creators' simulated earnings:** sample creators are run by Splitpost and may show simulated creator earnings like any creator (section 9).
> * **Splitpost's own test activity** is kept separate from members' simulated settlements and never changes your share (section 9).
> * **Early access balances:** points and earnings during early access are simulated, have no monetary value and cannot be redeemed, and they don't carry over automatically into a redeemable balance at launch (Read this first, section 11).
> * **Nothing else changes.** Point values, Boost, referrals, slots, the cooldown, qualified views, limits and calculations are as in version 1.3. Points you already have stay exactly as they are.
>
> The changes of versions 1.2 and 1.3 (December 5, 2026), which moved earning to new posts from your Clique and made qualified views need real attention, are kept in the archived texts.

### 3.4 Section 2, new paragraph before "No ordinary limit on these 4 points"

Before: *(nothing; the list of conditions excludes only your own posts, the official account and blocked accounts)*

After:
> **Sample creators.** During early access, Splitpost runs clearly labelled, fictional sample creator accounts (Terms of Service, section 6). Their posts earn under this section exactly like any creator's: the same 4 points, the same Boost (section 3), earning slots (section 4) and reviews (section 6). The points are ordinary Connection Points, and they take part in simulated rewards (section 9) like any others. Sample creators don't earn Connection Points themselves.

D5: genuine members earn normally from sample content. Sample accounts cannot earn points (assessment section 8).

### 3.5 Section 6

Before:
> * **Someone else's decision doesn't cost you points.** If a creator deletes a post or their account, or a post you viewed is later hidden under the Community Standards, points you already earned from it stay yours.

After:
> * **Someone else's decision doesn't cost you points.** If a creator deletes a post or their account, or a post you viewed is later hidden under the Community Standards, points you already earned from it stay yours. **The same applies when Splitpost pauses or retires a sample creator.**

Assessment section 8: retirement revokes access and never reverses members' points.

### 3.6 Section 9, two new bullets after the correction bullet

Before: *(nothing)*

After:
> * **Sample creators** are run by Splitpost and may show simulated creator earnings (the creator's 40%) like any creator. They reach creator qualification only through the same creator goals as any creator, with no special treatment. Like every amount here, they are simulated and nobody is paid. They come from the creator's share, never from the fan pool.
> * **Splitpost's own test activity.** To check that rewards and settlement work, Splitpost may run controlled, synthetic test activity using accounts it controls. That activity is kept separate from members' simulated settlements: it never enters the fan pool members share in, it isn't counted in the measures of genuine activity, and it never changes any member's share.

D5 and implementation item R3.2.

### 3.7 Section 11, first bullet (founder decision F1)

Before:
> * If you delete your account, your points, Clique progress and simulated amounts are cancelled. If early access or a pilot ends, simulated balances end too and don't carry over unless new terms that you accept say so.

After:
> * If you delete your account, your points, Clique progress and simulated amounts are cancelled. If early access or a pilot ends, simulated balances end too. Points and simulated earnings from early access or a pilot don't carry over automatically into any balance that can be redeemed at launch.

F1: pilot points and earnings must not carry over automatically into redeemable launch balances. The old wording ("unless new terms that you accept say so") left room to read it as a possible conversion; the new wording closes it. The same rule appears in Read this first (3.2) and Terms section 4 (1.4).

---

## 4. Community Standards: no change (stays 1.0-interim)

Checked for consistency:

* Item 10 ("fake or extra accounts ... coordinated inauthentic activity") applies to members and stays as is. The Terms carve-out (section 6) explains that Splitpost's labelled sample creators are not such accounts.
* Item 8 ("Impersonation: pretending to be another person, creator, brand or Splitpost") is not engaged: sample creators are fictional, labelled, and impersonate no real person. Content review (D9) bars fabricated credentials and testimonials.
* Reporting, blocking and muting work on sample creators as on anyone (stated in the Terms and Privacy Notice drafts).

Leaving the Standards unchanged means members are not asked to re-accept them.
