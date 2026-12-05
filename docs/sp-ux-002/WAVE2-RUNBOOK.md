# Wave 2 activation runbook (member Production)

Creator profiles, what matters to you, creator post labels and Discover For you.
**Do not start until 20270117000000 is applied on member Production (deployment,
section 4 of STAGING-WAVE2-SESSION.md), Privacy Notice 1.1 is cleared and
published, and you have authorized Wave 2 in writing.** Wave 2 does not need
Wave 1; the rewards screens change only after Wave 1's handover. AI
classification stays off (Wave 3).

Where: **SQL** = member Production SQL editor (splitpost-members-production).
**CC** = Control Center in the Production app, as the founder.

Run in this order, in one sitting:

**W2.0 State (SQL, read only).**

```sql
select coalesce((select release from taxonomy.versions where status = 'active'), 'none') as taxonomy,
       (select string_agg(version || ':' || status, ', ') from discover.ranking_config) as ranking,
       (select string_agg(feature || '=' || enabled, ', ' order by feature) from ops.feature_switches
         where feature in ('creator_profiles','focus_areas','member_preferences','goal_discover',
                           'content_classification','classification_real_provider','observed_summary_consent')) as switches;
```

**W2.1 Taxonomy first (SQL).** Paste all of
[`sql/production-wave2-taxonomy.sql`](sql/production-wave2-taxonomy.sql) and
run it. It loads the approved tx-0.2 if absent and activates it if none is
active; it touches no switch. Expected: `tx-0.2 | active`. Every Wave 2 switch
reads the active taxonomy, so this must come before W2.3.

**W2.2 Discover ranking (SQL).** The `dr-0.1-approved` block in
WAVE2-DECISIONS.md section 2 (acts as the founder; replace
`<founder account id>` with `select id from auth.users where email = '<your sign-in address>';`).
Expected: `dr-0.1-approved` active, approved.

**W2.3 Switches (CC),** each with a reason, in this order: `creator_profiles`,
`member_preferences`, `focus_areas`, `goal_discover`. Leave
`observed_summary_consent` and every classification switch off.

**W2.4 Confirm.** Run W2.0 again: tx-0.2 active, `dr-0.1-approved` active, the
four switches true, the classification switches and `observed_summary_consent`
false. Then on your phone: compose a post (subjects shown), open Discover, For
you.

**If needed:** turn any switch off in CC with a reason; nothing else changes.
The taxonomy and ranking stay loaded and are harmless with the switches off.
