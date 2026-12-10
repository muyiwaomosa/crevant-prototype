#!/usr/bin/env bash
# Tests the staging rollback of 20270126500000 (SP-UX-002 v1.3 — Engagement & Experience Update, S7 Community
# Champions), scripts/db/staging-rollback-ux13-champions.sql, against a LOCAL Supabase database. Not yet wired into
# scripts/db/rollback-test.sh: the integrator places it in the chain (newest first) once every v1.3 stream is merged.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='UX13 champions'
SQL=scripts/db/staging-rollback-ux13-champions.sql
PHRASE='REMOVE STAGING UX13 CHAMPIONS'
V=20270126500000
PRESENT="to_regprocedure('public.app_champions(text)') is not null and to_regclass('sim.champions_totals') is not null"
NEXT_SQL=scripts/db/staging-rollback-ux13-feedback-recognition.sql
NEXT_LABEL='the UX13 feedback recognition'
. scripts/db/rollback-ext-lib.sh
USER_SQL="insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-0000d1370099', 'ux13c-rollback@example.test', now(), '{}');"
common_refusals
refuses_with "the switch on" "update ops.feature_switches set enabled = true where feature = 'community_champions';" "community_champions is on"
refuses_with "a member's preference" "$USER_SQL insert into social.champion_preferences (member_id, show_in_champions) values ('00000000-0000-4000-8000-0000d1370099', false);" "those records are kept"
refuses_with "a totals row" "$USER_SQL insert into sim.champions_totals (period, period_start, member_id, points) values ('week', '2027-02-01', '00000000-0000-4000-8000-0000d1370099', 4);" "those records are kept"
refuses_with "a held week" "$USER_SQL insert into sim.champions_week_holds (member_id, week_start, points, median_points, multiple) values ('00000000-0000-4000-8000-0000d1370099', '2027-02-01', 40, 4, 3);" "those records are kept"
refuses_with "a recorded launch day" "update sim.champions_settings set launched_on = '2027-02-01' where id;" "those records are kept"
refuses_with "changed settings" "select sim.champions_configure(4, 3, 'rollback test');" "those records are kept"
refuses_with "another function using it" "create function public.zz_uses_ux13c() returns jsonb language sql as \$f\$ select public.app_champions('week') \$f\$;" "another function uses an object of 20270126500000"
check_then_apply "select to_regprocedure('public.app_champions(text)') is null
                    and to_regprocedure('public.app_champions_set_show(boolean)') is null
                    and to_regprocedure('sim.champions_refresh()') is null
                    and to_regprocedure('sim.champions_counted_entries(timestamptz)') is null
                    and to_regprocedure('ops.champions_excluded(uuid)') is null
                    and to_regclass('social.champion_preferences') is null and to_regclass('sim.champions_totals') is null
                    and to_regclass('sim.champions_week_holds') is null and to_regclass('sim.champions_settings') is null
                    and exists (select 1 from ops.feature_switches where feature = 'community_champions' and not enabled)
                    and to_regprocedure('public.app_features()') is not null"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ]; then ok "every member, post and switch is kept"; else bad "rows changed: $KEPT_BEFORE then $after"; fi
finish
