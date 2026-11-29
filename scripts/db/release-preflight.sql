-- READ ONLY. SP-GAM-003 Production release preflight (docs/SP-GAM-003-RELEASE.md).
-- Run in the SQL Editor of member Production before anything is
-- applied. In every row, value must equal expected, except "members to
-- notify", which lists the members who joined under Rewards Rules 1.0 (see the
-- release guide).
select 'migrations: 20261230000000, 20261231000000, 20261231100000, 20261231200000, 20261231300000 not yet applied' as check_name,
       (select count(*)::text from supabase_migrations.schema_migrations where version in ('20261230000000', '20261231000000', '20261231100000', '20261231200000', '20261231300000')) as value,
       '0' as expected
union all
select 'migrations: the latest applied is 20261229000000 (policy acceptance)',
       (select max(version) from supabase_migrations.schema_migrations), '20261229000000'
union all
select 'points: the active rule version is d6-v1',
       (select rule_version from sim.reward_settings where id), 'd6-v1'
union all
select 'points: rewards are not paused',
       (select paused::text from sim.reward_settings where id), 'false'
union all
select 'qualification: no supporter (consumer) qualification exists under the earlier goals framework',
       (select count(*)::text from sim.qualifications where audience = 'consumer'), '0'
union all
select 'switches: progression (legacy goals) may be on now; the release turns it off',
       coalesce((select enabled::text from ops.feature_switches where feature = 'progression'), 'missing'), 'true or false (either is fine here)'
union all
select 'ledger: no award has been settled twice (the release adds a unique index)',
       (select count(*)::text from (select reverses from sim.points_ledger where status = 'settled' group by reverses having count(*) > 1) d), '0'
union all
select 'policies: the versions new members must accept',
       coalesce((select string_agg(document || ' ' || version, ', ' order by document) from ops.policy_requirements), 'none'),
       'privacy 1.0-interim, rewards 1.0-interim, standards 1.0-interim, terms 1.0-interim'
union all
select 'members to notify: active members other than the founder and testers, with the Rewards Rules version each accepted',
       coalesce((select string_agg(p.username || ' (' || a.cohort || ', rewards ' || coalesce(pa.version, 'none recorded') || ')', '; ' order by a.granted_at)
                 from ops.member_access a
                 join public.profiles p on p.id = a.user_id
                 left join ops.policy_acceptances pa on pa.user_id = a.user_id and pa.document = 'rewards'
                 -- No reference to social.official_account: that table comes with
                 -- 20261225000000, held from member Production.
                 where a.status = 'active' and a.cohort not in ('founder', 'tester')), 'none'),
       'none, or only accounts you recognise as your own test accounts'
union all
select 'acceptance step at the apply: active accounts (any cohort, the founder included) missing a version required now',
       coalesce((select string_agg(p.username || ' (' || a.cohort || ': ' || m.missing || ')', '; ' order by a.granted_at)
                 from ops.member_access a
                 join public.profiles p on p.id = a.user_id
                 cross join lateral (select string_agg(r.document, ', ' order by r.document) as missing
                                     from ops.policy_requirements r
                                     where not exists (select 1 from ops.policy_acceptances pa
                                                       where pa.user_id = a.user_id and pa.document = r.document and pa.version = r.version)) m
                 where a.status = 'active' and m.missing is not null), 'none'),
       'none (otherwise, each listed account sees the acceptance step, and nothing else of the app, from the apply until it accepts)'
;
