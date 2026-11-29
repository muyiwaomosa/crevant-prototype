> **Interim Early Access Policies v1.0. Not reviewed by legal counsel.** This is an operational risk classification, not legal advice. Whether any risk is actually resolved is a legal judgment that nobody qualified has made.

# Counsel questions, reclassified for controlled early access

Source: the 50 questions in `docs/policies/LEGAL-REVIEW-QUESTIONS.md` (counsel package version 3, `docs/policies/COUNSEL-PACKAGE.md`). Those files are unchanged and stay the full package for future professional review. This page only decides what each question means for early access: 25 adults at most, invitations and controlled referrals, advertising off, previews off, waitlist closed, no real money.

**Classes:**
* **(a)** Material risk to resolve before early access. Each says how it is handled for early access, and what stays uncertain.
* **(b)** Needs targeted professional advice before the named feature is turned on.
* **(c)** Deferred until the formal pilot expands or Splitpost commercializes.

**Counts:** (a) 20, (b) 17, (c) 13. Total 50.

## (a) Material risks to resolve before early access (20)

Handled by: **W** interim policy wording, **R** a feature restriction, **C** an existing control. **Residual** points to the last section (U1 to U8).

| Q | Risk | How it is handled for early access | Residual |
|---|---|---|---|
| 1 | Meaningful consent (activity records, referral attribution, integrity checks, commercial preferences) | W: Privacy Notice 2, 3 and 5 describe each use. C: explicit acceptance recorded on the server. R: ad matching not used (advertising off) | U1 |
| 2 | Privacy laws other than federal law (Ontario, and members in other provinces) | Not resolvable by wording. No geographic restriction: the founder decided on Nov 29 that early access isn't limited to Ontario. Jurisdiction points that affect who is invited are listed in `docs/LEGAL-GOVERNANCE.md`, section 7 | U1 |
| 3 | Cross-border processing and provider agreements | W: Privacy Notice 6 lists providers and locations, with F7 to F10 to confirm. Founder confirms each provider's standard data processing terms are accepted | U2 |
| 4 | 18+ self-attestation; what to do on learning of a minor | C: required attestation recorded. W: Terms 5, Privacy 9 (close and delete). R: personal invitations only | U4 |
| 5 | What is kept after deletion, and for how long | W: Privacy Notice 10 states the forms and periods the build implements (ids removed from ledger and activity records, 90-day reports, 30/7-day deletion register, 7-day backups); one limit to confirm (F11) | Resolved by wording, once F11 is set |
| 9 | Telling a referrer that someone joined through their link | C: referrers see counts only. W: Privacy 5 and Rewards 3 say so, including that a small group may allow guessing | Low |
| 10 | Breach notification and records | Procedure in `docs/LEGAL-GOVERNANCE.md` section 5. W: Privacy Notice 7 | U3 |
| 12 | Simulated amounts misleading members | W: every document leads with "simulated" and "no monetary value". C: amounts labelled Simulated in the app; allocation percentages kept off member screens (claims guard) | U5 |
| 13 | Points creating an obligation or expectation of value ("redeemable") | W: Terms 4, Rewards "Read first" and 1 (no value, no entitlement, deletion cancels). R: the label is "Reward-eligible" in the app and the Rewards Rules (founder decision, Nov 29) | U6 |
| 14 | Referral points as a contest or promotional game | R: no prize of value exists and nothing is redeemable. W: Rewards "Read first" | U6 |
| 15 | Fan pool valuation as a lottery | R: free to join, nothing of value to win, no real money, advertising off | U6 |
| 23 | CASL: invitations, referral messages, account emails | C: invitations are one-to-one messages the founder sends to people they know; account emails are sent at the member's request. W: Rewards 3 (share only with adults you know; no spam). Invitation text elements in `docs/LEGAL-GOVERNANCE.md` section 4 | U7 |
| 26 | Scope of the member content licence | W: Terms 9 limits it to within Splitpost, to members who can see the content; previews excluded | Low |
| 31 | Points or pool as a security or investment | R: no money in or out, nothing redeemable, no real revenue shared. W: "not an investment", no "share in success" wording | U6 |
| 32 | Points as stored value or a payment product | R: points can't be bought, transferred or redeemed, and no funds are held | Low |
| 35 | Referrals as pyramid selling or multi-level marketing | R: direct referrals only, no downstream commissions, nobody pays, nothing of value. W: Rewards 3 | U6 |
| 36 | Whether follow, 18+ and verification steps change Q35 | As Q35 | U6 |
| 46 | Statements of compliance or commitments we can't meet | W: no compliance claims; each document labelled "Not reviewed by legal counsel"; texts checked against the build (README section 6) | Founder review only |
| 48 | Which documents need explicit acceptance | All four, by an explicit tick at registration, recorded on the server (publication change pending) | Low |
| 49 | Locked and Unlocked simulated value creating an expectation | W: Rewards 6 (labels on simulated figures; nothing held, owed or paid) | U5, U6 |

## (b) Targeted professional advice before enabling a feature (17)

| Feature | Questions | Stays off until then |
|---|---|---|
| **Public previews** | 27 | `ops.public_preview_settings.enabled` false (activation M7, step 10). A new policy version is also needed |
| **Public waitlist and BL-009** | 50 | Waitlist closed; migrations 20261223000000 and 20261224000000 held |
| **External advertising** (counsel set B and related) | 20, 21 (set B), 6, 7, 8 (ad matching and advertiser reports), 22 (Sponsored label and creator disclosure), 24 (political ads), 25 (faith communities), 39 (tax on real advertiser revenue) | Advertising switch off; no advertiser approved; Advertising Policy stays v0.1 |
| **Real payments, payouts or redemption** | 40, 41, 42, 43, 44, 45 | No payment system exists |

## (c) Deferred until formal pilot expansion or commercialization (13)

| Q | Topic | Interim position |
|---|---|---|
| 11 | Data classification | Labels exist (actual, founder, test, simulated) |
| 16 | Ontario consumer protection rules for internet agreements | Membership is free |
| 17 | Enforceability of disclaimers and dispute terms | Minimal clause, non-waivable rights preserved, no arbitration clause |
| 18 | Changing rules with notice | New versions published; re-acceptance for material changes |
| 19 | Notice when the pilot closes | Terms 12, Rewards 9 |
| 28 | Reposts and moral rights | Reposts are pointers that keep attribution |
| 29 | Copyright notice-and-notice | Terms 10 complaint process |
| 30 | Trademark protection | None needed for 25 invited members |
| 33 | "Fair participation" marketing wording | No marketing during early access |
| 34 | Support Intent obligations | Non-binding, nothing charged (Rewards 8) |
| 37 | Future paid features and referrals | No paid features |
| 38 | Tax on simulated amounts | Nothing is paid |
| 47 | Founder as moderator and appeal reviewer | Disclosed (Community Standards 7); sole-moderator notice in the app |

## Material uncertainties interim policies can't resolve

These remain whatever the documents say. The founder can accept them in writing as residual risk (`docs/LEGAL-GOVERNANCE.md`); accepting them doesn't make Splitpost compliant.

* **U1. Privacy law applies from the first real member.** Real people's personal data is collected from day one. Whether the notice and the sign-up flow give meaningful consent is a legal judgment. Members outside Ontario may bring other provincial privacy laws into play (for example Quebec, British Columbia or Alberta), with their own requirements. The cohort's size doesn't change this.
* **U2. Cross-border transfers and processor terms.** Database and files are in Canada. Supabase Edge Functions run in the region nearest the member, Vercel's configured region and Resend's sending region are in the United States (F7 to F9, Nov 29), so information is processed outside Canada. The three providers' standard data processing terms were read on Nov 29 (`LEGAL-GOVERNANCE.md`, section 5): each applies with the terms of service, notifies breaches without undue delay (Supabase within 48 hours where feasible) and uses standard contractual clauses for transfers. Still open: that Splitpost's accounts are on those standard terms, and Quebec's requirements for communication outside Quebec.
* **U3. Breach obligations.** Reporting, notifying and record-keeping duties after a breach are legal obligations, not policy choices. The federal rules (PIPEDA s. 10.1 and the 24-month record) were verified against the official text on Nov 29. The Quebec, Alberta, British Columbia and GDPR rules couldn't be read from the official sources and are listed as understood, not verified (`LEGAL-GOVERNANCE.md`, section 5).
* **U4. Age assurance.** Members declare that they are at least 18 and have reached the age of majority where they live (wording `adult-v2`, Nov 29); nothing verifies it. A self-declaration can't keep out a minor, or an 18-year-old where the age of majority is 19, who declares falsely, especially through a member's referral link, which the founder doesn't vet. Accepted by the founder as residual risk for early access (`LEGAL-GOVERNANCE.md`, section 7). If Splitpost learns a member hasn't reached the age of majority, the account is closed (Terms; Privacy Notice 9).
* **U5. Simulated earnings under consumer protection and deceptive marketing law.** Dollar amounts, a "fan pool", "Locked" and "Unlocked" can create an impression of real value whatever the disclaimers say. Whether the presentation is misleading depends on the overall impression, which only a qualified review can assess.
* **U6. Points and referrals characterized as a promise, contest, lottery, security or pyramid.** No money, no redemption and the "Reward-eligible" label lower the risk, but an estimated dollar value and the largest award going to referrals keep a characterization risk open, especially if redemption is ever introduced.
* **U7. CASL.** Whether invitation messages and member-shared referral links (where the referrer earns points) are commercial electronic messages, and which consent, identification and unsubscribe rules apply, is unanswered.
* **U8. Enforceability of the interim terms.** Unreviewed terms may not protect Splitpost as intended (for example the disclaimer, governing law and changes clauses).
