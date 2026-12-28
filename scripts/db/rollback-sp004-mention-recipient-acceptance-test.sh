#!/usr/bin/env bash
# Tests the staging rollback of 20270128900000 (SP-PRODUCT-004A: a member is recorded as @mentioned only once they
# have accepted Member Privacy Notice 1.4 or later),
# scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004A mention recipient acceptance'
SQL=scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql
PHRASE='REMOVE STAGING SP004 MENTION RECIPIENT ACCEPTANCE'
V=20270128900000
PRESENT="position('ops.policy_acceptances' in (select prosrc from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-sp004-mention-cleanup.sql
NEXT_LABEL='SP-PRODUCT-004A mention cleanup'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a mentions trigger missing" "drop trigger mentions_record on social.comments;" "expected objects are missing"
refuses_with "the acceptance rule missing" "create or replace function ops.record_mentions(p_kind text, p_item uuid, p_author uuid, p_body text) returns void language plpgsql security definer set search_path = '' as \$f\$ begin end; \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.mentions), (select count(*) from ops.policy_acceptances),
                                  (select count(*) from ops.policy_requirements), (select count(*) from ops.content_reports),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('ops.record_mentions(text, uuid, uuid, text)') is not null
                    and position('policy_acceptances' in (select prosrc from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure)) = 0
                    and (select count(*) from pg_trigger where tgname = 'mentions_record' and not tgisinternal and tgrelid in ('social.posts'::regclass, 'social.comments'::regclass)) = 2
                    and to_regprocedure('ops.release_mentions(text, uuid)') is not null
                    and to_regprocedure('ops.mention_item_held(text, uuid)') is not null
                    and to_regclass('social.mentions') is not null
                    and not has_function_privilege('authenticated', 'ops.record_mentions(text, uuid, uuid, text)', 'execute')
                    and not has_function_privilege('anon', 'ops.record_mentions(text, uuid, uuid, text)', 'execute')
                    and (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=\"\"'] from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure)
                    and obj_description('ops.record_mentions(text, uuid, uuid, text)'::regprocedure, 'pg_proc') !~ '20270128900000'"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'ops.record_mentions(text, uuid, uuid, text)' 'ops.record_mentions(' supabase/migrations/20270127900000_sp004_mentions.sql record_mentions
want_comment=$(grep "^comment on function ops.record_mentions(text, uuid, uuid, text) is" supabase/migrations/20270127900000_sp004_mentions.sql | sed "s/^comment on function ops.record_mentions(text, uuid, uuid, text) is '//; s/';\$//; s/''/'/g")
if [ "$(q "select obj_description('ops.record_mentions(text, uuid, uuid, text)'::regprocedure, 'pg_proc')")" = "$want_comment" ]; then
  ok "its comment is exactly as 20270127900000 wrote it"
else
  bad "its comment differs from 20270127900000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, mention row, acceptance, requirement, report, ledger and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
