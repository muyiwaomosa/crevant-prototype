-- Staging-safe, read-only: SP-PRODUCT-005 B3.5, @mentions in the lines of text of sequenced reactions (20270129800000).
--   * sequenced_mentions exists (on or off is the founder's decision: reported, not required) and app_features names
--     it, keeping every switch it named before;
--   * ops.mention_text, ops.record_mentions and the take_segments trigger function are owner-run with an empty search
--     path and closed to members and visitors; mention_text reads a sequenced reaction's lines only while
--     sequenced_mentions and take_sequencing are on, and ops.record_mentions still applies every earlier rule (visible
--     members, blocks either way, never the author, privacy 1.4 or later, at most 10) to that text;
--   * the mentions triggers on social.posts, social.comments and social.take_segments are in place and enabled;
--   * nothing here reads or writes points, rewards, awards, ledgers or the shadow engine.
-- Catalog reads only. Skipped until 20270129800000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.mention_text(text, uuid, text)') is not null as sp005_sequenced_mentions_applied \gset
\if :sp005_sequenced_mentions_applied

do $$
declare
  bad text[] := '{}';
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
  f regprocedure;
  t text;
  src text;
begin
  -- Every switch it named before stays: the earlier ones and the six SP-PRODUCT-005 program switches of 20270129200000.
  foreach w in array array['sequenced_mentions', 'take_sequencing', 'mentions', 'activity_feed', 'reaction_identity', 'video_autoplay', 'ads',
                           'live_points', 'reaction_permanence', 'split_journey', 'champions_periods', 'guide_v2', 'founder_intelligence'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'sequenced_mentions') then
    bad := bad || 'the sequenced_mentions switch is missing'::text;
  end if;
  foreach f in array array['ops.mention_text(text, uuid, text)'::regprocedure,
                           'ops.record_mentions(text, uuid, uuid, text)'::regprocedure,
                           'ops.mentions_from_take_segment()'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s is not owner-run with an empty search path', f);
    end if;
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('members or visitors can run %s', f);
    end if;
    if (select prosrc from pg_proc where oid = f) ~* '(sim\.|ledger|points|award|shadow|reward)' then
      bad := bad || format('%s refers to points, rewards, awards, ledgers or the shadow engine', f);
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'ops.mention_text(text, uuid, text)'::regprocedure);
  if position('ops.feature_on(''sequenced_mentions'')' in src) = 0 or position('ops.feature_on(''take_sequencing'')' in src) = 0
     or position('social.take_segments' in src) = 0 or position('p_kind = ''post''' in src) = 0 then
    bad := bad || 'ops.mention_text does not read the lines of post items only while sequenced_mentions and take_sequencing are on'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure);
  if position('ops.mention_handles(ops.mention_text(p_kind, p_item, p_body))' in src) = 0
     or position('a.document = ''privacy''' in src) = 0 or position('v.part[2]::integer >= 4' in src) = 0
     or position('social.visible_members' in src) = 0 or position('social.blocks' in src) = 0
     or position('p.id <> p_author' in src) = 0 or position('limit 10' in src) = 0 then
    bad := bad || 'ops.record_mentions does not read ops.mention_text with every earlier rule (visible, blocks, never the author, privacy 1.4, at most 10)'::text;
  end if;
  foreach t in array array['social.posts', 'social.comments', 'social.take_segments'] loop
    if (select count(*) from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal and g.tgenabled <> 'D'
          and g.tgname = 'mentions_record') <> 1 then
      bad := bad || format('the mentions trigger on %s is missing or disabled', t);
    end if;
  end loop;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'social.take_segments'::regclass and g.tgname = 'mentions_record'
                   and g.tgfoid = 'ops.mentions_from_take_segment()'::regprocedure) then
    bad := bad || 'the take_segments mentions trigger does not run ops.mentions_from_take_segment'::text;
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_features()'::regprocedure, 'ops.mention_text(text, uuid, text)'::regprocedure,
                        'ops.mentions_from_take_segment()'::regprocedure)
      and p.prosrc ~ '''sequenced_mentions''') then
    bad := bad || 'another function reads the sequenced_mentions switch'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005 sequenced mentions: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005 sequenced mentions: sequenced_mentions %, named by app_features with every earlier switch; recording owner-run, closed, with every earlier rule, and away from the economy; % mention row(s) of sequenced reactions',
    case when ops.feature_on('sequenced_mentions') then 'on' else 'off' end,
    (select count(*) from social.mentions m where m.item_kind = 'post' and exists (select 1 from social.take_segments t where t.take_id = m.item_id));
end $$;

\else
\echo 'SKIP: 134_sp005_sequenced_mentions.sql (20270129800000 not applied)'
\endif
