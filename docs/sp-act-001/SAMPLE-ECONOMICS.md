# SP-ACT-001 Release 3: sample creator economics and isolation (R3.1 to R3.4)

Migration `supabase/migrations/20270122000000_sample_economics_isolation.sql`. Held from member Production until the founder authorizes its release (`supabase/members-held-migrations.txt`).

Binding decisions: D5 and D12 (`docs/sp-act-001/DECISIONS.md`). D5, verbatim: "Genuine members earn normally from sample creator content. Sample creators may accumulate simulated creator earnings. Controlled synthetic fan rewards and settlement testing must use the existing economic engine while remaining isolated from genuine members' settlement calculations and organic traction metrics."

**No economic rule changes.** No rate, cap, split, threshold, goal, rule version or configuration is changed or added. The engine (`sim.split`, the point rules, the loyalty configuration, `sim.settlement_candidates`, `sim.close_month_consolidated`, creator qualification) is not replaced. Nothing here writes a genuine member's ledger entry or settlement.

## 1. Genuine members with sample creators (D5)

A genuine member follows, joins the Clique of, reads, saves, likes and comments on a sample creator through the normal member functions. They earn exactly what the same actions earn with a genuine creator: the same legacy points, the same loyalty award, and, at the month close, the same cents for the same points. `supabase/tests-local/730_sample_economics_isolation.sql` proves each of these side by side.

## 2. Simulated creator earnings (R3.1)

- Content advertising revenue recorded for a sample creator (`app_founder_record_sim_revenue`) splits by `sim.split` as for anyone: 40% creator (locked until qualified), 20% fan pool, 40% Splitpost.
- A sample creator never signs in, so `app_my_progress` never runs the qualification check for it. The owner runs it:
  `select ops.sample_creator_earnings_refresh('<who>', '<sample creator id>', '<reason>');`
  This calls the existing `sim.check_qualification(id, 'creator')` and `sim.release_qualified(id)`, then records the result in `ops.sample_economics_runs`. Goals count only genuine, eligible members' behaviour.
- The founder's decision (`app_founder_decide_qualification`) and settle (`app_founder_settle_eligible`) are unchanged.
- The founder sees each sample creator's engagement, insights, qualification and simulated earnings, marked simulated: `app_founder_sample_creators(p_days)`.

## 3. Synthetic settlement rehearsal (R3.2)

Owner only, staging and test databases (refused where `env_identity.marker` exists):

`select ops.synthetic_settlement_rehearsal('<who>', '<reason>', <fans 1..50>, '<unclosed past month>', <revenue cents per sample creator>);`

Inside one subtransaction it:

1. creates synthetic fans (`ops.synthetic_accounts`, test cohort);
2. has them follow, join the Clique of, save and read every active sample creator through the real award engine;
3. writes controlled loyalty rewards in the month under the configuration in force;
4. records simulated revenue for each sample creator;
5. closes the month through `sim.close_month_consolidated`;
6. writes a report, then **always rolls everything back**.

Only the report is kept in `ops.sample_economics_runs`. A synthetic account can never be committed: a deferred constraint trigger refuses the commit. So no synthetic fan ever reaches a genuine settlement, a member's view or a metric. Identity sequences may advance.

**Acceptance (staging).** `scripts/db/staging-sample-economics-acceptance.sql` runs as one transaction and is always rolled back. It:

- closes the month as the founder without synthetic activity;
- runs two rehearsals (3 and 7 fans);
- closes the month again;
- requires every genuine settlement line, settled award and allocation state, every founder metric and the North Star pairs to be identical.

It ends with `SAMPLE ECONOMICS ACCEPTANCE: PASS`.

```
psql "$STAGING_DB_URL" -X -f scripts/db/staging-sample-economics-acceptance.sql
psql "$STAGING_DB_URL" -X -v month=2026-11-01 -f scripts/db/staging-sample-economics-acceptance.sql
```

It needs a launch founder and an active sample creator. Test 730 runs it embedded.

## 4. Reporting classes (R3.3)

`analytics.reporting_class(actor, creator)` is decided at query time:

| Class | Meaning |
|---|---|
| 1 | Genuine creator ecosystem: a genuine member with a genuine creator. |
| 2 | Genuine members with sample creators: real behaviour on seeded content. |
| 3 | Synthetic or controlled: a synthetic fan on either side, a sample account acting, a test account, or the official account. |

- `analytics.class_for` (the event stream's `data_class`) answers `simulated` for sample creators and synthetic fans.
- `ops.connections` (the North Star, activation, retention, acquisition cohorts, creator insights) leaves sample creators and synthetic accounts out, as it already left out the official account. Every organic figure built on it is class 1.
- `app_founder_overview` and `app_founder_activation` leave managed accounts out of their organic figures. They report class 2 apart (`sample_creators`, `consumer_with_sample_creators`) and class 3 apart (`synthetic`: always 0 outside a rehearsal).
- `app_founder_reporting_classes(p_days)` gives every engagement fact, net points and settled value by class, plus the class 3 isolation check.
- **Founder activity (F13, migration `20270124000000_founder_reporting_identity.sql`).** The founder's own behaviour stays in classes 1 and 2, and is identifiable within them. `app_founder_reporting_classes` also returns `founder_activity`:
  - per fact and class: `by_founder` (the founder acting), `with_founder_content` (other accounts with the founder's own content) and `excluding_founder` (the founder on neither side). The three add up to the class's events;
  - this week's North Star pairs per class: `founder_dependent` (the founder on either side) and `excluding_founder`.

  The founder is the account in the founder cohort (`ops.member_access`), the same identification as `social.current_founder()` and the North Star's `founder_dependent` flag. Every figure the function already returned is unchanged. The North Star, the class rules and every reward, settlement and qualification rule are unchanged. No new rewards engine.
- Owner views: `analytics.engagement_facts` and `analytics.sample_creator_engagement`.
- Creator insights are computed once (`ops.creator_insights`). The member's `app_creator_insights` answer is unchanged.
- **Reward and settlement computation is never filtered by class.** That is D5: genuine members earn normally.

## 5. Activation and retention measures (R3.4)

SQL views in `analytics` (owner only), each for class 1, class 2 and the total. They cover genuine members only: testers, the founder, managed accounts and the official account are excluded.

| View | What it gives |
|---|---|
| `activation_members` | Per member and class: first follow, view, qualified view, Clique join, points and post; the section 11 flags; maturity. |
| `activation_measures` | The section 11 measures with counts and shares. |
| `activation_by_link` | The measures by registration link. |
| `registration_conversion` | Conversion through the R1.8 registration funnel. |
| `registration_refusals` | Refusals in the R1.8 funnel. |
| `boost_reached` | Clique pairs formed, and those that reached Boost or Boost Plus, by class. |
| `follow_share_by_week` | Genuine members' follows to genuine creators (class 1) and to sample creators (class 2) by Toronto week, with the genuine share. |

The founder reads them through `app_founder_activation_measures()`.

The founder is never a measured member here. Genuine members' activity with the founder's own content still counts in class 1 and the total. Since `20270124000000` (F13), `app_founder_activation_measures()` also returns `founder_activity`, for class 1:

- members who engaged with the founder's content;
- follows, and follows to the founder;
- members activated within 7 days, with and without the founder (`class_1_activated_7d_excluding_founder` counts only follows and qualified views of other creators).

## 6. Rollback (staging only)

`scripts/db/staging-rollback-sample-economics.sql` (phrase `REMOVE STAGING SAMPLE ECONOMICS`) restores five functions exactly as the earlier migrations wrote them:

- `analytics.class_for`;
- `ops.connections`;
- `app_founder_overview`;
- `app_founder_activation`;
- `app_creator_insights`.

It then removes every object of the migration and its record.

It refuses, changing nothing, in any of these cases:

- a run was recorded;
- a synthetic account exists;
- another function uses the migration's objects;
- a later migration is recorded.

It is tested by `scripts/db/rollback-sample-economics-test.sh` (in `scripts/db/rollback-test.sh`). That test also checks the five restored functions against fingerprints taken from a database where the migration was never applied.

`scripts/db/staging-rollback-founder-reporting-identity.sql` (phrase `REMOVE STAGING FOUNDER REPORTING IDENTITY`) undoes `20270124000000`. It restores the two report functions and the two founder descriptions exactly as `20270122000000` wrote them, then removes the record. It refuses while a later migration is recorded. It is tested by `scripts/db/rollback-founder-reporting-identity-test.sh` (in `scripts/db/rollback-test.sh`, which runs it ahead of the sample economics rollback).

## 7. Tests

- `supabase/tests-local/730_sample_economics_isolation.sql` covers D5, R3.1, R3.2 (with the acceptance script embedded), R3.3 and R3.4.
- `supabase/tests/090_sample_economics_isolation.sql` contains catalog checks, safe on staging.
- `supabase/tests-local/750_founder_reporting_identity.sql` covers F13 (the founder's share in both reports, adding up, the North Star unchanged) and the viewed-state exceptions as members and the founder see them.
- `supabase/tests/092_founder_reporting_identity.sql` contains catalog checks, safe on staging: F13, the two viewed-state exceptions (owner only, no person named, members only their own insights, no settlement, qualification or rewards function calls them) and F10 to F12 (the refresh runs the existing check; no `sim` function treats sample creators apart; 40/20/40).

## 8. Founder decisions

- **F10, sample creators and qualification.** Sample creators go through the existing creator qualification journey: the same goals, counted on eligible members' behaviour, then the founder's review. Nothing qualifies them automatically. A sample creator never signs in, so the check runs only when the owner runs `ops.sample_creator_earnings_refresh`.
- **F11, fan pool share of sample creator revenue.** Approved. Simulated ad revenue attributed to sample creator content feeds the same fan pool as all other revenue (20%, unchanged), so genuine members share it. Synthetic revenue exists only inside a rehearsal, which always rolls back.
- **F12, weight of points earned on sample creators.** Approved. Genuine members' points earned on sample creators carry the same weight in the pool as points earned on genuine creators. No settlement or points function tells them apart.
- **F13, the three reporting classes.** Approved. Test accounts and the official account are class 3. The founder's own behaviour stays in classes 1 and 2, and is shown apart within them (`founder_activity`, sections 4 and 5).
