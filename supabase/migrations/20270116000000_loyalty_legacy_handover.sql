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
--   6. sim.integrity_scan (as 20261230000000 wrote it): reciprocal_engagement,
--      pair_concentration and repetitive_content read the engagement itself
--      instead of the legacy ledger and sim.unrewarded, which stop growing
--      after the handover; same window, same thresholds, each interaction
--      valued as the legacy rules in force would have valued it, without the
--      daily limits (the documented equivalence is in section 7).
--   7. public.app_set_focus_intents (20270104100000) is superseded by
--      app_set_member_introduction (20270108000000): it now always refuses
--      (superseded) and writes nothing (O3).
--   8. public.app_set_profile_details and public.app_set_creator_topics
--      (20270108000000) refuse a list over the limit only when it adds an
--      item the member does not already have stored, so a member who chose
--      more while member_preferences was on can still save after it goes off
--      (O2).
--
-- Nothing already recorded changes: no legacy ledger row, unrewarded row,
-- award, referral or audit record is converted, repriced, reversed or
-- deleted. Restorations of hidden content (sim.restore_hidden), reversals of
-- deleted content (sim.reverse), referral review and month close are
-- unchanged. Recorded focus intents are kept. Tests: check 082 (staging-safe), tests-local 620, 625, 505 and 540; staging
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
-- 7. Integrity signals that keep working after the handover
--
-- sim.integrity_scan (20261230000000) read the legacy ledger for
-- reciprocal_engagement and pair_concentration, and sim.unrewarded for
-- repetitive_content. After the handover neither grows for content and
-- engagement, so those signals would go silently blind, and with them the
-- relationship and content families sim.loyalty_integrity reads. They now
-- read the engagement itself (likes, saves, comments, reposts, shares, share
-- opens, video sessions, posts), over the same 7 day window, with the same
-- thresholds.
--
-- The documented equivalence: each interaction counts as the legacy gam2-v1
-- engine would have recorded it, with the rule version in force
-- (sim.reward_settings.rule_version): once per member, post and action (the
-- legacy source keys and the one reward per post rule), never for the
-- member's own content or the official account, only for actions whose rule
-- is worth points, valued at the rule's points or, where the legacy rule
-- applied the Clique multiplier (the creator in the member's Clique for at
-- least clique_min_age at that moment), its Clique points. The daily limits
-- (per action, the daily total and per creator), the global pause and the
-- policies gate are not applied: they limited what was paid out, they were
-- never evidence. Referral awards are still issued by the legacy engine, so
-- they are read from the legacy ledger as before. Before the handover, on the
-- same data and within those limits, the results equal those of the earlier
-- implementation (tests-local 620 runs both). Known differences: an
-- interaction since undone (unlike, unsave, unrepost) is no longer counted,
-- and a redone one counts at its new time; the legacy ledger kept the first.

-- A meaningful comment the legacy capture recorded as a duplicate
-- (duplicate_comment): the same normalized text by the same member within the
-- duplicate window before it, while the rule version in force has connection
-- rules (sim.capture_connection, 20261230000000).
create function sim.legacy_comment_repeated(p_comment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select social.meaningful_comment(c.body)
           and v.version is not null
           and (select s.rule_version from sim.reward_settings s where s.id) = v.version
           and exists (select 1 from social.comments o
                       where o.author_id = c.author_id and o.id <> c.id
                         and (o.created_at, o.id::text) < (c.created_at, c.id::text)
                         and o.created_at >= c.created_at - v.duplicate_window
                         and sim.normalized_text(o.body) = sim.normalized_text(c.body))
    from social.comments c, sim.connection_settings() v
    where c.id = p_comment), false);
$$;
revoke all on function sim.legacy_comment_repeated(uuid) from public, anon, authenticated;

-- A post the legacy capture recorded as repetitive (repetitive_post): only while
-- original posts are worth points under the rule version in force, an
-- eligible post (live and not hidden when published, by a member with active
-- access) repeating the author's text within the duplicate window before it.
create function sim.legacy_post_repeated(p_post uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select exists (select 1 from sim.point_rules r join sim.reward_settings s on s.id and r.version = s.rule_version
                   where r.action = 'original_post' and r.points > 0)
           and (p.deleted_at is null or p.deleted_at > p.created_at)
           and (p.hidden_at is null or p.hidden_at > p.created_at)
           and exists (select 1 from ops.member_access a where a.user_id = p.author_id and a.status = 'active'
                       and (a.expires_at is null or a.expires_at > p.created_at))
           and v.version is not null and sim.normalized_text(p.body) <> ''
           and exists (select 1 from social.posts o
                       where o.author_id = p.author_id and o.id <> p.id
                         and (o.created_at, o.id::text) < (p.created_at, p.id::text)
                         and o.created_at >= p.created_at - v.duplicate_window
                         and sim.normalized_text(o.body) = sim.normalized_text(p.body))
           and (select s.rule_version from sim.reward_settings s where s.id) = v.version
    from social.posts p, sim.connection_settings() v
    where p.id = p_post), false);
$$;
revoke all on function sim.legacy_post_repeated(uuid) from public, anon, authenticated;

-- Every interaction since p_from as the legacy engine would have recorded it
-- (the documented equivalence above), with the referral awards from the ledger.
create function sim.legacy_notional_interactions(p_from timestamptz)
returns table (member_id uuid, creator_id uuid, post_id uuid, action text, points integer, at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with v as (select c.* from sim.connection_settings() c),
  conn as (select c.* from sim.connection_rules c join sim.reward_settings s on s.id and c.version = s.rule_version),
  engaged as (
    -- A like, on a post live when liked.
    select l.user_id as m, p.author_id as c, l.post_id as p, 'like'::text as a, l.created_at as t
    from social.likes l join social.posts p on p.id = l.post_id
    where p.deleted_at is null or p.deleted_at > l.created_at
    union all
    select x.member_id, p.author_id, x.post_id, 'save', x.saved_at
    from social.saves x join social.posts p on p.id = x.post_id
    union all
    select x.reposter_id, p.author_id, x.post_id, 'repost', x.created_at
    from social.reposts x join social.posts p on p.id = x.post_id
    union all
    -- The first meaningful comment on a post that was not a duplicate (the one reward per post rule).
    select * from (
      select distinct on (x.author_id, x.post_id) x.author_id, p.author_id, x.post_id, 'meaningful_comment'::text, x.created_at
      from social.comments x join social.posts p on p.id = x.post_id
      where social.meaningful_comment(x.body) and not sim.legacy_comment_repeated(x.id)
      order by x.author_id, x.post_id, x.created_at, x.id::text) k
    union all
    -- A video completion: coverage of at least video_required_share of the duration, on a post live then.
    select * from (
      select distinct on (x.member_id, x.post_id) x.member_id, p.author_id, x.post_id, 'video_completion'::text, x.finished_at
      from sim.video_sessions x join social.posts p on p.id = x.post_id, v
      where x.finished_at is not null and (p.deleted_at is null or p.deleted_at > x.finished_at)
        and coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(x.covered) e), 0)
            >= pg_catalog.ceil(x.duration_ms * v.video_required_share)
      order by x.member_id, x.post_id, x.finished_at, x.id::text) k
  ),
  shared as (
    -- A share click earns only under a version that does not verify shares (or one without connection rules).
    select x.member_id as m, p.author_id as c, x.post_id as p, x.created_at as t
    from social.shares x join social.posts p on p.id = x.post_id
    where not coalesce((select conn.share_requires_verification from conn), false)
    union all
    -- A verified share: someone who opened the member's share link then saved, commented on, finished or reposted
    -- the post (sim.share_verification), never the sharer or the author, on a post live then.
    select l.member_id, p.author_id, l.post_id, e.t
    from sim.share_links l
    join sim.share_opens o on o.token = l.token
    join engaged e on e.m = o.opener_id and e.p = l.post_id and e.a in ('save', 'meaningful_comment', 'video_completion', 'repost')
                  and e.t >= o.opened_at
    join social.posts p on p.id = l.post_id and (p.deleted_at is null or p.deleted_at > e.t)
    where exists (select 1 from conn) and l.member_id <> o.opener_id and p.author_id <> o.opener_id
  ),
  everything as (
    select e.m, e.c, e.p, e.a, e.t from engaged e
    union all
    select * from (select distinct on (x.m, x.p) x.m, x.c, x.p, 'external_share'::text, x.t from shared x order by x.m, x.p, x.t) k
  )
  select x.m, x.c, x.p, x.a,
         case when exists (select 1 from conn) and r.clique_points is not null
                   and exists (select 1 from social.clique_members cm, conn
                               where cm.fan_id = x.m and cm.creator_id = x.c and cm.added_at <= x.t - conn.clique_min_age
                                 and (cm.removed_at is null or cm.removed_at > x.t))
              then r.clique_points else r.points end,
         x.t
  from everything x
  join sim.point_rules r on r.version = (select s.rule_version from sim.reward_settings s where s.id) and r.action = x.a and r.points > 0
  where x.t >= p_from and x.c is not null and x.c <> x.m
    and not social.is_official(x.m) and not social.is_official(x.c)
  union all
  -- Referral awards: still issued by the legacy engine in every state.
  select l.member_id, l.creator_id, l.post_id, l.action, l.points, l.created_at
  from sim.points_ledger l
  where l.action in ('qualified_referral', 'qualified_referral_recognition', 'own_audience_referral')
    and l.reverses is null and l.points > 0 and l.created_at >= p_from;
$$;
revoke all on function sim.legacy_notional_interactions(timestamptz) from public, anon, authenticated;

-- Deterministic flags over the last 7 days, recorded for today (idempotent), as 20261230000000 wrote it, with the
-- three engagement signals reading the engagement itself.
create or replace function sim.integrity_scan()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn sim.connection_rules := sim.connection_settings();
  v_day date := (pg_catalog.now() at time zone v_conn.time_zone)::date;
  v_from timestamptz := pg_catalog.now() - interval '7 days';
  n integer := 0;
  k integer;
begin
  -- Reciprocal engagement: two members each with at least 5 interactions on the other's posts.
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  with i as (select l.member_id, l.creator_id, count(*) as n from sim.legacy_notional_interactions(v_from) l
             where l.creator_id is not null group by 1, 2)
  select 'reciprocal_engagement', a.member_id, a.creator_id, v_day, pg_catalog.jsonb_build_object('awards', a.n, 'back', b.n)
  from i a
  join i b
    on b.member_id = a.creator_id and b.creator_id = a.member_id
  where a.n >= 5 and b.n >= 5
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  -- Concentration: at least half of a member's CP (and at least 50) from one creator.
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  select 'pair_concentration', x.member_id, x.creator_id, v_day, pg_catalog.jsonb_build_object('points', x.p, 'of', x.total)
  from (select l.member_id, l.creator_id, sum(l.points) as p, sum(sum(l.points)) over (partition by l.member_id) as total
        from sim.legacy_notional_interactions(v_from) l
        where l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')
        group by l.member_id, l.creator_id) x
  where x.creator_id is not null and x.p >= 50 and x.p * 2 >= x.total
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  -- Referral lockstep: three or more people joining through one referrer within an hour.
  insert into sim.integrity_flags (kind, member_id, day, detail)
  select 'referral_lockstep', r.referrer_id, v_day, pg_catalog.jsonb_build_object('registrations', max(r.n))
  from (select r.referrer_id, count(*) over (partition by r.referrer_id order by r.claimed_at range between interval '1 hour' preceding and current row) as n
        from ops.registrations r where r.kind = 'referral' and r.referrer_id is not null and r.claimed_at >= v_from) r
  where r.n >= 3
  group by r.referrer_id
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  -- Repetitive content: three or more duplicate comments or repeated posts, as the legacy capture recorded them.
  insert into sim.integrity_flags (kind, member_id, day, detail)
  select 'repetitive_content', u.member_id, v_day, pg_catalog.jsonb_build_object('unrewarded', count(*))
  from (select c.author_id as member_id from social.comments c where c.created_at >= v_from and sim.legacy_comment_repeated(c.id)
        union all
        select p.author_id from social.posts p where p.created_at >= v_from and sim.legacy_post_repeated(p.id)) u
  group by u.member_id having count(*) >= 3
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  return n;
end;
$$;
comment on function sim.integrity_scan() is 'Deterministic integrity flags over the last 7 days, recorded for today (idempotent). Reciprocal engagement, pair concentration and repetitive content read the engagement itself (sim.legacy_notional_interactions: each interaction as the legacy gam2-v1 rules in force would have recorded it, without the daily limits; referral awards from the ledger), so they keep working after the legacy handover (20270116000000); referral lockstep reads registrations.';
revoke all on function sim.integrity_scan() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. The earlier focus intents answer is superseded (O3)
--
-- "What brings you to Splitpost?" as taxonomy intents (20270104100000) was
-- replaced by the optional introduction, app_set_member_introduction
-- (20270108000000). The old function stays, so an older app gets a clear
-- answer, but it refuses (superseded) and writes nothing. Answers already
-- recorded are kept.
create or replace function public.app_set_focus_intents(p_intents text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Members only, as every member function (check 007): a non-member is refused as before, a member is told it is superseded.
  perform social.current_member();
  raise exception 'superseded' using errcode = 'P0001', detail = 'Use app_set_member_introduction.';
end;
$$;
comment on function public.app_set_focus_intents(text[]) is 'Superseded by app_set_member_introduction (20270116000000): always refused (superseded); writes nothing. Answers already recorded are kept.';

-- ---------------------------------------------------------------------------
-- 9. Interests and posting topics off after on (O2)
--
-- public.app_set_profile_details and public.app_set_creator_topics, as
-- 20270108000000 last wrote them, refused any list longer than the limit
-- (5 interests and 3 posting topics while member_preferences is off) even
-- when nothing was added: a member who chose more while the switch was on
-- could no longer save their bio or follow reason once it went off. Copied
-- exactly; only that check changes: a list over the limit is refused only
-- when it contains an item the member does not already have stored.
-- Keeping or removing stored items is always allowed; adding beyond the
-- limit is still refused. A concurrent save can never take a member past
-- what they already had stored.

create or replace function public.app_set_profile_details(p_identity text, p_bio text, p_follow_reason text, p_topics text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_identity text := nullif(lower(pg_catalog.btrim(coalesce(p_identity, ''))), '');
  v_bio text := nullif(pg_catalog.regexp_replace(coalesce(p_bio, ''), '^\s+|\s+$', '', 'g'), '');
  v_reason text := nullif(pg_catalog.regexp_replace(coalesce(p_follow_reason, ''), '^\s+|\s+$', '', 'g'), '');
  v_topics text[];
  v_onboarded boolean;
  v_limit integer := taxonomy.selection_limit('interests');
begin
  if v_identity is not null and v_identity not in ('creator', 'fan', 'both') then
    raise exception 'invalid_identity' using errcode = 'P0001', detail = 'Choose creator, fan or both.';
  end if;
  if v_bio is not null and char_length(v_bio) > 160 then
    raise exception 'bio_too_long' using errcode = 'P0001', detail = 'Keep your bio to 160 characters.';
  end if;
  if v_reason is not null and char_length(v_reason) > 140 then
    raise exception 'follow_reason_too_long' using errcode = 'P0001', detail = 'Keep this to 140 characters.';
  end if;
  if (v_bio is not null and v_bio ~ '[\u0001-\u001F\u007F-\u009F]')
     or (v_reason is not null and v_reason ~ '[\u0001-\u001F\u007F-\u009F]') then
    raise exception 'invalid_text' using errcode = 'P0001', detail = 'Use a single paragraph without special characters.';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_topics
  from unnest(coalesce(p_topics, '{}')) x where x is not null;
  -- O2 (20270116000000): over the limit only when something is added; keeping or removing stored interests is always
  -- allowed (a member who chose more while member_preferences was on can still save after it goes off).
  if cardinality(v_topics) > v_limit
     and exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.member_topics m where m.user_id = v_uid and m.topic = x)) then
    raise exception 'too_many_topics' using errcode = 'P0001', detail = pg_catalog.format('Choose up to %s interests.', v_limit);
  end if;
  if exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.topics t where t.slug = x and t.active)) then
    raise exception 'unknown_topic' using errcode = 'P0001', detail = 'Choose interests from the list.';
  end if;

  v_onboarded := exists (select 1 from social.profile_details d where d.user_id = v_uid and d.onboarded_at is not null);

  -- The details row first: its row lock serialises concurrent saves by the
  -- same member, so the interests can never exceed the limit.
  insert into social.profile_details as d (user_id, identity, bio, follow_reason, onboarded_at)
  values (v_uid, v_identity, v_bio, v_reason, pg_catalog.now())
  on conflict (user_id) do update
    set identity = excluded.identity, bio = excluded.bio, follow_reason = excluded.follow_reason,
        onboarded_at = coalesce(d.onboarded_at, excluded.onboarded_at), updated_at = pg_catalog.now();

  delete from social.member_topics m where m.user_id = v_uid and m.topic <> all (v_topics);
  insert into social.member_topics (user_id, topic)
  select v_uid, x from unnest(v_topics) x
  on conflict do nothing;

  -- The first time setup is done (saved or skipped): follow the official
  -- account, as the setup screen says, and receive the welcome post (20261225000000).
  if not v_onboarded then
    perform social.official_onboarding_follow(v_uid);
  end if;
end;
$$;
comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5, or 200 while member_preferences is on; a longer list is refused only when it adds an interest, 20270116000000) and marks setup done. The identity preference is descriptive only and grants nothing. The first time, the member follows the official Splitpost account (disclosed on screen) and receives the welcome post.';

create or replace function public.app_set_creator_topics(p_topics text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_topics text[] := coalesce((select array_agg(distinct pg_catalog.btrim(t)) from unnest(coalesce(p_topics, '{}')) t
                               where pg_catalog.btrim(t) <> ''), '{}');
begin
  -- O2 (20270116000000): over the limit only when something is added; keeping or removing stored topics is always allowed.
  if cardinality(v_topics) > taxonomy.selection_limit('posting_topics')
     and exists (select 1 from unnest(v_topics) t where not exists (select 1 from social.creator_topics c where c.user_id = v_uid and c.topic = t)) then
    raise exception 'too_many_posting_topics' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_topics) t where not exists (select 1 from social.topics s where s.slug = t and s.active)) then
    raise exception 'invalid_posting_topic' using errcode = 'P0001';
  end if;
  delete from social.creator_topics where user_id = v_uid and topic <> all (v_topics);
  insert into social.creator_topics (user_id, topic) select v_uid, t from unnest(v_topics) t on conflict do nothing;
  return (select coalesce(array_agg(c.topic order by s.sort_order), '{}') from social.creator_topics c
          join social.topics s on s.slug = c.topic where c.user_id = v_uid);
end;
$$;
comment on function public.app_set_creator_topics(text[]) is 'Sets what the member posts about (at most 3 active topics, or 200 while member_preferences is on; a longer list is refused only when it adds a topic, 20270116000000). Optional; never restricts anything.';

-- ---------------------------------------------------------------------------
-- 10. If clique_loyalty is already on when this is applied, the handover happens now.

select sim.retire_legacy_content('migration', 'clique_loyalty was already on when 20270116000000 was applied: legacy content issuance retired')
where ops.feature_on('clique_loyalty');
