# SP-PRODUCT-003 v3.1 Package B: the isolated shadow engine (Staging)

Migration `20270127000000_pkgb_shadow_engine.sql`, held from member Production. One new switch, `shadow_engine`, off.

## What it is

A second, separate ledger that records what the proposed v3.1 pilot economy **would** have issued for the same real,
already validated activity, so the founder can compare it with the economy in force. It is founder only. No member
sees a shadow figure or any money value. Nothing in it changes a live earning rule, a member balance, a live ledger
row, an award or a payment. The CA$3 per 1,000 CP valuation appears only as a research assumption in the founder's
report.

## How it reuses the live engine

The shadow engine does not judge activity itself. It reads `sim.loyalty_awards`, the live engine's own decisions, and
counts an award when it is:

- issued; or
- refused **only** because of a daily or ordinary volume cap (the proposal has no daily caps); or
- held for review and since approved, with no rejection or reversal.

Every other refusal (not in the Clique, not new content, own post, already counted, integrity, the pause) is never
counted. So every existing eligibility check, duplicate guard and fraud safeguard applies unchanged.

## What it computes

| Area | Rule (pilot-v3.1, all configurable) |
|---|---|
| Relationship levels | Active weeks per viewer and creator pair: New 1 (4 CP), Growing 2 to 3 (6), Regular 4 to 7 (8), Loyal 8 to 11 (10), Champion 12+ (15) |
| Absence | Up to 2 missed weeks keep the level; each further missed week drops one level |
| Creators | 100% of the viewer's points on original content |
| Reactions | The creator side of a reaction post is split 50/50 with the original creator (links written by Package C) |
| Reposts | 0 |
| Referrals | 20 / 30 / 50 / 100 / 300 for verified registration, return, 7, 30 and 90 day retention; at most 500; never split; nothing for unverified, managed or restricted accounts or self-referrals |
| Qualification | 2,500 CP available, 30-day account age, 8 active days in 30, verified email, current policies, good standing; recorded once |
| Simulated redemption | Founder only; at least 2,500 and at most what is available; deducts only from the shadow balance; levels kept |

## Configuration as data

Every economic parameter lives in `sim.shadow_configs`. The founder proposes a new version with
`app_founder_shadow_config_propose` (any parameter left out is copied from the active version; unknown or invalid
parameters are refused) and activates it with `app_founder_shadow_config_activate`. New entries use the active version;
earlier entries keep theirs. A version that has been used can never be edited, and none is ever deleted.

## Reconciliation and integrity

`sim.shadow_reconcile` checks that every entry traces to a valid live award or milestone, is priced by its
configuration, that no creator is paid more than the viewer entry, that no balance is negative and no referral exceeds
its cap, and reports the backlog of valid awards not yet included. The integrity report covers reciprocal pairs, the
live engine's coordinated signals, referrals that earned nothing, the top 5 share and points involving sample or
synthetic accounts.

Repeated consumption of one post cannot reach the shadow ledger: the live engine awards a post once per member and every
shadow entry is keyed by its award. Attempts are kept in the reading engine's refusals, which the reading separation
rule (check 065) lets only the reading engine read, so the shadow report does not count them. The live loyalty
reports remain the place to see them. Active days use reading qualifications only, never sessions or refusals.

## Founder Control Center

Insights, Operations: **Pilot economy simulation**. It shows the label, the switch, the active configuration, issuance
(total, period, per member, per creator, per interaction), the live loyalty total beside it, reconciliation in plain
words, level distribution, qualification and simulated redemption, research money figures and integrity. "Run the
simulation" works only while the switch is on; each run is idempotent. Proposing a configuration and simulated
redemptions are founder functions for now (no member path exists).

## Tests

- `supabase/tests-local/860_pkgb_shadow_engine.sql`: the behaviour (off by default, progression with grace and decay,
  creator share, capped awards counted and eligibility refusals never, reactions 50/50, referral milestones to the cap,
  idempotence, live economy untouched, qualification, redemption limits, configuration versions, append-only ledger,
  reconciliation passing and catching a mispriced entry and an over-cap referral).
- `supabase/tests/104_pkgb_shadow_engine.sql`: Staging-safe catalog checks, including that no shadow function writes
  to a live table.
- `scripts/db/rollback-pkgb-shadow-engine-test.sh`: the rollback (16 checks).
- `src/app/api.pkgb.test.ts`, `src/app/packageB.test.tsx`: the report mapping and the panel.
