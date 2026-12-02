#!/usr/bin/env bash
# Tests the staging rollback of 20261231930000 (UX-42 direct messages, built
# behind the direct_messages switch), scripts/db/staging-rollback-direct-messages.sql,
# against a LOCAL Supabase database. Local only. Called by
# scripts/db/rollback-test.sh first while it is the newest migration recorded.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in
  *@127.0.0.1:*|*@localhost:*) ;;
  *) echo "Refusing: this test only runs against a local database." >&2; exit 1 ;;
esac
SQL=scripts/db/staging-rollback-direct-messages.sql
PHRASE='REMOVE STAGING DIRECT MESSAGES'
PSQL=(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1)
pass=0; failed=0
ok()  { echo "PASS  direct messages rollback: $1"; pass=$((pass + 1)); }
bad() { echo "FAIL  direct messages rollback: $1"; failed=$((failed + 1)); }
rollback() { psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v confirm="$2" -f "$SQL" 2>&1; }
q() { "${PSQL[@]}" -c "$1"; }
present() { q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231930000') and exists (select 1 from ops.feature_switches where feature = 'direct_messages') and to_regclass('msg.messages') is not null and to_regprocedure('public.app_dm_send(uuid, text, uuid)') is not null"; }
refuses() {
  local out code
  out=$(rollback "$2" "$3"); code=$?
  if [ $code -ne 0 ] && grep -q "$4" <<<"$out" && [ "$(present)" = t ]; then ok "refuses $1, changing nothing"; else bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"; fi
}
# Runs SQL that stores something, then the rollback check, all in one transaction that is rolled back.
refuses_with() {
  local out code
  out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 2>&1 <<EOF
begin;
$2
\set mode check
\set confirm ''
\i $SQL
EOF
); code=$?
  [ $code -ne 0 ] && grep -q "$3" <<<"$out" && [ "$(present)" = t ] && [ "$(q "select count(*) from msg.messages") $(q "select count(*) from msg.conversations") $(q "select count(*) from msg.settings")" = "0 0 0" ] \
    && ok "refuses $1, changing nothing" || bad "did not refuse $1 (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
}
# Earlier functions the migration calls or sits beside but never replaces.
fns() { q "select string_agg(md5(prosrc), ',' order by oid) from pg_proc where oid in ('public.app_report(text, uuid, text, text)'::regprocedure, 'public.app_block(uuid)'::regprocedure, 'public.app_mod_hide(uuid, text)'::regprocedure, 'public.app_mod_report(uuid)'::regprocedure, 'public.app_mod_dismiss(uuid, text)'::regprocedure, 'ops.purge_expired_report_data(integer)'::regprocedure, 'public.app_founder_set_switch(text, boolean, text)'::regprocedure, 'ops.feature_on(text)'::regprocedure, 'public.app_features()'::regprocedure)"; }
kept() { q "select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.follows), (select count(*) from social.blocks), (select count(*) from ops.content_reports), (select count(*) from ops.moderation_actions), (select count(*) from ops.feature_switch_events), (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'direct_messages'), (select count(*) from ops.feature_switches))"; }
lists() { q "select string_agg(pg_get_constraintdef(oid), ' / ' order by conname) from pg_constraint where conname in ('feature_switches_feature_check', 'content_reports_target_type_check', 'moderation_actions_target_type_check', 'moderation_actions_action_check')"; }

[ "$(present)" = t ] || { bad "20261231930000 is not applied here"; echo "Direct messages rollback tests: $pass passed, $failed failed"; exit 1; }
lists_before=$(lists)
grep -q "'direct_messages'" <<<"$lists_before" && grep -q "'viewed_message_report'" <<<"$lists_before" && grep -q "'post_connection_scores'" <<<"$lists_before" \
  && ok "before: the lists hold direct_messages, the message report target and action, and keep the earlier names" || bad "before: unexpected lists $lists_before"
refuses "a bad mode" "drop" "" "mode must be check or apply"
refuses "apply without the phrase" "apply" "" "needs the confirmation phrase"
refuses "apply with a wrong phrase" "apply" "remove it" "needs the confirmation phrase"
q "insert into supabase_migrations.schema_migrations (version, name) values ('20270101000000', 'later')" >/dev/null
refuses "while a later migration is recorded" "check" "" "later migration"
q "delete from supabase_migrations.schema_migrations where version = '20270101000000'" >/dev/null
q "update ops.feature_switches set enabled = true where feature = 'direct_messages'" >/dev/null
refuses "while messages are switched on" "check" "" "switch was changed"
q "update ops.feature_switches set enabled = false where feature = 'direct_messages'" >/dev/null
refuses_with "once the switch has a recorded change" \
  "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('direct_messages', false, 'rollback test', 'test');" "switch was changed"
# Stored messages are never erased by a rollback (any member account will do; created and rolled back here).
refuses_with "while a message exists" \
  "set local role supabase_auth_admin;
   insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-4000-8000-0000000d0001', 'dm-rb-1@example.test', now()), ('00000000-0000-4000-8000-0000000d0002', 'dm-rb-2@example.test', now());
   reset role;
   insert into msg.conversations (id, member_lo, member_hi, status, requested_by) values ('00000000-0000-4000-8000-0000000dc001', '00000000-0000-4000-8000-0000000d0001', '00000000-0000-4000-8000-0000000d0002', 'active', '00000000-0000-4000-8000-0000000d0001');
   insert into msg.messages (conversation_id, sender_id, body) values ('00000000-0000-4000-8000-0000000dc001', '00000000-0000-4000-8000-0000000d0001', 'hello');" "messages, settings"
refuses_with "while a messaging setting exists" \
  "set local role supabase_auth_admin;
   insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-4000-8000-0000000d0001', 'dm-rb-1@example.test', now());
   reset role;
   insert into msg.settings (member_id, who) values ('00000000-0000-4000-8000-0000000d0001', 'no_one');" "messages, settings"
refuses_with "while a message report exists" \
  "insert into ops.content_reports (target_type, target_id, reason, priority) values ('message', gen_random_uuid(), 'spam', false);" "message reports"
refuses_with "while the moderation log records a message report opening" \
  "insert into ops.moderation_actions (actor_label, action, target_type, target_id) values ('test', 'viewed_message_report', 'message', gen_random_uuid());" "moderation records"

fns_before=$(fns)
before=$(kept)
out=$(rollback check ""); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && [ "$(present)" = t ] && [ "$(kept)" = "$before" ] && [ "$(lists)" = "$lists_before" ] \
  && ok "check passes and changes nothing" || bad "check (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"
out=$(rollback apply "$PHRASE"); code=$?
if [ $code -eq 0 ] && grep -q 'Applied' <<<"$out"; then ok "apply succeeds"; else bad "apply (exit $code): $(tail -3 <<<"$out" | tr '\n' ' ')"; fi
[ "$(q "select to_regnamespace('msg') is null
          and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'app\_dm\_%' or p.proname in ('app_mod_message_report', 'app_mod_remove_message')))
          and not exists (select 1 from pg_trigger where tgname = 'message_report_data_purged')
          and (to_regclass('realtime.messages') is null or not exists (select 1 from pg_policies where schemaname = 'realtime' and policyname = 'dm: members receive their own signals'))")" = t ] \
  && ok "the functions, trigger, msg schema and Realtime policy are removed" || bad "an object is still there"
[ "$(lists)" = "$(sed -e "s/, 'direct_messages'::text//" -e "s/, 'message'::text//g" -e "s/, 'viewed_message_report'::text//" <<<"$lists_before")" ] \
  && [ "$(q "select not exists (select 1 from ops.feature_switches where feature = 'direct_messages')")" = t ] \
  && ok "the switch is removed and each check list is exactly the earlier one" || bad "the switch or a check list was not restored: $(lists)"
[ "$(fns)" = "$fns_before" ] && ok "reporting, blocking, moderation, the purge and the switch functions are untouched" || bad "an earlier function changed"
[ "$(q "select count(*) from supabase_migrations.schema_migrations where version = '20261231930000'")" = 0 ] && ok "the migration record is removed" || bad "the migration record is still there"
after=$(kept)
# One switch row fewer (direct_messages); everything else kept.
[ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" = "$(( ${before##*|} - 1 ))" ] && ok "every post, follow, block, report, moderation entry and switch history entry is kept" || bad "rows changed: $before then $after"
out=$(rollback check ""); code=$?
[ $code -ne 0 ] && grep -q 'expected objects are missing' <<<"$out" && ok "a second run refuses" || bad "a second run did not refuse (exit $code)"
# The next newest migration still recorded: its rollback check then passes (newest first).
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231920000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-ads-lifecycle.sql; next_label='the ads lifecycle'
elif [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20261231910000')")" = t ]; then
  next_sql=scripts/db/staging-rollback-post-connection-score.sql; next_label='the Post Connection Score'
else
  next_sql=scripts/db/staging-rollback-viewer-counts-switch.sql; next_label='the viewer counts switch'
fi
out=$(psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f "$next_sql" 2>&1); code=$?
[ $code -eq 0 ] && grep -q 'Check only' <<<"$out" && ok "$next_label rollback check then passes" || bad "$next_label rollback check after (exit $code): $(tail -2 <<<"$out" | tr '\n' ' ')"

echo "Direct messages rollback tests: $pass passed, $failed failed"
[ $failed -eq 0 ]
