# Member Privacy Notice 1.1 (DRAFT): changes from 1.0, consolidated for both waves

**Status: draft for founder and counsel review, December 5, 2026. Not
published, not approved, not reviewed by legal counsel.** Nothing in
`docs/policies/**` changes until the founder approves the text and it is
issued through the re-acceptance mechanism (`20261231200000`).

* **Base:** `docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md`, Version
  1.0-interim, effective November 29, 2026 (published on `main`).
* **Proposed:** [MEMBER-PRIVACY-NOTICE-1.1-DRAFT.md](MEMBER-PRIVACY-NOTICE-1.1-DRAFT.md).
* **Sources (code on `main` at 7a1ee2e, all applied to member Production):**
  `20270106000000` (viewing sessions), `20270110000000`, `20270113000000`,
  `20270116000000` (loyalty records, holds, signals), `20270104100000`
  (focus store, consents), `20270104200000` and `20270108000000` (creator
  profile, introduction, limits, P18), `20270111000000` (Discover "For you",
  inputs, member settings), `20270112000000` (high sensitivity consent,
  deletion register kinds, `app_my_personalisation_copy`), `20270115000000`
  (follow source minimum 5), `20261225000000` (official account);
  `docs/sp-mvp-ext-001/24-CONSENT-WORDING.md`, `A2-PREFERENCES-AND-PRIVACY.md`,
  `16-DISCOVER-RANKING.md`; the December 1 draft (covers, view counts,
  Reposts list, Discover activity).

Markers: **[NEW]**, **[CHANGED]**, **[UNCHANGED]**, **[REMOVED]**.
**[COUNSEL]** legal review; **[FOUNDER CONFIRM]** founder choice.

## 1. Changes from the December 1 draft

* **[REMOVED]** the rewards pilot evaluation (old N9) and its pilot dates: the
  gam2-v2 pilot was superseded on December 3.
* **[NEW]** viewing signals, Clique points, what matters to you, creator
  profiles, Discover "For you", the official
  account, the statement that automatic labelling and paid AI are not active.
* **[CHANGED]** Discover activity: the December 1 draft had it on with an
  opt-out. The code (`discover.member_settings.behavioural`, default false;
  P9) has it off until the member turns it on. **[FOUNDER CONFIRM]**
* **[KEPT]** covers, view counts and the Reposts list, condensed.

## 2. Which switch each new clause serves

| Clause | Switch | Wave |
|---|---|---|
| What changed bullets 1 and 2; §2 Viewing signals, Clique points; §3 award and fairness bullets; §5 points line; §10 two rows | `reading_sessions`, `clique_loyalty` | 1 |
| §5 official account; §8 unfollow | none (account setup, `ops.setup_official_account`) | 1 (parallel) |
| §2 What matters to you; §8 consent; §10 row | `member_preferences`, `focus_areas` | 2 |
| §2 Creator profile; §5 creator profile; §8; §10 row | `creator_profiles` | 2 |
| Observed summary (removed from 1.1; it returns with automatic labelling in the Wave 3 version of this notice) | `observed_summary_consent` | 3 (not covered) |
| §2 Discover settings; §3 "For you" and activity bullets; §8 Discover | `goal_discover` | 2 |
| §3 "automatic labelling is not active" | `content_classification`, `classification_real_provider` stay off | 3 (not covered) |
| Covers, view counts, Reposts list | as in the December 1 draft | already drafted |

One notice covers both waves, so Wave 2 needs no second acceptance round as
long as nothing it describes changes.

## 3. Clause-by-clause (new or changed versus 1.0)

| # | Clause | Status | Reason and code |
|---|---|---|---|
| N1 | Label, version | [CHANGED] | v1.1, `[Effective date]`, "(DRAFT)". |
| N2 | What changed in 1.1 | [NEW] | Seven bullets for `policyUpdate.tsx`. |
| N3 | §2 Profile | [CHANGED] | Cover details (Dec 1 draft) and posting topics (`social.creator_topics`). |
| N4 | §2 Viewing signals | [NEW] | `sim.reading_sessions` (intervals on the server's timeline), `sim.reading_reports`, `sim.reading_qualifications` (one per member and post), `sim.reading_rejections` (reason codes), `consumption_velocity` flag (observation only). No content, device or location fields exist. |
| N5 | §2 Clique points | [NEW] | `sim.loyalty_awards`, `loyalty_ledger`, review signals and resolutions, slots and progress (computed). |
| N6 | §2 What matters to you | [NEW] | `focus.member_introduction`, `member_selections` (ids, priority flag; at most 3 priorities), `member_consents` (wording id, time, end), `member_settings` (paused). "Ids, never words". |
| N7 | §2 Creator profile | [NEW] | `creator_purposes`, `creator_subjects`, `creator_outcomes`, `creator_background` (consent for faith and values or sensitive personal experience), description (200 characters). |
| N8 | §2 Discover settings | [NEW] | `discover.member_settings`. The observed summary decisions (`signals.observed_summary_consents`) are Wave 3 and not described in 1.1. |
| N9 | §3 Clique points and fairness | [NEW] | Viewing signals read only by the loyalty engine; isolation checks 065, 072, 074. Holds reviewed by a person (`app_founder_loyalty_resolve_hold`). **[COUNSEL]** purpose limitation wording. |
| N10 | §3 Discover "For you" | [NEW] | `discover.member_targets` and `discover.rank`: declared interests, focus selections (consent gated, 20270112), creator subjects, perspectives (opted-in observed creator topics are inert until classification, Wave 3); never likes, views, opens, shares, follower counts, points, ledgers, rewards, earnings or ads (check 074). Explanations per item. |
| N11 | §3 Discover activity | [CHANGED] | Off by default. **[COUNSEL]** consent or preference (24-CONSENT-WORDING §4; a consent would need a wording id column, a migration). |
| N12 | §3 Labelling and AI | [NEW] | `content_classification` and `classification_real_provider` off; classify-posts is not deployed to member Production. |
| N13 | §3 Staff view of viewing signals | [NEW] | `app_founder_reading_telemetry` returns aggregates only. |
| N14 | §4 Advertising | [CHANGED], one sentence | The new data is never used for ads (stated in each migration header). |
| N15 | §5 visibility | [CHANGED] | Follow source minimum 5 (20270115); loyalty has no creator-facing function; focus store has no reader outside its owner functions (check 060); creator profile display per field, background and description always private (20270108 constraints); official account auto-follow disclosed, unfollow works (20261225). |
| N16 | §6 providers | [CHANGED], one sentence | No AI or other provider added. |
| N17 | §7 protection | [CHANGED] | Function-only schemas, isolation checks, recorded consents and decisions. |
| N18 | §8 choices | [CHANGED] | Clear, pause, consent and withdrawal (`app_withdraw_focus_consent` deletes the area's choices), creator profile clear, Discover reset and clear, unfollow, deletion register so a restore can't undo a withdrawal. **[COUNSEL]** consent wording (24-CONSENT-WORDING §1 to §5). **[FOUNDER CONFIRM]** access copy in the privacy request. |
| N19 | §10 retention | [CHANGED] | Reading rows cascade with account and post, no time limit. Loyalty rows cascade with the member account (unlike the legacy ledger, which is unlinked); creator side set null. Focus, creator profile and Discover settings until account deletion. **[COUNSEL]** whether viewing sessions need a fixed retention period. |
| N20 | §11 version note | [NEW] | |

Sections 1, 9 and 12 are unchanged.

## 4. For counsel and the founder

1. **[COUNSEL]** purpose limitation and the "never proves you read" wording for viewing signals (N4, N9).
2. **[COUNSEL]** a fixed retention period for viewing sessions (N19); today they are kept while the account exists.
3. **[COUNSEL]** sensitive area consent wording, including cultural community and whether to name ethnic or national origin (24-CONSENT-WORDING §2, §3).
4. Moved to Wave 3 with the observed summary: the P18 line (24-CONSENT-WORDING §1 Q1).
5. **[COUNSEL]** creator background consent (24-CONSENT-WORDING §5).
6. **[COUNSEL]** Discover activity as consent or preference (N11).
7. **[FOUNDER CONFIRM]** Discover activity off by default (N11).
8. **[FOUNDER CONFIRM]** `app_my_personalisation_copy` included in the privacy request copy (N18).
9. **Observed summary: Wave 3, not in 1.1** (`observed_summary_consent`
   is Wave 3: WAVE2-DECISIONS.md section 3, W2-6). The summary is built only from
   classification labels, so it has nothing in it until classification is on.
   Its clauses (the §2 decisions record, §5 visibility, the §8 P18 withdrawal,
   the §10 retention row) were removed from 1.1 and return, with the P18
   counsel line, in the notice version published before automatic labelling
   (§3 already promises that version).

## 5. Dropping it in (after approval only)

1. Copy the 1.0 notice to `docs/policies/interim-1.0/archive/MEMBER-PRIVACY-NOTICE-1.0-interim.md`.
2. Replace `MEMBER-PRIVACY-NOTICE.md` with the draft: remove the DRAFT box and
   "(DRAFT)", fill `[Effective date]` (twice), resolve every marker.
3. Update `docs/policies/interim-1.0/README.md`. The merge deploys the
   frontend: a Production deployment that needs the founder's authorization.
4. One acceptance round with Rules 1.2:
   `ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim', '1.0-interim', '1.2-interim', '<reason>')`.
   `registry.ts` and `approved.ts` need no change.
