-- TEST ONLY (throwaway databases). SP-PRODUCT-003 v3.1 Package B (20270127000000): the isolated shadow engine.
--   1. Off by default: nothing runs while shadow_engine is off; members reach no shadow table or founder function.
--   2. Progressive values per viewer and creator pair from the active configuration: New 4, then Growing 6 in the
--      second active week, the grace allowance keeps the level, Regular 8, and each missed week beyond the grace drops
--      a level (here back to New). The creator earns 100% of the viewer's points. Only valid live awards count:
--      issued, and refused only for a volume cap; never refused for eligibility, never pending review.
--   3. Reactions: the creator side of a reaction post is split 50/50 between the contributor and the original creator.
--   4. Referral milestones 20/30/50/100/300 from the referred person's genuine activity, at most 500; nothing for an
--      unverified or managed account.
--   5. Idempotent: a second run adds nothing. Live balances, awards and ledgers are untouched.
--   6. Qualification once; simulated redemption (founder only) deducts from the shadow balance only, within the
--      minimum and what is available; levels are kept.
--   7. Configuration as data: a founder-proposed version applies from activation on; earlier entries keep their
--      version; used versions are immutable; invalid ones are refused.
--   8. Reconciliation passes, and catches a mispriced entry.
--
--   F 01 founder   V 02 viewer   C 03 creator   K 04 reaction contributor   S 05 sample creator
--   J 06 referred (verified)   U 07 referred (unverified)   Q 08 long-standing member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a86000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: pkgb: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.pts(m text, k text) returns numeric language sql as $$
  select coalesce(sum(points), 0) from sim.shadow_ledger where member_id = pg_temp.u(m) and kind = k;
$$;
-- A live loyalty award in a given week after the shadow week anchor.
create function pg_temp.award(m text, c text, post text, wk integer, outcome text default 'issued', reason text default null) returns void language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, base_points,
                                  config_version, integrity_class)
  select pg_temp.u(m), pg_temp.u(post), pg_temp.u(post), pg_temp.u(c),
         (select week_anchor from sim.shadow_configs where status = 'active') + make_interval(days => wk * 7 + 1),
         outcome, reason, case when outcome = 'issued' then 4 else 0 end,
         (select version from sim.loyalty_configs order by created_at limit 1), 'legitimate_high_volume';
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'pkgb-' || n || '@example.test', case when n = '07' then null else now() - interval '120 days' end, '{}', now() - interval '120 days'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08']) n;
reset role;
update public.profiles set username = 'pkgb_' || right(id::text, 2), display_name = 'Package B ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a86000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('pkgb-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'pkgb-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'pkgb-test') from unnest(array['02', '03', '04', '05', '06', '08']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'pkgb test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'pkgb test: none required');
insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by)
values (pg_temp.u('05'), 'sample_creator', 'int.sports', 'Sample', 'pkgb-test');

-- What the live economy holds before: it must be exactly the same after.
create temp table live_before as
select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
       (select count(*) from sim.points_ledger) points, (select coalesce(sum(points), 0) from sim.loyalty_ledger) loyalty_sum;

\o
do $$
declare r jsonb;
begin
  -- 1. Off by default; closed to members.
  perform pg_temp.ok(not ops.feature_on('shadow_engine'), 'shadow_engine starts off');
  r := pg_temp.q('01', 'select public.app_founder_shadow_run()'); perform pg_temp.ok(pg_temp.err(r) = 'not_available', 'refused while off: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_founder_shadow_report()')) is not null, 'the report is founder only');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select public.app_founder_shadow_run()')) is not null, 'running is founder only');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(count(*)) from sim.shadow_ledger')) is not null, 'members reach no shadow table');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select sim.shadow_balance(auth.uid())')) is not null, 'members reach no shadow helper');
  raise notice 'PASS: pkgb: off by default; founder only; members reach no shadow table or helper';
end $$;
\o /dev/null

-- 2. V's weeks with C: 0, 0, 1, 3 (one missed week, within the grace of 2), 4, then 10 (five missed: three beyond the
-- grace, three levels down from Regular, back to New). Plus a capped award (counts), and refusals that never count.
select pg_temp.award('02', '03', 'b1', 0), pg_temp.award('02', '03', 'b2', 0), pg_temp.award('02', '03', 'b3', 1),
       pg_temp.award('02', '03', 'b4', 3), pg_temp.award('02', '03', 'b5', 4), pg_temp.award('02', '03', 'b6', 10);
select pg_temp.award('02', '03', 'b7', 10, 'not_awarded', 'base_limit_reached');
select pg_temp.award('02', '03', 'b8', 10, 'not_awarded', 'not_in_clique');
select pg_temp.award('02', '03', 'b9', 10, 'not_awarded', 'not_new_content');
select pg_temp.award('02', '03', 'ba', 10, 'not_awarded', 'integrity_confirmed');
insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, base_points, config_version, integrity_class, review_due_at)
select pg_temp.u('02'), pg_temp.u('bb'), pg_temp.u('bb'), pg_temp.u('03'), now(), 'pending_review', 'pending_review', 4,
       (select version from sim.loyalty_configs order by created_at limit 1), 'suspicious', now() + interval '7 days';

-- 3. A reaction: K's post r1 reacts to C's original; V views it in week 10.
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('c1'), pg_temp.u('03'), 'C original.', now() - interval '3 days'),
  (pg_temp.u('d1'), pg_temp.u('04'), 'K reacts to C.', now() - interval '2 days');
insert into sim.shadow_reaction_links (reaction_post_id, original_post_id, original_creator_id)
values (pg_temp.u('d1'), pg_temp.u('c1'), pg_temp.u('03'));
insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points, config_version, integrity_class)
select pg_temp.u('02'), pg_temp.u('d1'), pg_temp.u('d1'), pg_temp.u('04'),
       (select week_anchor from sim.shadow_configs where status = 'active') + interval '71 days', 'issued', 4,
       (select version from sim.loyalty_configs order by created_at limit 1), 'legitimate_high_volume';

-- 4. Referrals by V: J verified and active on days 1, 8, 31 and 91 after joining; U never verified. (A sample account
-- cannot be registered as a referral at all: aa_sample_actor_guard refuses it before the engine sees it.)
insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at)
select pg_temp.u(n), 'referral', pg_temp.u('02'), 'pkgb', now() - interval '120 days' from unnest(array['06', '07']) n
on conflict (user_id) do update set kind = 'referral', referrer_id = excluded.referrer_id;
insert into social.posts (id, author_id, body, created_at)
select gen_random_uuid(), pg_temp.u('06'), 'J is active.', (select created_at from auth.users where id = pg_temp.u('06')) + make_interval(days => d)
from unnest(array[1, 8, 31, 91]) d;
insert into social.posts (id, author_id, body, created_at)
select gen_random_uuid(), pg_temp.u('07'), 'U is active.', now() - make_interval(days => d) from unnest(array[1, 2, 3]) d;

\o
do $$
declare
  r jsonb;
  v_run2 jsonb;
begin
  update ops.feature_switches set enabled = true where feature = 'shadow_engine';
  r := pg_temp.q('01', 'select public.app_founder_shadow_run()');
  perform pg_temp.ok(pg_temp.err(r) is null, 'the founder runs the engine: ' || r::text);
  -- 2. Progression and pricing.
  perform pg_temp.ok((select array_agg(points order by l.created_at, l.id) from sim.shadow_ledger l
                      where l.member_id = pg_temp.u('02') and l.kind = 'view' and l.creator_id = pg_temp.u('03'))
                     = array[4, 4, 6, 6, 8, 4, 4]::numeric[],
                     'V earns 4, 4 (same week), 6 (Growing), 6 (grace kept), 8 (Regular), 4 (decayed to New), 4 (the capped award): '
                     || (select array_agg(points order by l.created_at, l.id)::text from sim.shadow_ledger l
                         where l.member_id = pg_temp.u('02') and l.kind = 'view' and l.creator_id = pg_temp.u('03')));
  perform pg_temp.ok(pg_temp.pts('03', 'creator') = 36, 'C earns 100% of V''s points (36)');
  perform pg_temp.ok((select level from sim.shadow_pairs where member_id = pg_temp.u('02') and creator_id = pg_temp.u('03')) = 1,
                     'the pair is back at New after the long absence');
  perform pg_temp.ok(not exists (select 1 from sim.shadow_ledger l join sim.loyalty_awards a on a.id = l.award_id
                                 where a.reason in ('not_in_clique', 'not_new_content', 'integrity_confirmed') or a.outcome = 'pending_review'),
                     'eligibility refusals and pending reviews never count');
  -- 3. The reaction.
  perform pg_temp.ok((select points from sim.shadow_ledger where kind = 'view' and post_id = pg_temp.u('d1')) = 4, 'V earns 4 for the reaction');
  perform pg_temp.ok(pg_temp.pts('04', 'creator') = 2 and pg_temp.pts('03', 'reaction_original') = 2,
                     'the reaction''s creator side is split 2 and 2 between K and C');
  -- 4. Referrals.
  perform pg_temp.ok((select array_agg(detail ->> 'milestone' order by id) from sim.shadow_ledger
                      where kind = 'referral' and detail ->> 'referred' = pg_temp.u('06')::text)
                     = array['verified_registration', 'friend_returns', 'retention_7d', 'retention_30d', 'retention_90d'],
                     'J''s five milestones');
  perform pg_temp.ok(pg_temp.pts('02', 'referral') = 500, 'V earns 500 for J, the maximum, and nothing for U');
  -- 5. Idempotent; the live economy untouched.
  v_run2 := pg_temp.q('01', 'select public.app_founder_shadow_run()');
  perform pg_temp.ok((v_run2 ->> 'views')::integer = 0 and (v_run2 ->> 'referral_milestones')::integer = 0, 'a second run adds nothing: ' || v_run2::text);
  perform pg_temp.ok((select (select count(*) from sim.loyalty_awards) - awards = 12 and (select count(*) from sim.loyalty_ledger) = ledger
                             and (select count(*) from sim.points_ledger) = points and (select coalesce(sum(points), 0) from sim.loyalty_ledger) = loyalty_sum
                      from live_before), 'live awards, ledgers and points are untouched (only this test''s 12 awards added)');
  raise notice 'PASS: pkgb: progressive values by active week with grace and gradual decay; creators 100%%; capped awards count, eligibility refusals and pending reviews never; reactions 50/50; referral milestones to the 500 maximum from genuine verified activity only; idempotent; the live economy untouched';
end $$;
\o /dev/null

-- 6. Q: an old account active on 9 of the last 30 days, with 3,000 shadow points planted directly. The plant is not a
-- real milestone, so this section runs in a subtransaction that is undone at the end (reconciliation must flag it).
\o
do $$
declare r jsonb;
begin
  begin
  insert into social.posts (id, author_id, body, created_at)
  select gen_random_uuid(), pg_temp.u('08'), 'Q is active.', now() - make_interval(days => d) from generate_series(1, 9) d;
  insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, detail)
  values (pg_temp.u('08'), 'referral', 3000, 'shadow:referral:pkgb-q:seed', 'pilot-v3.1', '{"test": true}');
  r := sim.shadow_eligibility(pg_temp.u('02'));
  perform pg_temp.ok((r -> 'checks' ->> 'points')::boolean = false and (r ->> 'eligible')::boolean = false, 'V is not eligible below 2,500: ' || r::text);
  r := sim.shadow_eligibility(pg_temp.u('08'));
  perform pg_temp.ok((r ->> 'eligible')::boolean and (r ->> 'active_days')::integer = 9, 'Q meets every check: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('01', format('select public.app_founder_shadow_redeem(%L, 2500, ''research'')', pg_temp.u('08')))) = 'not_qualified',
                     'no redemption before the qualification is recorded');
  perform pg_temp.q('01', 'select public.app_founder_shadow_run()');
  perform pg_temp.ok(exists (select 1 from sim.shadow_qualifications where member_id = pg_temp.u('08'))
                     and not exists (select 1 from sim.shadow_qualifications where member_id = pg_temp.u('02')), 'Q qualifies once; V does not');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('01', format('select public.app_founder_shadow_redeem(%L, 2499, ''research'')', pg_temp.u('08')))) = 'invalid_amount',
                     'below the 2,500 minimum is refused');
  r := pg_temp.q('01', format('select public.app_founder_shadow_redeem(%L, 2500, ''research'')', pg_temp.u('08')));
  perform pg_temp.ok((r ->> 'available')::numeric = 500 and (r ->> 'redeemed')::numeric = 2500 and (r ->> 'simulated_cents')::numeric = 750,
                     'redeeming 2,500 leaves 500 available, simulated at 750 cents: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('01', format('select public.app_founder_shadow_redeem(%L, 2500, ''research'')', pg_temp.u('08')))) = 'invalid_amount',
                     'more than available is refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', format('select public.app_founder_shadow_redeem(%L, 2500, ''research'')', pg_temp.u('08')))) is not null,
                     'redemption is founder only');
  perform pg_temp.ok(exists (select 1 from sim.shadow_qualifications where member_id = pg_temp.u('08')), 'the qualification is kept after redeeming');
  perform pg_temp.ok(not exists (select 1 from sim.points_ledger where member_id = pg_temp.u('08'))
                     and not exists (select 1 from sim.loyalty_ledger where member_id = pg_temp.u('08')), 'nothing reaches Q''s real points');
  r := pg_temp.q('01', 'select public.app_founder_shadow_report()');
  perform pg_temp.ok((r -> 'redemption' ->> 'points')::numeric = 2500 and (r -> 'qualification' ->> 'qualified')::integer = 1,
                     'the report counts the redemption and the qualification: ' || r::text);
  perform pg_temp.ok((sim.shadow_reconcile() ->> 'referrals_over_cap')::integer = 1 and not (sim.shadow_reconcile() ->> 'ok')::boolean,
                     'reconciliation flags the planted 3,000 as over the referral cap');
  raise exception 'pkgb-undo';
  exception when others then
    if sqlerrm <> 'pkgb-undo' then raise; end if;
  end;
  raise notice 'PASS: pkgb: qualification checks each requirement and is recorded once; simulated redemption is founder only, at least 2,500 and at most what is available, deducts only the shadow balance and keeps the qualification; the report counts both; reconciliation flags a planted over-cap entry';
end $$;
\o /dev/null

\o
do $$
declare
  r jsonb;
  v text;
begin
  -- 7. Configuration as data.
  r := pg_temp.q('01', 'select to_jsonb(public.app_founder_shadow_config_propose(''{"version": "pilot-v3.2", "source": "test", "level_points": [5, 7, 9, 11, 16]}''::jsonb))');
  perform pg_temp.ok(r #>> '{}' = 'pilot-v3.2', 'the founder proposes a version: ' || r::text);
  perform pg_temp.ok((select cents_per_1000 = 300 and min_redemption = 2500 and status = 'draft' from sim.shadow_configs where version = 'pilot-v3.2'),
                     'unnamed parameters copy the active version; it starts as a draft');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('01', 'select to_jsonb(public.app_founder_shadow_config_propose(''{"version": "bad-1", "source": "test", "level_start_weeks": [1, 4, 2, 8, 12]}''::jsonb))')) = 'invalid_config',
                     'falling level weeks are refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('01', 'select to_jsonb(public.app_founder_shadow_config_propose(''{"version": "bad-2", "source": "test", "salary": 1}''::jsonb))')) = 'invalid_config',
                     'unknown parameters are refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_founder_shadow_config_propose(''{"version": "m-1", "source": "x"}''::jsonb))')) is not null,
                     'members cannot propose');
  perform pg_temp.q('01', 'select to_jsonb(public.app_founder_shadow_config_activate(''pilot-v3.2''))');
  perform pg_temp.ok((select status from sim.shadow_configs where version = 'pilot-v3.1') = 'retired'
                     and (select status from sim.shadow_configs where version = 'pilot-v3.2') = 'active', 'activation retires the previous version');
  begin
    update sim.shadow_configs set cents_per_1000 = 500 where version = 'pilot-v3.1';
    raise exception 'FAIL: pkgb: a used configuration changed';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  perform pg_temp.award('02', '03', 'bc', 11);
  perform pg_temp.q('01', 'select public.app_founder_shadow_run()');
  perform pg_temp.ok((select points = 7 and config_version = 'pilot-v3.2' from sim.shadow_ledger where award_id = (select max(id) from sim.loyalty_awards) and kind = 'view'),
                     'a new entry uses the active version (Growing in v3.2 is 7)');
  perform pg_temp.ok(not exists (select 1 from sim.shadow_ledger where config_version = 'pilot-v3.2' and award_id < (select max(id) from sim.loyalty_awards)),
                     'earlier entries keep their version');
  begin
    update sim.shadow_ledger set points = 1 where kind = 'view';
    raise exception 'FAIL: pkgb: the shadow ledger changed';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  -- 8. Reconciliation and the report.
  r := pg_temp.q('01', 'select public.app_founder_shadow_report()');
  perform pg_temp.ok((r -> 'reconciliation' ->> 'ok')::boolean and (r -> 'reconciliation' ->> 'backlog')::integer = 0
                     and (r -> 'reconciliation' ->> 'ledger_total')::numeric = (r -> 'reconciliation' ->> 'balances_total')::numeric,
                     'reconciliation passes: ' || (r -> 'reconciliation')::text);
  perform pg_temp.ok(r ->> 'label' like 'Simulation only%' and (r -> 'money' ->> 'cents_per_1000')::numeric = 300
                     and jsonb_array_length(r -> 'levels') = 5 and r -> 'integrity' ? 'reciprocal_pairs',
                     'the founder report: ' || r::text);
  insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, award_id, creator_id, level)
  select pg_temp.u('02'), 'view', 99, 'shadow:view:pkgb-bogus', 'pilot-v3.2', max(id), pg_temp.u('03'), 1 from sim.loyalty_awards;
  perform pg_temp.ok(not (sim.shadow_reconcile() ->> 'ok')::boolean and (sim.shadow_reconcile() ->> 'mispriced_views')::integer = 1,
                     'reconciliation catches a mispriced entry');
  raise notice 'PASS: pkgb: parameters are data (founder-proposed versions, validated, applied from activation, used versions immutable, earlier entries keep theirs); the ledger is append-only; reconciliation passes and catches a mispriced entry; the founder report is labelled simulation';
end $$;
\o /dev/null

rollback;
