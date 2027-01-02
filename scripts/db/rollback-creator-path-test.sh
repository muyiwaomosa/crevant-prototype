#!/usr/bin/env bash
# Tests the rollback of 20270207000000 (creator path and active points), scripts/db/staging-rollback-creator-path.sql, against a
# LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='creator path'
SQL=scripts/db/staging-rollback-creator-path.sql
PHRASE='REMOVE CREATOR PATH'
V=20270207000000
PRESENT="to_regclass('sim.active_points') is not null"
# The next older migration is 20270206000000 (shared posts), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-shared-posts.sql
NEXT_LABEL='shared posts'
. scripts/db/rollback-ext-lib.sh
U=00000000-0000-4000-8000-0000c4ea7099
cleanup() { q "delete from auth.users where id = '$U';" >/dev/null 2>&1; }
trap cleanup EXIT
common_refusals
refuses_with "creator_path on" "update ops.feature_switches set enabled = true where feature = 'creator_path';" "creator_path or active_points is on"
refuses_with "active_points on" "update ops.feature_switches set enabled = true where feature = 'active_points';" "creator_path or active_points is on"
refuses_with "another function using the table" "create function public.zz_uses_active_points() returns bigint language sql security definer as \$f\$ select count(*) from sim.active_points \$f\$;" "another function uses an object of 20270207000000"
refuses_with "the member's read missing" "drop function public.app_active_points();" "expected objects are missing"
q "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) values ('$U', 'path-rollback@example.test', now(), '{}', now());
   insert into sim.active_points (member_id, kind, day, points) values ('$U', 'view', current_date, 1);" >/dev/null || { bad "the test rows could not be added"; finish; }
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.post_views), (select count(*) from social.comments),
                                  (select count(*) from social.clique_members), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature not in ('creator_path', 'active_points')))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('sim.active_points') is null and to_regprocedure('public.app_active_points()') is null and to_regprocedure('public.app_my_creator_path()') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'sim' and p.proname like 'active\_points%') or (n.nspname = 'ops' and p.proname in ('creator_path_open', 'active_points_on')))
                    and not exists (select 1 from pg_trigger where tgname like 'active\_points\_%')
                    and not exists (select 1 from ops.feature_switches where feature in ('creator_path', 'active_points'))"
# The switch list is word for word its earlier migration's again.
want=$(sed -n "/^create or replace function public.app_features(/,/^\$\$;/p" supabase/migrations/20270205000000_video_ads.sql | sed '1,/^as \$\$$/d;$d')
if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = 'public.app_features()'::regprocedure" | sed 's/[[:space:]]*$//')" = "$(sed 's/[[:space:]]*$//' <<<"$want" | sed '1s/^ *//')" ]; then ok "public.app_features is as before"; else bad "public.app_features was not restored"; fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, view, comment, Clique, other ledger row and other switch is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
