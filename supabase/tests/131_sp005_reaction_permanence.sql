-- Staging-safe, read-only: SP-PRODUCT-005C reaction permanence (20270129580000).
--   * reaction_permanence is off unless a recorded founder change turned it on;
--   * the four tables have row level security and no client privilege; the retained originals hold no member id,
--     name or avatar, a permanent reaction only its caption snapshot and the acceptance; released originals keep no
--     path, metadata or snapshot;
--   * social.reactions: the original creator's link is set null on account deletion and a reaction that is not
--     permanent is then removed (the trigger); the creation, post change and removal triggers are enabled;
--   * the three member functions and app_post_reactions are owner-run with an empty search path, for signed-in members
--     only; app_post_reactions answers exactly as before while reaction_permanence and live_points are off;
--   * the state source is read by app_post_reactions and the live engine's attribution; the helpers and the overrides
--     are owner-only; the media drain holds every retained original's file.
-- Catalog and table reads only. Skipped until 20270129580000 is applied.

\set ON_ERROR_STOP on
select to_regclass('social.retained_originals') is not null as sp005_reaction_permanence_applied \gset
\if :sp005_reaction_permanence_applied

do $$
declare
  bad text[] := '{}';
  t regclass;
  f regprocedure;
  r text;
  src text;
begin
  if ops.feature_on('reaction_permanence') and not exists (select 1 from ops.feature_switch_events e
                                                            where e.feature = 'reaction_permanence' and e.enabled and e.changed_by like 'founder:%') then
    bad := bad || 'reaction_permanence is on with no recorded founder change'::text;
  end if;

  foreach t in array array['social.reaction_persistence_settings', 'social.reaction_permanence_acceptances',
                           'social.retained_originals', 'social.reaction_permanence']::regclass[] loop
    if not (select relrowsecurity from pg_class where oid = t) then
      bad := bad || format('%s has no row level security', t);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE') then
        bad := bad || format('%s has a privilege on %s', r, t);
      end if;
    end loop;
  end loop;
  if (select array_agg(column_name::text order by column_name) from information_schema.columns
      where table_schema = 'social' and table_name = 'retained_originals')
     <> array['bucket', 'description', 'duration_ms', 'feed_path', 'full_bytes', 'full_path', 'has_poster', 'height', 'media_kind',
              'moderation_hidden_at', 'original_created_at', 'original_post_id', 'override', 'override_at', 'override_by',
              'released_at', 'retained_at', 'state', 'width'] then
    bad := bad || 'social.retained_originals holds more than the media and its state'::text;
  end if;
  if (select array_agg(column_name::text order by column_name) from information_schema.columns
      where table_schema = 'social' and table_name = 'reaction_permanence')
     <> array['accepted_at', 'body_snapshot', 'created_at', 'creator_opted_in_at', 'notice_version', 'original_post_id', 'post_id'] then
    bad := bad || 'social.reaction_permanence holds more than the snapshot and the acceptance'::text;
  end if;
  if exists (select 1 from social.retained_originals where state = 'released' and (full_path is not null or description is not null or width is not null))
     or exists (select 1 from social.reaction_permanence k join social.retained_originals o on o.original_post_id = k.original_post_id
                where o.state = 'released' and k.body_snapshot is not null) then
    bad := bad || 'a released original still keeps media, metadata or a snapshot'::text;
  end if;
  if exists (select 1 from social.reaction_permanence_acceptances where accepted_at < pg_catalog.now() - interval '25 hours') then
    bad := bad || 'an unused acceptance is older than 24 hours'::text;
  end if;

  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'social.reactions'::regclass and conname = 'reactions_original_creator_id_fkey'))
     !~ 'ON DELETE SET NULL' then
    bad := bad || 'the original creator''s link is not set null on account deletion'::text;
  end if;
  if position('delete from social.reactions x where x.post_id = new.post_id' in
              (select prosrc from pg_proc where oid = 'social.reactions_creator_removed()'::regprocedure)) = 0 then
    bad := bad || 'a reaction that is not permanent is not removed with the original creator''s account'::text;
  end if;
  foreach r in array array['social.reactions:reactions_creator_removed', 'social.reactions:reactions_permanence',
                           'social.posts:posts_reaction_permanence', 'social.reaction_permanence:reaction_permanence_removed',
                           'social.reactions:reactions_persistent'] loop
    if not exists (select 1 from pg_trigger where tgrelid = split_part(r, ':', 1)::regclass and tgname = split_part(r, ':', 2) and tgenabled = 'O') then
      bad := bad || format('the trigger %s is missing or disabled', r);
    end if;
  end loop;

  foreach f in array array['public.app_reaction_persistence()', 'public.app_set_reaction_persistence(boolean)',
                           'public.app_accept_reaction_permanence(uuid, uuid)', 'public.app_post_reactions(uuid[])',
                           'public.app_post_photos(uuid[])', 'public.app_post_videos(uuid[])']::regprocedure[] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run member function with an empty search path', f);
    end if;
    if pg_get_functiondef(f) ~* '(insert\s+into|update|delete\s+from)\s+sim\.' then
      bad := bad || format('%s writes to the economy', f);
    end if;
  end loop;
  foreach f in array array['social.reaction_original_state(uuid)', 'social.reaction_permanence_offered(uuid)',
                           'social.reaction_retention_sweep(uuid, text, text)', 'social.retained_original_visible(uuid)',
                           'social.reaction_permanence_on_create()', 'social.reactions_creator_removed()',
                           'social.reaction_permanence_post_changed()', 'social.reaction_permanence_removed()',
                           'ops.reaction_original_override(text, uuid, text, text)',
                           'ops.reaction_member_originals_override(text, uuid, text, text)']::regprocedure[] loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  if position('REMOVE ORIGINAL FROM REACTIONS' in (select prosrc from pg_proc where oid = 'ops.reaction_original_override(text, uuid, text, text)'::regprocedure)) = 0 then
    bad := bad || 'an override does not need its phrase'::text;
  end if;

  -- The one state source, and the earlier answer while both switches are off.
  src := (select prosrc from pg_proc where oid = 'public.app_post_reactions(uuid[])'::regprocedure);
  if position('social.reaction_original_state(' in src) = 0 or position('if not v_state then' in src) = 0
     or position('v_state boolean := v_perm or ops.feature_on(''live_points'');' in src) = 0 then
    bad := bad || 'app_post_reactions does not read the state source, or does not answer as before while both switches are off'::text;
  end if;
  if position('social.reaction_original_state(p_post)' in (select prosrc from pg_proc
               where oid = 'sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer)'::regprocedure)) = 0 then
    bad := bad || 'the live engine does not read the same state source'::text;
  end if;
  foreach f in array array['public.app_post_photos(uuid[])', 'public.app_post_videos(uuid[])', 'public.app_set_reaction_persistence(boolean)',
                           'public.app_accept_reaction_permanence(uuid, uuid)']::regprocedure[] loop
    if position('ops.feature_on(''reaction_permanence'')' in (select prosrc from pg_proc where oid = f)) = 0 then
      bad := bad || format('%s is not behind reaction_permanence', f);
    end if;
  end loop;
  if position('ops.feature_on(''reaction_permanence'')' in (select prosrc from pg_proc where oid = 'social.reaction_permanence_offered(uuid)'::regprocedure)) = 0
     or position('social.reaction_permanence_offered(' in (select prosrc from pg_proc where oid = 'social.reaction_permanence_on_create()'::regprocedure)) = 0 then
    bad := bad || 'a reaction can become permanent with the switch off'::text;
  end if;
  if position('social.retained_originals h where h.state = ''retained''' in (select prosrc from pg_proc where oid = 'public.svc_media_drain_claim(integer)'::regprocedure)) = 0 then
    bad := bad || 'the media drain does not hold retained originals'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005C reaction permanence: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005C reaction permanence: switch %, % permanent reactions, % originals retained, % released; tables closed and minimal; one state source for the app and the live engine; overrides owner-only; the drain holds retained files',
    case when ops.feature_on('reaction_permanence') then 'on' else 'off' end, (select count(*) from social.reaction_permanence),
    (select count(*) from social.retained_originals where state = 'retained'), (select count(*) from social.retained_originals where state = 'released');
end $$;

\else
\echo 'SKIP: 131_sp005_reaction_permanence.sql (20270129580000 not applied)'
\endif
