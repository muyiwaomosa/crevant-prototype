#!/usr/bin/env bash
# Tests the staging rollback of 20270130900000 (SP-PRODUCT-007 Clique strip performance, the stored visual first flag),
# scripts/db/staging-rollback-sp007-clique-fast.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-007 Clique strip performance'
SQL=scripts/db/staging-rollback-sp007-clique-fast.sql
PHRASE='REMOVE STAGING SP007 CLIQUE FAST'
V=20270130900000
PRESENT="to_regprocedure('social.post_listable_rule(uuid)') is not null and exists (select 1 from pg_attribute a where a.attrelid = 'social.posts'::regclass and a.attname = 'listable' and not a.attisdropped)"
NEXT_SQL=scripts/db/staging-rollback-sp007-video-poster-backfill.sql
NEXT_LABEL='SP-PRODUCT-007 video poster backfill'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the flag" "create function public.zz_uses_sp007_listable() returns bigint language sql as \$f\$ select count(*) from social.posts s where s.listable \$f\$;" "another function uses an object of 20270130900000"
refuses_with "the rule missing" "drop trigger reactions_listable on social.reactions; drop trigger official_listable on social.official_account; drop function social.reactions_listable_set(); drop function social.official_listable_set(); drop trigger posts_listable on social.posts; drop function social.posts_listable_set(); drop function social.post_listable_rule(uuid);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts),
                                  (select md5(coalesce(string_agg(id::text || ':' || body || ':' || coalesce(media_kind, '-') || ':' || coalesce(deleted_at::text, '-'), ',' order by id), '')) from social.posts),
                                  (select count(*) from social.reactions), (select count(*) from social.post_views), (select count(*) from sim.loyalty_ledger),
                                  (select count(*) from sim.points_ledger), (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('social.post_listable_rule(uuid)') is null and to_regprocedure('social.posts_listable_set()') is null
                    and to_regprocedure('social.reactions_listable_set()') is null and to_regprocedure('social.official_listable_set()') is null
                    and to_regclass('social.posts_listable_by_author') is null
                    and not exists (select 1 from pg_attribute a where a.attrelid = 'social.posts'::regclass and a.attname = 'listable' and not a.attisdropped)
                    and to_regprocedure('social.post_listable(uuid)') is not null
                    and has_function_privilege('authenticated', 'public.app_unseen_creators()', 'execute')"
# The strip: its source exactly as 20270130500000 wrote it, and its comment unchanged.
want=$(sed -n '/^create or replace function public.app_unseen_creators()/,/^\$\$;/p' supabase/migrations/20270130500000_sp007_visual_first.sql | sed '1,/^as \$\$$/d;$d')
got=$(q "select prosrc from pg_proc where oid = 'public.app_unseen_creators()'::regprocedure")
if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ] \
   && [ "$(q "select obj_description('public.app_unseen_creators()'::regprocedure, 'pg_proc')")" = "$(grep -F "comment on function public.app_unseen_creators() is '" supabase/migrations/20261121000000_viewed_state.sql | tail -1 | sed "s/^comment on function [^ ]* is '//; s/';\$//; s/''/'/g")" ]; then
  ok "public.app_unseen_creators() is exactly as 20270130500000 wrote it (source; comment as 20261121000000 wrote it)"
else
  bad "public.app_unseen_creators() differs from 20270130500000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, take, view, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
