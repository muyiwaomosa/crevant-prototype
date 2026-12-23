#!/usr/bin/env bash
# Turns one approved SP-PRODUCT-007 feature switch on or off on the Crevant
# STAGING project only, recorded exactly as Control Center records it
# (public.app_founder_set_switch): the ops.feature_switches row and an
# append-only ops.feature_switch_events row, in one transaction.
#
# Started only by .github/workflows/staging-sp007-switch.yml, after the
# release gate and scripts/db/verify-staging-target.sh. Founder authorisation,
# Dec 23, 2026: "you may enable approved SP-007 feature switches on Staging
# without requiring my individual approval". Production switches are never
# reachable from here and still need the founder's explicit approval.
#
# Inputs (environment): STAGING_DATABASE_URL, SWITCH, STATE (on|off), REASON,
# GITHUB_ACTOR. Writes the before and after state to GITHUB_STEP_SUMMARY.
set -euo pipefail

# The only switches this may change. Adding one needs a reviewed PR (and the
# same name in the workflow's choice list; scripts/staging-sp007-switch.test.mjs
# checks both lists match).
APPROVED_SWITCHES=(visual_first)

: "${STAGING_DATABASE_URL:?STAGING_DATABASE_URL is required}"
SWITCH="${SWITCH:-}"
STATE="${STATE:-}"
REASON="$(printf '%s' "${REASON:-}" | tr -d '\r\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
ACTOR="staging-workflow:${GITHUB_ACTOR:-unknown}"

ok=0
for s in "${APPROVED_SWITCHES[@]}"; do [ "$SWITCH" = "$s" ] && ok=1; done
if [ "$ok" != 1 ]; then echo "::error::'$SWITCH' is not an approved SP-007 switch for this workflow."; exit 1; fi
case "$STATE" in
  on) ENABLED=true ;;
  off) ENABLED=false ;;
  *) echo "::error::state must be on or off."; exit 1 ;;
esac
FULL_REASON="staging workflow: $REASON"
if [ "${#REASON}" -lt 3 ] || [ "${#FULL_REASON}" -gt 300 ]; then
  echo "::error::A reason of 3 to 282 characters is required (it is recorded)."; exit 1
fi

q() { psql "$STAGING_DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1 -v feature="$SWITCH" "$@"; }

# psql expands :'feature' only in statements read from stdin or a file, not in -c.
BEFORE="$(printf '%s\n' "select coalesce((select enabled::text from ops.feature_switches where feature = :'feature'), 'missing');" | q)"
if [ "$BEFORE" = missing ]; then
  echo "::error::The switch '$SWITCH' does not exist on staging: its migration is not applied. Nothing changed."; exit 1
fi

psql "$STAGING_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 \
  -v feature="$SWITCH" -v enabled="$ENABLED" -v reason="$FULL_REASON" -v actor="$ACTOR" <<'SQL'
begin;
select pg_catalog.set_config('sp007.feature', :'feature', true),
       pg_catalog.set_config('sp007.enabled', :'enabled', true),
       pg_catalog.set_config('sp007.reason', :'reason', true),
       pg_catalog.set_config('sp007.actor', :'actor', true) \g /dev/null
do $$
declare
  v_feature text := pg_catalog.current_setting('sp007.feature');
  v_enabled boolean := pg_catalog.current_setting('sp007.enabled')::boolean;
  v_reason text := pg_catalog.current_setting('sp007.reason');
  v_actor text := pg_catalog.current_setting('sp007.actor');
  v_before boolean;
begin
  select s.enabled into v_before from ops.feature_switches s where s.feature = v_feature for update;
  if not found then
    raise exception 'the switch % does not exist on staging', v_feature;
  end if;
  update ops.feature_switches set enabled = v_enabled, updated_at = pg_catalog.now(), updated_by = v_actor
  where feature = v_feature;
  insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values (v_feature, v_enabled, v_reason, v_actor);
  raise notice 'switch %: % -> %', v_feature, v_before, v_enabled;
end;
$$;
commit;
SQL

AFTER="$(printf '%s\n' "select enabled::text from ops.feature_switches where feature = :'feature';" | q)"
FEATURE_ON="$(printf '%s\n' "select ops.feature_on(:'feature')::text;" | q)"
EVENT="$(printf '%s\n' "select enabled::text || ' at ' || changed_at::text || ' by ' || changed_by from ops.feature_switch_events where feature = :'feature' order by id desc limit 1;" | q)"
APP_FEATURES="$(printf '%s\n' "select coalesce(public.app_features() ->> :'feature', 'absent');" | q 2>/dev/null || echo 'not readable outside a member session')"

if [ "$AFTER" != "$ENABLED" ] || [ "$FEATURE_ON" != "$ENABLED" ]; then
  echo "::error::After the change the switch reads $AFTER (feature_on $FEATURE_ON), expected $ENABLED."; exit 1
fi

{
  echo "### SP-007 Staging switch"
  echo
  echo "| | |"
  echo "|---|---|"
  echo "| Switch | \`$SWITCH\` |"
  echo "| Before | $BEFORE |"
  echo "| After | $AFTER |"
  echo "| ops.feature_on | $FEATURE_ON |"
  echo "| app_features() value | $APP_FEATURES |"
  echo "| Recorded event | $EVENT |"
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
