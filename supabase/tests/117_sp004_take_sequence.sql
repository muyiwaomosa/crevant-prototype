-- Staging-safe, read-only: SP-PRODUCT-004 v1.1 3.3, sequenced takes (20270128300000).
--   * take_sequencing exists (on or off is the founder's decision: reported, not required) and app_features names it,
--     keeping every switch it named before (creator styling and the take switches included);
--   * social.take_segments is closed to members, with row level security on;
--   * app_create_sequenced_reaction, app_take_segments and app_take_segment_videos are owner-run with an empty search
--     path, members only; the two readers are read-only (stable); the delete trigger is closed;
--   * a deleted take's clips are queued (the trigger exists) and pilot close covers the clips of hidden takes;
--   * every stored piece belongs to a take, and every clip to the take's own author (reported counts);
--   * no sequencing function touches points, awards or ledgers.
-- Catalog and count reads only. Skipped until 20270128300000 is applied.

\set ON_ERROR_STOP on
select to_regclass('social.take_segments') is not null as sp004_sequence_applied \gset
\if :sp004_sequence_applied

do $$
declare
  bad text[] := '{}';
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  f regprocedure;
  w text;
  v_takes bigint;
  v_pieces bigint;
  v_clips bigint;
  v_foreign bigint;
begin
  foreach w in array array['take_sequencing', 'creator_styling', 'take_v2', 'take_capture', 'design_v2', 'reactions', 'video_playback', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'take_sequencing') then
    bad := bad || 'the take_sequencing switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'social.take_segments', 'SELECT') or has_table_privilege('authenticated', 'social.take_segments', 'INSERT')
     or has_table_privilege('anon', 'social.take_segments', 'SELECT')
     or not (select relrowsecurity from pg_class where oid = 'social.take_segments'::regclass) then
    bad := bad || 'social.take_segments is not closed to members'::text;
  end if;
  foreach f in array array['public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure,
                           'public.app_take_segments(uuid[])'::regprocedure, 'public.app_take_segment_videos(uuid[])'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not owner-run with an empty search path for members only', f);
    end if;
  end loop;
  if (select provolatile from pg_proc where oid = 'public.app_take_segments(uuid[])'::regprocedure) <> 's'
     or (select provolatile from pg_proc where oid = 'public.app_take_segment_videos(uuid[])'::regprocedure) <> 's' then
    bad := bad || 'a sequence reader is not read-only'::text;
  end if;
  if has_function_privilege('authenticated', 'ops.take_segments_on_delete()', 'EXECUTE')
     or not exists (select 1 from pg_trigger where tgname = 'take_segments_on_delete' and tgrelid = 'social.posts'::regclass and tgenabled <> 'D') then
    bad := bad || 'a deleted take''s clips would not be queued'::text;
  end if;
  if position('take_segments' in pg_get_functiondef('ops.queue_hidden_media(text, text)'::regprocedure)) = 0
     or has_function_privilege('authenticated', 'ops.queue_hidden_media(text, text)', 'EXECUTE') then
    bad := bad || 'pilot close does not cover the clips of hidden takes'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('ops', 'public') and p.proname in ('app_create_sequenced_reaction', 'app_take_segments', 'app_take_segment_videos', 'take_segments_on_delete')
               and p.prosrc ~ '(sim\.|ledger|points|award)') then
    bad := bad || 'a sequencing function touches points, awards or ledgers'::text;
  end if;
  select count(distinct t.take_id), count(*), count(t.upload_id),
         count(*) filter (where t.upload_id is not null and x.user_id is distinct from s.author_id)
  into v_takes, v_pieces, v_clips, v_foreign
  from social.take_segments t join social.posts s on s.id = t.take_id left join social.media_uploads x on x.id = t.upload_id;
  if v_foreign > 0 then
    bad := bad || format('%s clip(s) are not their take author''s own', v_foreign);
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 sequenced takes: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 sequenced takes: the switch is %, named by app_features with every earlier switch; table closed; functions owner-run, members only; deleted and hidden takes'' clips covered; nothing touches points or ledgers (% sequenced takes, % pieces, % clips, every clip the author''s own)',
    case when ops.feature_on('take_sequencing') then 'on' else 'off' end, v_takes, v_pieces, v_clips;
end $$;

\else
\echo 'SKIP: 117_sp004_take_sequence.sql (20270128300000 not applied)'
\endif
