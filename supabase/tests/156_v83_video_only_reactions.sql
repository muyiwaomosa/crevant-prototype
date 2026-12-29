-- Staging-safe, read-only: Splitpost v8.3, reactions are videos (20270131970000; founder decisions, Dec 27, 2026).
--   * app_create_reaction refuses a new take with reaction_video_required unless it carries a video upload of the
--     caller's own or is marked by app_create_sequenced_reaction; the check comes after the repeat of a stored request
--     and social.reaction_refusal, and before the post is written; visual_first's mark is still set and cleared;
--   * app_create_sequenced_reaction refuses a sequence with no clip, after every piece, length and pause check, and sets
--     and clears its mark around its call to app_create_reaction; app_create_comment_reaction still publishes through
--     app_create_reaction (so a shared comment needs the same video);
--   * every function keeps its owner-run, empty search path, members-only grants; nothing else writes a take: no
--     function but app_create_reaction inserts into social.reactions, none but app_create_sequenced_reaction into
--     social.take_segments, none but app_create_comment_reaction into social.comment_shares; anon, authenticated and
--     service_role cannot insert into any of the three tables;
--   * rewards unchanged: none of the three functions touches points, awards or ledgers, and the attribution triggers
--     on social.reactions (persistent attribution, the simulation's link) are still in place and enabled;
--   * reported, not required: the takes stored before and since, by kind (written, photo, video, sequenced with a clip),
--     all still read by the same functions as before.
-- Reads only. Skipped until 20270131970000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_create_reaction(uuid, text, uuid, uuid, text)') is not null
   and position('reaction_video_required' in (select prosrc from pg_proc where oid = to_regprocedure('public.app_create_reaction(uuid, text, uuid, uuid, text)'))) > 0
   as v83vr_applied \gset
\if :v83vr_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  src text;
  t text;
  r text;
  n_written bigint;
  n_photo bigint;
  n_video bigint;
  n_sequenced bigint;
  n_seq_text_only bigint;
begin
  -- 1. app_create_reaction.
  src := (select prosrc from pg_proc where oid = 'public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure);
  if position('reaction_video_required' in src) = 0
     or position('x.kind = ''video''' in src) = 0 or position('x.user_id = v_uid' in src) = 0
     or position('current_setting(''splitpost.sequenced_take_clips'', true)' in src) = 0 then
    bad := bad || 'app_create_reaction does not require the caller''s own video (or the sequenced mark)'::text;
  end if;
  if not (position('request_reused' in src) < position('reaction_video_required' in src)
          and position('social.reaction_refusal' in src) < position('reaction_video_required' in src)
          and position('reaction_video_required' in src) < position('public.app_create_post(' in src)
          and position('reaction_video_required' in src) < position('insert into social.reactions' in src)) then
    bad := bad || 'app_create_reaction does not decide a stored request and the take rules first, and the video before writing'::text;
  end if;
  if position('set_config(''splitpost.visual_first_take'', ''on'', true)' in src) = 0
     or position('set_config(''splitpost.visual_first_take'', '''', true)' in src) = 0 then
    bad := bad || 'app_create_reaction no longer marks and clears its visual_first call'::text;
  end if;

  -- 2. app_create_sequenced_reaction.
  src := (select prosrc from pg_proc where oid = 'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure);
  if position('cardinality(v_clips) = 0' in src) = 0 or position('reaction_video_required' in src) = 0
     or not (position('pauses_too_close' in src) < position('reaction_video_required' in src)
             and position('reaction_video_required' in src) < position('public.app_create_reaction(' in src)) then
    bad := bad || 'app_create_sequenced_reaction does not refuse a sequence with no clip after its piece checks'::text;
  end if;
  if position('set_config(''splitpost.sequenced_take_clips'', ''on'', true)' in src) = 0
     or position('set_config(''splitpost.sequenced_take_clips'', '''', true)' in src) = 0
     or not (position('set_config(''splitpost.sequenced_take_clips'', ''on'', true)' in src) < position('public.app_create_reaction(' in src)
             and position('public.app_create_reaction(' in src) < position('set_config(''splitpost.sequenced_take_clips'', '''', true)' in src)) then
    bad := bad || 'app_create_sequenced_reaction does not set its mark just before app_create_reaction and clear it just after'::text;
  end if;

  -- 3. app_create_comment_reaction publishes through app_create_reaction.
  if position('public.app_create_reaction(' in (select prosrc from pg_proc where oid = 'public.app_create_comment_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'a shared comment does not go through app_create_reaction'::text;
  end if;

  -- 4. Grants, and the economy.
  foreach f in array array['public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure,
                           'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure,
                           'public.app_create_comment_reaction(uuid, text, uuid, uuid, text)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not owner-run with an empty search path for members only', f);
    end if;
    if (select prosrc from pg_proc where oid = f) ~ '(sim\.|ledger|points|award)' then
      bad := bad || format('%s touches points, awards or ledgers', f);
    end if;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'social.reactions'::regclass and tgname = 'reactions_persistent' and tgenabled = 'O')
     or not exists (select 1 from pg_trigger where tgrelid = 'social.reactions'::regclass and tgname = 'reactions_shadow_link' and tgenabled = 'O') then
    bad := bad || 'an attribution trigger on social.reactions is missing or disabled'::text;
  end if;

  -- 5. No other way to write a take.
  foreach t in array array['social.reactions', 'social.take_segments', 'social.comment_shares'] loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, t, 'INSERT') then
        bad := bad || format('%s can insert into %s', r, t);
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_temp'
               and p.prosrc ~* 'insert\s+into\s+social\.reactions\M'
               and p.oid <> 'public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure) then
    bad := bad || format('another function inserts into social.reactions: %s',
                         (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_temp' and p.prosrc ~* 'insert\s+into\s+social\.reactions\M'
                            and p.oid <> 'public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure));
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_temp'
               and p.prosrc ~* 'insert\s+into\s+social\.take_segments\M'
               and p.oid <> 'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure) then
    bad := bad || 'another function inserts into social.take_segments'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_temp'
               and p.prosrc ~* 'insert\s+into\s+social\.comment_shares\M'
               and p.oid <> 'public.app_create_comment_reaction(uuid, text, uuid, uuid, text)'::regprocedure) then
    bad := bad || 'another function inserts into social.comment_shares'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: v8.3 video-only reactions: %', array_to_string(bad, '; ');
  end if;

  -- Reported: the takes stored, by kind (existing written and photo takes stay and are read as before).
  select count(*) filter (where s.media_kind is null and not exists (select 1 from social.take_segments g where g.take_id = x.post_id and g.upload_id is not null)),
         count(*) filter (where s.media_kind = 'photo'),
         count(*) filter (where s.media_kind = 'video'),
         count(*) filter (where exists (select 1 from social.take_segments g where g.take_id = x.post_id and g.upload_id is not null)),
         count(*) filter (where exists (select 1 from social.take_segments g where g.take_id = x.post_id)
                          and not exists (select 1 from social.take_segments g where g.take_id = x.post_id and g.upload_id is not null))
    into n_written, n_photo, n_video, n_sequenced, n_seq_text_only
  from social.reactions x join social.posts s on s.id = x.post_id;
  raise notice 'PASS: v8.3 video-only reactions: a new take needs the reactor''s own video (single, uploaded or recorded, or a sequence with a clip; a shared comment the same); refusals come after the stored-request and take rules; grants and the economy unchanged; nothing else can insert a take. Stored takes: % written (% of them sequenced text only), % photo, % video, % sequenced with a clip, all kept and read as before',
    n_written, n_seq_text_only, n_photo, n_video, n_sequenced;
end $$;

\else
\echo 'SKIP: 156_v83_video_only_reactions.sql (20270131970000 not applied)'
\endif
