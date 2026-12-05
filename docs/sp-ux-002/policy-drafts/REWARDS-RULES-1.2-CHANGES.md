# Rewards Rules 1.2 (DRAFT): changes from 1.1, consolidated for both waves

**Status: draft for founder and counsel review, December 5, 2026. Not
published, not approved, not reviewed by legal counsel.** Nothing in
`docs/policies/**` changes until the founder approves the text and it is
issued through the re-acceptance mechanism (`20261231200000`).

* **Base:** `docs/policies/interim-1.0/REWARDS-RULES.md`, Version 1.1-interim,
  effective November 29, 2026 (published on `main`).
* **Proposed:** [REWARDS-RULES-1.2-DRAFT.md](REWARDS-RULES-1.2-DRAFT.md).
* **Replaces the December 1 draft.** That draft described a gam2-v2 pilot
  (daily limits observed only, repost undo reversal). The founder decision of
  December 3 superseded it (`UX-48-POINTS-ACTIVATION.md`: gam2-v1 is not
  activated; the Clique loyalty engine replaces it). Every gam2-v2 and pilot
  clause is dropped. Content earning ends at the handover, so the repost
  reversal no longer has anything to act on.
* **Sources (code on `main` at 7a1ee2e, all applied to member Production):**
  `20270106000000_reading_sessions.sql` (reading-v0 thresholds and server
  checks), `20270110000000_clique_loyalty_engine.sql` (engine, one balance,
  EB2 row), `20270113000000_loyalty_structure_integrity.sql` (slots, cooldown,
  safety exemptions, integrity holds, emergency review dates, progress rule),
  `20270116000000_loyalty_legacy_handover.sql` (what stops, what continues);
  founder approval of December 5 (EB2 structure, preserve balances and
  referrals, handover in principle); `FOUNDER-DECISIONS-DEC4.md` items 2 to 6.

**Dec 5 update (founder decisions, REWARDS-CONSOLIDATION.md and the final referral rules):** early access wording; Clique points count toward Connection Points (one total, levels removed); referrals 10 points each with no volume limits, own-audience 10 points outside the fan pool, one award per joining person; Clique and qualified referral points take part in the simulated fan pool from the first contribution, monthly cutoff, once only, settlement no longer reduces points; supporter qualification and Locked/Unlocked retired (creators unchanged); someone else's deletion or moderation never costs fans points; block-backed safety removals exempt while the block stays. Sections 1, 6, 7 and 9 were rewritten; the clause table below describes the earlier pass. Remaining markers: [COUNSEL] in §5 and §11.

Markers: **[NEW]**, **[CHANGED]**, **[UNCHANGED]**, **[REMOVED]**.
**[COUNSEL]** legal review; **[FOUNDER CONFIRM]** founder choice.

## 1. Which switch each section serves

| Section | Switch | Wave |
|---|---|---|
| What changed, §1 to §6, §8 | `clique_loyalty` (with `reading_sessions`) | 1 |
| §5 Qualified views | `reading_sessions` | 1 |
| §7 Referrals, §9, §10, §11 | none (continues as in 1.1) | 1 |

Rules 1.2 has nothing for Wave 2 (preferences, creator profiles, Discover):
those earn no points. Classification (Wave 3) is not mentioned because it
never feeds rewards (the engine never reads `intel`, `taxonomy` or `focus`,
check 072).

## 2. Clause-by-clause

| # | Clause | Status | Change and reason |
|---|---|---|---|
| R1 | Label and version lines | [CHANGED] | v1.2, 1.2-interim (DRAFT), `[Effective date]`. The placeholder and "(DRAFT)" keep the registry from treating it as publishable. |
| R2 | Read this first | [UNCHANGED] | All six "no value, no entitlement" bullets kept. |
| R3 | What changed in 1.2 | [CHANGED], replaced | Six bullets for the re-acceptance screen (`policyUpdate.tsx` reads the first "What changed" list). |
| R4 | §1 Connection Points | [CHANGED] | One balance = legacy confirmed + loyalty confirmed + referral (`app_points_balance`). Points under review shown apart. **[FOUNDER CONFIRM]** score: as built, Connection Score, levels and qualification read only `sim.points_ledger`; the loyalty ledger is not in them. |
| R5 | §2 earning table | [REMOVED] and replaced | The 1.1 table (save 2, comment 3, video 3, repost 5, share 5, Clique ×5, 200 a day, 100 per creator) ends at the handover (`sim.legacy_content_stopped`). New §2: 4 base points per qualifying post (EB2 `base_points` 4, `base_cap_enabled` false), new content window 168 h, posted after the Clique join (`require_post_after_clique_join`), one award per canonical post, never own, official or blocked. |
| R6 | §3 Boost | [NEW] | EB2 `periodic_consistency`: +4 intro (1 credit), +10 boosted (4 credits), weekly budget 100, period 7 days anchored Monday Toronto, half of the week's posts (`consistency_share` 0.50, latest 3), absence pause 2 in 12, grace 2 misses in 6 then decay 2, max 6 credits. **[FOUNDER CONFIRM]** the +10 at Boost Plus (Dec 5 names the Boost of 4 only). |
| R7 | §4 Slots and cooldown | [NEW] | 25 earning creators, `replacement_cooldown_hours` 336 (14 days, provisional), safety exemptions (`safety_report_window_hours` 24, `safety_exempt_max` 3 in 30 days). **[FOUNDER CONFIRM]** cooldown stays provisional. |
| R8 | §5 Qualified views | [NEW], replaces 1.1 §3 (video watched through) | reading-v0: text 5 words a second, 3 s to 10 s; photo 2 s; video 50 % capped 30 s, minimum 5 s; 50 % visible. **[COUNSEL]** "not a measurement of attention". **[FOUNDER CONFIRM]** reading-v0 approved as tested (A11). |
| R9 | §6 Reviews | [CHANGED] | Adds the hold rule (one strong signal or two families; velocity never alone), 7-day review hold, the service limits. Keeps reversal, appeal, removed content and revocation text from 1.1 §2 and §8. |
| R10 | §7 Referrals | [UNCHANGED] in substance | Continues after the handover (`qualified_referral`, recognition, own audience referral). "25 registrations" dropped from the text since the limit is a setting. |
| R11 | §8 Pauses | [NEW] | `ops.set_loyalty_emergency_until`: pause all, pause bonus, platform and per-creator ceilings, review date; not earned, not owed. Acceptance requirement (`policies_outstanding` refusal). |
| R12 | §9 Monthly rewards, levels, qualification, Locked | [CHANGED], condensed | Values and qualification rules unchanged from 1.1. **[FOUNDER CONFIRM]** loyalty entries are `unfunded_simulated` and not settled: say Clique points don't take part. |
| R13 | §10 Support Intent | [UNCHANGED] | |
| R14 | §11 Ending and changes | [CHANGED] | Adds Clique progress to what deletion cancels (loyalty rows cascade with the account). Change clause covers the new parameters. **[COUNSEL]** notice or fresh acceptance. |

## 3. For counsel and the founder

1. Decided Dec 5 (D1): Boost Plus +10 (R6) and the 14-day cooldown, provisional (R7).
2. Decided Dec 5 (D2): the thresholds, provisional for the pilot, signals of qualified viewing and not proof of impact; videos under 5 s qualify when played in full (R8). The stored flag is reconciled by the Wave 2 migration (D4).
3. (merged into 1)
4. **[FOUNDER CONFIRM]** Clique points and the Connection Score, levels and
   2,500 qualification (R4). As built they don't count, so after the handover
   supporters progress toward qualification only through referrals.
5. **[FOUNDER CONFIRM]** Clique points and the monthly simulated rewards (R12).
6. **[COUNSEL]** "not a measurement of your attention" (R8).
7. **[COUNSEL]** whether changing these values needs fresh acceptance (R14).

## 4. Dropping it in (after approval only)

1. Copy `REWARDS-RULES.md` (1.1) to `docs/policies/interim-1.0/archive/REWARDS-RULES-1.1-interim.md`.
2. Replace `REWARDS-RULES.md` with the draft: remove the DRAFT box and
   "(DRAFT)", fill `[Effective date]`, resolve every marker
   (`grep -n "FOUNDER CONFIRM\|COUNSEL" ` finds nothing).
3. Update `docs/policies/interim-1.0/README.md` (versions table). The merge
   deploys the frontend, so it is a Production deployment and needs the
   founder's authorization.
4. Set both documents in one call, so members see one acceptance round:
   `ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim', '1.0-interim', '1.2-interim', '<reason>')`.
5. The effective date must be the day `clique_loyalty` is turned on: from
   then legacy content points stop (the handover trigger).
