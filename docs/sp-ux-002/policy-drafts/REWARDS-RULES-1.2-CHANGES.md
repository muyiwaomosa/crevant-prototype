# Rewards Rules 1.2 (DRAFT): clause-by-clause changes from 1.1

**Status: draft for founder review, December 1, 2026. Not published, not
approved, not reviewed by legal counsel.** Nothing in `docs/policies/**`
changes until the founder approves the text and it is issued through the
re-acceptance mechanism (`20261231200000`).

* **Base:** `docs/policies/interim-1.0/REWARDS-RULES.md`, Version 1.1-interim,
  effective November 29, 2026 (1.0 is in `archive/REWARDS-RULES-1.0-interim.md`).
* **Proposed:** [REWARDS-RULES-1.2-DRAFT.md](REWARDS-RULES-1.2-DRAFT.md).
* **Sources:** founder decisions of December 1 (gam2-v2, pilot observation,
  unified economy, D11); `docs/sp-ux-002/pilot-caps-assessment.md` (limits
  text at Rules lines 35, 46 and section 11); `docs/sp-ux-002/SP-UX-002.md`
  section 5a and decisions 9 to 15; `docs/SP-UX-001.md` D4/D11 and UX-18.

Markers: **[NEW]** clause added; **[CHANGED]** wording changed; **[UNCHANGED]**
kept word for word. **[COUNSEL]** flags a point for legal review. Line
numbers refer to the 1.1 file.

## 1. Clause-by-clause comparison

| # | Clause | Status | 1.1 text (old) | 1.2 text (new) | Reason |
|---|---|---|---|---|---|
| R1 | Label line (l.1) | **[CHANGED]** | Interim Early Access Policy v1.1. Not reviewed by legal counsel. | Interim Early Access Policy v1.2. Not reviewed by legal counsel. | New version. The DRAFT box above it is removed on drop-in. |
| R2 | Version line (l.5) | **[CHANGED]** | Version: 1.1-interim \| Effective date: November 29, 2026 | Version: 1.2-interim (DRAFT) \| Effective date: [Effective date] | New version. "(DRAFT)" and the `[Effective date]` placeholder keep `policyHeader`/`hasPlaceholders` (`src/public/policies/registry.ts`) from treating the draft as publishable. Both are replaced on drop-in. |
| R3 | Read this first (l.7 to 14) | **[UNCHANGED]** | All six bullets, including "no monetary value" and "no entitlement to future payments". | Same. | Founder: keep every "no entitlement" disclosure. |
| R4 | What changed in version 1.1 (l.16 to 23) | **[CHANGED]**, replaced | The six 1.1 bullets (one kind of point, new table, Clique ×5, referral 20, 2,500 target, nothing converted). | "What changed in version 1.2": seven bullets (pilot limits not applied; per-creator limit stays with other safeguards; repost undo reversal; prospective changes with notice; fixed pool, lower value per point; unchanged values, likes 0, messages never earn; nothing converted). | The re-acceptance screen (`src/app/policyUpdate.tsx`, `whatChanged`) shows the bullets of the first "What changed" section, so it must describe 1.2. The 1.1 list stays in the archived 1.1 text. |
| R5 | §1, third bullet (l.31) | **[CHANGED]** | Every entry in your history names the rule version it was given under. | ... Points given under these rules (version 1.2) carry the rule version **gam2-v2**. | Founder: Rules 1.2 = gam2-v2, so a member can tell which ledger entries were earned under the pilot terms (pilot-caps D3). |
| R6 | §2 table header (l.35) | **[CHANGED]** | Rewarded a day | Daily count (not applied during the pilot, except referrals) | Founder: per-action counts are observation only during the pilot. Values 5/5/5/3/3/2 kept as the shadow reference (gam2-v2 identical to gam2-v1). The referral count stays enforced (pilot-caps row 4). |
| R7 | §2 table, points columns | **[UNCHANGED]** | 2/3/3/5/5/20, ×5 in Clique. | Same. | Founder: point values unchanged. |
| R8 | §2 table, zero row (l.43) | **[CHANGED]** | Liking a post, publishing a post, following, joining a Clique, opening a post, viewing or clicking an ad | ... , sending a private message | Founder: private messages (if introduced) never earn. Likes stay 0. |
| R9 | §2 Clique bullet (l.45) | **[UNCHANGED]** | ×5 after 24 hours continuous. | Same. | Founder: multiplier and 24-hour rule unchanged. |
| R10 | §2 Daily limits (l.46) | **[CHANGED]**, rewritten as five sub-bullets | **Daily limits.** You can earn at most **200 points a day**, and at most **100 points a day** from one creator's content. After a limit, you can keep taking part; it just doesn't earn points that day. Limits reset each day (Toronto time). | (a) One creator: 100 a day, applies during the pilot. (b) Outside the pilot 200 a day and the per-activity counts; during the 60-day pilot ([dates]) neither applies to saves, comments, videos, reposts and shares; referral count still applies. (c) After a limit that applies ... reset each day (Toronto time). (d) Other safeguards unchanged: hourly action limits, "What never earns", referral review, reviews, holds and moderation. (e) Bringing limits back or changing them follows §11. | Founder decisions: 200 total and per-action counts observation only; 100 per creator enforced; hourly limits, eligibility, duplicates, self-engagement, referral verification and budget, holds and moderation stay. Hourly limits were never in the Rules; naming them (without numbers) tells members what still limits volume. **[COUNSEL]** pilot dates are placeholders. |
| R11 | §2 Shares (l.47) | **[UNCHANGED]** | Verified share earns once on downstream engagement. | Same. | No change. |
| R12 | §2 What never earns (l.48 to 51) | **[CHANGED]**, one bullet added | Own content; once per activity; same comment text once in 7 days. | Same three, plus: "Private messages, if Splitpost adds them, never earn points." | Founder: messages never earn. (No messaging exists today; a new earning action needs a migration, pilot-caps section 2.) |
| R13 | §2 Undoing a repost | **[NEW]** | (none; 1.1 says only "undoing and redoing never earns again", and today undo keeps the points) | If you undo a repost before its points are settled (section 5), its points are removed, including points under review. Once they're settled, they stay. Reposting the same post again never earns a second time. Points for a share outside Splitpost aren't affected. | D11 (SP-UX-001 UX-18, option B), effective with the next policy revision. "Including points under review" follows the D11 edge case "undo while on hold: reversed, hold closed". External shares can't be undone, so their verified award is excluded. **[COUNSEL]** confirm a reversal of unsettled points is acceptable as a stated rule. |
| R14 | §2 Points under review, Removed content (l.52, 53) | **[UNCHANGED]** | | | |
| R15 | §3 Watching a video through | **[UNCHANGED]** | | | |
| R16 | §4 Referrals | **[UNCHANGED]** | | | Referral verification, daily count and budget stay enforced. |
| R17 | §5 first bullet (l.76) | **[UNCHANGED]** | Pool shared across unsettled points; dynamic value; points under review left out. | Same. | Founder: dynamic point valuation, points under review excluded. Already stated. |
| R18 | §5 The pool is fixed | **[NEW]** | (none) | **The pool is fixed.** It doesn't grow when members earn more points. When more points take part, for example during the pilot without daily limits, each point is worth less. | Founder: pool fixed. Plain disclosure of dilution: with limits off, casual members' simulated share falls (pilot-caps section 5: about 43% in the illustrative model). |
| R19 | §5 During the pilot | **[NEW]** | (none) | **During the pilot,** the monthly rewards are simulated fan rewards only. Settling is a calculation in the simulation: nothing is paid out, and it creates no obligation to pay, hold or transfer anything. | Founder: unified economy during the pilot, simulated fan rewards only, no real payouts, no settlement obligations. **[COUNSEL]** |
| R20 | §5 remaining bullets (l.77 to 80) | **[UNCHANGED]** | | | |
| R21 | §6 levels and qualification | **[UNCHANGED]** | 2,500 target, review, no quotas. | Same. | Founder: qualification threshold unchanged. Members may reach it sooner during the pilot; the review is the same. |
| R22 | §7 Locked and Unlocked | **[UNCHANGED]** | | | |
| R23 | §8 first bullet (l.105) | **[CHANGED]**, one sentence added | Suspicious activity leads to a review, not an assumption of guilt. A hold pauses ... | ... Unusually high activity, for example during the pilot, can also lead to a review by a person at Splitpost; it never leads to an automatic decision. A hold pauses ... | Pilot-caps section 6: the abnormal-volume indicator replaces the daily caps as the volume check and is for founder review only (decision 13). |
| R24 | §8 second bullet (l.106) | **[CHANGED]** | ... or for content hidden under the Community Standards. | ... for content hidden under the Community Standards, or for a repost undone before its points were settled (section 2). | D11: the reversal uses the existing reversal path (a new entry with a reason, appealable). |
| R25 | §8 third bullet, §9, §10 | **[UNCHANGED]** | | | |
| R26 | §11 Changes (l.119) | **[UNCHANGED]** sentence + **[NEW]** bullet | Changes to the point table, limits, levels or calculations get a new rule version, apply going forward only, and are published before they take effect. ... | Same sentence, plus: **Earning limits during and after the pilot.** Splitpost may bring back the daily limits in section 2, or adjust any earning limit, including the 100 points a day from one creator. Any such change is documented, announced to members in advance, applies going forward only, and never removes points already confirmed. Reviews and reversals under section 8 are not affected by this. | Founder: reinstatement or adjustment is prospective, documented, communicated in advance, never removes confirmed points; the 100 per creator may later be adjusted. The last sentence stops "never removes" being read as protecting points later found fraudulent. **[COUNSEL]** whether reinstating limits mid-pilot needs a fresh acceptance or only notice (Terms §14 asks for acceptance of material changes). |

## 2. What the text implies for the implementation (no change made here)

* **Rule version `gam2-v2`** with values identical to gam2-v1, the caps kept
  as the shadow reference (pilot-caps section 3, step 6).
* **M5 setting `aggregate_caps_enforced`** switched to false only after 1.2 is
  published and required, with a reason (pilot-caps section 4). Members who
  haven't accepted 1.2 earn nothing (`sim.award` returns
  `policies_not_accepted`), so the acceptance round must run before the pilot
  start.
* **D11 reversal trigger** on repost undo, reusing the comment-deletion
  reversal path; idempotent; not applied to settled awards.
* **Member copy** that states the 200 or "left today" changes with the switch
  (pilot-caps section 7).

## 3. Points for counsel and open questions

1. **[COUNSEL]** "Never removes points already confirmed" (R26): "confirmed"
   should mean awarded and not under review. The draft keeps reversals for
   error, fraud, moderation and D11 outside that promise.
2. **[COUNSEL]** No settlement obligation and fixed pool (R18, R19): confirm
   the wording keeps the simulated rewards clear of prize, contest or
   payment-obligation characterisation, as in 1.1.
3. **[COUNSEL]** D11 reversal of points that are under review (R13).
4. **Pilot dates** (R10): FOUNDER TO CONFIRM. With advertising off, the open
   pool is 0, so nothing settles and every repost undo during the pilot is
   "before settlement". Confirm that is intended, or state the pilot pool basis.
5. **Unified economy switch:** 1.1 already says every point takes part in the
   monthly rewards, while Production runs with the unified economy off
   (pilot-caps section 5). The 1.2 text is accurate only once it is on for the
   pilot.
6. **Rule version name in member text** (R5): keep "gam2-v2" visible, or drop
   it if the history doesn't show rule names to members.

## 4. Dropping it in (after approval only)

1. Copy `REWARDS-RULES.md` (1.1) to `docs/policies/interim-1.0/archive/REWARDS-RULES-1.1-interim.md`.
2. Replace `REWARDS-RULES.md` with the draft, removing the DRAFT box, "(DRAFT)"
   in the version line, and filling `[Effective date]` and both pilot dates
   (`grep -l "FOUNDER TO CONFIRM"` must find nothing).
3. Update `docs/policies/interim-1.0/README.md` (versions table).
4. Deploy, then set the requirements in one call with the notice
   (`ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim',
   '1.0-interim', '1.2-interim', '<reason>')`), so members see one acceptance
   round for both documents. The registry and `approved.ts` need no change:
   the file paths stay the same and the version is read from the header.

## 5. One acceptance round: Terms and Community Standards (listed, not drafted)

Rules 1.2 and notice v1.1 can go out with Terms and Community Standards left at
1.0-interim (nothing outstanding for them). Changes to consider in the same
round, if the founder wants them:

* **Terms §5 (l.56):** "work toward qualification goals" is out of date since
  Rules 1.1 (supporters qualify at 2,500 points). Optional wording fix.
* **Terms §14:** confirm that reinstating limits mid-pilot (R26) counts as
  notice rather than a material change needing acceptance. **[COUNSEL]**
* **If direct messages ship (UX-42):** Terms §5 (features) and §6 (conduct),
  and Community Standards scope (l.7), reporting (l.31: "report a post, comment
  or profile") and enforcement table need messages added. Not needed while
  messaging doesn't exist.
* **Community Standards enforcement table (l.56):** "Content hidden" names
  posts and comments; covers and visitor-visible reposts are profile content
  already in scope (l.7). No change strictly needed.
