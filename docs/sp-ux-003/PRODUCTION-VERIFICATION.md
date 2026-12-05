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

## 4. Release order for reading-v3 and Rewards Rules 1.3-interim (D1)

Sign-up and continued membership need the accepted versions to match
`ops.policy_requirements` exactly, so the new rules text and the database
requirement go out together. Awaiting founder approval: the 1.3-interim text
(`docs/policies/interim-1.0/REWARDS-RULES.md`, section 5 and "What changed")
and its effective date (December 8, 2026, a placeholder that moves with the
release).

1. Apply migration `20270118000000_reading_v3.sql` with the member Production
   migration workflow. It adds `reading-v3` and the server-side one-post-at-a-time
   rule; existing balances and awards are untouched.
2. Merge the release into `main` so the 1.3-interim text and the new client
   tracker deploy.
3. Within a minute or two, in the SQL Editor (use the terms, privacy and
   standards versions the query in section 1 shows):

```sql
select ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim', '1.0-interim', '1.3-interim',
  'SP-UX-003 D1: Rewards Rules 1.3-interim, qualified views need real attention (reading-v3)');
```

4. Run the section 1 query again: `reading_in_force.version` is `reading-v3` and
   `policy_required.rewards.version` is `1.3-interim`. A day later its
   `baseline_14_days` shows the slower, steadier qualification.
