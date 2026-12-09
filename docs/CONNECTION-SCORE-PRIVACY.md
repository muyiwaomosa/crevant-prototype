# Connection Score on profiles: privacy note (draft for the founder)

Status: **the `profile_scores` switch is OFF** (migration 20261230000000). Nothing
described here is visible to anyone until the founder turns it on with
`app_founder_set_switch('profile_scores', true, <reason>)`, which is recorded.
This note is what the founder reviews before deciding.

## What another member would see when the switch is on

Through `public.app_member_connection(member)`, only for a member they may see:

* the member's **Connection Score** (cumulative recognition points, net of
  reversals);
* their **level** number and name (Member, Connector, Contributor, Influencer,
  Ambassador, Champion);
* the **next level's threshold** and **progress** toward it, in percent.

Nothing else.

## Who can see it

* **Signed-in Splitpost members with active membership only.** Visitors,
  anonymous sessions and public post previews can't call it (no grant to
  `anon`; no public page or preview includes it).
* Only about **another active member who is visible to the viewer**: no block
  in either direction, not suspended, with active membership. Otherwise the
  answer is empty (null), the same as when the switch is off, so it reveals
  nothing.

## What stays private, always

* Simulated earnings, creator shares and allocations, locked or unlocked.
* Unsettled, settled or held CP, and qualification state or review.
* Reward-eligible (redeemable) points and their review state.
* The ledger itself: which actions, on which posts, when, and for whom.
* Integrity information: reversals, holds, caps reached, Clique or per-pair
  limits, moderation and review data.
* Referral details: who someone referred (members see counts only, and only
  about their own link).

## What it is not used for

* Not for feed, discovery, search or advertising ranking: nothing but the
  display functions reads the score (check 046).
* No leaderboards, rankings or comparisons between members.
* Reaching a level or the 2500 qualification target unlocks nothing financial.

> **Approved direction, not yet implemented (founder, December 9, 2026, formally approved and baselined; R2).** Decision 9 reverses this for Community Champions only: opt-in, display name and counted points, no prizes, sample, test, team and under-review accounts excluded. No other ranking or comparison is introduced. Formally approved December 9, 2026 with amendment P1: opting out, blocks and account deletion take effect on the board immediately, enforced at the data-access level; only display name, position and counted points are shown. See the [SP-UX-002 v1.3 decision register](sp-ux-002/v1.3/00-DECISION-REGISTER.md).

## Before turning it on

* Mention in the Member Privacy Notice that other members can see a member's
  Connection Score and level (and in Rewards Rules 1.1, still a draft).
* Decide whether a member can hide their own score (not built; with the switch
  off nobody's score is shown).
