-- Staging only: undoes 20270124200000 (SP-ACT-001 R3.2 defect fix: the
-- synthetic settlement rehearsal records each synthetic fan's member document
-- acceptances before its membership). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-rehearsal-acceptance-order-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-rehearsal-acceptance-order.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING REHEARSAL ACCEPTANCE ORDER' -f scripts/db/staging-rollback-rehearsal-acceptance-order.sql
--
-- Restores ops.synthetic_settlement_rehearsal exactly as 20270122000000 wrote
-- it (membership first, then the documents: it refuses again while member
-- documents are required), with that migration's comment, keeping its grants
-- (owner only), and removes the migration record. The migration stores
-- nothing, so nothing else changes.
--
-- Refuses, changing nothing, if the record is missing or the function is not
-- the 20270124200000 version, or a later migration is recorded.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING REHEARSAL ACCEPTANCE ORDER' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING REHEARSAL ACCEPTANCE ORDER';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270124200000')
     or to_regprocedure('ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)') is null
     or coalesce(obj_description(to_regprocedure('ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)'), 'pg_proc'), '') not like '%20270124200000%' then
    raise exception 'refused: expected objects are missing (20270124200000 rehearsal acceptance order), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270124200000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- ops.synthetic_settlement_rehearsal exactly as 20270122000000 wrote it, with its comment; the grants are unchanged.
create or replace function ops.synthetic_settlement_rehearsal(p_actor text, p_reason text, p_fans integer default 3, p_month date default null,
                                                   p_revenue_cents bigint default 10000)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_month date;
  v_cutoff timestamptz;
  v_at timestamptz;
  v_creators uuid[];
  v_fans uuid[] := '{}';
  v_fan uuid;
  v_c uuid;
  v_first uuid;
  v_first_at timestamptz;
  v_last uuid;
  v_last_at timestamptz;
  v_cfg sim.loyalty_configs;
  v_aw bigint;
  v_close record;
  v_report jsonb;
  v_run bigint;
begin
  perform ops.sample_check_actor(p_actor, p_reason);
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); rehearsals run on staging and test databases only';
  end if;
  if p_fans is null or p_fans not between 1 and 50 then
    raise exception 'refused: give 1 to 50 synthetic fans';
  end if;
  if p_revenue_cents is null or p_revenue_cents not between 0 and 100000000 then
    raise exception 'refused: give simulated revenue per sample creator between 0 and 100000000 cents';
  end if;
  v_month := pg_catalog.date_trunc('month', coalesce(p_month,
               (pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Toronto') - interval '1 month')::date))::date;
  v_cutoff := sim.settlement_cutoff(v_month);
  if pg_catalog.now() < v_cutoff then
    raise exception 'refused: % is not over (its cutoff is %)', v_month, v_cutoff;
  end if;
  if exists (select 1 from sim.settlements s where s.month = v_month) then
    raise exception 'refused: % is already closed; name an unclosed past month', v_month;
  end if;
  v_creators := array(select m.user_id from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null order by m.topic);
  if pg_catalog.cardinality(v_creators) = 0 then
    raise exception 'refused: no active sample creator to rehearse with';
  end if;
  if exists (select 1 from ops.synthetic_accounts) then
    raise exception 'refused: synthetic accounts exist outside a rehearsal';
  end if;
  -- Controlled rewards fall ten days before the cutoff, inside the month.
  v_at := v_cutoff - interval '10 days';

  begin
    -- 1. Synthetic fans: confirmed accounts, test cohort, the current documents accepted (all inside the rehearsal).
    for i in 1 .. p_fans loop
      v_fan := pg_catalog.gen_random_uuid();
      insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
      values (v_fan, 'synthetic-' || pg_catalog.replace(v_fan::text, '-', '') || '@rehearsal.invalid', pg_catalog.now(), '{}'::jsonb);
      insert into ops.synthetic_accounts (user_id, run_label) values (v_fan, 'rehearsal');
      perform ops.grant_member_access(v_fan, 'tester', 'synthetic-rehearsal', null, 'SP-ACT-001 R3.2 rehearsal (rolled back)');
      insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
      select v_fan, r.document, r.version, 'synthetic-rehearsal', pg_catalog.now(), 'in_app' from ops.policy_requirements r
      on conflict do nothing;
      v_fans := v_fans || v_fan;
    end loop;

    -- 2. The award engine, at its own time: each fan follows and Cliques every active sample creator from before its
    --    first post, saves its latest post (sim.capture) and reads it (the reading qualification trigger awards it).
    foreach v_c in array v_creators loop
      v_first := null; v_first_at := null; v_last := null; v_last_at := null;
      select s.id, s.created_at into v_first, v_first_at from social.posts s
      where s.author_id = v_c and s.deleted_at is null order by s.created_at, s.id limit 1;
      select s.id, s.created_at into v_last, v_last_at from social.posts s
      where s.author_id = v_c and s.deleted_at is null order by s.created_at desc, s.id desc limit 1;
      foreach v_fan in array v_fans loop
        insert into social.follows (follower_id, creator_id, followed_at)
        values (v_fan, v_c, coalesce(v_first_at, pg_catalog.now()) - interval '2 days') on conflict do nothing;
        insert into social.follow_events (follower_id, creator_id, action, occurred_at)
        values (v_fan, v_c, 'followed', coalesce(v_first_at, pg_catalog.now()) - interval '2 days');
        insert into social.clique_members (fan_id, creator_id, added_at)
        values (v_fan, v_c, coalesce(v_first_at, pg_catalog.now()) - interval '1 day');
        if v_last is not null then
          insert into social.saves (member_id, post_id) values (v_fan, v_last) on conflict do nothing;
          insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version,
                                                  required_ms, visible_ms, qualified_at)
          values (v_fan, v_last, v_c, 'text', 'reading', pg_catalog.gen_random_uuid(), (sim.reading_rules_current()).version,
                  3000, 3000, least(pg_catalog.now(), v_last_at + interval '1 hour'))
          on conflict do nothing;
        end if;
      end loop;
    end loop;

    v_report := pg_catalog.jsonb_build_object(
      'award_engine', pg_catalog.jsonb_build_object(
        'clique_loyalty_on', ops.feature_on('clique_loyalty'),
        'rewards_paused', coalesce((select r.paused from sim.reward_settings r where r.id), false),
        'qualified_views', (select count(*) from sim.reading_qualifications q where q.member_id = any (v_fans)),
        'loyalty_outcomes', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
                               select coalesce(a.reason, a.outcome) as k, count(*) as n from sim.loyalty_awards a
                               where a.member_id = any (v_fans) group by 1) x), '{}'::jsonb),
        'loyalty_points', coalesce((select sum(l.points) from sim.loyalty_ledger l where l.member_id = any (v_fans)), 0),
        'legacy_points', coalesce((select sum(l.points) from sim.points_ledger l where l.member_id = any (v_fans)), 0),
        'sample_creator_consumer_points', (select count(*) from sim.points_ledger l where l.member_id = any (v_creators))
                                          + (select count(*) from sim.loyalty_ledger l where l.member_id = any (v_creators))));

    -- 3. Controlled synthetic fan rewards inside the month, under the loyalty configuration in force (its base
    --    points, unchanged), on each sample creator's first post; and simulated content revenue for each sample creator.
    v_cfg := sim.loyalty_config_current();
    foreach v_c in array v_creators loop
      v_first := null;
      select s.id into v_first from social.posts s where s.author_id = v_c and s.deleted_at is null order by s.created_at, s.id limit 1;
      if v_first is not null and v_cfg.base_points > 0 then
        foreach v_fan in array v_fans loop
          v_aw := null;
          insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points,
                                          config_version, integrity_class)
          values (v_fan, v_first, v_first, v_c, v_at, 'issued', v_cfg.base_points, v_cfg.version, 'legitimate_high_volume')
          on conflict (member_id, canonical_post_id) do nothing
          returning id into v_aw;
          if v_aw is not null then
            insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, created_at)
            values (v_fan, v_aw, 'base', 'recognized', v_cfg.base_points, v_cfg.version, 'loyalty:rehearsal:' || v_aw, v_c, v_first, v_at);
          end if;
        end loop;
      end if;
      if p_revenue_cents > 0 then
        insert into sim.revenue_entries (month, kind, creator_id, net_cents, note, recorded_by)
        values (v_month, 'content_ad', v_c, p_revenue_cents, 'SP-ACT-001 R3.2 rehearsal (rolled back)', 'rehearsal');
      end if;
    end loop;

    -- 4. The settlement engine: the month closes under the consolidated rules.
    select * into v_close from sim.close_month_consolidated(v_month, 'rehearsal');

    v_report := v_report || pg_catalog.jsonb_build_object(
      'settlement', pg_catalog.jsonb_build_object(
        'rules', 'consolidated-v1',
        'pool_cents', v_close.pool_cents, 'points', v_close.points, 'members', v_close.members,
        'allocated_cents', v_close.allocated_cents,
        'reconciles', v_close.allocated_cents <= v_close.pool_cents,
        'synthetic_fans', (select pg_catalog.jsonb_build_object('members', count(*), 'points', coalesce(sum(l.points), 0),
                                                                'value_cents', coalesce(sum(l.value_cents), 0))
                           from sim.settlement_lines l where l.settlement_id = v_close.settlement_id and l.member_id = any (v_fans)),
        'genuine_members_inside_rehearsal', (select pg_catalog.jsonb_build_object('members', count(*), 'points', coalesce(sum(l.points), 0),
                                                                                  'value_cents', coalesce(sum(l.value_cents), 0))
                                             from sim.settlement_lines l where l.settlement_id = v_close.settlement_id
                                               and not (l.member_id = any (v_fans)))),
      'creator_earnings', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                               'topic', m.topic,
                               'revenue_cents', p_revenue_cents,
                               'creator_cents', (sim.split('content_ad', p_revenue_cents)).creator_cents,
                               'accumulated_cents', sim.earnings_summary(m.user_id) -> 'creator' -> 'accumulated_cents',
                               'qualification', sim.qualification_status(m.user_id, 'creator')) order by m.topic)
                             from ops.managed_accounts m where m.user_id = any (v_creators)), '[]'::jsonb));
    -- Always rolled back.
    raise exception 'rehearsal rolled back' using errcode = 'SPRH1';
  exception when sqlstate 'SPRH1' then
    null;
  end;

  v_report := pg_catalog.jsonb_build_object(
    'simulated', true,
    'rolled_back', true,
    'month', v_month,
    'cutoff', v_cutoff,
    'handover_recorded', sim.legacy_content_retired(),
    'synthetic_fans', p_fans,
    'sample_creators', pg_catalog.cardinality(v_creators),
    'note', 'Everything above happened inside a subtransaction that was rolled back: no synthetic account, award, revenue, settlement or metric change was kept (identity sequences may have advanced). Inside the rehearsal the synthetic fans share the open pool with genuine members; the real close never sees them.',
    'left_behind', pg_catalog.jsonb_build_object('synthetic_accounts', (select count(*) from ops.synthetic_accounts),
                                                 'settlement', exists (select 1 from sim.settlements s where s.month = v_month)))
              || coalesce(v_report, '{}'::jsonb);
  insert into ops.sample_economics_runs (kind, actor, user_id, reason, report)
  values ('rehearsal', p_actor, null, pg_catalog.btrim(p_reason), v_report)
  returning id into v_run;
  return v_report || pg_catalog.jsonb_build_object('run_id', v_run);
end;
$$;
comment on function ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint) is 'SP-ACT-001 R3.2 (20270122000000), owner only, staging and test databases: synthetic fans follow, Clique, save and read active sample creators through the real award engine, receive controlled loyalty rewards in a past unclosed month under the configuration in force, sample creators receive simulated content revenue, and the month closes through sim.close_month_consolidated. Always rolled back; only the report is kept (ops.sample_economics_runs). Changes no rule, rate, cap, split or threshold.';
revoke all on function ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint) from public, anon, authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20270124200000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the rehearsal grants membership before recording the documents again (it refuses while member documents are required); nothing else changed, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
