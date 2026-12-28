-- Staging-safe, read-only: SP-PRODUCT-004A, a member is recorded as @mentioned only once they have accepted Member
-- Privacy Notice 1.4 or later (20270128900000).
--   * ops.record_mentions is owner-run with an empty search path, closed to members and visitors, reaches no points,
--     awards, ledgers, the shadow engine or switches, and still applies every earlier rule (visible members, blocks
--     either way, never the author, at most 10) with the privacy acceptance added;
--   * the mentions triggers are still in place and enabled on social.posts and social.comments;
--   * no mention row remains for a member who has not accepted privacy 1.4 or later, except rows of items a kept report
--     snapshot holds as moderation evidence (reported as a count only).
-- Catalog reads and counts. Skipped until 20270128900000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.record_mentions(text, uuid, uuid, text)') is not null
       and coalesce((select prosrc ~ 'ops\.policy_acceptances' from pg_proc where oid = to_regprocedure('ops.record_mentions(text, uuid, uuid, text)')), false)
       as sp004_mention_recipient_acceptance_applied \gset
\if :sp004_mention_recipient_acceptance_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure;
  src text := (select prosrc from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure);
  t text;
  unaccepted bigint;
  held bigint;
begin
  if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
    bad := bad || 'ops.record_mentions is not owner-run with an empty search path'::text;
  end if;
  if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
    bad := bad || 'members or visitors can run ops.record_mentions'::text;
  end if;
  if src ~* '(sim\.|ledger|points|award|shadow|feature_switches|app_features)' then
    bad := bad || 'ops.record_mentions refers to points, awards, ledgers, the shadow engine or switches'::text;
  end if;
  if position('a.document = ''privacy''' in src) = 0 or position('v.part[2]::integer >= 4' in src) = 0
     or position('social.visible_members' in src) = 0 or position('social.blocks' in src) = 0
     or position('p.id <> p_author' in src) = 0 or position('limit 10' in src) = 0 then
    bad := bad || 'ops.record_mentions does not check privacy 1.4 acceptance with every earlier rule (visible, blocks, never the author, at most 10)'::text;
  end if;
  foreach t in array array['social.posts', 'social.comments'] loop
    if (select count(*) from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal and g.tgenabled <> 'D'
          and g.tgname = 'mentions_record') <> 1 then
      bad := bad || format('the mentions trigger on %s is missing or disabled', t);
    end if;
  end loop;
  select count(*) filter (where not ops.mention_item_held(m.item_kind, m.item_id)),
         count(*) filter (where ops.mention_item_held(m.item_kind, m.item_id))
  into unaccepted, held
  from social.mentions m
  where not exists (select 1 from ops.policy_acceptances a
                    cross join lateral regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
                    where a.user_id = m.mentioned_id and a.document = 'privacy'
                      and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 4)));
  if unaccepted > 0 then
    bad := bad || format('%s mention row(s) remain for members who have not accepted privacy 1.4 or later, not held as evidence', unaccepted);
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004A mention recipient acceptance: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004A mention recipient acceptance: recording is owner-run, closed, needs privacy 1.4 or later on top of every earlier rule; no unheld rows for members who have not accepted, % held as evidence', held;
end $$;

\else
\echo 'SKIP: 123_sp004_mention_recipient_acceptance.sql (20270128900000 not applied)'
\endif
