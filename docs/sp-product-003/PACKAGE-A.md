# SP-PRODUCT-003 v3.1 Package A: My Split clarity, membership interest, repost muting

Founder authorization: SP-PRODUCT-003 v3.1 (December 12, 2026) approved the consolidated Staging migration and this
package. Production is not authorized: the migration is held for member Production
(`supabase/members-held-migrations.txt`) and needs a separate release approval.

## What it changes

One migration, `20270126900000_pkga_my_split_interest.sql`, and the app code behind three new switches. Every switch
starts **off** and is independent, so deploying changes nothing a member sees until the founder turns one on.

| Switch | Member sees when on | When off |
| --- | --- | --- |
| `my_split_tabs` | My Split as three tabs: Overview, How to Earn, History. How to Earn states the rules in force, every number read from the engine through `app_earning_rules`. | My Split exactly as today. |
| `membership_interest` | Support offers $5, $10, $15, $25 a month, another whole-dollar amount ($1 to $500) or Not sure yet, then a confirmation step. Labelled "Interest only": nothing is charged and it is not a subscription. | Today's Support sheet ($3, $5, $10, not sure). |
| `repost_mutes` | "Mute reposts" on a member's profile menu: their reposts no longer introduce posts on the member's Home. Their own posts, the follow and the Clique are unaffected. | Hidden. A member who already muted can always unmute. |

The founder's Control Center gains a Membership interest panel: confirmed interest, unique members and creators, not
sure, the amounts chosen, a hypothetical monthly total labelled "interest, not revenue", and the dialog funnel for the
last 28 days. Only real members count (reporting class 1); sample and official accounts never do.

## What it does not change

* **No rule in force changes.** How to Earn reads the current loyalty, reading, referral and content advertising rows
  through the engine's own readers. It never shows a value per point, a conversion rate or any pilot figure (the CA$3
  per 1,000 CP assumption stays founder research only).
* Referral points stay 10, now named once in `sim.referral_points()` so the explanation and the award can't drift
  (a staging-safe check compares them).
* Support Intents stay non-binding. Existing $3 choices remain valid and are shown as "$3 a month". The recorder keeps
  its consent, rate limit and official-account refusals, and now also refuses sample creators (`not_available`).
* No payments, pledges, payouts, redemption or new infrastructure.

## Database objects

* `public.app_earning_rules()`: members only, read only, stable.
* `intent.support_amount(text)`, a rebuilt `support_intents_choice_check`, and `app_record_support_intent` replaced
  with the same safeguards plus the sample creator refusal.
* `ops.support_interest_record`, `public.app_record_support_interest_step` (switch gated, 120 an hour),
  `ops.membership_interest_report`, `public.app_founder_membership_interest` (founder only).
* `social.repost_mutes`, `social.repost_mute_events` (append only, RLS on, no direct grants),
  `app_mute_reposts` (switch gated, 120 an hour), `app_unmute_reposts` (always), `app_reposts_muted`.
* `app_home_feed_page` recreated with one added condition: a muted member's reposts are not sharers on the caller's
  Home.

## Tests

* `supabase/tests/103_pkga_my_split_interest.sql` (staging safe, read only).
* `supabase/tests-local/850_pkga_my_split_interest.sql` (behaviour, in a rolled back transaction).
* Rollback: `scripts/db/staging-rollback-pkga-my-split.sql` (phrase `REMOVE STAGING PACKAGE A`), tested by
  `scripts/db/rollback-pkga-my-split-test.sh`: refuses while any switch was ever turned on, any new amount was recorded
  or any mute event exists; otherwise restores every replaced function and constraint byte for byte and drops the rest.
* App: `src/app/api.pkga.test.ts`, `src/app/packageA.test.tsx`, and the My Split tab tests in `src/app/app.test.tsx`.

## Founder acceptance on Staging

1. Deploy the database (`Deploy database to staging`, branch `staging`, mode `apply`, project ref
   `kpudeppgokpjhvaqrprn`), then run it in `check` mode.
2. With all three switches off, My Split, Support and profiles look exactly as before.
3. Turn on `my_split_tabs`: three tabs; How to Earn shows 4 points per new Clique post, the qualified view rules,
   referrals at 10 points, and no money per point.
4. Turn on `membership_interest`: the new amounts, a confirmation step, the Interest only note; the Control Center
   panel counts the confirmation.
5. Turn on `repost_mutes`: mute a member whose repost shows on Home; the repost disappears, their own posts remain.
   Unmute brings it back.
6. Any switch can be turned off again at once from the Control Center.

### Hosted checks (suite `pkga`)

Steps 3 to 5 also run as a hosted browser check, at mobile (390x844) and desktop (1440x900), with a screenshot of
every step: the workflow `Staging acceptance`, branch `staging`, suite `pkga`. It needs `my_split_tabs`,
`membership_interest`, `repost_mutes` and `creator_profiles` on; before anything is seeded it refuses, naming what is
off. It reuses the v1.3 test accounts and content (`scripts/db/staging-acceptance-ux13-accounts.sql -v purpose=pkga`),
records and then withdraws one membership interest, sets and lifts one repost mute, and removes the accounts at the
end as every acceptance run does. The screenshots and results are the run's 7 day artifact
(`staging-acceptance-browser`), never the repository. The Control Center membership interest panel is founder only, so
the run reports it as not covered and it stays on the founder's own checklist.

## Referral value: one source on screen

Every referral figure a member sees comes from the connection schedule. Once rewards are consolidated (the
legacy handover recorded, as on Staging and member Production since December 6), the app shows
`CONSOLIDATED_REFERRAL_POINTS` (10) in place of the legacy `gam2-v1` rule, and that is exactly what
`sim.referral_award` writes. Before the handover, the schedule's legacy value is shown, which is what the award
gives then. How to Earn reads the same schedule value, so it can't disagree with the referral card in either
state. `src/app/referralPoints.test.ts` fails if the app's value, `sim.referral_award` and `sim.referral_points`
ever differ. The legacy `gam2-v1` rows stay in place because pre-handover awards and existing ledger entries
still use them. `app_points_schedule` is not redefined to report the consolidated value itself: it was released
to member Production through an independent migration (20261231800000), so a held migration replacing it would
entangle the member Production hold rules for no gain over the app's guarded value.
