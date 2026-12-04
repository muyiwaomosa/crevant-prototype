# Founder decision package (Dec 4)

One place for every founder decision still open that touches the release.
Sources are cited so each can be checked; the research with verbatim quotes is
summarised here, not repeated. Nothing in this package is approved until you
say so.

**Headline.** No open product or policy decision blocks deploying to
Production. With every new switch off, deployment waits only on release
actions (section 1). Your decisions decide what can be **switched on** after
deployment (section 2). Section 3 can wait.

A correction on names: in the docs, **L8** is the 2,500 point qualification
threshold, not rules publication. Rules publication is **D07** (carried from
FR-04, A5 in the release plan). Both are below.

## 1. Deployment (blocks Production): one authorization, no product decision

| # | Decision | Proposed wording | Recommendation | Implication |
|---|---|---|---|---|
| 1 | **The consolidated Production authorization** (R5, `31-PRODUCTION-RELEASE-PLAN.md` 3.0) | "I accept the staging release of `d4502a8c3ccf7b061c94d7d6b116b8aae7acfc00` and authorize its deployment to member Production with every SP-MVP-EXT-001 switch off: the merge of PR-A into `main` (frontend to app.splitpost.ca); post-media to member Production at that commit; the out of order release of 20261225000000 (schema only, the official account not set up); PR-B; the member Production apply of the 15 migrations 20270104000000 to 20270116000000; PR-C. 20261223000000, 20261224000000, 20261226000000 and 20261227000000 stay held. `clique_loyalty` stays off, so the legacy handover is not recorded and legacy points work as today; activating it later needs its own authorization. No switch is turned on, no reward is made real, no paid AI is called, no policy is published and external registration is not changed by this authorization. A current backup point is confirmed." | Give it once LC9 is checked (hosted loyalty run passed Dec 4). Final package: `R5-AUTHORIZATION.md` | Members see today's app plus finished, switch-off work. Nothing activates. Reversible by the documented rollback |

## 2. Activation (blocks switching a capability on, not deployment)

| # | Decision | Proposed wording or values | Recommendation | Implication |
|---|---|---|---|---|
| 2 | **Member language for loyalty** (was "Eligible post") | Lead line: **"Earn points by keeping up with your Clique."** Detail moves to the Rules and Help | **Decided by your Dec 4 direction.** Copy change in progress (PR into staging) | Must land before `clique_loyalty` reaches members. No rule changes |
| 3 | **D07: the loyalty Rules section and its publication** (with Privacy Notice 1.1) | Proposed earning section, values provisional (EB2), for counsel: see 2a below | Approve the wording for counsel now; publish once with Privacy Notice 1.1 so members accept once | Unblocks `clique_loyalty` and the other member-facing switches. Publishing before the values (4) are final would state unapproved numbers |
| 4 | **Loyalty values** (A6: base, boost, weekly budget, 14 day cooldown, emergency thresholds, hold signal combinations) | EB2 provisional: 4 points per post; Points boost 4; boost budget 100 a week; no daily or weekly base limit; Clique replacement waiting period 14 days | Keep EB2 for the pilot, stated in the Rules as pilot values that may change with notice (L3); revisit with staging telemetry around Jan 22 | Required, with 3 and 5, before `clique_loyalty` goes on in Production |
| 5 | **Legacy handover authorization** (31, section 2.5) | "After the mandatory loyalty acceptance criteria passed on staging, I authorize turning `clique_loyalty` on in member Production, which retires legacy content awards (likes, saves, comments, reposts). Referral points continue. Legacy balances are kept and shown in the one balance." | Give it after your hosted acceptance run passes, together with 3 and 4 | Irreversible in practice (restore is owner only, refused while the switch is on). This is the moment the new earning model replaces the old |
| 6 | **A11: reading rule v1** (`sim.reading_rules.approved` is false) | reading-v0 as on staging: a post counts once it is on screen, active, for its reading time | Approve as tested on staging | Needed for `reading_sessions` in Production, which loyalty depends on |
| 7 | **D-7: which switch runs Discover "For you"** (`16-DISCOVER-RANKING.md:307`) | `goal_discover`, with today's Discover as the fallback | Approve `goal_discover`; decide D-1 (ranking logic) and D-2 (dr-0.1 values) after the evaluation in section 11 | Only affects Discover activation. Both switches deploy off |
| 8 | **FR-05 advertising activation** | One founder-managed campaign around Jan 5, with counsel reviewed ad texts | As recommended, separately from loyalty | Ads stay off until then |
| 9 | **P18 consent wording** (A4) | `24-CONSENT-WORDING.md`, with counsel's alternative "stops all use straight away; nothing is kept" | Take counsel's line | Needed only for the observed summary, creator background and Discover activity switches |
| 10 | **A1 to A3 mappings and delegate; D03 paid AI** | 149 mappings in 11 batches; Haiku with $20/$3 caps | Pilot batches first; paid AI stays off | Needed only for classification and focus switches |

### 2a. Proposed Rules wording: "Earn points by keeping up with your Clique" (for counsel; values provisional)

> **Earn points by keeping up with your Clique.**
> When a creator in your Clique publishes a new post, reading it earns you
> points. A post counts when you have it on screen and are actively reading
> for about the time it takes to read (or watch) it.
>
> **What counts.** New posts from creators who were in your Clique when they
> posted, read within 7 days. Each post earns once, however you reach it: a
> repost of a post you already read, or the same post published again, does
> not earn again. Your own posts don't earn you points. Likes, saves and
> comments are welcome but don't earn points.
>
> **Points boost.** If you kept up with a creator last week, your first new
> post from them this week also earns a Points boost. Boosts have a weekly
> budget; once it is used up you keep earning your regular points.
>
> **No daily limit.** Every post that counts earns, however many you read.
>
> **Checks.** To keep things fair we may hold points for review when activity
> looks unusual. Held points show as pending and are confirmed or removed
> after review, with the reason.
>
> **Pauses.** We may pause earning or boosts for everyone for a short time to
> protect the pilot. Points already confirmed stay yours.
>
> **What points are.** Points are part of the pilot. They have no cash value,
> can't be exchanged or transferred, and create no right to future payment.
> Pilot values (currently 4 points per post, a 4 point boost) may change
> with notice.

## 3. Deferrable (decide when the related work returns)

| # | Decision | Recommendation | Implication of waiting |
|---|---|---|---|
| 11 | **L8**: replace the lifetime 2,500 point qualification threshold | Replace with a relationship based condition when the economy is reconsidered | None while the unified economy is off |
| 12 | **P20**: declared versus observed creator reporting | (a) Aggregate only | None; nothing built depends on it |
| 13 | **P23**: retire the public "creator, fan or both" field; keep the intent answer private | (a) Retire it (one account type) | None until the onboarding intent screens ship; the field is no longer asked but still shows if set |
| 14 | **FR-03** Post Connection Score; **FR-08** public follow lists; **FR-07** messaging D1 to D11 | Defer FR-03; FR-08 with notice v1.1; messaging after the pilot starts | Not in this release |
| 15 | Control Center loyalty reconciliation page | **Deferred by your Dec 4 direction**; SQL reconciliation (`app_founder_loyalty_reconciliation`) is the release's audit | None |
