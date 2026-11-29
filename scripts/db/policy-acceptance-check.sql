-- Read only (always rolled back), staging or member Production: the policy
-- acceptance step for one test account
-- (20261231200000 and 20261231300000; docs/SP-GAM-003-RELEASE.md section 9,
-- step 6, and section 10, P2). Run it in the SQL Editor twice: before the account signs in
-- and accepts, and after.
--
-- It acts as the fixture account (as the app would, signed in) inside a
-- transaction that is always rolled back, so it records nothing: no
-- acceptance, no award, no request. The fixture is review_fixture_supporter;
-- to check another test account, change the username in the first statement.
--
-- Before acceptance, expected:
--   outstanding: the documents not yet accepted (for this fixture, all four);
--   ordinary member function: refused: policies_not_accepted;
--   privacy requests: work;
--   an award for the fixture: not awarded: policies_not_accepted.
-- After acceptance, expected:
--   acceptance records: one in_app row per document at the required version,
--   with any earlier rows still there;
--   outstanding: none;
--   ordinary member function: works;
--   an award for the fixture: anything except policies_not_accepted;
--   fixture points and all acceptances: as before, plus the fixture's new rows.

begin;

select set_config('splitpost.check_fixture', 'review_fixture_supporter', true) as fixture;

create temp table policy_check (n int, check_name text, value text) on commit drop;
grant insert, select on policy_check to authenticated;

do $$
declare
  v_member uuid := (select id from public.profiles where username = current_setting('splitpost.check_fixture'));
  v_post record;
  v_status jsonb;
  v_result text;
begin
  if v_member is null then
    raise exception 'no account with the username %', current_setting('splitpost.check_fixture');
  end if;
  insert into policy_check values
    (1, 'required versions', coalesce((select string_agg(document || ' ' || version, ', ' order by document) from ops.policy_requirements), 'none')),
    (2, 'fixture acceptance records (document version source)',
        coalesce((select string_agg(document || ' ' || version || ' ' || source, ', ' order by accepted_at, document)
                  from ops.policy_acceptances where user_id = v_member), 'none')),
    (3, 'fixture points (entries / total), unchanged by acceptance',
        (select count(*) || ' / ' || coalesce(sum(points), 0) from sim.points_ledger where member_id = v_member)),
    (4, 'all acceptance records (only the fixture''s new rows are added)', (select count(*)::text from ops.policy_acceptances));

  -- As the fixture, signed in.
  perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_member::text, true);
  execute 'set local role authenticated';
  begin
    v_status := public.app_my_policy_status();
    v_result := coalesce((select string_agg(x, ', ') from jsonb_array_elements_text(v_status -> 'outstanding') x), 'none');
  exception when others then
    v_result := 'error: ' || sqlerrm;
  end;
  insert into policy_check values (5, 'outstanding for the fixture', v_result);
  begin
    perform public.app_feed(null, 5);
    v_result := 'works';
  exception when others then
    v_result := 'refused: ' || sqlerrm;
  end;
  insert into policy_check values (6, 'ordinary member function (the feed)', v_result);
  begin
    perform public.app_my_member_requests();
    v_result := 'work';
  exception when others then
    v_result := 'refused: ' || sqlerrm;
  end;
  insert into policy_check values (7, 'privacy requests', v_result);
  execute 'reset role';

  -- An award for the fixture, as another member's action would trigger it.
  select p.id, p.author_id into v_post from social.posts p where p.author_id <> v_member order by p.created_at limit 1;
  begin
    perform sim.award(v_member, 'save', 'staging-policy-check', v_post.author_id, v_post.id);
    v_result := coalesce('not awarded: ' || (select reason from sim.unrewarded where source_key = 'staging-policy-check'),
                         case when exists (select 1 from sim.points_ledger where source_key = 'staging-policy-check') then 'awarded' else 'nothing recorded' end);
  exception when others then
    v_result := 'error: ' || sqlerrm;
  end;
  insert into policy_check values (8, 'an award for the fixture (rolled back)', v_result);
end $$;

select check_name, value from policy_check order by n;

rollback;
