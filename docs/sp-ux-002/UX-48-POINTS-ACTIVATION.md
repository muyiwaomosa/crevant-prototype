> **Superseded, Dec 3, 2026 (founder decision).** This plan will not be executed. Production rewards stay paused and gam2-v1 is not activated; the revised loyalty strategy in SP-MVP-EXT-001 replaces it. Kept for reference: its root-cause analysis and demonstration remain accurate.

# UX-48: Connection Points for founder testing on member Production

Prepared Dec 2, 2026 under delegated implementation authority; revised the
same day for member Production after G3. Nothing here
is a founder approval and nothing in this document has been run on member
Production, staging, Vercel or any hosted database. Every result quoted below
comes from a local Supabase stack built at member Production's applied set
(through 20261231920000).

**Finding (founder):** on member Production, Connection Points (CP) are not
awarded when interacting with content.

**Short answer:** issuance is paused (`sim.reward_settings.paused = true`
since SP-GAM-003 step 4 on Nov 29; step 11 was never run, and decision D15 of
Dec 1 keeps it paused until a separate activation authorization). Nothing
else is broken. Resuming issuance is one recorded statement. The minimum safe
activation below keeps the unified economy off (CP stay simulated
recognition, never money), keeps every cap enforced, keeps the rule version
`gam2-v1`, and is limited to the existing founder and test accounts because
registration and external member access stay closed. No migration is needed.

## 1. Root cause: every gate an award passes

Member Production is through **20261231920000**: G3 (apply run 46888973655
at `main` ba98b99, Dec 2) applied the five SP-UX-002 migrations, including M5
(20261231800000, the pilot cap configuration). `config/member-production-schema.json`
still says 20261231600000 until the correction release; don't rely on it.
Line numbers below are in 20261231800000 unless another migration is named.

Every CP goes through `sim.award` (triggers on saves, comments, reposts,
likes and posts; the video report; share verification; referrals). In order:

| # | Gate | Where it is read | State on member Production | Effect today |
|---|---|---|---|---|
| G1 | **Rewards pause** `sim.reward_settings.paused` | Checked **first**, in `sim.award` (l.176), before anything else, so nothing at all is written while paused; again in `sim.award_core` (l.214). The app reads it through `app_features().rewards = not paused` (20261217000000 l.54) and shows "Points are paused right now" | **`true`** (SP-GAM-003 step 4; steps 10 and 11 outstanding; D15 keeps it paused) | **Blocks every award for everyone. This is the cause.** |
| G2 | **Required document versions** `ops.policies_outstanding` | `social.current_member()` refuses every member function with `policies_not_accepted` (20261231300000 l.90); `sim.award` records any award for such a member in `sim.unrewarded` as `policies_not_accepted`, never rewarded later (`sim.award` l.179, after the pause check) | Required: terms, privacy, standards `1.0-interim`, rewards **`1.1-interim`** (step 8, Nov 30). Rules 1.1 is published (`docs/policies/interim-1.0/REWARDS-RULES.md`, #184 and #186; `/rewards-rules` shows 1.1-interim). Founder accepted (step 9); test account A was outstanding at the last record (Nov 30); B unknown. The preflight (section 4, step 1) shows each account | A test account that has not accepted can't act at all, and once points are resumed, CP others trigger for it (a verified share) are lost for good. While paused nothing is written (local probe at 920000: `unrewarded=none`). Historical note: before G3 the acceptance was checked before the pause, so `policies_not_accepted` rows written between Nov 30 and G3 may exist; the preflight counts them |
| G3 | **Rule version** `gam2-v1` | `sim.point_rules` for `reward_settings.rule_version` (20261230000000 l.131 to l.149) | `gam2-v1` (step 5) | Like 0, original post 0, follow and Clique add 0. Save 2 (Clique 10), meaningful comment 3 (15), video completion 3 (15), repost 5 (25), verified share 5 (25) |
| G4 | **Eligibility** | `sim.award_core`: rule with points > 0 (l.226); never own content (l.230); source key unused; a share click never earns, only a verified share (l.238); once per member, post and action, so undo and redo never earn again (l.247). Acting member: active, unexpired `ops.member_access` and a complete profile (`social.current_member`); the server refuses a repost of your own post. A comment counts only with 20 or more visible characters (`social.meaningful_comment`) and not as a repeat within the duplicate window | All three accounts are members (founder cohort and testers, per the SP-UX-001 release record: 3 accounts) | Likes earn 0 by design; self actions earn 0 by design |
| G5 | **Caps** | Per-action daily counts (save 5, comment 5, video 5, repost 3, verified share 3) l.261; 200 CP a day l.279; 100 CP from one creator a day l.288 (Clique values count in full). The per-action counts and the 200 are governed by `aggregate_caps_enforced`, the per-creator limit by `creator_cap_enforced`; both created **true**, changed only through `ops.set_economy_setting` (recorded in `sim.economy_events`; a direct update is refused by the trigger `reward_settings_cap_mode_guard`) | Both `true`, no recorded change (the preflight confirms) | Expected limits only; excluded contributions are recorded in `sim.unrewarded` (with the would-be points for the 200 and per-creator limits) and the app says "Daily points limit reached" |
| G6 | **Clique ×5** | `v_clique` (l.267): the creator has been in the member's Clique, continuously, for at least `clique_min_age` (24 hours) | 24 hours | Only the multiplier waits. With a Clique younger than 24 hours the base points are awarded at once (`v_points := v_rule.points`). Verified locally |

**Not gates:** the unified economy being off does not block CP; it makes new
CP non-redeemable recognition (`redeemable = false`, `economy = false`), which
still counts in the Connection Score, today, this month and level. The app
has no separate gate: it reads `app_features().rewards` and the server's
confirmed award (`app_latest_award`).

## 2. What resuming issuance would also switch on, and how each stays off

| Item | Starts with CP? | Why it stays off |
|---|---|---|
| Legacy progression goals (`progression` switch) | **Yes, if the switch is on**: `app_my_progress` records goals-based supporter qualifications while the economy is off (20261218000000 l.597; 20261231100000 only blocks this with the economy on) | Step 3 turns `progression` off (SP-GAM-003 step 10, first half). The preflight shows its state |
| Supporter qualification (2,500 CP) | No | `sim.check_connection_qualification` returns unless `unified_economy` is on (20261230000000 l.746) |
| Earnings release, settlement | No | Nothing settles without a month close by the founder; `sim.release_qualified` runs only inside `app_my_progress` with `progression` on; there is no revenue (0 revenue entries) |
| Financial projections, pool value | No | All simulated cents come from `sim.revenue_entries`; advertising is off, so there are none |
| Advertising revenue | No | `ads` switch off; not touched |
| Referral rewards | Only for an already registered referral whose first follow comes after the resume | Registration stays closed, so no new referrals. The preflight shows each account's registration and referrer; a legacy referral award would be `pending_review` (economy off: reward-eligible, simulated) and the founder rejects it in the referral review |
| Member-visible scores (`profile_scores`) | No | Switch off |
| Post Insights verified shares | Yes, counts become non-zero | Intended (it read 0 only because of the pause) |

## 3. Restriction to the existing authorized accounts

There is no per-account award switch: resuming issuance applies to every
active member. The restriction is that **only the founder and the test
accounts hold membership** and nobody new can join:
* registration paused (`ops.registration_settings.paused`), so no sign-up or
  invitation creates an account;
* external member access closed (`ops.set_external_access(.., false)`), so no
  membership can be granted, restored or widened for anyone but the launch
  founder; closing revokes nobody, so the test accounts keep their access.

**Any account that is neither founder nor test** (preflight row 102 must be
0): stop before step 5. The founder either confirms in writing that the
account is an authorized tester, or removes its membership with
`select ops.revoke_member_access('<user id>', 'founder', 'UX-48: points testing is limited to founder and test accounts');`
(recorded in `ops.member_access_events`; it takes effect on the next request;
nothing of the account is deleted). Restoring it later needs
`ops.grant_member_access` while external access is open. Its CP, if any, are
untouched.

## 4. The activation, in order

Member Production SQL Editor unless stated. Stop rule: if any result differs
from the expected one, stop and send it.

**How the pause is changed on Production as it now stands.** M5 added a
guard only for the two cap settings; `paused` has no guard trigger and no
ops function, and it is not a Control Center switch
(`app_founder_set_switch` covers `ops.feature_switches` only). The founder
function `app_founder_set_rewards(p_paused)` exists but has no Control Center
control and can't be called from the SQL Editor (it needs a signed-in
founder). So the working statement is the SP-GAM-003 section 8, level 3
update in the SQL Editor, which records actor and reason in
`sim.reward_settings.updated_by` and the time in `updated_at` (there is no
separate event table for the pause; note each change in the release record).
Verified locally at 920000: the update is allowed, takes effect on the next
award and leaves the cap settings untouched.

**Step 1. Preflight (read only, changes nothing).**

```sql
-- UX-48 preflight. READ ONLY: one SELECT, changes nothing. Member Production SQL Editor.
with s as (select to_jsonb(r) as j from sim.reward_settings r where r.id),
mem as (
  select a.user_id, a.cohort, a.status, a.expires_at, p.username,
         a.user_id = (select m.founder_user_id from ops.member_launch_settings m where m.id) as launch_founder
  from ops.member_access a left join public.profiles p on p.id = a.user_id
)
select 1 as n, 'database' as section, 'latest migration applied' as item,
       (select max(version) from supabase_migrations.schema_migrations) as value
union all select 2, 'rewards', 'paused / rule version / unified economy / original posts in pool',
       (select (j->>'paused') || ' / ' || (j->>'rule_version') || ' / ' || (j->>'unified_economy') || ' / ' || (j->>'original_posts_in_pool') from s)
union all select 3, 'rewards', 'cap settings (20261231800000)',
       (select coalesce('aggregate_caps_enforced=' || (j->>'aggregate_caps_enforced') || ' creator_cap_enforced=' || (j->>'creator_cap_enforced'),
                        'NOT PRESENT: M5 is not applied, stop') from s)
union all select 4, 'rewards', 'last changed by', (select (j->>'updated_by') || ' at ' || (j->>'updated_at') from s)
union all select 9, 'rewards', 'economy setting changes recorded (sim.economy_events)',
       (select coalesce(string_agg(e.setting || '=' || e.value || ' by ' || e.actor || ' at ' || e.changed_at, '; ' order by e.id), 'none') from sim.economy_events e)
union all select 5, 'switches', 'all', (select string_agg(feature || '=' || enabled, ' ' order by feature) from ops.feature_switches)
union all select 6, 'policies', 'required versions', (select coalesce(string_agg(document || ' ' || version, ', ' order by document), 'none') from ops.policy_requirements)
union all select 7, 'access', 'registration (paused, total cap, used)',
       (select r.paused || ', ' || r.total_cap || ', ' || (select count(*) from ops.registrations) from ops.registration_settings r)
union all select 8, 'access', 'external member access approved', (select external_access_approved::text from ops.member_launch_settings where id)
union all
select 10 + row_number() over (order by m.cohort, m.username), 'member',
       coalesce(m.username, '(no username)') || ' [' || m.cohort || case when m.launch_founder then ', launch founder' else '' end || ']',
       m.status || case when m.expires_at is not null then ' until ' || m.expires_at::date else '' end
       || '; outstanding: ' || coalesce((select string_agg(r.document, ',') from ops.policy_requirements r
                                         where not exists (select 1 from ops.policy_acceptances x where x.user_id = m.user_id and x.document = r.document and x.version = r.version)), 'none')
       || '; ledger rows ' || (select count(*) from sim.points_ledger l where l.member_id = m.user_id)
       || ', CP ' || coalesce((select sum(l.points) from sim.points_ledger l where l.member_id = m.user_id), 0)
       || '; never-rewarded (policies_not_accepted) ' || (select count(*) from sim.unrewarded u where u.member_id = m.user_id and u.reason = 'policies_not_accepted')
       || '; registration ' || coalesce((select g.kind || case when g.referrer_id is not null then ' by ' || coalesce((select q.username from public.profiles q where q.id = g.referrer_id), 'someone') else '' end
                                         from ops.registrations g where g.user_id = m.user_id), 'none')
from mem m
union all select 100, 'totals', 'ledger rows / redeemable / economy', (select count(*) || ' / ' || count(*) filter (where redeemable) || ' / ' || count(*) filter (where economy) from sim.points_ledger)
union all select 101, 'totals', 'qualifications / revenue entries / settlements',
       (select count(*) from sim.qualifications) || ' / ' || (select count(*) from sim.revenue_entries) || ' / ' || (select count(*) from sim.settlements)
union all select 102, 'totals', 'members who are neither founder nor tester (must be 0 before step 5)',
       (select count(*)::text from ops.member_access a where a.status = 'active' and a.cohort not in ('founder', 'tester'))
order by 1;
```

Expected: row 1 `20261231920000`; row 2 `true / gam2-v1 / false / false`;
row 3 `aggregate_caps_enforced=true creator_cap_enforced=true`; row 9 `none`
(no economy setting has been changed since M5); `ads=false`, `profile_scores=false`;
rewards `1.1-interim` required; one row per member: the founder (launch
founder) and the test accounts, nobody else; row 100 redeemable and economy
`0`; row 101 `0 / 0 / 0`; row 102 `0`.

If the test accounts show a cohort other than `tester`, that is fine; row 102
then lists them and the founder confirms by username that they are the test
accounts. Keep the usernames for section 6.

**Step 2. Keep access closed** (only if row 7 or 8 is not already closed).

```sql
select ops.set_registration_settings('founder', 'UX-48: closed while founder tests Connection Points', p_paused => true);
select ops.set_external_access('founder', false);
```
(The Control Center Registration panel can pause registration too.)

**Step 3. Accept Rules 1.1, then progression off.** Every account that
will test signs in to app.splitpost.ca and accepts at "Updated Splitpost
policies" (founder first: until then the Control Center itself is refused).
Then, as the founder, Control Center (`/app/control`), Operations,
Operational switches: Reason "UX-48: legacy supporter goals off; Connection
Score only (SP-GAM-003 step 10, first half)", then "Turn progression off".
Skip if row 5 already shows `progression=false`. Do not run the second half
of step 10 (the unified economy stays off).

**Step 4. Re-run the preflight.** Expected as step 1, plus `progression=false`
and `outstanding: none` for every account that will test.

**Step 5. Resume Connection Points.** The founder authorization (section 9)
is recorded in `updated_by`:

```sql
update sim.reward_settings
set paused = false, updated_at = now(),
    updated_by = 'owner:founder UX-48 founder and test accounts only, simulated CP'
where id
returning paused, rule_version, unified_economy, updated_at;
```
Expected: `false | gam2-v1 | false | <time>`. **Note the time: it is T1,
the start of the test window.**

Nothing else changes: **rule version** stays `gam2-v1` (no
`ops.set_rule_version`); **caps** stay enforced (no `ops.set_economy_setting`
call; D10's observe mode needs `gam2-v2` and Rules 1.2, neither authorized);
**unified economy** stays off (D15).

**Step 6. Smoke test** with the test accounts, as SP-GAM-003 section 10 P5
to P10: like (no points, no feedback), save +2, comment of 20+ characters +3,
repost +5, each shown beside the action and in the Score chip without a
reload; a share click says "Sharing earns no points by itself"; the other
account opens the copied link signed in and saves: the sharer gets "Your
share was verified: +5 Connection Points". A Clique creator added less than
24 hours ago earns base points; after 24 hours ×5.

No `ops.set_economy_setting` call is part of this plan. A direct update of a
cap setting is refused (`cap_mode_changed_outside_set_economy_setting`).

## 5. Unified economy off: what the CP are

Every CP earned in this window is **non-redeemable recognition**
(`redeemable = false`, `economy = false`): it counts in the lifetime
Connection Score, today, this month and the level, and nothing else. It never
enters the simulated pool, never settles, never qualifies anyone for
supporter rewards, and turning the economy on later does not convert it (an
award keeps the economy flag it was given). My Split says "Rewards
eligibility isn't switched on yet. Your contributions are still recognized."
and every amount stays Simulated. There are no payouts and nothing is money.

Known gap: Rules 1.1 describes the one-currency economy ("takes part in the
monthly simulated rewards"). For founder and test accounts only, with no
month close, this is a documented difference rather than a member exposure;
it must be resolved (economy on, or Rules 1.2) before any other member earns.

## 6. Test data: identification and treatment

Every award of the test window is identified without new tooling: ledger rows
of the founder and the test accounts with `created_at` between T1 (step 5)
and T2 (the pause, section 7), rule version `gam2-v1`, `economy = false`.

**Option A (recommended): keep and exclude.** Nothing is deleted. The
founder pilot read functions already exclude the founder and tester cohorts
and start at `ops.pilot_starts_at()`; set the pilot start after T2. The test
accounts keep a visible score, which only they see (`profile_scores` off).

**Option B: documented reset before the pilot**, through the existing
recorded reversal `sim.reverse` (one append-only reversal row per award; the
original rows stay for audit; the scores return to their earlier value).
Replace the usernames and times; run in a transaction and check the counts
before committing:

```sql
begin;
select count(*) as reversed from (
  select sim.reverse(l.source_key, 'ux48-test-reset:' || l.id)
  from sim.points_ledger l join public.profiles p on p.id = l.member_id
  where p.username in ('<founder>', '<test a>', '<test b>')
    and l.created_at >= '<T1>' and l.created_at <= '<T2>'
    and l.reverses is null and l.points > 0
    and sim.award_state(l.id) in ('recognized', 'approved', 'pending_review')
) x;
select p.username, sim.connection_score(p.id) from public.profiles p where p.username in ('<founder>', '<test a>', '<test b>');
commit;  -- or rollback
```
Verified locally (rolled back): 15 awards reversed, scores 23 and 95 back to
0. Consequence: a reversed award still counts as "already rewarded" for that
member, post and action, so the same account can't earn again on the same
post. Social records (saves, comments, reposts, shares) are not touched;
deleting them is ordinary member deletion. Account deletion with balance
closure (`app_founder_delete_member`) is for test accounts that should not
exist in the pilot; it refuses the founder. **No migration is needed.**

## 7. Reversibility

Pause again (T2), at any time, effective on the next award:

```sql
update sim.reward_settings set paused = true, updated_at = now(),
       updated_by = 'owner:founder UX-48 test window closed' where id
returning paused, updated_at;
```
Effect (verified locally): no new CP for anyone, actions still work, the app
shows "Points are paused right now" on the chip and "Connection Points are
paused..." on My Split and Boost; **CP already earned remain** in the score
and history (95 stayed 95). Nothing at all is written while paused, not even
`policies_not_accepted` rows (the pause is checked first). Resume again with
step 5 (same statement, `paused = false`, a new `updated_by` reason).
Progression can be switched on again in the same Control Center panel.
External access reopens only with `ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS')`.

## 8. Monitoring during the window

```sql
-- Read only. Replace <T1>.
select coalesce(p.username, '?') as member, a.cohort, l.action, count(*) as awards, sum(l.points) as cp,
       count(*) filter (where l.clique) as clique_awards,
       count(*) filter (where l.redeemable or l.economy) as must_be_zero
from sim.points_ledger l
left join ops.member_access a on a.user_id = l.member_id
left join public.profiles p on p.id = l.member_id
where l.created_at >= '<T1>'
group by 1, 2, 3 order by 1, 3;
select reason, count(*) from sim.unrewarded where created_at >= '<T1>' group by 1 order by 1;
```
Stop and pause if: any award goes to an account that is not founder or test;
`must_be_zero` is not 0; a qualification, revenue entry or settlement appears
(preflight row 101).

## 9. Authorizations

| Item | Status |
|---|---|
| Resume CP on member Production (step 5) | **Founder authorization needed.** SP-GAM-003 step 11 was approved on Nov 29, but D15 (Dec 1) keeps rewards paused until a separate activation authorization; this request is that authorization only if the founder records it as such |
| Progression off alone (step 3) | Approved as SP-GAM-003 step 10 (Nov 29); doing it without the economy half is a **founder confirmation** |
| Unified economy off, rule version `gam2-v1`, caps enforced | Already in force; no change (D15; D10 observe mode not authorized) |
| Registration paused, external access closed | Narrowing only; founder runs them if not already closed |
| Revoking any non-test account (section 3) | **Founder decision**, only if the preflight shows one |
| Test data option A or B (section 6) | **Founder decision before the pilot** |
| Accepting Rules 1.1 in the app | Each account itself; no configuration |

## 10. Local demonstration

Local stack `sp-ux48-points` (its own ports), migrations exactly the member
subset through 20261231920000 (member Production after G3), configured as
member Production today (rewards paused, `gam2-v1`, unified economy off, progression
on, ads off, registration paused, external access closed, rewards 1.1-interim
required), then the steps above. Founder plus two testers; Ben has Ada in his
Clique for 25 hours, the founder for minutes. Browser at 390×844,
deviceScaleFactor 2. 33 checks passed, 0 failed:

* before the plan: caps `true`/`true`, no economy events; no award for
  anyone; a probe for an unaccepted tester writes nothing while paused and
  `policies_not_accepted` once resumed;
* the Control Center switch is refused until the founder accepts Rules 1.1;
* founder (Clique under 24 hours): save "+2 CP", comment "+3 Connection
  Points", repost "+5 CP", each in the ledger with `clique=false`, chip 0 to 10
  without reload; like nothing; share click nothing;
* Ben (Clique over 24 hours): save via the shared link "+10 CP" and the
  founder's share verified (+5, shown on the founder's open page as "Your
  share was verified: +5 Connection Points"); comment +15, repost +25;
* creator cap: at 95 CP from Ada, a +25 repost is refused ("Daily points
  limit reached"; `sim.unrewarded` records `creator_daily_limit points=25`); per-action count: the founder's sixth save is refused;
* self actions (save, comment on own post; own repost refused): 0;
* My Split shows 95, level 1, 5 to Connector, "Rewards eligibility isn't
  switched on yet";
* paused again: paused wording, a save records nothing, 95 stays.
* Ledger: 15 rows, 0 redeemable, 0 economy; 0 qualifications, revenue
  entries and settlements.

Rolled back SQL checks on the same migrations: observe mode is recorded in
`sim.economy_events` and only through `ops.set_economy_setting`; a direct
cap update is refused; the direct `paused` update is allowed and recorded in
`updated_by`.

Screenshots and the ledger log (local scratchpad,
`acceptance/points/`): `m920-p00` to `m920-p18` and `m920-ledger-log.txt`
are this run at 20261231920000. The earlier run at 20261231600000, before G3
was known, is kept apart in `pre-g3-600000/` and is superseded.

No product defect was found: base points are not delayed by the Clique wait,
and the feedback appears beside each action and on the chip.
