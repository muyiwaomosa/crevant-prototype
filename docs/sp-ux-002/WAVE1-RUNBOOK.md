# Wave 1 activation runbook (member Production)

Connection, loyalty, My Split and rewards feedback. Decisions D1 to D4 are in
`ACTIVATION-PLAN.md` section 1a. **Do not start until you have authorized
Wave 1 in writing and the prerequisites below are all done.** Run the steps in
one sitting, in order. Steps W1.4 to W1.6 should follow each other within a few
minutes.

Where to run: **CC** = Control Center in the Production app, signed in as the
founder. **SQL** = member Production SQL editor (project brfdqkondnnzsguailcc).

## Prerequisites

| # | What | State |
|---|---|---|
| P1 | Rewards Rules 1.2-interim and Privacy Notice 1.1-interim cleared by you and counsel (`policy-drafts/`) | open |
| P2 | D5 answered (Clique points and the Connection Score and monthly rewards; "as built" needs no change) | open |
| P3 | Publication PR (Claude prepares it once P1 is done): the two texts into `docs/policies/`, the registry entries, the final check evidence row in `docs/MEMBER-PRODUCTION.md`. CI green. Merging deploys the frontend | open |
| P4 | Your written Wave 1 authorization | open |
| P5 | Your founder account id. In SQL: `select id from auth.users where email = '<your sign-in address>';` (keep it out of chat and the repo) | at the time |

## Steps

**W1.0 State (SQL, read only).** One query, so you know where you start:

```sql
select (select string_agg(feature || '=' || enabled, ', ' order by feature) from ops.feature_switches) as switches,
       (select retired_at from sim.legacy_handover) as handover,
       (select paused from sim.reward_settings where id) as rewards_paused,
       (select unified_economy from sim.reward_settings where id) as unified_economy,
       (select config_version from sim.loyalty_settings where id) as loyalty_config;
```

Expected: every EXT switch false, handover null, rewards_paused true,
unified_economy false, loyalty_config `loyalty-v0`. Anything else: stop and
send it to me.

**W1.1 Publish (GitHub).** Merge the P3 PR (squash). When Vercel finishes, open
`/rewards-rules` and `/privacy` in the app: the headers read 1.2-interim and
1.1-interim.

**W1.2 Require the new texts (SQL).** Every member is asked to accept them on
their next visit, before they can use the app:

```sql
select ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim', '1.0-interim', '1.2-interim',
  'Wave 1: Rewards Rules 1.2-interim and Privacy Notice 1.1-interim published');
```

Then accept them yourself in the app (the update screen appears).

**W1.3 EB2 in force (SQL).** The approved copy, `loyalty-eb2-a` (added by 20270117000000, D4):

```sql
select ops.set_loyalty_config('loyalty-eb2-a', 'founder',
  'Wave 1: EB2 approved in full by the founder Dec 5 (D1, D4)');
```

**W1.4 Reading on (CC).** Feature switches > `reading_sessions` > reason
"Wave 1: reading thresholds approved provisionally (D2); notice 1.1 required" > Turn on.

**W1.5 Loyalty on (CC).** `clique_loyalty` > reason "Wave 1: EB2 in force;
legacy content handover executed (founder direction Dec 5 item 3)" > Turn on.
This records the handover. It cannot be undone from the app.

**W1.6 Resume simulated rewards (SQL), only after W1.5:**

```sql
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<founder account id>', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_founder_set_rewards(false);
commit;
```

**W1.7 Confirm (SQL).** Run the W1.0 query again. Expected:
`reading_sessions=true`, `clique_loyalty=true`, the other ten false; handover
set; rewards_paused false; unified_economy false; loyalty_config `loyalty-eb2-a`.

**W1.8 Welcome post (CC), if the official account is set up.** Official
announcements > the welcome post > Edit > the Wave 1 text in
`ACTIVATION-PLAN.md` section 8.

**W1.9 Use it (phone).** With a second member account that has you in its
Clique: open a post you published after it added you; stay on it for the
required time. My Split shows the points as confirmed and Connection shows the
creator's earning slot. This is using the product, not a gate: if it shows
nothing, send me a screenshot of My Split.

## If something goes wrong

| Situation | Action |
|---|---|
| Stop loyalty earning only (referrals keep working, confirmed points kept) | SQL: `select ops.set_loyalty_emergency_until('founder', '<reason>', true, false, null, null, null);` |
| Stop all point earning | W1.6 with `app_founder_set_rewards(true)` |
| Turn a feature off | CC, the same switch, with a reason |
| Legacy content awards | They stay retired after W1.5. Restoring them is owner only, with `ops.restore_legacy_content_awards` and its phrase, while `clique_loyalty` is off. Not part of any plan |

Throughout: paid AI, advertising, settlement, unified economy and external
registration stay off. No step here applies a migration.
