-- Staging only: undoes 20270116000000 (the legacy handover: legacy gam2-v1
-- content issuance stops once clique_loyalty is enabled). Never run it
-- against a Production project. Tested locally by
-- scripts/db/rollback-loyalty-legacy-handover-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-loyalty-legacy-handover.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING LOYALTY LEGACY HANDOVER' -f ...
--
-- Restores sim.award and sim.award_core exactly as 20261231800000 wrote them,
-- sim.capture_connection, public.app_latest_award and
-- public.app_video_session_report exactly as 20261230000000 wrote them, and
-- public.app_features exactly as 20270112000000 wrote it, sim.integrity_scan
-- exactly as 20261230000000 wrote it, public.app_set_focus_intents exactly as
-- 20270104100000 wrote it, public.app_set_profile_details and
-- public.app_set_creator_topics exactly as 20270108000000 wrote them; removes the switch trigger, the handover
-- functions, the engagement signal helpers, sim.legacy_handover and the
-- legacy_content_retired audit setting; removes the migration record. Every
-- ledger, refusal, award, member and switch is kept.
--
-- Refuses, changing nothing, if the record or its objects are missing, a
-- later migration is recorded, the handover has happened (clique_loyalty was
-- enabled, now or at any time since the migration, or a handover was ever
-- recorded: legacy content issuance must then stay retired), or another
-- function uses its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own regprocedure[];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING LOYALTY LEGACY HANDOVER' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING LOYALTY LEGACY HANDOVER';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270116000000')
     or to_regclass('sim.legacy_handover') is null
     or to_regprocedure('sim.legacy_content_stopped(text)') is null
     or to_regprocedure('sim.legacy_content_retired()') is null
     or to_regprocedure('sim.retire_legacy_content(text, text)') is null
     or to_regprocedure('sim.legacy_handover_on_switch()') is null
     or to_regprocedure('sim.legacy_handover_guard()') is null
     or to_regprocedure('ops.restore_legacy_content_awards(text, text, text)') is null
     or to_regprocedure('sim.legacy_notional_interactions(timestamptz)') is null
     or to_regprocedure('sim.legacy_comment_repeated(uuid)') is null
     or to_regprocedure('sim.legacy_post_repeated(uuid)') is null
     or position('O2 (20270116000000)' in (select prosrc from pg_proc where oid = 'public.app_set_profile_details(text, text, text, text[])'::regprocedure)) = 0
     or position('O2 (20270116000000)' in (select prosrc from pg_proc where oid = 'public.app_set_creator_topics(text[])'::regprocedure)) = 0
     or not exists (select 1 from pg_trigger where tgrelid = 'ops.feature_switches'::regclass and tgname = 'feature_switches_legacy_handover')
     or position('sim.legacy_content_stopped(p_action)' in (select prosrc from pg_proc where oid = 'sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270116000000 legacy handover), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270116000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from sim.legacy_handover where retired_at is not null)
     or exists (select 1 from sim.economy_events where setting = 'legacy_content_retired')
     or ops.feature_on('clique_loyalty') then
    raise exception 'refused, nothing changed: the handover has happened (clique_loyalty was enabled); legacy content issuance must stay retired';
  end if;
  own := array['sim.legacy_content_stopped(text)', 'sim.legacy_content_retired()', 'sim.retire_legacy_content(text, text)',
               'sim.legacy_handover_on_switch()', 'sim.legacy_handover_guard()', 'ops.restore_legacy_content_awards(text, text, text)',
               'sim.award(uuid, text, text, uuid, uuid)', 'sim.award_core(uuid, text, text, uuid, uuid)', 'sim.capture_connection()',
               'public.app_latest_award(uuid, text)', 'public.app_video_session_report(uuid, jsonb, boolean)', 'public.app_features()',
               'sim.legacy_notional_interactions(timestamptz)', 'sim.legacy_comment_repeated(uuid)', 'sim.legacy_post_repeated(uuid)',
               'sim.integrity_scan()']::regprocedure[];
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema')
               and p.oid <> all (own)
               and p.prosrc ~ '(legacy_content_stopped|legacy_content_retired|retire_legacy_content|legacy_handover|restore_legacy_content_awards|legacy_notional_interactions|legacy_comment_repeated|legacy_post_repeated)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270116000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table sim.legacy_handover in access exclusive mode;

drop trigger feature_switches_legacy_handover on ops.feature_switches;

-- sim.award exactly as 20261231800000 wrote it.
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
comment on function sim.award(uuid, text, text, uuid, uuid) is 'Every Connection Point passes here. While rewards are paused nothing is written (20261231800000); a member with a required document version not yet accepted earns nothing (recorded as policies_not_accepted, 20261231300000); otherwise sim.award_core applies the award rules.';
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- sim.award_core exactly as 20261231800000 wrote it.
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
comment on function sim.award_core(uuid, text, text, uuid, uuid) is 'The award rules of 20261230000000 with the cap modes of 20261231800000: the per-action daily count of tracked post actions and the 200 CP daily total apply only while aggregate_caps_enforced; the per-creator limit is its own check under creator_cap_enforced; the 200 and per-creator exclusions record the would-be points. Called only through sim.award.';
revoke all on function sim.award_core(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- sim.capture_connection exactly as 20261230000000 wrote it.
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
    if v_conn.version is not null and (select s.rule_version from sim.reward_settings s where s.id) = v_conn.version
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

-- public.app_latest_award exactly as 20261230000000 wrote it.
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
comment on function public.app_latest_award(uuid, text) is 'The caller''s own award for a post and action, as the server recorded it: recognized, pending review, held, limit reached or none, with its points and whether the Clique multiplier applied.';

-- public.app_video_session_report exactly as 20261230000000 wrote it.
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
comment on function public.app_video_session_report(uuid, jsonb, boolean) is 'Reports intervals of a video session played while visible. The server merges them, refuses more playback than real elapsed time, and awards a video completion once coverage reaches 90% of the duration. Client-reported playback, never proof of attention.';

-- public.app_features exactly as 20270112000000 wrote it.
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
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;

-- sim.integrity_scan exactly as 20261230000000 wrote it (it had no comment).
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
  -- Reciprocal engagement: two members each awarded at least 5 interactions on the other's posts.
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  select 'reciprocal_engagement', a.member_id, a.creator_id, v_day, pg_catalog.jsonb_build_object('awards', a.n, 'back', b.n)
  from (select l.member_id, l.creator_id, count(*) as n from sim.points_ledger l
        where l.reverses is null and l.points > 0 and l.creator_id is not null and l.created_at >= v_from group by 1, 2) a
  join (select l.member_id, l.creator_id, count(*) as n from sim.points_ledger l
        where l.reverses is null and l.points > 0 and l.creator_id is not null and l.created_at >= v_from group by 1, 2) b
    on b.member_id = a.creator_id and b.creator_id = a.member_id
  where a.n >= 5 and b.n >= 5
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  -- Concentration: at least half of a member's CP (and at least 50) from one creator.
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  select 'pair_concentration', x.member_id, x.creator_id, v_day, pg_catalog.jsonb_build_object('points', x.p, 'of', x.total)
  from (select l.member_id, l.creator_id, sum(l.points) as p, sum(sum(l.points)) over (partition by l.member_id) as total
        from sim.points_ledger l where l.reverses is null and l.points > 0 and l.created_at >= v_from
          and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')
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
  -- Repetitive content: three or more duplicate comments or repeated posts.
  insert into sim.integrity_flags (kind, member_id, day, detail)
  select 'repetitive_content', u.member_id, v_day, pg_catalog.jsonb_build_object('unrewarded', count(*))
  from sim.unrewarded u where u.reason in ('duplicate_comment', 'repetitive_post') and u.created_at >= v_from
  group by u.member_id having count(*) >= 3
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  return n;
end;
$$;
comment on function sim.integrity_scan() is null;
revoke all on function sim.integrity_scan() from public, anon, authenticated;
drop function sim.legacy_notional_interactions(timestamptz);
drop function sim.legacy_comment_repeated(uuid);
drop function sim.legacy_post_repeated(uuid);

-- public.app_set_focus_intents exactly as 20270104100000 wrote it (its grants are kept by create or replace).
create or replace function public.app_set_focus_intents(p_intents text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ids text[] := coalesce(array(select distinct x from unnest(coalesce(p_intents, '{}'::text[])) x where x is not null), '{}');
begin
  if not ops.feature_on('focus_areas') or taxonomy.active_version() is null then
    raise exception 'focus_unavailable' using errcode = 'P0001';
  end if;
  if pg_catalog.cardinality(v_ids) > 10
     or exists (select 1 from unnest(v_ids) x
                where not exists (select 1 from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = x
                                  and n.kind = 'intent' and n.status = 'active')) then
    raise exception 'invalid_focus' using errcode = 'P0001', detail = 'Choose from the listed answers.';
  end if;
  perform social.content_rate_check(v_uid, array['focus_setting'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'focus_setting');
  delete from focus.member_intents where member_id = v_uid and not (intent_id = any (v_ids));
  insert into focus.member_intents (member_id, intent_id) select v_uid, x from unnest(v_ids) x on conflict do nothing;
  return focus.member_view(v_uid, true);
end;
$$;
comment on function public.app_set_focus_intents(text[]) is 'Replaces the signed-in member''s answers to "What brings you to Splitpost?" (active taxonomy intent ids, any number of the listed ones, none allowed). Grants nothing. Refused while the focus_areas switch is off. 60 changes an hour. Own data only.';

-- public.app_set_profile_details and public.app_set_creator_topics exactly as 20270108000000 wrote them (grants kept).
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
  if cardinality(v_topics) > v_limit then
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
comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5, or 200 while member_preferences is on) and marks setup done. The identity preference is descriptive only and grants nothing. The first time, the member follows the official Splitpost account (disclosed on screen) and receives the welcome post.';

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
  if cardinality(v_topics) > taxonomy.selection_limit('posting_topics') then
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
comment on function public.app_set_creator_topics(text[]) is 'Sets what the member posts about (at most 3 active topics, or 200 while member_preferences is on). Optional; never restricts anything.';

drop function ops.restore_legacy_content_awards(text, text, text);
drop function sim.legacy_handover_on_switch();
drop function sim.retire_legacy_content(text, text);
drop function sim.legacy_content_stopped(text);
drop function sim.legacy_content_retired();
drop table sim.legacy_handover;
drop function sim.legacy_handover_guard();

-- The audit settings exactly as 20261231800000 left them (no legacy_content_retired row exists: checked above).
alter table sim.economy_events drop constraint economy_events_setting_check;
alter table sim.economy_events add constraint economy_events_setting_check
  check (setting in ('unified_economy', 'original_posts_in_pool', 'aggregate_caps_enforced', 'creator_cap_enforced'));

delete from supabase_migrations.schema_migrations where version = '20270116000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the legacy award functions, capture, app_latest_award, app_video_session_report, app_features, the integrity scan, app_set_focus_intents, app_set_profile_details and app_set_creator_topics are restored; the handover record, its functions, trigger and audit setting were removed with the migration record; every ledger, refusal, award, member and switch was kept.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
