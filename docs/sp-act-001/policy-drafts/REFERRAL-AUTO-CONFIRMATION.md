# Rewards Rules amendment: automatic referral confirmation and video playback speed (DRAFT)

**Status: draft for founder approval. Nothing here is published.** The published text is
`docs/policies/interim-1.0/REWARDS-RULES.md`, **1.4-interim, effective December 8, 2026**, and it is unchanged. Policy
publication is reserved to the founder, under rule 6 of `docs/RELEASE-GOVERNANCE.md` (publish and require in the same
sitting). Not reviewed by legal counsel. Refreshed December 11, 2026 against the published 1.4-interim (the first draft
was written against 1.3-interim; the referral and hold sentences are word for word the same in 1.4-interim).

Why:

* **Referrals.** Migration `20270124300000_referral_auto_confirm.sql` (applied on member Production, switch
  `referral_auto_confirm` off) confirms a qualified referral automatically when every eligibility and integrity check
  passes. A referral with a concern still waits for a person at Splitpost. Today's wording says every qualified referral
  is approved after a review, so the text must change before, or in the same sitting as, the switch is turned on.
* **Video speed (PTS-2).** Migration `20270126800000_pts2_video_attention.sql` (held, not on Production) counts video
  watched at up to 2x like video at normal speed. Faster playback is not counted. That limit is new and members should
  be told about it. Publish this sentence only with, or after, that migration reaches member Production.

No economic parameter changes: 10 points per qualified referral, no daily, weekly or monthly limit, one award per person
who joins, the same qualification steps, the same pool eligibility, the same video threshold (half of the video, 5 to
30 seconds).

## 1. Section 7 (Referrals), first paragraph

**Current (1.4-interim, line 95):**

> A referral **qualifies** when a person joins through your personal link, confirms they are 18 or older, verifies their email, and their own first follow is a creator other than you, and Splitpost approves it after a review. A qualified referral earns **10 points**. There is no daily, weekly or monthly limit: every legitimate qualified referral earns.

**Proposed:**

> A referral **qualifies** when a person joins through your personal link, confirms they are 18 or older, verifies their email, and their own first follow is a creator other than you. A qualified referral earns **10 points**, confirmed as soon as it qualifies when Splitpost's checks find nothing to look into; if they do (for example signs of a self-referral or a second account, an account that has been removed or suspended, or documents not accepted), a person at Splitpost reviews it first and confirms or declines it. Referrals involving Splitpost's founder follow the same rules; if one is kept for review, the founder cannot approve it through the ordinary review, and approving it needs a separate approval with a written justification that is kept on record. There is no daily, weekly or monthly limit: every legitimate qualified referral earns, and how many people join through your link is never on its own a reason for a review.

(Founder decision D1: being the founder is not itself a reason for a review, so the founder's referrals confirm
automatically when nothing is flagged; the added sentence states the conflict-of-interest control on the ones that are.)

## 2. Section 6 (Reviews, holds and reversals), second bullet

**Current (1.4-interim, line 86):**

> Points on hold are shown as pending with a review date, for up to 7 days. A person at Splitpost releases or declines them with a reason; no automatic decision is made about you. Points that are released count from then on.

**Proposed:**

> Points on hold are not in your balance. They are shown in your points activity as under review, for up to 7 days. A person at Splitpost releases or declines them with a reason; nothing is declined or reversed by an automatic decision. Points that are released count from then on.

Two changes, each matching what the product now does:

* "nothing is declined or reversed by an automatic decision" replaces "no automatic decision is made about you", which
  would no longer be literally true once a referral can be confirmed automatically. Only confirmation is automatic;
  declining stays a person's decision. The hold that ends on its own after its review period, without a finding, is a
  release, which this wording allows.
* "not in your balance ... shown in your points activity as under review" replaces "shown as pending with a review
  date". Since PTS-1 (PR 289, on Staging) the points chip and sheet show confirmed points only, and a held award appears
  in points activity as "Under review · not in your balance yet" (a held referral: "Referral being verified · not in
  your balance yet"), without a review date. Publish this sentence when PTS-1 reaches member Production; until then the
  current wording still describes member Production.

## 3. Section 5 (Qualified views), a new bullet after the second (only with PTS-2 on member Production)

**Current:** no sentence about playback speed.

**Proposed, added after "The app reports when the post was visible; Splitpost's server decides. ...":**

> * Watching a video faster, up to twice its normal speed, counts the same as watching it at normal speed. Video played faster than that doesn't count toward a qualified view, and is never treated as suspicious.

## 4. Version note

The next Rewards Rules version gains in its "What changed" list:

> * **Referrals:** a qualified referral is confirmed as soon as it qualifies unless Splitpost's checks find something to look into; then a person reviews it first (section 7). The 10 points and the absence of limits are unchanged.
> * **Video speed:** watching a video at up to twice its normal speed counts the same as normal speed (section 5).
> * **Points on hold:** held points are shown in your points activity as under review, not in your balance (section 6).

Numbering: 1.5-interim is the wording already approved for SP-UX-002 v1.3 (Community Champions and feedback recognition,
decision register item 4), which is not published. If these changes are published in the same sitting as that wording,
they join 1.5-interim. If they are published first, they are 1.5-interim and the v1.3 wording becomes 1.6-interim. Leave
the video bullet out of whichever version is published before PTS-2 reaches member Production.

**Numbering update (December 16, 2026, SP-PRODUCT-004A, founder decision Q1):** 1.5-interim now goes to the 25-creator Clique limit (SP-PRODUCT-004A), and the SP-UX-002 v1.3 wording is renumbered 1.6-interim. These changes take the next free Rewards Rules version when they are published.

## 5. In-app wording to change when the Rules are published (not changed now)

These repeat the current rule. They change in the same sitting as the publication, not before (the switch stays off
until then). Checked against main on December 11, 2026.

| File | Current | Proposed |
|---|---|---|
| `src/app/connection.tsx` (legacy rule text, line 1127) | "and every qualified referral is reviewed by Splitpost before its points are awarded" | "and its points are confirmed once it qualifies, after a review only when Splitpost's checks find something to look into" |
| `src/app/connection.tsx` (`referralRuleConsolidated`, line 1158) | "completes the qualification steps and Splitpost reviews it;" | "completes the qualification steps (Splitpost reviews it first only when its checks find something to look into);" |
| `src/app/progression.tsx` (`qualified_referrals`, line 58) | "..., approved after a review." | "..., confirmed once it qualifies (after a review when Splitpost's checks raise a concern)." |
| `src/app/pointsCopy.ts` | "A referral is pending review" | unchanged (still true for referrals kept for review) |
| `src/app/loyaltyCopy.ts` (PTS-1, PR 289) | "Referral being verified · not in your balance yet" | unchanged (true for a referral kept for review; a confirmed one is in the balance) |

## Not changed

* `docs/policies/REWARDS-RULES-DRAFT.md` (the counsel draft): "We may hold a referral for review before recognizing it,
  and investigate patterns that suggest fake accounts, coordinated activity or self-referral." Still accurate.
* Section 6's first bullet ("one strong signal (for example automation, artificial playback, ...)"): still accurate.
  Under PTS-2 a single anomalous video session earns nothing for that session only; repeated anomalies are the strong
  signal.
* Member Privacy Notice: the check that two accounts share a mailbox reads email addresses Splitpost already holds, for
  the purpose it already names ("preventing fake accounts, self-referrals and abuse", section 3). Nothing new is
  collected or kept: only the reason code is recorded. PTS-2 receives the playback speed with each reported stretch but does
  not store it: it keeps, per video session, the total real time the playback took and, for a refused session, the
  numbers behind the refusal. Section 3 already covers this ("the server checks them against the real time that passed
  ... a reason code when a report is refused"). The founder may still want counsel to confirm no notice change is
  needed.
