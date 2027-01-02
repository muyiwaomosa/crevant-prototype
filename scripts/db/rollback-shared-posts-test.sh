#!/usr/bin/env bash
# Tests the rollback of 20270206000000 (shared posts and notification pictures), scripts/db/staging-rollback-shared-posts.sql, against a
# LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='shared posts'
SQL=scripts/db/staging-rollback-shared-posts.sql
PHRASE='REMOVE SHARED POSTS'
V=20270206000000
PRESENT="to_regprocedure('public.svc_public_post(uuid, text, boolean)') is not null"
# The next older migration is 20270205000000 (video ads), whose rollback runs after this one.
NEXT_SQL=scripts/db/staging-rollback-video-ads.sql
NEXT_LABEL='video ads'
. scripts/db/rollback-ext-lib.sh
# 20270207000000 (creator path) is newer, and this rollback refuses while it is recorded. In the chain
# (scripts/db/rollback-test.sh) its own test has already rolled it back; run alone, roll it back first, the same way
# (both its switches are created off and stay off here).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270207000000')")" = t ]; then
  if out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE CREATOR PATH' -f scripts/db/staging-rollback-creator-path.sql 2>&1); then
    ok "20270207000000 (creator path, newer) rolled back first"
  else
    bad "the newer 20270207000000 could not be rolled back first: $(tail -2 <<<"$out" | tr '\n' ' ')"; finish
  fi
fi
common_refusals
refuses_with "previews on" "select ops.set_public_previews('rollback-test', true, 'rollback test');" "previews are on project-wide"
refuses_with "another function using one" "create function public.zz_uses_shared_posts() returns jsonb language sql security definer as \$f\$ select public.svc_public_post(null) \$f\$;" "another function uses an object of 20270206000000"
refuses_with "the picture lookup missing" "drop function public.svc_push_pictures(uuid[]);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.media_uploads), (select count(*) from social.preview_visits),
                                  (select count(*) from social.preview_optouts), (select count(*) from ops.policy_acceptances), (select count(*) from ops.public_preview_events), (select count(*) from sim.points_ledger))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.svc_public_post(uuid, text, boolean)') is null and to_regprocedure('public.svc_push_pictures(uuid[])') is null
                    and to_regprocedure('ops.preview_notice_accepted(uuid)') is null
                    and has_function_privilege('anon', 'public.app_public_post(uuid, text)', 'EXECUTE')"
# The preview function is word for word its earlier migration's again.
want=$(sed -n "/^create or replace function public.app_public_post(/,/^\$\$;/p" supabase/migrations/20261222000000_preview_default.sql | sed '1,/^as \$\$$/d;$d')
if [ -n "$want" ] && [ "$(q "select btrim(prosrc, E' \n') from pg_proc where oid = 'public.app_public_post(uuid, text)'::regprocedure" | sed 's/[[:space:]]*$//')" = "$(sed 's/[[:space:]]*$//' <<<"$want" | sed '1s/^ *//')" ]; then ok "public.app_public_post is as before"; else bad "public.app_public_post was not restored"; fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then ok "every member, post, photo, video, visit, choice, acceptance and ledger row is kept"; else bad "rows changed: $OTHERS_BEFORE then $(others)"; fi
finish
