-- SP-MVP-EXT-001 round 3, release governance follow-up (defect fix, approved
-- by the founder on Dec 4): the handover from the legacy gam2-v1 rewards to
-- the Clique loyalty engine. Held from member Production
-- (supabase/members-held-migrations.txt) with the loyalty engine
-- (20270110000000) until an authorized release.
--
-- The defect: nothing stopped legacy gam2-v1 issuance when clique_loyalty was
-- turned on. sim.award kept awarding Connection Points for likes, saves,
-- comments, video completions, reposts, shares and original posts on any
-- creator, with its daily limits and their messages, next to the new engine.
-- The only legacy stop, sim.reward_settings.paused, also stops the new engine
-- (rewards_paused), so it cannot be used to switch over.
--
-- The agreed model: base points only for qualifying consumption of new Clique
-- content (the new engine), consistency bonuses apart, qualified referral
-- points, one balance; no points for engagement with creators outside the
-- Clique and none simply for publishing; no ordinary daily or weekly limits on
-- base earning; legacy balances kept exactly as they are.
--
-- The fix:
--   1. sim.legacy_handover: one row recording whether legacy content issuance
--      is retired, since when, by whom and why. Function-only; changed only by
--      the functions below (a guard trigger refuses anything else). Every
--      change is recorded in sim.economy_events (setting
--      legacy_content_retired: true retired, false restored).
--   2. The handover is one way. The first time clique_loyalty is enabled,
--      by any path (app_founder_set_switch, the SQL editor, a script), an
--      AFTER trigger on ops.feature_switches retires legacy content issuance.
--      Turning the switch off again only pauses content earning: the new
--      engine refuses with its existing reason (not_available) and legacy
--      stays retired. The global pause (sim.reward_settings.paused) and the
--      new engine's emergency controls keep their meaning and never undo the
--      handover. If the switch is already on when this migration is applied,
--      the handover happens at once.
--   3. sim.legacy_content_stopped(action): true while the switch is on or the
--      handover is recorded, for every action except the referral ones
--      (qualified_referral, its recognition and own_audience_referral). The
--      agreed one balance includes referral points, so referrals keep
--      earning exactly as before in every state. This is the one
--      interpretation the founder may want to change.
--   4. sim.award and sim.award_core (as 20261231800000 wrote them, one early
--      return each, right after the pause check): a stopped action writes
--      nothing, neither sim.points_ledger nor sim.unrewarded (so no limit or
--      policies_not_accepted rows either).
--      sim.capture_connection (as 20261230000000 wrote it): no repetitive_post
--      or duplicate_comment rows in sim.unrewarded for stopped actions.
--      public.app_latest_award (as 20261230000000 wrote it): reports none for a
--      stopped action, never an earlier legacy award or a daily limit.
--      public.app_video_session_report (as 20261230000000 wrote it): a
--      completed video is reported not_qualified with no points for a stopped
--      action (also a session closed earlier as recognized or limit_reached).
--      public.app_features (as 20270112000000 wrote it) also names
--      legacy_content_retired, so the app hides legacy award text, schedules
--      and daily limits after the handover even with the switch off.
--   5. ops.restore_legacy_content_awards(actor, reason, phrase): owner only
--      (SQL editor), with the phrase RESTORE LEGACY CONTENT AWARDS, refused
--      while clique_loyalty is on; recorded. No member or founder app path can
--      undo the handover.
--
-- Nothing already recorded changes: no legacy ledger row, unrewarded row,
-- award, referral or audit record is converted, repriced, reversed or
-- deleted. Restorations of hidden content (sim.restore_hidden), reversals of
-- deleted content (sim.reverse), referral review and month close are
-- unchanged. Tests: check 082 (staging-safe), tests-local 620; staging
-- rollback scripts/db/staging-rollback-loyalty-legacy-handover.sql (refused
-- once the handover has happened).

-- ---------------------------------------------------------------------------
-- 1. The handover state and its record

create table sim.legacy_handover (
  id boolean primary key default true check (id),
  retired_at timestamptz,
  retired_by text,
  retired_reason text,
  updated_at timestamptz not null default pg_catalog.now(),
  check ((retired_at is null and retired_by is null and retired_reason is null)
         or (retired_at is not null and retired_by is not null and char_length(retired_reason) between 3 and 300))
);
comment on table sim.legacy_handover is 'Whether legacy gam2-v1 content and engagement issuance is retired (20270116000000): set the first time clique_loyalty is enabled, undone only by ops.restore_legacy_content_awards. Function-only; every change is recorded in sim.economy_events (legacy_content_retired).';
alter table sim.legacy_handover enable row level security;
revoke all on table sim.legacy_handover from public, anon, authenticated;
insert into sim.legacy_handover (id) values (true);

create function sim.legacy_handover_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(pg_catalog.current_setting('sim.legacy_handover_change', true), '') <> 'on' then
    raise exception 'legacy_handover_changed_outside_its_functions' using errcode = 'P0001',
      detail = 'The handover is recorded only when clique_loyalty is enabled, and undone only with ops.restore_legacy_content_awards.';
  end if;
  if tg_op = 'DELETE' then
    raise exception 'legacy_handover_row_required' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function sim.legacy_handover_guard() from public, anon, authenticated;
create trigger legacy_handover_guard before insert or update or delete on sim.legacy_handover
  for each row execute function sim.legacy_handover_guard();

alter table sim.economy_events drop constraint economy_events_setting_check;
alter table sim.economy_events add constraint economy_events_setting_check
  check (setting in ('unified_economy', 'original_posts_in_pool', 'aggregate_caps_enforced', 'creator_cap_enforced', 'legacy_content_retired'));

-- ---------------------------------------------------------------------------
-- 2. Whether legacy content issuance is stopped

create function sim.legacy_content_retired()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select h.retired_at is not null from sim.legacy_handover h where h.id), false)
$$;
comment on function sim.legacy_content_retired() is 'True once the handover to the Clique loyalty engine is recorded (sim.legacy_handover), whatever the switch is now. 20270116000000.';
revoke all on function sim.legacy_content_retired() from public, anon, authenticated;

create function sim.legacy_content_stopped(p_action text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Referral points stay in the one balance: qualified referrals, their recognition and own audience referrals
  -- earn exactly as before in every state. Every other action (likes, saves, comments, video completions,
  -- reposts, shares, original posts and any other post action) stops while the switch is on or once retired.
  select coalesce(p_action, '') not in ('qualified_referral', 'qualified_referral_recognition', 'own_audience_referral')
     and (ops.feature_on('clique_loyalty') or sim.legacy_content_retired())
$$;
comment on function sim.legacy_content_stopped(text) is 'True when a legacy gam2-v1 award for this action must not be issued or refused: while clique_loyalty is on or once the handover is recorded, for every action but the referral ones. 20270116000000.';
revoke all on function sim.legacy_content_stopped(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The handover happens the first time clique_loyalty is enabled

create function sim.retire_legacy_content(p_by text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if sim.legacy_content_retired() then
    return;
  end if;
  perform pg_catalog.set_config('sim.legacy_handover_change', 'on', true);
  update sim.legacy_handover
  set retired_at = pg_catalog.now(), retired_by = pg_catalog.left(coalesce(nullif(p_by, ''), 'unknown'), 100),
      retired_reason = pg_catalog.left(p_reason, 300), updated_at = pg_catalog.now()
  where id;
  perform pg_catalog.set_config('sim.legacy_handover_change', '', true);
  insert into sim.economy_events (setting, value, actor, reason)
  values ('legacy_content_retired', true, 'system.handover', pg_catalog.left(p_reason, 300));
end;
$$;
comment on function sim.retire_legacy_content(text, text) is 'Records the handover once (sim.legacy_handover and sim.economy_events). Called by the clique_loyalty switch trigger and by 20270116000000 itself. 20270116000000.';
revoke all on function sim.retire_legacy_content(text, text) from public, anon, authenticated;

create function sim.legacy_handover_on_switch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform sim.retire_legacy_content(new.updated_by, 'clique_loyalty was enabled (by ' || coalesce(new.updated_by, 'unknown') || '): legacy content issuance retired');
  return null;
end;
$$;
comment on function sim.legacy_handover_on_switch() is 'AFTER trigger on ops.feature_switches: enabling clique_loyalty, by any path, records the handover the first time. 20270116000000.';
revoke all on function sim.legacy_handover_on_switch() from public, anon, authenticated;
create trigger feature_switches_legacy_handover after insert or update of enabled on ops.feature_switches
  for each row when (new.feature = 'clique_loyalty' and new.enabled)
  execute function sim.legacy_handover_on_switch();

-- ---------------------------------------------------------------------------
-- 4. Undoing the handover: owner only, explicit, recorded

create function ops.restore_legacy_content_awards(p_actor text, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if p_confirm is distinct from 'RESTORE LEGACY CONTENT AWARDS' then
    raise exception 'confirmation_required' using errcode = 'P0001', detail = 'Pass the phrase RESTORE LEGACY CONTENT AWARDS.';
  end if;
  if p_actor is null or p_actor !~ '^[a-z][a-z0-9._-]{1,39}$' then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Name who is making the change (a short label, not an email).';
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if ops.feature_on('clique_loyalty') then
    raise exception 'clique_loyalty_on' using errcode = 'P0001', detail = 'Turn clique_loyalty off first: both engines must never issue at once.';
  end if;
  if not sim.legacy_content_retired() then
    raise exception 'not_retired' using errcode = 'P0001';
  end if;
  perform pg_catalog.set_config('sim.legacy_handover_change', 'on', true);
  update sim.legacy_handover set retired_at = null, retired_by = null, retired_reason = null, updated_at = pg_catalog.now() where id;
  perform pg_catalog.set_config('sim.legacy_handover_change', '', true);
  insert into sim.economy_events (setting, value, actor, reason) values ('legacy_content_retired', false, p_actor, pg_catalog.left(v_reason, 300));
end;
$$;
comment on function ops.restore_legacy_content_awards(text, text, text) is 'Owner only (SQL editor): undoes the handover so legacy gam2-v1 content awards issue again, with an actor, a reason and the phrase RESTORE LEGACY CONTENT AWARDS; refused while clique_loyalty is on; recorded in sim.economy_events. Enabling clique_loyalty again records a new handover. 20270116000000.';
revoke all on function ops.restore_legacy_content_awards(text, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The legacy award paths

-- Every Connection Point passes here (20261231800000), with the handover added.
create or replace function sim.award(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select s.paused from sim.reward_settings s where s.id), false) then
    return;
  end if;
  -- The handover (20270116000000): once the new engine is in use, content and engagement actions earn nothing
  -- and record nothing here; referral awards are unaffected.
  if sim.legacy_content_stopped(p_action) then
    return;
  end if;
  if ops.policies_outstanding(p_member) then
    insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version)
    values (p_key, p_member, p_action, p_post, p_creator, 'policies_not_accepted',
            coalesce((select s.rule_version from sim.reward_settings s where s.id), 'unknown'))
    on conflict (source_key) do nothing;
    return;
  end if;
  perform sim.award_core(p_member, p_action, p_key, p_creator, p_post);
end;
$$;
comment on function sim.award(uuid, text, text, uuid, uuid) is 'Every Connection Point passes here. While rewards are paused nothing is written (20261231800000); a member with a required document version not yet accepted earns nothing (recorded as policies_not_accepted, 20261231300000); otherwise sim.award_core applies the award rules. After the handover (20270116000000) only referral actions reach the award rules.';
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- The award rules of 20261231800000, with the handover added right after the pause check.
create or replace function sim.award_core(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.reward_settings%rowtype;
  v_rule sim.point_rules%rowtype;
  v_conn sim.connection_rules%rowtype;
  v_unified boolean;
  v_since timestamptz;
  v_today integer;
  v_month integer;
  v_clique boolean := false;
  v_points integer;
  v_redeemable boolean;
  v_reason text;
  v_tracked boolean;
begin
  select * into v_set from sim.reward_settings where id;
  if v_set.paused or p_member is null then
    return;
  end if;
  -- The handover (20270116000000): once the new engine is in use, content and engagement actions earn nothing
  -- and record nothing here; referral awards are unaffected.
  if sim.legacy_content_stopped(p_action) then
    return;
  end if;
  select * into v_conn from sim.connection_rules c where c.version = v_set.rule_version;
  v_unified := v_set.unified_economy and v_conn.version is not null;
  -- One currency: the qualified referral is the one 20 CP award, and there is no separate recognition.
  if v_unified and p_action = 'qualified_referral_recognition' then
    return;
  end if;
  select * into v_rule from sim.point_rules r
  where r.version = v_set.rule_version
    and r.action = case when v_unified and p_action = 'qualified_referral' then 'qualified_referral_recognition' else p_action end;
  if not found or v_rule.points = 0 then
    return;
  end if;
  -- Never for your own content or yourself.
  if p_creator is not null and p_creator = p_member then
    return;
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = p_key)
     or exists (select 1 from sim.unrewarded u where u.source_key = p_key) then
    return;
  end if;
  -- A share click earns nothing under a version that verifies shares, and only such a version knows verified shares.
  if p_action = 'external_share' and ((v_conn.version is not null and v_conn.share_requires_verification and p_key like 'share:%')
                                      or (v_conn.version is null and p_key like 'share-verified:%')) then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:' || p_member::text, 0));
  -- SP-GAM versions name their day (America/Toronto); earlier versions keep the server day.
  v_since := case when v_conn.version is not null then sim.day_start(v_conn.time_zone) else pg_catalog.date_trunc('day', pg_catalog.now()) end;
  -- Contributions to posts are tracked (limits recorded, one reward per member, post and action).
  v_tracked := v_conn.version is not null and p_action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post');
  if v_tracked and p_post is not null
     and exists (select 1 from sim.points_ledger l where l.member_id = p_member and l.action = p_action and l.post_id = p_post and l.reverses is null) then
    -- Undo and redo, or a second comment on the same post, never earn again.
    return;
  end if;
  -- The recognition follows a reviewed referral, which had its own limit. The per-action count of a tracked
  -- post action is an aggregate cap: skipped while aggregate_caps_enforced is false (referral counts always apply).
  if v_rule.daily_cap is not null and p_action <> 'qualified_referral_recognition'
     and (v_set.aggregate_caps_enforced or not v_tracked) then
    select count(*) into v_today from sim.points_ledger l
    where l.member_id = p_member and l.action = p_action and l.reverses is null
      and l.created_at >= v_since
      -- A restoration corrects an earlier entry; it is not a new contribution (20261209000000).
      and l.source_key not like 'restored:%';
    if v_today >= v_rule.daily_cap then
      v_reason := 'daily_limit';
    end if;
  end if;
  if v_reason is null and v_conn.version is not null and v_rule.clique_points is not null and p_creator is not null then
    -- The Clique multiplier: the creator has been in the member's Clique, continuously, for at least clique_min_age.
    v_clique := exists (select 1 from social.clique_members m
                        where m.fan_id = p_member and m.creator_id = p_creator and m.removed_at is null
                          and m.added_at <= pg_catalog.now() - v_conn.clique_min_age);
  end if;
  v_points := case when v_clique then v_rule.clique_points else v_rule.points end;
  -- At most daily_issuance_cap CP a day for contributions (only while aggregate caps are enforced).
  if v_reason is null and v_tracked and v_set.aggregate_caps_enforced
     and (select coalesce(sum(l.points), 0) from sim.points_ledger l
          where l.member_id = p_member and l.reverses is null and l.points > 0 and l.created_at >= v_since
            and l.source_key not like 'restored:%'
            and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post'))
         + v_points > v_conn.daily_issuance_cap then
    v_reason := 'daily_issuance_limit';
  end if;
  -- At most creator_daily_cap CP a day from one creator's content: its own check and its own setting.
  if v_reason is null and v_tracked and v_set.creator_cap_enforced and p_creator is not null
     and (select coalesce(sum(l.points), 0) from sim.points_ledger l
          where l.member_id = p_member and l.creator_id = p_creator and l.reverses is null and l.points > 0
            and l.created_at >= v_since and l.source_key not like 'restored:%'
            and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share'))
         + v_points > v_conn.creator_daily_cap then
    v_reason := 'creator_daily_limit';
  end if;
  if v_reason is not null then
    -- The action stands; it just isn't rewarded, now or later. The 200 and per-creator exclusions record the
    -- points the award would have been (decided after the Clique test); the per-action count is decided before it.
    if v_tracked then
      insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version, points)
      values (p_key, p_member, p_action, p_post, p_creator, v_reason, v_set.rule_version,
              case when v_reason in ('daily_issuance_limit', 'creator_daily_limit') then v_points end)
      on conflict (source_key) do nothing;
    end if;
    return;
  end if;
  v_redeemable := case when not v_unified then v_rule.redeemable
                       when p_action = 'original_post' then v_set.original_posts_in_pool
                       else true end;
  if p_action = 'qualified_referral' then
    -- One referral award at a time across members, so the monthly budget can't be overshot (L4).
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:redeemable', 0));
    select coalesce(sum(l.points), 0) into v_month from sim.points_ledger l
    where l.redeemable and l.action = 'qualified_referral' and l.reverses is null and l.created_at > pg_catalog.date_trunc('month', pg_catalog.now());
    if v_month + v_points > v_set.monthly_redeemable_cap then
      return;
    end if;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  values (p_member, p_action, v_points, v_redeemable,
          case when p_action = 'qualified_referral' then 'pending_review' else 'recognized' end,
          v_set.rule_version, p_key, p_creator, p_post, v_clique, v_unified)
  on conflict (source_key) do nothing;
end;
$$;
comment on function sim.award_core(uuid, text, text, uuid, uuid) is 'The award rules of 20261230000000 with the cap modes of 20261231800000: the per-action daily count of tracked post actions and the 200 CP daily total apply only while aggregate_caps_enforced; the per-creator limit is its own check under creator_cap_enforced; the 200 and per-creator exclusions record the would-be points. After the handover (20270116000000) nothing is written for a content or engagement action. Called only through sim.award.';
revoke all on function sim.award_core(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- Capture of likes, posts and repeated comments (20261230000000), with the handover added.
create or replace function sim.capture_connection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author uuid;
  v_conn sim.connection_rules%rowtype;
begin
  if tg_table_name = 'likes' then
    -- Once per member and post: an unlike keeps the award, a new like never adds one.
    select p.author_id into v_author from social.posts p where p.id = new.post_id and p.deleted_at is null;
    if found then
      perform sim.award(new.user_id, 'like', 'like:' || new.user_id || ':' || new.post_id, v_author, new.post_id);
    end if;
  elsif tg_table_name = 'posts' then
    if tg_op = 'INSERT' then
      -- After the handover (20270116000000) publishing earns nothing and records nothing here.
      if sim.legacy_content_stopped('original_post') then
        return null;
      end if;
      -- Nothing to do while original posts earn nothing (the gam2-v1 default).
      if not exists (select 1 from sim.point_rules r join sim.reward_settings s on s.id and r.version = s.rule_version
                     where r.action = 'original_post' and r.points > 0) then
        return null;
      end if;
      -- An eligible original post: live, by a member with active access.
      if new.deleted_at is null and new.hidden_at is null
         and exists (select 1 from ops.member_access a where a.user_id = new.author_id and a.status = 'active'
                     and (a.expires_at is null or a.expires_at > pg_catalog.now())) then
        v_conn := sim.connection_settings();
        -- Repeating the same text within the window is not new original content.
        if v_conn.version is not null and sim.normalized_text(new.body) <> ''
           and exists (select 1 from social.posts s where s.author_id = new.author_id and s.id <> new.id
                       and s.created_at >= pg_catalog.now() - v_conn.duplicate_window
                       and sim.normalized_text(s.body) = sim.normalized_text(new.body))
           and (select s.rule_version from sim.reward_settings s where s.id) = v_conn.version then
          insert into sim.unrewarded (source_key, member_id, action, post_id, reason, rule_version)
          values ('post:' || new.id, new.author_id, 'original_post', new.id, 'repetitive_post', v_conn.version)
          on conflict (source_key) do nothing;
        else
          perform sim.award(new.author_id, 'original_post', 'post:' || new.id, null, new.id);
        end if;
      end if;
    elsif old.deleted_at is null and new.deleted_at is not null and new.hidden_at is null then
      -- Deleted by its author. A moderator's hide (hidden_at) is reversed, and restored, by app_mod_hide and app_mod_restore.
      perform sim.reverse('post:' || new.id, 'post-deleted:' || new.id);
    end if;
  elsif tg_table_name = 'comments' then
    -- Runs before rewards_comments (trigger names sort first): the same text by the same member within the window earns once.
    v_conn := sim.connection_settings();
    -- After the handover (20270116000000) a repeated comment records nothing here either.
    if not sim.legacy_content_stopped('meaningful_comment')
       and v_conn.version is not null and (select s.rule_version from sim.reward_settings s where s.id) = v_conn.version
       and social.meaningful_comment(new.body)
       and exists (select 1 from social.comments c where c.author_id = new.author_id and c.id <> new.id
                   and c.created_at >= pg_catalog.now() - v_conn.duplicate_window
                   and sim.normalized_text(c.body) = sim.normalized_text(new.body)) then
      insert into sim.unrewarded (source_key, member_id, action, post_id, reason, rule_version)
      values ('comment:' || new.id, new.author_id, 'meaningful_comment', new.post_id, 'duplicate_comment', v_conn.version)
      on conflict (source_key) do nothing;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function sim.capture_connection() from public, anon, authenticated;

-- The caller's own award for a post and action (20261230000000), with the handover added.
create or replace function public.app_latest_award(p_post uuid, p_action text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_award sim.points_ledger%rowtype;
  v_state text;
begin
  if p_post is null or p_action is null
     or p_action not in ('like', 'save', 'meaningful_comment', 'repost', 'external_share', 'original_post', 'video_completion') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- After the handover (20270116000000) no legacy award or limit is reported for these actions.
  if sim.legacy_content_stopped(p_action) then
    return pg_catalog.jsonb_build_object('status', 'none', 'points', 0, 'clique', false);
  end if;
  select * into v_award from sim.points_ledger l
  where l.member_id = v_uid and l.action = p_action and l.post_id = p_post and l.reverses is null
    and l.source_key not like 'restored:%'
  order by l.id desc limit 1;
  if not found then
    -- Not rewarded because a limit was reached (the action itself stands).
    if exists (select 1 from sim.unrewarded u where u.member_id = v_uid and u.action = p_action and u.post_id = p_post
               and u.reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit')) then
      return pg_catalog.jsonb_build_object('status', 'limit_reached', 'points', 0, 'clique', false);
    end if;
    return pg_catalog.jsonb_build_object('status', 'none', 'points', 0, 'clique', false);
  end if;
  -- The award as it stands now (a reversal or a hide leaves nothing; a restoration brings it back).
  v_state := sim.award_state(v_award.id);
  if v_state = 'reversal' and exists (select 1 from sim.points_ledger r where r.member_id = v_uid and r.post_id = p_post
                                       and r.action = p_action and r.reverses is null and r.points > 0
                                       and r.source_key like 'restored:%' || v_award.source_key
                                       and sim.award_state(r.id) = 'recognized') then
    v_state := 'recognized';
  end if;
  if v_state in ('recognized', 'approved', 'settled') and sim.award_held(v_award.id) then
    v_state := 'held';
  elsif v_state in ('approved', 'settled') then
    v_state := 'recognized';
  end if;
  return pg_catalog.jsonb_build_object(
    'status', case when v_state in ('recognized', 'pending_review', 'held') then v_state else 'none' end,
    'points', case when v_state in ('recognized', 'pending_review', 'held') then v_award.points else 0 end,
    'clique', v_state in ('recognized', 'pending_review', 'held') and v_award.clique);
end;
$$;
comment on function public.app_latest_award(uuid, text) is 'The caller''s own award for a post and action, as the server recorded it: recognized, pending review, held, limit reached or none, with its points and whether the Clique multiplier applied. None for every action after the handover (20270116000000).';

-- Video completion reports (20261230000000), with the handover added.
create or replace function public.app_video_session_report(p_session uuid, p_intervals jsonb, p_final boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_conn sim.connection_rules := sim.connection_settings();
  v_s sim.video_sessions%rowtype;
  v_author uuid;
  v_new_ms bigint;
  v_covered jsonb;
  v_cov bigint;
  v_elapsed bigint;
  v_outcome text;
  v_key text;
  v_award sim.points_ledger%rowtype;
begin
  select * into v_s from sim.video_sessions v where v.id = p_session and v.member_id = v_uid for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_s.outcome is not null then
    -- After the handover (20270116000000) an earlier legacy result is not reported again.
    if v_s.outcome in ('recognized', 'pending_review', 'limit_reached') and sim.legacy_content_stopped('video_completion') then
      return pg_catalog.jsonb_build_object('status', 'not_qualified', 'coverage_pct', null);
    end if;
    return pg_catalog.jsonb_build_object('status', v_s.outcome, 'coverage_pct', null);
  end if;
  if v_s.started_at < pg_catalog.now() - interval '6 hours' then
    update sim.video_sessions set outcome = 'expired', finished_at = pg_catalog.now() where id = v_s.id;
    return pg_catalog.jsonb_build_object('status', 'expired', 'coverage_pct', null);
  end if;
  if p_intervals is null or pg_catalog.jsonb_typeof(p_intervals) <> 'array' or pg_catalog.jsonb_array_length(p_intervals) > 200
     or v_s.reports >= 500
     or exists (select 1 from pg_catalog.jsonb_array_elements(p_intervals) e
                where pg_catalog.jsonb_typeof(e) <> 'array' or pg_catalog.jsonb_array_length(e) <> 2
                   or pg_catalog.jsonb_typeof(e -> 0) <> 'number' or pg_catalog.jsonb_typeof(e -> 1) <> 'number'
                   or (e ->> 0)::numeric < 0 or (e ->> 1)::numeric <= (e ->> 0)::numeric
                   or (e ->> 1)::numeric > v_s.duration_ms + 500) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  v_new_ms := coalesce((select sum(least((e ->> 1)::bigint, v_s.duration_ms) - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(p_intervals) e), 0);
  v_elapsed := (extract(epoch from (pg_catalog.now() - v_s.started_at)) * 1000)::bigint;
  -- Played time can't exceed real time (2 seconds of tolerance): faster-than-real, scripted or replayed reports.
  if v_s.reported_ms + v_new_ms > v_elapsed + 2000 then
    update sim.video_sessions set outcome = 'artificial', finished_at = pg_catalog.now(), reports = reports + 1,
           reported_ms = reported_ms + v_new_ms, last_report_at = pg_catalog.now() where id = v_s.id;
    insert into sim.integrity_flags (kind, member_id, day, detail)
    values ('artificial_playback', v_uid, (pg_catalog.now() at time zone v_conn.time_zone)::date,
            pg_catalog.jsonb_build_object('sessions', 1))
    on conflict do nothing;
    return pg_catalog.jsonb_build_object('status', 'artificial', 'coverage_pct', null);
  end if;
  v_covered := sim.merge_intervals(v_s.covered || (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array((e ->> 0)::bigint, least((e ->> 1)::bigint, v_s.duration_ms))), '[]'::jsonb)
                                                   from pg_catalog.jsonb_array_elements(p_intervals) e));
  v_cov := coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(v_covered) e), 0);
  update sim.video_sessions set covered = v_covered, reports = reports + 1, reported_ms = reported_ms + v_new_ms,
         last_report_at = pg_catalog.now() where id = v_s.id;
  if v_cov >= pg_catalog.ceil(v_s.duration_ms * v_conn.video_required_share) then
    select s.author_id into v_author from social.posts s where s.id = v_s.post_id and s.deleted_at is null;
    v_key := 'video:' || v_uid || ':' || v_s.post_id;
    if v_author is not null then
      perform sim.award(v_uid, 'video_completion', v_key, v_author, v_s.post_id);
    end if;
    select * into v_award from sim.points_ledger l where l.source_key = v_key;
    v_outcome := case when v_award.id is not null then sim.award_state(v_award.id)
                      when exists (select 1 from sim.unrewarded u where u.source_key = v_key) then 'limit_reached'
                      else 'not_qualified' end;
    if v_outcome not in ('recognized', 'pending_review', 'limit_reached') then
      v_outcome := 'not_qualified';
    end if;
    -- After the handover (20270116000000): no legacy award (none is issued) and no earlier one or limit reported.
    if sim.legacy_content_stopped('video_completion') then
      v_outcome := 'not_qualified';
      v_award := null;
    end if;
    update sim.video_sessions set outcome = v_outcome, finished_at = pg_catalog.now() where id = v_s.id;
    return pg_catalog.jsonb_build_object('status', v_outcome, 'coverage_pct', least(100, v_cov * 100 / v_s.duration_ms),
                                         'points', coalesce(v_award.points, 0), 'clique', coalesce(v_award.clique, false));
  end if;
  if coalesce(p_final, false) then
    update sim.video_sessions set outcome = 'not_qualified', finished_at = pg_catalog.now() where id = v_s.id;
    return pg_catalog.jsonb_build_object('status', 'not_qualified', 'coverage_pct', least(100, v_cov * 100 / v_s.duration_ms));
  end if;
  return pg_catalog.jsonb_build_object('status', 'recorded', 'coverage_pct', least(100, v_cov * 100 / v_s.duration_ms));
end;
$$;
comment on function public.app_video_session_report(uuid, jsonb, boolean) is 'Reports intervals of a video session played while visible. The server merges them, refuses more playback than real elapsed time, and awards a video completion once coverage reaches 90% of the duration. Client-reported playback, never proof of attention. After the handover (20270116000000) a completion is not_qualified with no points (the Clique loyalty engine counts the playback through its own hook).';

-- ---------------------------------------------------------------------------
-- 6. The app learns whether legacy content awards are retired (app_features as 20270112000000 wrote it, one key added)

create or replace function public.app_features()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'member_preferences', ops.feature_on('member_preferences'),
    'observed_summary_consent', ops.feature_on('observed_summary_consent'),
    'label_proposals', ops.feature_on('label_proposals'),
    'classification_outcomes', ops.feature_on('classification_outcomes'),
    'classification_real_provider', ops.feature_on('classification_real_provider'),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'goal_discover', ops.feature_on('goal_discover'),
    'taxonomy_delegated_review', ops.feature_on('taxonomy_delegated_review'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    -- 20270116000000: legacy content awards retired (the app then shows no legacy award text, schedule or daily limit).
    'legacy_content_retired', sim.legacy_content_retired(),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;

-- ---------------------------------------------------------------------------
-- 7. If clique_loyalty is already on when this is applied, the handover happens now.

select sim.retire_legacy_content('migration', 'clique_loyalty was already on when 20270116000000 was applied: legacy content issuance retired')
where ops.feature_on('clique_loyalty');
