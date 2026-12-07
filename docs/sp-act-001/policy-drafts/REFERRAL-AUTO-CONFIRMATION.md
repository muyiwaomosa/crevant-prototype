# Automatic referral confirmation: Rewards Rules wording (DRAFT)

**Status: draft for founder approval. Nothing here is published.** The published text (`docs/policies/interim-1.0/REWARDS-RULES.md`, 1.3-interim) and the pending 1.4-interim draft (`REWARDS-RULES.md` in this folder) are unchanged, and so are their versions. Policy publication is reserved to the founder, under rule 6 of `docs/RELEASE-GOVERNANCE.md` (publish and require in the same sitting). Not reviewed by legal counsel.

Why: migration `20270124300000_referral_auto_confirm.sql` can confirm a qualified referral automatically when every eligibility and integrity check passes, behind the founder switch `referral_auto_confirm` (created off). A referral with a concern still waits for a person at Splitpost. Today's wording says every qualified referral is approved after a review. The text should change before, or in the same sitting as, the founder turns the switch on.

No economic parameter changes: 10 points per qualified referral, no daily, weekly or monthly limit, one award per person who joins, the same qualification steps, the same pool eligibility.

## Rewards Rules, section 7 (Referrals)

Same sentence in 1.3-interim (published, line 89) and the 1.4-interim draft (line 95).

**Current:**

> A referral **qualifies** when a person joins through your personal link, confirms they are 18 or older, verifies their email, and their own first follow is a creator other than you, and Splitpost approves it after a review. A qualified referral earns **10 points**. There is no daily, weekly or monthly limit: every legitimate qualified referral earns.

**Proposed:**

> A referral **qualifies** when a person joins through your personal link, confirms they are 18 or older, verifies their email, and their own first follow is a creator other than you. A qualified referral earns **10 points**, confirmed as soon as it qualifies when Splitpost's checks find nothing to look into; if they do (for example signs of a self-referral or a second account, an account that has been removed or suspended, or documents not accepted), a person at Splitpost reviews it first and confirms or declines it. Referrals involving Splitpost's founder follow the same rules; if one is kept for review, the founder cannot approve it through the ordinary review, and approving it needs a separate approval with a written justification that is kept on record. There is no daily, weekly or monthly limit: every legitimate qualified referral earns, and how many people join through your link is never on its own a reason for a review.

(Founder decision D1: being the founder is not itself a reason for a review, so the founder's referrals confirm automatically when nothing is flagged; the added sentence states the conflict-of-interest control on the ones that are flagged.)

## Rewards Rules, section 6 (Reviews, holds and reversals)

Same sentence in 1.3-interim (line 80) and the 1.4-interim draft (line 86).

**Current:**

> Points on hold are shown as pending with a review date, for up to 7 days. A person at Splitpost releases or declines them with a reason; no automatic decision is made about you. Points that are released count from then on.

**Proposed:**

> Points on hold are shown as pending with a review date, for up to 7 days. A person at Splitpost releases or declines them with a reason; nothing is declined or reversed by an automatic decision. Points that are released count from then on.

(The current "no automatic decision is made about you" would no longer be literally true once a referral can be confirmed automatically. Only confirmation is automatic; declining stays a person's decision.)

## Version note

If both changes go into 1.4-interim, its "What changed in version 1.4" list gains:

> * **Referrals:** a qualified referral is confirmed as soon as it qualifies unless Splitpost's checks find something to look into; then a person reviews it first (section 7). The 10 points and the absence of limits are unchanged.

and "Nothing else changes" stays as it is apart from referrals. If 1.4-interim is published first, the same changes make 1.5-interim.

## In-app wording to change when the Rules are published (not changed now)

These repeat the current rule; they change with the publication, not before (the switch stays off until then):

| File | Current | Proposed |
|---|---|---|
| `src/app/connection.tsx` (legacy rule text) | "and every qualified referral is reviewed by Splitpost before its points are awarded" | "and its points are confirmed once it qualifies, after a review only when Splitpost's checks find something to look into" |
| `src/app/connection.tsx` (`referralRuleConsolidated`) | "completes the qualification steps and Splitpost reviews it;" | "completes the qualification steps (Splitpost reviews it first only when its checks find something to look into);" |
| `src/app/progression.tsx` (`qualified_referrals`) | "..., approved after a review." | "..., confirmed once it qualifies (after a review when Splitpost's checks raise a concern)." |
| `src/app/pointsCopy.ts` | "A referral is pending review" | unchanged (still true for referrals kept for review) |

## Not changed

* `docs/policies/REWARDS-RULES-DRAFT.md` (the counsel draft): "We may hold a referral for review before recognizing it, and investigate patterns that suggest fake accounts, coordinated activity or self-referral." Still accurate.
* Member Privacy Notice: the check that two accounts share a mailbox reads email addresses Splitpost already holds, for the purpose it already names ("preventing fake accounts, self-referrals and abuse", 1.2-interim, section 3, "How we use it"). Nothing new is collected or kept: only the reason code is recorded. The founder may still want counsel to confirm no notice change is needed.
