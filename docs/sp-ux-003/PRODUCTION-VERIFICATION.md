# SP-UX-003: Production verification and activation

## 1. One read-only verification query (D4, D9)

Run once in the member Production SQL Editor and send back the result (one JSON
document). It only reads: one `select`, no function that writes, nothing about
any individual member. It covers every switch, the required policy versions, the
loyalty configuration in force, the reading rules, the rewards consolidation
(handover), the emergency controls, the taxonomy version, the cover storage
bucket, the migration marker and a 14 day baseline of qualified views and
loyalty awards, which shows how fast views qualify today.

```sql
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'checked_at', pg_catalog.now(),
  'migrations', (select pg_catalog.jsonb_build_object('latest', max(version), 'count', count(*))
                 from supabase_migrations.schema_migrations),
  'switches', (select pg_catalog.jsonb_object_agg(s.feature, pg_catalog.jsonb_build_object(
                 'enabled', s.enabled, 'updated_at', s.updated_at, 'by', s.updated_by)) from ops.feature_switches s),
  'switch_events_recent', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'feature', e.feature, 'enabled', e.enabled, 'reason', e.reason, 'at', e.changed_at) order by e.id desc), '[]'::jsonb)
                 from (select * from ops.feature_switch_events order by id desc limit 25) e),
  'policy_required', (select coalesce(pg_catalog.jsonb_object_agg(p.document, pg_catalog.jsonb_build_object('version', p.version, 'set_at', p.set_at)), '{}'::jsonb)
                 from ops.policy_requirements p),
  'rewards_paused', (select r.paused from sim.reward_settings r limit 1),
  'photos_enabled', (select m.photos_enabled from ops.media_settings m limit 1),
  'handover', (select pg_catalog.jsonb_build_object('retired_at', h.retired_at, 'by', h.retired_by,
                 'rewards_consolidated', h.retired_at is not null) from sim.legacy_handover h),
  'loyalty_in_force', (select pg_catalog.to_jsonb(c) - 'period_anchor' || pg_catalog.jsonb_build_object('set_at', l.updated_at, 'set_by', l.updated_by)
                 from sim.loyalty_settings l join sim.loyalty_configs c on c.version = l.config_version),
  'loyalty_configs', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('version', c.version, 'approved', c.approved) order by c.version)
                 from sim.loyalty_configs c),
  'loyalty_emergency', (select pg_catalog.to_jsonb(e) from sim.loyalty_emergency e),
  'referral_rule_legacy', (select coalesce(pg_catalog.jsonb_object_agg(r.action, pg_catalog.jsonb_build_object('points', r.points, 'daily_cap', r.daily_cap)), '{}'::jsonb)
                 from sim.point_rules r join sim.reward_settings w on r.version = w.rule_version
                 where r.action in ('qualified_referral', 'own_audience_referral', 'qualified_referral_recognition')),
  'referral_awards_issued', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'after_handover', x.after_handover, 'action', x.action, 'points', x.points, 'status', x.status,
                 'awards', x.n, 'last_at', x.last_at) order by x.after_handover, x.action, x.points), '[]'::jsonb)
                 from (select l.created_at >= coalesce((select h.retired_at from sim.legacy_handover h), 'infinity') as after_handover,
                              l.action, l.points, l.status, count(*) as n, max(l.created_at) as last_at
                       from sim.points_ledger l
                       where l.reverses is null and l.action in ('qualified_referral', 'own_audience_referral', 'qualified_referral_recognition')
                       group by 1, 2, 3, 4) x),
  'reading_in_force', (select pg_catalog.to_jsonb(r) from sim.reading_rules_current() r),
  'reading_setting', (select pg_catalog.to_jsonb(s) from sim.reading_settings s),
  'reading_versions', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('version', r.version, 'approved', r.approved) order by r.created_at)
                 from sim.reading_rules r),
  'taxonomy_versions', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('release', v.release, 'status', v.status,
                 'activated_at', v.activated_at) order by v.id), '[]'::jsonb) from taxonomy.versions v),
  'cover_bucket', (select pg_catalog.jsonb_build_object('public', b.public, 'size_limit', b.file_size_limit, 'types', b.allowed_mime_types)
                 from storage.buckets b where b.id = 'profile-covers'),
  'baseline_14_days', pg_catalog.jsonb_build_object(
    'qualified_sessions_by_day', (select coalesce(pg_catalog.jsonb_agg(d order by d ->> 'day'), '[]'::jsonb) from (
        select pg_catalog.jsonb_build_object('day', (s.finished_at at time zone 'America/Toronto')::date, 'format', s.format,
               'qualified', count(*), 'members', count(distinct s.member_id),
               'median_seconds_to_qualify', round((percentile_cont(0.5) within group (order by extract(epoch from s.finished_at - s.started_at)))::numeric, 1),
               'median_required_ms', percentile_cont(0.5) within group (order by s.required_ms)) d
        from sim.reading_sessions s
        where s.outcome = 'qualified' and s.finished_at > pg_catalog.now() - interval '14 days'
        group by (s.finished_at at time zone 'America/Toronto')::date, s.format) x),
    'loyalty_awards_by_day', (select coalesce(pg_catalog.jsonb_agg(d order by d ->> 'day'), '[]'::jsonb) from (
        select pg_catalog.jsonb_build_object('day', (a.qualified_at at time zone 'America/Toronto')::date, 'outcome', a.outcome,
               'awards', count(*), 'members', count(distinct a.member_id), 'base_points', sum(a.base_points), 'bonus_points', sum(a.bonus_points)) d
        from sim.loyalty_awards a
        where a.qualified_at > pg_catalog.now() - interval '14 days'
        group by (a.qualified_at at time zone 'America/Toronto')::date, a.outcome) y))
)) as production_state;
```

What I read from the answer:

| Key | Needed for |
|---|---|
| `policy_required.privacy.version` = `1.1-interim` | D9: covers, Reposts and view counts are disclosed in 1.1 |
| `switches.clique_loyalty`, `switches.reading_sessions` | UX-01 and UX-06: what is earning today |
| `handover.rewards_consolidated`, `loyalty_in_force.version` | UX-06: the four step copy is accurate only with the handover recorded and `loyalty-eb2-a` in force |
| `loyalty_in_force` (base 4, Boost +4, Boost Plus +10, base uncapped, the separate consistency bonus budget) | The approved economic rules, as the server holds them |
| `referral_awards_issued` (10 points after the handover, both kinds) and `referral_rule_legacy` (used only before it) | The referral value actually issued, not assumed |
| `reading_in_force.version` | UX-01: which rule `reading-v3` replaces |
| `switches.creator_profiles`, `taxonomy_versions` (one `active`) | UX-03 and UX-08: the 22 topics |
| `switches.goal_discover`, `discover_affinity` | UX-09: which For you path runs |
| `switches.profile_covers`, `profile_reposts`, `post_viewer_counts`, `follow_lists_public` | D9 and D6 |
| `cover_bucket` (private, 307200, image/jpeg) | UX-05 |
| `baseline_14_days` | UX-01: today's speed of qualification, to compare after `reading-v3` |

## 2. Activation of the three completed features (D9)

Prerequisite (once): `policy_required.privacy.version` is `1.1-interim`. If it is
not, run this first. It requires the four Dec 5 versions; new and returning
members accept them once:

```sql
select ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim', '1.0-interim', '1.2-interim',
  'Wave 1 policies published Dec 5: Privacy Notice 1.1-interim, Rewards Rules 1.2-interim');
```

(Use the versions the query shows for terms and standards if they differ: the
call sets all four at once.)

Then, in **Control Center, Operational switches**, type a reason and turn on, in
this order:

1. `profile_reposts`. Reason: "SP-UX-003 D9: Reposts tab for visitors (Privacy Notice 1.1 section 5)".
2. `post_viewer_counts`. Reason: "SP-UX-003 D9: post view counts from 5 viewers (Privacy Notice 1.1 section 5)".
3. `profile_covers`. Reason: "SP-UX-003 D9: profile covers (Privacy Notice 1.1 sections 2, 5 and 10)".

Each takes effect at once and can be turned off the same way. Removing a cover
always stays possible.

Two minute check afterwards, on a phone:

* Open another member's profile: a **Reposts** tab lists what they reposted, each
  credited to its original creator.
* A post with 5 or more viewers shows its view count; one with fewer shows none.
* Your profile: **Edit cover**, choose a photo, drag to reposition, save; then
  replace it, then remove it.

## 3. Follower and following lists (D6): privacy wording for approval

Others' lists need one disclosure. Minimal change, as Privacy Notice
**1.2-interim**:

Section 5, "Who can see what", add after the Reposts line:

> * Who you follow and who follows you are listed on your profile for
>   signed-in members who can see your profile. People you've blocked (and
>   people who blocked you) aren't listed and can't see your lists, and
>   accounts hidden after a report aren't listed.

"What changed in version 1.2", one line:

> * **Followers and Following:** members who can see your profile can see who
>   you follow and who follows you (section 5).

Once approved: publish 1.2-interim, run `ops.set_policy_requirements` with
privacy `1.2-interim` (members accept it once), then turn on
`follow_lists_public` in Control Center. The blocking, visibility and moderation
rules are already enforced by the server (`app_member_follow_list`).

## 4. Release order: reading-v3, Rewards Rules 1.3-interim, Privacy Notice 1.2-interim (D1, D6)

Approved by the founder on December 5, 2026: Rewards Rules 1.3-interim (section 5
and "What changed") and Privacy Notice 1.2-interim (the Followers and Following
line in section 3 above). Both are published in the same release and required
in one call, so members go through one acceptance screen. Sign-up and continued
membership need the accepted versions to match `ops.policy_requirements`
exactly, so the text and the requirement go out minutes apart.

**Effective date.** Both texts say December 5, 2026, the day step 4 ran (brought forward from December 6 because the published texts and the required versions did not match, which held members and new sign-ups at the policy screen).
The effective date is the day both are required on Production: if step 4 happens
on another day, change the date in the release PR into `main` (both headers, the
privacy notice's section 11 line, `docs/policies/interim-1.0/README.md` and the
two pinned tests in `src/public`).

The release (founder). Points earning stays on throughout: between steps 2 and 4
the server already applies `reading-v3` while 1.2-interim is the required text,
a short inconsistency the founder accepted (one active member, simulated
rewards).

1. **Deploy**: merge the release PR into `main` (the new app and both texts). The
   member Production migration workflow runs only from `main` at a reviewed
   commit, so the merge comes first. The new app works on member Production's
   current schema until step 2 (Production compatibility check: every new call
   has a fallback), and the policy requirement doesn't change until step 4.
2. **Apply the two migrations** with Deploy database to member Production, from
   `main`, `expected_commit` set to the merge commit and `confirm_project_ref`
   `brfdqkondnnzsguailcc`: mode `plan` (expect exactly `20270118000000_reading_v3.sql`
   and `20270118100000_discover_eligibility.sql`), confirm today's backup, mode
   `apply` (phrase `APPLY TO MEMBER PRODUCTION`), then mode `check`.
   `reading-v3` goes into `sim.reading_settings`, and `sim.reading_rules_current()`
   maps only `reading-v1` to `reading-v2`, so v3 is the rule in force whatever the
   handover state (tested both ways: `supabase/tests-local/680_reading_v3.sql`,
   `supabase/tests/084_reading_v3.sql`). Balances, awards and sessions already
   opened are untouched.
3. **Confirm it is live**: `app.splitpost.ca/policies/rewards` shows
   1.3-interim and `/policies/privacy` shows 1.2-interim.
4. **Require both policies together** (SQL Editor), straight after step 3:

```sql
select ops.set_policy_requirements('founder', '1.0-interim', '1.2-interim', '1.0-interim', '1.3-interim',
  'SP-UX-003: Privacy Notice 1.2-interim (Followers and Following) and Rewards Rules 1.3-interim (reading-v3)');
```

5. **Turn on `follow_lists_public`** in Control Center, Operational switches.
   Reason: "SP-UX-003 D6: others' Followers and Following lists (Privacy Notice 1.2 section 5)".
6. **Final verification**: run the section 1 query once. Expect
   `reading_in_force.version` `reading-v3`; `policy_required` privacy
   `1.2-interim` and rewards `1.3-interim`; `switches.follow_lists_public`
   enabled; `migrations.latest` `20270118100000`, count 75; `rewards_consolidated`
   true, `loyalty_in_force` unchanged (`loyalty-eb2-a`) and
   `loyalty_emergency.earning_paused` false.

If a step fails, stop there and fix forward; nothing in these steps touches
balances.

Baseline to compare against afterwards (D4, December 5, 19:10 UTC, under
`reading-v2`): 2 qualified photo sessions, median 4.4 s; 1 qualified text
session, median 4.3 s; 3 loyalty awards, 12 base points, 0 bonus. Too small a
sample for conclusions; it is kept as the reference point.
