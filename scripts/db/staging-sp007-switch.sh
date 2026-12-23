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
# Also the Staging photo posting audience (SWITCH=photos_audience, STATE
# members|founder), founder decision Dec 23, 2026: "Open photos on Staging".
# It goes through the server's own recorded function, ops.set_photo_audience
# (ops.media_admin_events), exactly as docs/EARLY-ACCESS-ACTIVATION.md does it.
# It never changes photos_enabled, the storage cap or the egress thresholds.
#
# Inputs (environment): STAGING_DATABASE_URL, SWITCH, STATE (on|off, or
# members|founder for photos_audience), REASON, GITHUB_ACTOR. Writes the
# before and after state to GITHUB_STEP_SUMMARY.
set -euo pipefail

# The only switches this may change. Adding one needs a reviewed PR (and the
# same name in the workflow's choice list; scripts/staging-sp007-switch.test.mjs
# checks both lists match).
APPROVED_SWITCHES=(visual_first)
# Staging settings that are not feature switches, each with its own branch below.
APPROVED_SETTINGS=(photos_audience)

: "${STAGING_DATABASE_URL:?STAGING_DATABASE_URL is required}"
SWITCH="${SWITCH:-}"
STATE="${STATE:-}"
REASON="$(printf '%s' "${REASON:-}" | tr -d '\r\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
ACTOR="staging-workflow:${GITHUB_ACTOR:-unknown}"

ok=0
for s in "${APPROVED_SWITCHES[@]}" "${APPROVED_SETTINGS[@]}"; do [ "$SWITCH" = "$s" ] && ok=1; done
if [ "$ok" != 1 ]; then echo "::error::'$SWITCH' is not an approved SP-007 switch for this workflow."; exit 1; fi
FULL_REASON="staging workflow: $REASON"
if [ "${#REASON}" -lt 3 ] || [ "${#FULL_REASON}" -gt 300 ]; then
  echo "::error::A reason of 3 to 282 characters is required (it is recorded)."; exit 1
fi

if [ "$SWITCH" = photos_audience ]; then
  case "$STATE" in
    members) CONFIRM='OPEN PHOTO POSTING TO ALL MEMBERS' ;;
    founder) CONFIRM='' ;;
    *) echo "::error::photos_audience takes members or founder."; exit 1 ;;
  esac
  # ops.set_photo_audience refuses an actor with '@'; the reason goes in the run log and summary
  # (ops.media_admin_events records the change itself, as Control Center's server function does).
  P_ACTOR="staging-workflow:${GITHUB_ACTOR:-unknown}"
  p() { psql "$STAGING_DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }
  STATE_SQL="select coalesce((select photos_audience || ' (photos ' || case when photos_enabled then 'on' else 'off' end || ', cap ' || coalesce(photo_storage_cap_bytes::text, 'unset') || ')' from ops.media_settings where id), 'missing');"
  BEFORE="$(printf '%s\n' "$STATE_SQL" | p)"
  if [ "$BEFORE" = missing ]; then echo "::error::ops.media_settings has no row on staging. Nothing changed."; exit 1; fi
  printf '%s\n' "select ops.set_photo_audience(:'actor', :'audience', nullif(:'confirm', ''));" \
    | p -v actor="$P_ACTOR" -v audience="$STATE" -v confirm="$CONFIRM" >/dev/null
  AFTER="$(printf '%s\n' "$STATE_SQL" | p)"
  AUDIENCE="$(printf '%s\n' "select photos_audience from ops.media_settings where id;" | p)"
  OPEN_FOR_MEMBERS="$(printf '%s\n' "select (photos_enabled and photo_storage_cap_bytes is not null and photos_audience = 'members')::text from ops.media_settings where id;" | p)"
  EVENT="$(printf '%s\n' "select coalesce((select detail || ' at ' || occurred_at::text || ' by ' || actor from ops.media_admin_events where action = 'audience_changed' order by id desc limit 1), 'none');" | p)"
  if [ "$AUDIENCE" != "$STATE" ]; then echo "::error::After the change the audience reads $AUDIENCE, expected $STATE."; exit 1; fi
  {
    echo "### Staging photo posting audience"
    echo
    echo "| | |"
    echo "|---|---|"
    echo "| Before | $BEFORE |"
    echo "| After | $AFTER |"
    echo "| Every active member may post photos now | $OPEN_FOR_MEMBERS |"
    echo "| Latest recorded audience change | $EVENT |"
    echo "| Reason | $FULL_REASON |"
  } | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  if [ "$OPEN_FOR_MEMBERS" != true ] && [ "$STATE" = members ]; then
    echo "::warning::The audience is members, but photos are off or have no storage cap on staging, so members still cannot post photos. That setting is not changed here."
  fi
  exit 0
fi

case "$STATE" in
  on) ENABLED=true ;;
  off) ENABLED=false ;;
  *) echo "::error::state must be on or off."; exit 1 ;;
esac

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
