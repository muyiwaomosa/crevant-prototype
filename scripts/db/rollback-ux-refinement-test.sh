#!/usr/bin/env bash
# Tests the staging rollback of 20261231500000 (the SP-UX-001 refinement,
# migration M2), scripts/db/staging-rollback-ux-refinement.sql, against a
# LOCAL Supabase database. Local only. Called by scripts/db/rollback-test.sh
# after the viewer counts switch (20261231600000, the newest) is rolled back.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-ux-refinement.sql
PHRASE='REMOVE STAGING UX REFINEMENT'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  UX refinement rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  UX refinement rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231500000') and to_regclass('social.profile_covers') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# What the rollback restores, and what it must leave alone.
resurfaced() { q "select md5(prosrc) from pg_proc where oid = 'public.app_feed_resurfaced(integer)'::regprocedure"; }
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('public.app_post_insights(uuid)'::regprocedure, 'public.app_points_schedule()'::regprocedure, 'public.app_connection_progress()'::regprocedure, 'public.app_my_milestones()'::regprocedure, 'public.app_avatar_begin()'::regprocedure, 'social.current_member()'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reposts), (select count(*) from social.member_milestones), (select count(*) from ops.media_deletions), (select count(*) from ops.content_reports), (select count(*) from sim.points_ledger), (select count(*) from ops.feature_switches))"; }

[ "$(present)" = t ] || { bad "20261231500000 is not applied here"; echo "UX refinement rollback tests: $pass passed, $failed failed"; exit 1; }
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
# Records are kept: each kind written here only for the test, then removed.
u=$(q "select u.id from auth.users u limit 1")
made=
if [ -z "$u" ]; then
  # A fresh database: one throwaway account for the test, removed at the end.
  u=00000000-0000-4000-8000-0000000c0fe1; made=1
  q "insert into auth.users (id, email, email_confirmed_at) values ('$u', 'uxr-rollback@example.test', now()) on conflict do nothing" >/dev/null
fi
if [ -n "$u" ]; then
  q "insert into social.cover_uploads (path, user_id) values ('$u/00000000-0000-4000-8000-00000000c0fe.jpg', '$u')" >/dev/null
  refuses "once a member started a cover upload" "check" "" "records are kept"
  q "delete from social.cover_uploads where user_id = '$u'" >/dev/null
  q "insert into ops.media_deletions (bucket, path, reason) values ('profile-covers', '$u/00000000-0000-4000-8000-00000000c0fe.jpg', 'test')" >/dev/null
  refuses "while a cover file is queued" "check" "" "records are kept"
  q "delete from ops.media_deletions where path = '$u/00000000-0000-4000-8000-00000000c0fe.jpg'" >/dev/null
  had_row=$(q "select exists (select 1 from social.member_milestones where user_id = '$u')")
  q "insert into social.member_milestones (user_id, tour_version, tour_step, tour_step_at) values ('$u', 'v2', 'home', now()) on conflict (user_id) do update set tour_version = 'v2', tour_step = 'home', tour_step_at = now()" >/dev/null
  refuses "once a member recorded a tour step" "check" "" "tour steps"
  # Leave the account exactly as it was (a milestone row only if it had one).
  if [ "$had_row" = t ]; then
    q "update social.member_milestones set tour_version = null, tour_step = null, tour_step_at = null where user_id = '$u'" >/dev/null
  else
    q "delete from social.member_milestones where user_id = '$u'" >/dev/null
  fi
else
  bad "no account to write test records for"
fi
[ -n "$made" ] && q "delete from social.member_milestones where user_id = '$u'; delete from auth.users where id = '$u'" >/dev/null
q "update ops.feature_switches set enabled = true where feature = 'profile_covers'" >/dev/null
refuses "while covers are switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'profile_covers'" >/dev/null

resurfaced_before=$(resurfaced)
fns_before=$(fns)
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && [ "$(resurfaced)" = "$resurfaced_before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regclass('social.profile_covers') is null and to_regclass('social.cover_uploads') is null and to_regclass('social.cover_events') is null
          and to_regclass('social.repost_firsts') is null and to_regclass('ops.cover_report_holds') is null
          and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'social', 'ops')
                          and p.proname in ('app_cover_status', 'app_cover_begin', 'app_cover_set_focus', 'app_cover_remove', 'app_covers', 'app_mod_cover_remove',
                                            'svc_cover_commit', 'svc_cover_orphan', 'app_boost_overview', 'app_post_insights_detail', 'app_my_top_posts',
                                            'app_my_tour_progress', 'app_mark_tour_step', 'cover_lock', 'cover_rate_check', 'post_insights_detail',
                                            'record_repost_first', 'profile_cover_retired', 'cover_report_hold', 'app_post_viewer_counts',
                                            'post_viewer_counts', 'discover_repost_lift', 'cover_events_held', 'cover_event_expired',
                                            'cover_events_account_deleted'))
          and not exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'cover_events_account_deleted')
          and not exists (select 1 from information_schema.columns where table_schema = 'social' and table_name = 'member_milestones' and column_name like 'tour_step%')
          and not exists (select 1 from ops.feature_switches where feature = 'profile_covers')
          and (to_regclass('storage.buckets') is null or not exists (select 1 from storage.buckets where id = 'profile-covers'))")" = t ] \
  && ok "the tables, functions, triggers, columns, switch and bucket of 20261231500000 are removed" || bad "an object of 20261231500000 is still there"
# Restored bodies: resurfacing as 20261231400000 wrote it, the claim as 20261213000000 wrote it.
[ "$(q "select position('social.repost_firsts' in prosrc) = 0 and position('order by fs.post_id, fs.created_at, fs.reposter_id' in prosrc) > 0 from pg_proc where oid = 'public.app_feed_resurfaced(integer)'::regprocedure")" = t ] \
  && ok "app_feed_resurfaced is 20261231400000's again" || bad "app_feed_resurfaced was not restored"
[ "$(q "select position('discover_repost_lift' in prosrc) = 0 and prosrc ~ 'order by e\.t, e\.nth, pg_catalog\.md5\(s\.author_id::text \|\| v_day\), s\.created_at desc, s\.id\s+limit '
          and has_function_privilege('authenticated', oid, 'EXECUTE') and not has_function_privilege('anon', oid, 'EXECUTE')
        from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure")" = t ] \
  && ok "app_discover_feed is 20261231400000's again (no repost lift), still for members only" || bad "app_discover_feed was not restored"
[ "$(q "select position('profile-covers' in prosrc) = 0 and position('r.snapshot is not null' in prosrc) > 0 and position('post-videos' in prosrc) > 0 from pg_proc where oid = 'public.svc_media_drain_claim(integer)'::regprocedure")" = t ] \
  && ok "svc_media_drain_claim is 20261213000000's again" || bad "svc_media_drain_claim was not restored"
[ "$(q "select pg_get_constraintdef(oid) !~ 'profile-covers' from pg_constraint where conname = 'media_deletions_bucket_path'")" = t ] \
  && [ "$(q "select pg_get_constraintdef(oid) !~ 'cover_removed' from pg_constraint where conname = 'moderation_actions_action_check'")" = t ] \
  && [ "$(q "select pg_get_constraintdef(oid) !~ 'cover_removed' from pg_constraint where conname = 'member_notices_kind_check'")" = t ] \
  && [ "$(q "select pg_get_constraintdef(oid) !~ 'profile_covers' and pg_get_constraintdef(oid) ~ 'profile_scores' from pg_constraint where conname = 'feature_switches_feature_check'")" = t ] \
  && ok "the queue, moderation, notice and switch constraints are as before" || bad "a constraint was not restored"
[ "$(fns)" = "$fns_before" ] && ok "insights, the points schedule, progress, milestones, avatars and the membership check are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231500000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
# One switch row fewer (profile_covers); everything else kept.
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every post, repost, milestone, queued file, report and ledger entry is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration's rollback check then passes: the SP-UX-001 baseline.
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-baseline.sql 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "the SP-UX-001 baseline rollback check then passes" || bad "UX baseline rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "UX refinement rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
