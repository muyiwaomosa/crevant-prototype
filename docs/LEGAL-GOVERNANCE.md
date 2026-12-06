# Legal governance for controlled early access

Status: **decided by the founder on November 29, 2026 (section 7).** Controlled early access is authorized under the conditions recorded there. This is a governance record, not legal advice. Nobody qualified has reviewed the interim policies, and founder approval doesn't establish legal compliance.

## 1. The approach

Splitpost is at product and business model validation. For **controlled early access** only, the founder proposes proportionate, risk-based legal governance: comprehensive paid legal review is deferred, provided material legal risks are identified and addressed (by interim policy wording, feature restrictions or existing controls) and those that can't be are accepted in writing as residual risk.

* Policies: **Interim Early Access Policies v1.0** (`docs/policies/interim-1.0/`, version `1.0-interim`), labelled "Not reviewed by legal counsel".
* Risk classification: `docs/policies/interim-1.0/QUESTION-CLASSIFICATION.md` (50 questions in classes a, b and c, and uncertainties U1 to U8).
* The full legal review package (`docs/policies/COUNSEL-PACKAGE.md` version 3, `LEGAL-REVIEW-QUESTIONS.md` and the v0.1 drafts) is kept unchanged for future professional review.

## 2. Conditions (all must hold, or early access pauses)

1. At most **25** registrations at a time (`total_cap` = registrations + 25), at most 10 a day and 2 a day per member's link.
2. Adults only: at least 18 and the age of majority where the member lives, declared at registration (wording `adult-v2`), with a verified email.
3. Entry by personal invitation or controlled referral only. The public waitlist stays closed.
4. Membership is free. No real payments, deposits, withdrawals or monetary redemption.
5. Earnings are simulated; points have no monetary value; no entitlement to future payments.
6. No external advertising campaigns (Advertising switch off); no downstream referral commissions.
7. Public previews off.
8. Explicit acceptance of all four interim policies at registration, recorded on the server (member, versions, time).
9. Privacy requests, account deletion (with the deletion register), blocking, reporting, moderation with notices and appeals, and audit records stay on.

## 3. Deferred, and what triggers a reassessment or targeted review

Comprehensive paid legal review is deferred. Governance stays proportionate and risk based (founder decision, Nov 29). Each trigger below needs one of two things **before** it happens:

* **Reassessment:** a documented risk reassessment by the founder. Update the question classification and the residual uncertainties for the change, record the decision (dated) in section 7, and, where it changes what members agree to, publish a new policy version for members to accept. Professional review is commissioned only if the reassessment finds a material legal risk that can't be handled by wording, a restriction or an existing control.
* **Targeted review:** qualified professional advice on the named questions only. No paid service is commissioned without the founder's authorization.

| Trigger | Needs | Questions |
|---|---|---|
| Raising the cap above 25 registrations | Reassessment | Class (a), U1 to U8, and the jurisdiction points in section 7 |
| The formal 60-day pilot | Reassessment | Class (a) and (c) as they apply |
| Admitting a member where a jurisdiction point applies (section 7) | Reassessment for that member, before inviting them | The point concerned |
| Real payments, payouts, redemption or paid support | **Targeted review** | 40 to 45, and 13 to 15, 31, 32, 35 again |
| Any external advertiser or campaign (turning Advertising on) | **Targeted review** | Set B (20, 21), 6, 7, 8, 22, 24, 25, 39 |
| Public previews (turning the project switch on) | Targeted review | 27 |
| The public waitlist or BL-009 invitations | Targeted review | 50, 23 |
| Showing the allocation percentages to members, or marketing the economic model | Reassessment | 12, 33 |
| A minor is found to have joined, a privacy complaint, a regulator contact or a significant breach | As the event requires; targeted review if the risk is material | As the event requires |

## 4. Invitation messages (founder practice)

Send each invitation yourself, one to one, to an adult you know. Include: who it's from and that it's for Splitpost; a contact address; that it's an invitation to a free, experimental early access with simulated earnings; and that they can tell you not to contact them again, which you then respect. Don't send bulk messages. Whether this meets CASL is uncertain (U7).

## 5. Breach response (interim procedure)

1. Contain it, and record it the same day: what happened, when, what data and whose, and what was done. **Keep a record of every breach, including minor ones, for at least 24 months** after the day it was determined to have occurred (PIPEDA s. 10.3; Breach of Security Safeguards Regulations, s. 6, verified below).
2. Assess whether it creates a real risk of significant harm to anyone.
3. If it does, **as soon as feasible**: report it to the Office of the Privacy Commissioner of Canada, notify affected members, and tell any organization that can reduce the harm (PIPEDA s. 10.1).
4. Check the extra rules for where the affected members live (table below), and apply any that are stricter.
5. Pause registration while assessing (`docs/EARLY-ACCESS-ACTIVATION.md`, section d), and treat it as a reassessment trigger (section 3).

### Breach reporting and record retention, by law

Read on Nov 29, 2026 from the official text where marked. **NOT VERIFIED** means the official source couldn't be read from this environment; the obligation is listed as understood, not resolved.

| Law | Report and notify | Records | Status |
|---|---|---|---|
| Canada, PIPEDA (all members' data; Splitpost is in Ontario) | Report to the Privacy Commissioner, and notify the individual, of a breach where "it is reasonable in the circumstances to believe that the breach creates a real risk of significant harm to an individual", "as soon as feasible after the organization determines that the breach has occurred" (s. 10.1) | "maintain a record of every breach of security safeguards for 24 months after the day on which the organization determines that the breach has occurred" (Regulations SOR/2018-64, s. 6) | **Verified** (laws-lois.justice.gc.ca) |
| Quebec, private sector Act (Law 25) (Quebec members) | Understood: notify the Commission d'accès à l'information and the persons concerned of a confidentiality incident presenting a risk of serious injury, promptly | Understood: keep a register of all confidentiality incidents, for a period set by regulation | **NOT VERIFIED** (legisquebec.gouv.qc.ca refuses automated access) |
| Alberta, PIPA (Alberta members) | Understood: notify the Alberta Information and Privacy Commissioner without unreasonable delay of a loss, unauthorized access or disclosure where a reasonable person would consider there is a real risk of significant harm | Not established | **NOT VERIFIED** (oipc.ab.ca not reachable from here) |
| British Columbia, PIPA (BC members) | Understood: no mandatory private sector breach notification | Not established | **NOT VERIFIED** |
| EU and UK GDPR (members in the EU or UK) | Understood: notify the supervisory authority within 72 hours where the breach is likely to result in a risk, and the individuals where the risk is high (Art. 33, 34) | Understood: document every breach (Art. 33(5)) | **NOT VERIFIED** (eur-lex.europa.eu refuses automated access) |

### Provider data processing terms

Read on Nov 29, 2026 from each provider's published terms. All three take effect with the provider's terms of service; none needs a separate signature.

| Provider | Terms | Takes effect | Breach notice to Splitpost | International transfers | End of service | Sub-processors |
|---|---|---|---|---|---|---|
| Supabase | DPA, "Version 1, August 1, 2026" (supabase.com/legal/dpa) | "supplements and forms part of the Supabase Terms of Service"; effective with the agreement | "without undue delay, and where feasible, within forty-eight (48) hours" of becoming aware of a Security Incident (defined as "a confirmed breach of security") | EU SCCs incorporated ("acceptance of the Agreement shall have the same effect as signing the SCCs"), with UK and Swiss addenda | Copy on request within 30 days of expiry, then deletion | supabase.com/legal/subprocessors; 30 days' notice of changes to subscribers |
| Vercel | Data Processing Addendum, last updated March 17, 2026, effective March 31, 2026 (vercel.com/legal/dpa) | "forms part of the Agreement" | "upon becoming aware of a confirmed Security Incident, Vercel will notify Customer without undue delay unless prohibited by applicable law", to the extent required by applicable law; no fixed hours | SCCs and UK IDTA. Canada schedule: Vercel's sub-processors "are third parties under the PIPEDA" bound by "a written contract that includes terms substantially similar to this Addendum" | Customer may delete or export at any time while using the service | security.vercel.com |
| Resend | DPA (resend.com/legal/dpa) | "entered into as of the effective date ... of the applicable customer's ... acceptance of the Terms" | "In the event of a Personal Data Breach, Company shall, without undue delay, inform Customer"; no fixed hours | EU and UK SCCs | "at Customer's choice, Company shall return or delete Customer's Personal Data" | resend.com/legal/subprocessors (last update November 5, 2026; all listed in the USA, including AWS for sending) |

**Not verified:** that the Splitpost accounts with each provider are on these standard terms (no separate agreement was checked), and whether any provider's terms meet Quebec's requirements for communicating personal information outside Quebec (section 7, point 1).

## 6. Owner

The founder owns these decisions, the conditions and the residual risks. Record every change of condition or trigger in section 7.

## 7. Founder's decision

| Date | Decision | Founder |
|---|---|---|
| 2026-11-29 | I approve the four Interim Early Access Policies, version 1.0-interim, and their associated member acceptance wording (`policies-v1`: "I have read and agree to the Terms of Service, the Community Standards and the Rewards Rules, and I have read the Member Privacy Notice."). | Founder (written, Nov 29) |
| 2026-11-29 | I approve the recommended risk treatments for U1 to U8, the jurisdiction-specific obligations, and the CAPTCHA and password configuration, subject to verification of outstanding applicable legal and technical requirements before admitting affected members. | Founder (written, Nov 29) |
| 2026-11-29 | I accept the residual risks of conducting a limited, invitation-only product validation exercise using interim policies that have not been professionally reviewed. This approval does not waive applicable legal obligations. | Founder (written, Nov 29) |
| | Decisions on the class (a) options (Q13: the label is "Reward-eligible", founder decision Nov 29; Q2: no geographic restriction, founder decision Nov 29): | |
| 2026-11-29 | Early access is not limited to Ontario; no residency restriction is introduced. The approved safeguards stay. The interim policies don't override applicable law. | Founder (written instruction) |
| 2026-11-29 | **I authorize controlled early-access activation** on these conditions: at most 25 new members; at most 10 registrations a day; at most 2 registrations per member referral link a day; adults only, meeting applicable age-of-majority requirements; invitation and referral access only; the full approved core member experience; simulated earnings only, with no monetary entitlement; real payments, external advertising, public previews, the public waitlist and unrestricted registration stay disabled; no blanket geographical restriction, with applicable jurisdiction requirements assessed before admitting affected members. Invitations are sent progressively and privately; the cohort need not be named before technical activation. The formal pilot stays separate, and its measurement baseline (`ops.set_pilot_start`) stays unset. No feature development, scope expansion or paid professional services are authorized. | Founder (written, Nov 29) |
| 2026-11-29 | I approve this amendment: the registration age declaration and Terms sections 2 and 5 require members to be at least 18 years old and to have reached the legal age of majority in their jurisdiction of residence (declaration wording `adult-v2`). The version stays 1.0-interim, provided nobody has accepted the previous wording. Member referrals stay part of early access; the limits stay 25 in total, 10 a day and 2 per member referral link a day. | Founder (written, Nov 29) |
| 2026-11-29 | Residual risk recorded: age is self-declared, with no date of birth or ID check. A minor, or an 18-year-old where the age of majority is 19, can join by declaring falsely, most likely through a member's referral link, which the founder doesn't vet (U4). Mitigations: the declaration is required and recorded with its wording; adults only in every policy; a member found not to qualify is closed (Terms; Privacy Notice 9); invitations are personal. | Founder (accepted with the amendment, Nov 29) |
| 2026-12-05 | **Policy update (A1).** I approve publication of Rewards Rules 1.2-interim and Member Privacy Notice 1.1-interim (PR #217), effective December 5, 2026, the day of the coordinated activation. They describe Clique loyalty, the consolidated Connection Points, viewing signals, what matters to you, creator profiles and Discover For you as built. They stay interim and not reviewed by legal counsel. | Founder (written, Dec 5) |
| 2026-12-05 | **Reassessment for the formal 60-day pilot (section 3 trigger; A2).** Splitpost is a proof of concept validating the product, the experience and the business model through actual use. Comprehensive legal review and paid legal services stay deferred; this proportionate, risk-based approach and the interim policies are retained. The section 2 conditions are unchanged: at most 25 places to start, 10 registrations a day and 2 a day per member's link; adults only (`adult-v2`) with a verified email; invitation and member referral only; free; points and earnings simulated, with no monetary entitlement; real payments, advertising, paid AI, public previews and the public waitlist off. The pilot's new processing is disclosed in Privacy Notice 1.1, with separate, default-off consent for sensitive areas. Privacy, security, moderation, reporting, appeals, deletion and audit controls stay on. No material legal risk was found that wording, a restriction or an existing control can't handle, so no professional review is commissioned. No new blanket geographical restriction: the jurisdiction points below stay assessed per invitee before inviting, as decided Nov 29. | Founder (written, Dec 5) |
| 2026-12-05 | **Activation (A3 to A5).** Coordinated Wave 1 and Wave 2 activation on member Production approved; the official account and its welcome post approved; controlled external onboarding approved, starting with 25 places after the Production smoke test, which is when the formal pilot starts (`ops.set_pilot_start`). | Founder (written, Dec 5) |
| 2026-12-05 | **Recovery (A6).** A backup restore drill is completed in parallel, without affecting Production (restore into a separate project); launch does not wait for it. | Founder (written, Dec 5) |
| 2026-12-06 | **Registration capacity (SP-ACT-001, D2).** The expanded registration settings stay in place: total cap 103, 50 registrations a day, 25 a day per member's link, replacing the 25 places, 10 a day and 2 a day per link recorded on December 5. This is the section 3 reassessment for the change, on three conditions: (1) the current registration count is verified with the read-only query in `docs/member-activation/RECONCILIATION.md` section 2, and the result recorded here; (2) the risks are documented in `docs/sp-act-001/DECISIONS.md` (D2) and the other section 2 conditions are unchanged (adults only with a verified email, invitation and member referral only, free, simulated points with no monetary value, real payments, advertising, redemption and paid AI off); (3) applicable legal obligations still apply per invitee, including the jurisdiction points below. Splitpost-managed sample creator accounts never use registration places. | Founder (written, Dec 6) |
| | Registration count verification for D2: **pending** (founder runs the read-only query; result to be recorded here). | |

**Jurisdiction points that affect who is invited** (Nov 29). No geographic restriction applies, and none is introduced without the founder's approval. The interim texts were written for Canadian federal law and Ontario; they don't override the law where a member lives. None of these needs code. Check each invitee against them when naming the cohort (M8).

1. **Quebec.** The Charter of the French Language requires contracts of adhesion, such as the Terms, to be given in French first. The interim texts are English only. Quebec's private sector privacy law (Law 25) also requires the name or title and contact of the person in charge of personal information to be published, and an assessment before personal information is communicated outside Quebec (Vercel, Resend and possibly Edge Functions, F7 to F9). For a Quebec invitee, this is a known gap until French versions exist and these are handled.
2. **Age of majority.** It is 19 in British Columbia, New Brunswick, Nova Scotia, Newfoundland and Labrador, Yukon, the Northwest Territories and Nunavut. Since Nov 29 the Terms and the registration declaration require the age of majority where the member lives (`adult-v2`). It is self-declared (U4).
3. **Outside Canada.** An invitee in the EU or the UK brings in the GDPR or UK GDPR (lawful bases, a representative, transfer rules), which the interim notice doesn't address. Other countries can have similar rules; check any other country an invitee lives in.
4. **Invitations by email (CASL, U7).** A personal invitation sent by the founder to someone with a personal or family relationship is generally exempt; otherwise consent is needed. Send invitations personally, and only to people you know.

Not admission-blocking: Alberta's and British Columbia's private sector privacy laws are close to the federal law. Alberta also requires a breach with a real risk of significant harm to be reported to its commissioner; follow that if a breach involves an Alberta member.
