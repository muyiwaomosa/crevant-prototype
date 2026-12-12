# SP-PRODUCT-003 v3.1 Package F: gamification and My Split, the pilot view (Staging)

Migration `20270127400000_pkgf_pilot_split.sql`, held from member Production until a separate release approval.
Everything new sits behind one switch, `pilot_split`, created off. Off, My Split has no Pilot entry and
`/app/split/pilot` is not found.

## What it is

Package F prepares the replacement pilot experience for members. It shows each member what the proposed pilot economy
(Package B's shadow engine) holds for them, **in points only**. It is read from the shadow ledger the founder's
simulation runs write; Package F itself writes nothing.

## What the member sees

A **Pilot preview** card in My Split (beside Community Champions) opens `/app/split/pilot`:

| Section | What it shows |
|---|---|
| Your points | Lifetime, available, pending review and simulated redeemed points |
| Progress | Available points toward the minimum redemption of the active pilot configuration (2,500 CP) |
| Qualification checklist | Package B's own checks, each met or not yet: 2,500 CP available, account age (30 days), active on 8 days in 30 (with the member's count), verified email, current policies, good standing |
| Milestones | 100 Getting Started, 250 Building Connections, 500 Gaining Momentum, 1,000 Active Contributor, 1,500 Consistent Contributor, 2,000 Almost There, 2,500 Unlock Your Split |
| Your relationships | The member's level with each creator they read (New, Growing, Regular, Loyal, Champion), the points a read earns at that level, the weeks to the next level and what it would earn |
| Your readers | As a creator, how many readers they have at each level (counts only, never names) |
| Points per post | The member's own posts (the 20 most recent with pilot points): points, reads and the share from takes (reactions) |

A disclosure at the top says it is a simulation of a proposed pilot: nothing is paid, redeemable or guaranteed, and
current points and rewards are unchanged.

## Definitions

* **Lifetime:** every shadow entry for the member except simulated redemptions.
* **Available:** lifetime less simulated redemptions (Package B's balance).
* **Pending review:** live awards for the member's reads, or of their posts, that the live engine is still holding for
  review with no decision, valued at today's level for that reader and creator. A rejected award never counts. Nothing
  is recorded.
* **Simulated redeemed:** the founder's simulated redemptions (Package B). Members cannot redeem; there is no member
  redemption path.
* **Milestones** are worked out from lifetime points each time the page is read, so a simulated redemption never takes
  a milestone away. They are recognition only: never recorded, never added to any ledger, never worth or promising a
  point. They introduce no financial point obligation.

## What it does not change

* No money value is shown or returned. The research valuation (`cents_per_1000`) stays in the founder's report, as the
  v3.1 decision requires until member facing monetary simulation is separately approved.
* No earning rule, balance, award, live or shadow ledger row, qualification or payment changes. The function is
  declared stable and writes nothing (checked in 108 and 900).
* No existing screen changes while the switch is off. With it on, My Split gains one link card; its tabs and figures
  are unchanged.
* Members still cannot read any shadow table or helper directly.

## Tests

* `supabase/tests-local/900_pkgf_pilot_split.sql`: off by default; a reader's figures (lifetime, available, pending,
  simulated redeemed, progress, checklist and thresholds, levels, never a blocked creator, no money); a creator's points
  per post (creator and reaction shares, own live posts only) and readers by level; milestones on lifetime points;
  nothing live or shadow written.
* `supabase/tests/108_pkgf_pilot_split.sql`: Staging safe catalog check.
* `scripts/db/rollback-pkgf-pilot-split-test.sh`: the Staging rollback (`REMOVE STAGING PACKAGE F`).
* `src/app/api.pkgf.test.ts`, `src/app/packageF.test.tsx`: the call and its fallback, the switch, every section, empty
  and error states, no money on screen.

## Founder acceptance on Staging

1. Deploy the database (`Deploy database to staging`, branch `staging`, mode `apply`, then `check`).
2. With `pilot_split` off: My Split shows no Pilot preview card; `/app/split/pilot` shows not found.
3. Turn on `shadow_engine` and run the simulation from Insights, Operations, Pilot economy simulation, so there are
   shadow figures to show.
4. Turn on `pilot_split`. In My Split, open Pilot preview as a member who has read other members' posts: the four point
   figures, progress toward 2,500 CP, the checklist, milestones, relationship levels and points per post appear, with
   no dollar figure anywhere.
5. Compare the member's lifetime and available points with the founder report's figures for that member.
6. Turn `pilot_split` off again at any time from the Control Center; the card and page go away.

## Automated acceptance of Packages B to F together

Two runs of the workflow **Staging acceptance**, both started by hand from `staging` with the project reference typed
to confirm:

* suite `sql`: `scripts/db/staging-acceptance/sp-product-003-bf.sql`, one transaction that is always rolled back. Three
  test members (Ana, Ben, Cy) and the staging founder go through Packages B to F on the real Staging database: everything
  off first, then reactions, conversations, the Activity Centre, the shadow engine (run as the founder, twice) and the
  pilot view, then all five together and all off again. It proves the off state, takes and their 50/50 attribution,
  threaded replies and unread counts, notifications and the bell, progressive points, reconciliation, the pilot view's
  figures and milestones, that no money value appears, and that no real member's live points, ledger or awards change.
  The switches change only inside the transaction; nothing is kept.
* suite `pkgbf`: `e2e/hosted/sp-product-003-bf.hosted.cjs`, the hosted app at mobile and desktop as the v1.3 test
  accounts (seeded with `-v purpose=pkgbf`, which adds a comment by Grace on each member's post, and always removed):
  Add your take, the bell and Notifications, a threaded reply to Grace, Conversations and My Activity, and the pilot
  view, with a screenshot of every step. It needs `reactions`, `conversations`, `activity_centre` and `pilot_split` on,
  and checks that first. The shadow engine is founder only, so it is a SKIP row there (the `sql` suite runs it).
