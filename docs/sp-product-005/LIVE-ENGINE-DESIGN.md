# SP-PRODUCT-005I: live Connection Points decisions (Staging)

Founder decisions of Dec 18, 2026. Status: **built on Staging, switch off.** Migration
`20270129300000_sp005_live_engine.sql`, held from member Production until a separate release approval. Nothing in
this change pays, redeems, sends an email, adds a member function or touches Production. Turning `live_points` on
is the founder's own, separate economic gate (Operational switches, recorded in `ops.feature_switch_events`).

## 1. Gating

| `live_points` | What runs |
|---|---|
| off (as created) | Exactly the engine in force: loyalty-eb2-a with reading-v3. Viewer 4 CP per qualified view, Boost +4 and Boost Plus +10 weekly, referral 10. Creators and reaction authors earn 0. Nothing is backfilled. |
| on | The rules below, inside the same award path (`sim.loyalty_award`), with every existing safeguard. |

Switching off again resumes EB2 from the next award; earlier awards and ledger rows never change.

## 2. Rules with the switch on

- **One balance, separate sources.** Each loyalty ledger row carries `earning_source` (`view`, `creator_share`,
  `reaction_share`, derived from its component). Referrals stay in the legacy ledger as referral actions.
  `app_points_balance` counts them all as before.
- **Progression per viewer and creator**, replacing Boost and Boost Plus: 4 / 6 / 8 / 10 / 15 CP per qualified
  view (New, Growing, Regular, Loyal, Champion at 1, 2, 4, 8, 12 active weeks). A missed week within the grace
  allowance keeps the level; each missed week beyond it drops one level. Counted from the pair's earlier awards,
  so existing relationships keep their history.
- **Creator side.** A qualified view also awards the post's creator `creator_share` x the viewer's points.
- **Reactions** share the creator side between the original creator and the reaction author, decided at each
  award from the original's state then (past awards never change):

  | Original's state | Original / reaction author |
  |---|---|
  | active | 50 / 50 |
  | voluntarily deleted | 0 / 100 |
  | account deleted | 0 / 100 (the reaction becomes an ordinary post) |
  | removed by moderation | 50 withheld (recorded, paid to nobody) / 50 |
  | moderation removal reversed | 50 / 50, future awards only |

  The original receives floor(half), the author the rest (15 becomes 7 / 8). Two further withholdings: a viewer
  never earns the original's half of a take on their own post, and a confirmed integrity finding about the
  original creator withholds their half.
- **Referral:** exactly 10 CP once per joiner. No milestone is awarded live; no separate recognition entry.
- **Zero CP:** reposts, likes, saves, comments, shares, opens, previews and scrolling. While on, the legacy ledger
  accepts only referrals (forced to 10) and the founder's feedback recognition.
- **Diminishing rewards** stay in the shadow simulation only. Valuation stays founder only.
- **Founder and sample accounts** are identifiable: every creator-side record keeps the account class of viewer,
  creator and original creator. No account is exempt from any rule.

## 3. Configuration (`sim.loyalty_live_settings`, founder only)

Changed only through `ops.set_loyalty_live_settings(actor, reason, changes)` by the founder's own account
(delegates refused); every change is versioned and recorded in `sim.loyalty_live_setting_events`.

| Setting | Default |
|---|---|
| Level points / start weeks | 4, 6, 8, 10, 15 at weeks 1, 2, 4, 8, 12 |
| Grace weeks | 2 |
| `creator_share` | 1.000 (the locked v3.1 value) |
| Qualification threshold | 2,500 CP, provisional (nothing reads it to pay) |
| Ring lookback / min views / max accounts / min return views | 14 days / 6 / 4 / 3 |

## 4. Fraud safeguards and the view ring signal

Every eligibility, duplicate, integrity, review hold and emergency control applies as before; the creator side
follows its award (held, declined or reversed with it). New: a **view ring** (the viewer viewed at most three
other creators at least six times in 14 days, and each of them viewed the viewer back at least three times) holds
the award as suspicious with hold reason `view_ring`. Such holds never release on their due date: the founder
decides. `sim.loyalty_live_report` lists open ring holds with the totals by account class, level and attribution.

## 5. What stays disabled

Redemption, payouts, valuation in member views, diminishing rewards (shadow only), referral milestones (shadow
only) and Production activation. Member screens (Boost progress, summary) are unchanged by this migration.

## 6. Rollback

`scripts/db/staging-rollback-sp005-live-engine.sql` (phrase `REMOVE STAGING SP005 LIVE ENGINE`) refuses while the
switch is on or once any creator-side record, ring hold or settings change exists; otherwise it restores the four
functions verbatim and removes the objects. Tested by `scripts/db/rollback-sp005-live-engine-test.sh`.

## 7. Founder decisions to confirm

1. `creator_share` default 1.000.
2. Odd-split rounding: original floor(half), author the remainder.
3. Ring definition and defaults; it can hold reciprocal patterns that the earlier reciprocity rule alone never held.
4. Ring holds never auto-release.
5. Viewer-is-original-creator and confirmed findings withhold the original's half.
6. Under `live_points` the legacy ledger forces referrals to 10 even before the handover.
7. Switching off resumes EB2, which counts live-period views toward its weekly consistency.
