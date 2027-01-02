#!/usr/bin/env bash
# TEST ONLY (a throwaway database of its own): the staging acceptance, exactly as the workflow "Staging acceptance"
# runs it, on a database shaped like staging. Run by scripts/db/test.sh.
#
#   scripts/db/staging-acceptance.sh             the runner over scripts/db/staging-acceptance/MANIFEST (suite sql)
#   scripts/db/staging-acceptance-accounts.sql   the hosted browser accounts, seed then remove (suite browser)
#
# Proves: the runner passes (SP-ACT-001 ACCEPTANCE: PASS) on a staging-shaped database (launch gate closed, the content
# taxonomy active, a sample creator already provisioned with its queue paused), before and after the loyalty
# activation and with member documents required, and leaves every table's row count and the controls in force exactly
# as they were; it refuses member Production and a database whose founder is not STAGING_FOUNDER_ACCOUNT_ID, changing
# nothing; its static guard refuses a script that could persist anything, before anything connects. The accounts seed
# makes sign-in-capable accounts with the run's password (never printed) and its own sample creator with one published
# post (the paused queue and the other sample creator untouched), and remove leaves every count as it was, apart from
# the records an account deletion and the sample records always keep (named below).
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database server}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run: throwaway databases only." >&2; exit 1 ;;
esac
DB=staging_acceptance_test
ADMIN="${DATABASE_URL%/*}/postgres"
URL="${DATABASE_URL%/*}/$DB"
WORK="$(mktemp -d)"
# The manifest names repository paths only, so the persisting probe script lives in a temporary folder here (removed at exit).
PROBE="$(mktemp -d "$PWD/scripts/db/.staging-acceptance-test.XXXXXX")"
fail() { echo "FAIL: staging acceptance: $1" >&2; exit 1; }
psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" -c "create database $DB"
cleanup() {
  rm -rf "$WORK" "$PROBE"
  [ -n "${KEEP_DB:-}" ] || psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" >/dev/null 2>&1 || true
}
trap cleanup EXIT
P=(psql "$URL" -v ON_ERROR_STOP=1 -q -X)
q() { "${P[@]}" -At -c "$1"; }

# A database shaped like staging: every migration recorded, one launch founder, external access CLOSED, Auth's own
# columns and identities table and pgcrypto in the extensions schema (as on a hosted project), the content taxonomy
# loaded and active, and one sample creator provisioned with a queued post and the queue paused (as SAMPLE-CREATORS.md
# leaves it). This test never opens the launch gate itself.
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"; done
F=00000000-0000-4000-8000-00000000f001
SC=00000000-0000-4000-8000-0000000005c1
"${P[@]}" >/dev/null <<SQL
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key);
create schema if not exists cron;
create table if not exists cron.job (jobname text, schedule text, active boolean);
insert into cron.job values ('loyalty-hold-expiry', '17 * * * *', true);
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
alter table auth.users add column if not exists encrypted_password text, add column if not exists banned_until timestamptz,
  add column if not exists aud text, add column if not exists role text, add column if not exists raw_app_meta_data jsonb,
  add column if not exists updated_at timestamptz;
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  provider_id text not null, provider text not null, identity_data jsonb not null, created_at timestamptz, updated_at timestamptz,
  unique (provider_id, provider));
alter table auth.identities owner to supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$F', 'sa-founder@example.test', now(), '{}');
update public.profiles p set username = 'sa_founder', display_name = 'Test founder' where p.id = '$F';
update ops.member_launch_settings set founder_user_id = '$F' where id;
select ops.grant_member_access('$F', 'founder', 'staging-acceptance-test');
insert into ops.age_attestations (user_id, wording_version, source) values ('$F', 'adult-v1', 'test') on conflict do nothing;
update ops.feature_switches set enabled = true where feature in ('sharing', 'progression');
update sim.reward_settings set paused = false where id;
SQL
for f in supabase/migrations/*.sql; do q "insert into supabase_migrations.schema_migrations values ('$(basename "$f" | cut -d_ -f1)') on conflict do nothing" >/dev/null; done
# SP-PRODUCT-007: visual first on (with takes and the profile tabs it reads), as Staging has them since Dec 23, for
# the runs that need it; off again before the rollbacks below (which refuse while their switches are on).
VF_SWITCHES="'visual_first', 'reactions', 'profile_reactions', 'profile_reposts'"
vf_switches() { q "update ops.feature_switches set enabled = $1, updated_at = now() where feature in ($VF_SWITCHES)" >/dev/null; }
vf_switches true
node scripts/taxonomy/load.mjs --sql --reason "staging acceptance test" 2>/dev/null >"$WORK/taxonomy.sql" || fail "the taxonomy seeds did not load"
"${P[@]}" -f "$WORK/taxonomy.sql" >/dev/null
q "select taxonomy.activate_version((select max(id) from taxonomy.versions), 'test', 'staging acceptance test')" >/dev/null
TOPIC=$(q "select n.id from taxonomy.nodes n where n.version_id = taxonomy.active_version() and taxonomy.selectable_subject(n.version_id, n.id) order by n.id limit 1")
[ -n "$TOPIC" ] || fail "no subject in the active taxonomy"
"${P[@]}" >/dev/null <<SQL
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$SC', 'sample-one@sample.invalid', now(), '{}');
select ops.provision_sample_creator('founder', '$SC', '$TOPIC', 'sample_one', 'Sample One', 'A sample creator.', 'staging acceptance test');
select ops.sample_queue_add('founder', 'b1', 'founder', jsonb_build_array(jsonb_build_object('key', 'existing-1', 'account_topic', '$TOPIC',
  'scheduled_at', now() - interval '1 minute', 'body', 'An existing sample post, due.')), 'staging acceptance test');
SQL
[ "$(q "select external_access_approved::text || (select paused::text from ops.sample_publishing where id) from ops.member_launch_settings where id")" = falsetrue ] \
  || fail "the staging shape: the gate is not closed or the sample queue is not paused"

# Every table's row count, and the controls in force row by row (the launch settings' last-changed stamp apart: the seed's
# recorded open and close pair updates it). Sequences are not compared (they are never rolled back).
state() {
  q "select string_agg(format('%s.%s=%s', n.nspname, c.relname,
            (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text),
          E'\n' order by n.nspname, c.relname)
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_'"
  q "select md5(string_agg(t, '|' order by t)) from (
       select (to_jsonb(s) - 'updated_at' - 'updated_by')::text t from ops.member_launch_settings s union all select row(f.*)::text from ops.feature_switches f
       union all select row(p.*)::text from ops.sample_publishing p union all select row(m.*)::text from ops.managed_accounts m
       union all select row(x.*)::text from ops.sample_post_queue x union all select row(r.*)::text from sim.reward_settings r) z"
}
run() { STAGING_FOUNDER_ACCOUNT_ID="${1:-$F}" STAGING_DATABASE_URL="$URL" STAGING_ACCEPTANCE_SUMMARY="$WORK/summary.md" \
        scripts/db/staging-acceptance.sh 2>&1; }

# 1. The runner on the staging shape, before the loyalty activation (legacy rules), no member documents required.
before=$(state)
out=$(run) || { grep -E "FAIL|ERROR|refused" <<<"$out" >&2; fail "the runner did not pass (legacy rules)"; }
grep -q "^PASS  scripts/db/staging-acceptance/sp-act-001.sql .*SP-ACT-001 ACCEPTANCE: PASS" <<<"$out" || fail "no PASS summary line"
grep -q "SAMPLE ECONOMICS ACCEPTANCE: PASS" <<<"$out" || fail "the sample economics acceptance did not run inside sp-act-001"
grep -q "| \`scripts/db/staging-acceptance/sp-act-001.sql\` | PASS |" "$WORK/summary.md" || fail "the run summary has no PASS row"
grep -q "^PASS  scripts/db/staging-acceptance/referral-auto-confirm.sql .*REFERRAL AUTO-CONFIRM ACCEPTANCE: PASS" <<<"$out" || fail "no PASS summary line for the referral auto-confirm acceptance"
grep -q "^PASS  scripts/db/staging-acceptance/sp007-visual-first.sql .*VISUAL FIRST ACCEPTANCE: PASS" <<<"$out" || fail "no PASS summary line for the visual first acceptance"
[ "$(state)" = "$before" ] || { diff <(echo "$before") <(state) >&2 || true; fail "the runner left something behind (legacy rules)"; }
echo "PASS: the runner passes on a staging-shaped database (legacy rules); every table and control unchanged"

# 2. After the loyalty activation (as staging is since Dec 4).
psql "$URL" -X -q -f scripts/db/staging-loyalty-activate.sql >/dev/null 2>&1 || fail "the loyalty activation"
before=$(state)
out=$(run) || { grep -E "FAIL|ERROR|refused" <<<"$out" >&2; fail "the runner did not pass (loyalty engine)"; }
grep -q "loyalty engine: sample post 4 points" <<<"$out" || fail "row 16 did not use the loyalty engine"
[ "$(state)" = "$before" ] || { diff <(echo "$before") <(state) >&2 || true; fail "the runner left something behind (loyalty engine)"; }
echo "PASS: the runner passes after the loyalty activation; every table and control unchanged"

# With member documents required (as staging may be), every row passes, row 23 included: 20270124200000 has the
# rehearsal record each synthetic fan's document acceptances before its membership.
q "insert into ops.policy_requirements (document, version, set_at, set_by) values ('terms', '1.0', now(), 'test'), ('rewards', '1.0', now(), 'test')" >/dev/null
q "insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
   select '$F', d, '1.0', 'test', now(), 'in_app' from unnest(array['terms', 'rewards']) d" >/dev/null
before=$(state)
out=$(run) || { grep -E "FAIL|ERROR" <<<"$out" >&2; fail "the runner did not pass with member documents required"; }
grep -q "SAMPLE ECONOMICS ACCEPTANCE: PASS" <<<"$out" || fail "row 23 did not run the sample economics acceptance with member documents required"
[ "$(state)" = "$before" ] || { diff <(echo "$before") <(state) >&2 || true; fail "the runner left something behind (documents required)"; }
echo "PASS: the runner passes with member documents required (row 23 included, 20270124200000); every table and control unchanged"

# Without 20270124200000 (its staging rollback applied), the probe says clearly why row 23 fails, the rest still
# runs, and nothing is kept; then the migration is applied again, as on staging.
# The later earning rules compatibility (20270127600000), Package E bell correction (20270127500000), Package F (20270127400000), Package E (20270127300000), Package D (20270127200000), Package C (20270127100000), Package B (20270127000000), Package A (20270126900000), PTS-2 video attention (20270126800000) and IR-1 registration name guard (20270126700000) first, then the SP-UX-002 v1.3 Home recommendations (20270126600000), Champions (20270126500000), feedback recognition (20270126400000), topics and interests (20270126300000), Home measurement (20270126100000) and groundwork (20270126000000), sample media (20270125000000) and referral auto confirmation (20270124300000) are rolled back first (their
# rollbacks, as on staging), and applied again below. SP-PRODUCT-005's interface foundations (20270129000000), SP-PRODUCT-004A's mention recipient acceptance (20270128900000), mention cleanup (20270128800000), SP-PRODUCT-004's My Clique limit (20270128700000), video autoplay switch (20270128600000), live camera switch (20270128500000), take report evidence (20270128400000), sequenced takes (20270128300000), creator styling (20270128200000), take switches (20270128100000), design_v2 switch (20270128000000), recorded mentions (20270127900000), interface
# switches (20270127800000) and Home own posts (20270127700000) go first of all.
vf_switches false
# The creator path (20270207000000) goes first of all, when recorded (both its switches are off here), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270207000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE CREATOR PATH' \
    -f scripts/db/staging-rollback-creator-path.sql >/dev/null 2>&1 || fail "the creator path rollback"
  CREATOR_PATH_ROLLED_BACK=1
fi
# shared posts (20270206000000), when recorded (previews are off here), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270206000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE SHARED POSTS' \
    -f scripts/db/staging-rollback-shared-posts.sql >/dev/null 2>&1 || fail "the shared posts rollback"
  SHARED_POSTS_ROLLED_BACK=1
fi
# the video ads (20270205000000), when recorded (ad_test_video is created off and nothing here turns it on), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270205000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE VIDEO ADS' \
    -f scripts/db/staging-rollback-video-ads.sql >/dev/null 2>&1 || fail "the video ads rollback"
  VIDEO_ADS_ROLLED_BACK=1
fi
# the ad campaigns (20270204000000), when recorded (nothing here turns one on), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270204000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE AD CAMPAIGNS' \
    -f scripts/db/staging-rollback-ad-campaigns.sql >/dev/null 2>&1 || fail "the ad campaigns rollback"
  AD_CAMPAIGNS_ROLLED_BACK=1
fi
# the pilot of longer videos (20270203000000), when it is recorded (long_videos is created off and nothing here
# turns it on), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270203000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE LONG VIDEO PILOT' \
    -f scripts/db/staging-rollback-long-video-pilot.sql >/dev/null 2>&1 || fail "the longer videos rollback"
  LONG_VIDEOS_ROLLED_BACK=1
fi
# the video measurement (20270202000000), when it is recorded (video_measurement is created off and nothing here
# turns it on), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270202000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE VIDEO MEASUREMENT' \
    -f scripts/db/staging-rollback-video-measurement.sql >/dev/null 2>&1 || fail "the video measurement rollback"
  VIDEO_MEASUREMENT_ROLLED_BACK=1
fi
# the test ads (20270201000000), when they are recorded (ad_test is created off and nothing here turns it
# on), then the phone notifications (20270131990000), the same way (push_notifications is created off too), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270201000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE TEST ADS' \
    -f scripts/db/staging-rollback-ad-test.sql >/dev/null 2>&1 || fail "the test ads rollback"
  AD_TEST_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131990000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE PUSH NOTIFICATIONS' \
    -f scripts/db/staging-rollback-push-notifications.sql >/dev/null 2>&1 || fail "the phone notifications rollback"
  PUSH_ROLLED_BACK=1
fi
# the Splitpost v8.3 photos in comments (20270131980000), when they are recorded (comment_photos is
# created off and nothing here turns it on), then the Splitpost v8.3 video-only reactions (20270131970000), when
# recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131980000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V83 COMMENT PHOTOS' \
    -f scripts/db/staging-rollback-v83-comment-photos.sql >/dev/null 2>&1 || fail "the v8.3 comment photos rollback"
  V83CP_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131970000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V8.3 VIDEO-ONLY REACTIONS 20270131970000' \
    -f scripts/db/staging-rollback-v83-video-only-reactions.sql >/dev/null 2>&1 || fail "the v8.3 video-only reactions rollback"
  V83VR_ROLLED_BACK=1
fi
# the Splitpost v8.1 reactions (20270131800000) and Champions (20270131700000) for member Production,
# when they are recorded (on this whole chain each removes only what it changed), then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131800000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V8.1 REACTIONS 20270131800000' \
    -f scripts/db/rollback-v81-reactions-member.sql >/dev/null 2>&1 || fail "the v8.1 reactions member rollback"
  V81RX_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131700000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V8.1 CHAMPIONS 20270131700000' \
    -f scripts/db/rollback-v81-champions-member.sql >/dev/null 2>&1 || fail "the v8.1 Champions member rollback"
  V81CH_ROLLED_BACK=1
fi
# the Splitpost v8.1 post skins and stories (20270131600000) when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131600000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V81 POST EXTRAS' \
    -f scripts/db/staging-rollback-v81-post-extras.sql >/dev/null 2>&1 || fail "the v8.1 post extras rollback"
  V81PX_ROLLED_BACK=1
fi
# the premium redesign v8 Champions photos (20270131400000) when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131400000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING V8 CHAMPIONS AVATARS' \
    -f scripts/db/staging-rollback-v8-champions-avatars.sql >/dev/null 2>&1 || fail "the v8 Champions photos rollback"
  V8CH_ROLLED_BACK=1
fi
# the premium redesign v8 small reads (20270131300000) when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131300000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING V8 SMALL READS' \
    -f scripts/db/staging-rollback-v8-small-reads.sql >/dev/null 2>&1 || fail "the v8 small reads rollback"
  V8SR_ROLLED_BACK=1
fi
# the premium redesign v8 reactions reads (20270131200000) when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131200000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING V8 REACTIONS' \
    -f scripts/db/staging-rollback-v8-reactions.sql >/dev/null 2>&1 || fail "the v8 reactions reads rollback"
  V8RX_ROLLED_BACK=1
fi
# the premium redesign's design_v3 switch (20270131100000) when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131100000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING DESIGN V3' \
    -f scripts/db/staging-rollback-design-v3.sql >/dev/null 2>&1 || fail "the design_v3 switch rollback"
  DESIGNV3_ROLLED_BACK=1
fi
# SP-UX-002 v1.3's first-run interests correction (20270131000000) when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270131000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 FIRST RUN INTERESTS' \
    -f scripts/db/staging-rollback-ux13-first-run-interests.sql >/dev/null 2>&1 || fail "the SP-UX-002 v1.3 first-run interests rollback"
  UX13FR_ROLLED_BACK=1
fi
# SP-PRODUCT-007's Clique strip performance (20270130900000) when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130900000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 CLIQUE FAST' \
    -f scripts/db/staging-rollback-sp007-clique-fast.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-007 Clique strip performance rollback"
  SP007CF_ROLLED_BACK=1
fi
# SP-PRODUCT-007's video poster runner (20270130700000) when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130700000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 VIDEO POSTER RUNNER' \
    -f scripts/db/staging-rollback-sp007-video-poster-runner.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-007 video poster runner rollback"
  SP007VR_ROLLED_BACK=1
fi
# SP-PRODUCT-007's video poster backfill (20270130600000), when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130600000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 VIDEO POSTER BACKFILL' \
    -f scripts/db/staging-rollback-sp007-video-poster-backfill.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-007 video poster backfill rollback"
  SP007VP_ROLLED_BACK=1
fi
# SP-PRODUCT-007's visual first (20270130500000), when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130500000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 VISUAL FIRST' \
    -f scripts/db/staging-rollback-sp007-visual-first.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-007 visual first rollback"
  SP007VF_ROLLED_BACK=1
fi
# SP-PRODUCT-007H's conversations v2 (20270130400000), when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130400000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 CONVERSATIONS V2' \
    -f scripts/db/staging-rollback-sp007-conversations-v2.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-007H conversations v2 rollback"
  SP007CV_ROLLED_BACK=1
fi
# SP-PRODUCT-005H's dashboard glance (20270130300000), when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130300000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 DASHBOARD GLANCE' \
    -f scripts/db/staging-rollback-sp005-dashboard-glance.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005H dashboard glance rollback"
  SP005HG_ROLLED_BACK=1
fi
# SP-PRODUCT-005H's dashboard components (20270130200000), when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130200000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 DASHBOARD COMPONENTS' \
    -f scripts/db/staging-rollback-sp005-dashboard-components.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005H dashboard components rollback"
  SP005HC_ROLLED_BACK=1
fi
# SP-PRODUCT-005D's leaderboard categories (20270130100000), when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130100000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 LEADERBOARD CATEGORIES' \
    -f scripts/db/staging-rollback-sp005-leaderboard-categories.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005D leaderboard categories rollback"
  SP005K_ROLLED_BACK=1
fi
# SP-PRODUCT-005I's revised engine (20270130000000), when it is recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270130000000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 REVISED ENGINE' \
    -f scripts/db/staging-rollback-sp005-revised-engine.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005I revised engine rollback"
  SP005R_ROLLED_BACK=1
fi
# SP-PRODUCT-005 B3.5's sequenced mentions (20270129800000), when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129800000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 SEQUENCED MENTIONS' \
    -f scripts/db/staging-rollback-sp005-sequenced-mentions.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005 B3.5 sequenced mentions rollback"
  SP005M_ROLLED_BACK=1
fi
# SP-PRODUCT-005A's invitation waves (20270129700000), when they are recorded, then
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129700000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 WAITLIST WAVES' \
    -f scripts/db/staging-rollback-sp005-waitlist-waves.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005A waitlist waves rollback"
  SP005A_WAVES_ROLLED_BACK=1
fi
# SP-PRODUCT-005H's founder intelligence (20270129600000) goes next, when it is recorded, then
# SP-PRODUCT-005C's reaction permanence (20270129580000), when it is recorded, then
# SP-PRODUCT-005D's leaderboard decisions (20270129550000), when they are recorded, then
# SP-PRODUCT-005D's split journey (20270129400000), when it is recorded, then
# SP-PRODUCT-005I's live engine extension (20270129300000), when it is recorded, then
# SP-PRODUCT-005's program switches (20270129200000), when they are recorded, then SP-PRODUCT-005A's waitlist
# application (20270129100000), when it is recorded.
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129600000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 FOUNDER INTELLIGENCE' \
    -f scripts/db/staging-rollback-sp005-founder-intelligence.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005H founder intelligence rollback"
  SP005H_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129580000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 REACTION PERMANENCE' \
    -f scripts/db/staging-rollback-sp005-reaction-permanence.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005C reaction permanence rollback"
  SP005C_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129550000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 LEADERBOARD DECISIONS' \
    -f scripts/db/staging-rollback-sp005-leaderboard-decisions.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005D leaderboard decisions rollback"
  SP005L_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129400000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 SPLIT JOURNEY' \
    -f scripts/db/staging-rollback-sp005-split-journey.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005D split journey rollback"
  SP005D_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129300000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 LIVE ENGINE' \
    -f scripts/db/staging-rollback-sp005-live-engine.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005I live engine rollback"
  SP005I_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129200000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 PROGRAM SWITCHES' \
    -f scripts/db/staging-rollback-sp005-program-switches.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005 program switches rollback"
  SP005P_ROLLED_BACK=1
fi
if [ "$(q "select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129100000')")" = t ]; then
  psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 WAITLIST APPLICATION' \
    -f scripts/db/staging-rollback-sp005-waitlist-application.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005A waitlist application rollback"
  SP005A_ROLLED_BACK=1
fi
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 INTERFACE' \
  -f scripts/db/staging-rollback-sp005-interface.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-005 interface foundations rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 MENTION RECIPIENT ACCEPTANCE' \
  -f scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004A mention recipient acceptance rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 MENTION CLEANUP' \
  -f scripts/db/staging-rollback-sp004-mention-cleanup.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004A mention cleanup rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 CLIQUE LIMIT' \
  -f scripts/db/staging-rollback-sp004-clique-limit.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 My Clique limit rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 VIDEO AUTOPLAY' \
  -f scripts/db/staging-rollback-sp004-video-autoplay.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 video autoplay switch rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 LIVE CAMERA' \
  -f scripts/db/staging-rollback-sp004-live-camera.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 live camera switch rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 TAKE REPORT EVIDENCE' \
  -f scripts/db/staging-rollback-sp004-take-report-evidence.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 take report evidence rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 TAKE SEQUENCE' \
  -f scripts/db/staging-rollback-sp004-take-sequence.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 sequenced takes rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 CREATOR STYLING' \
  -f scripts/db/staging-rollback-sp004-creator-styling.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 creator styling rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 TAKE SWITCHES' \
  -f scripts/db/staging-rollback-sp004-take-switches.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 take switches rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 DESIGN V2' \
  -f scripts/db/staging-rollback-sp004-design-v2.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 design_v2 rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 MENTIONS' \
  -f scripts/db/staging-rollback-sp004-mentions.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 recorded mentions rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 UI SWITCHES' \
  -f scripts/db/staging-rollback-sp004-ui-switches.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 interface switches rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING HOME OWN POSTS' \
  -f scripts/db/staging-rollback-sp004-home-own-posts.sql >/dev/null 2>&1 || fail "the SP-PRODUCT-004 Home own posts rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING EARNING RULES COMPAT' \
  -f scripts/db/staging-rollback-pkga-earning-rules-compat.sql >/dev/null 2>&1 || fail "the earning rules compatibility rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE E BELL FIX' \
  -f scripts/db/staging-rollback-pkge-bell-count.sql >/dev/null 2>&1 || fail "the Package E bell correction rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE F' \
  -f scripts/db/staging-rollback-pkgf-pilot-split.sql >/dev/null 2>&1 || fail "the Package F rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE E' \
  -f scripts/db/staging-rollback-pkge-activity.sql >/dev/null 2>&1 || fail "the Package E rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE D' \
  -f scripts/db/staging-rollback-pkgd-conversations.sql >/dev/null 2>&1 || fail "the Package D rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE C' \
  -f scripts/db/staging-rollback-pkgc-reactions.sql >/dev/null 2>&1 || fail "the Package C rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE B' \
  -f scripts/db/staging-rollback-pkgb-shadow-engine.sql >/dev/null 2>&1 || fail "the Package B rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE A' \
  -f scripts/db/staging-rollback-pkga-my-split.sql >/dev/null 2>&1 || fail "the Package A rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PTS-2 VIDEO ATTENTION' \
  -f scripts/db/staging-rollback-pts2-video-attention.sql >/dev/null 2>&1 || fail "the PTS-2 video attention rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING IR-1 NAME GUARD' \
  -f scripts/db/staging-rollback-ir1-registration-name-guard.sql >/dev/null 2>&1 || fail "the IR-1 registration name guard rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 HOME RECOMMENDATIONS' \
  -f scripts/db/staging-rollback-ux13-home-recommendations.sql >/dev/null 2>&1 || fail "the SP-UX-002 v1.3 Home recommendations rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 CHAMPIONS' \
  -f scripts/db/staging-rollback-ux13-champions.sql >/dev/null 2>&1 || fail "the SP-UX-002 v1.3 Community Champions rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 FEEDBACK RECOGNITION' \
  -f scripts/db/staging-rollback-ux13-feedback-recognition.sql >/dev/null 2>&1 || fail "the SP-UX-002 v1.3 feedback recognition rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 TOPICS INTERESTS' \
  -f scripts/db/staging-rollback-ux13-topics-interests.sql >/dev/null 2>&1 || fail "the SP-UX-002 v1.3 topics and interests rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 HOME MEASUREMENT' \
  -f scripts/db/staging-rollback-ux13-home-measurement.sql >/dev/null 2>&1 || fail "the SP-UX-002 v1.3 Home measurement rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 GROUNDWORK' \
  -f scripts/db/staging-rollback-ux13-groundwork.sql >/dev/null 2>&1 || fail "the SP-UX-002 v1.3 groundwork rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SAMPLE MEDIA' \
  -f scripts/db/staging-rollback-sample-media.sql >/dev/null 2>&1 || fail "the sample media rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING REFERRAL AUTO CONFIRM' \
  -f scripts/db/staging-rollback-referral-auto-confirm.sql >/dev/null 2>&1 || fail "the referral auto confirm rollback"
psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING REHEARSAL ACCEPTANCE ORDER' \
  -f scripts/db/staging-rollback-rehearsal-acceptance-order.sql >/dev/null 2>&1 || fail "the rehearsal order rollback"
before=$(state)
out=$(run) && fail "the runner passed without 20270124200000 while member documents are required"
grep -q "SP-ACT-001 ACCEPTANCE: FAIL (rows 23; nothing kept)" <<<"$out" || { grep -E "FAIL|ERROR" <<<"$out" >&2; fail "without the fix, more than row 23 failed"; }
grep -q "the rehearsal refused: policies_not_accepted .*apply 20270124200000_rehearsal_acceptance_order" <<<"$out" || fail "row 23 does not name the fix"
grep -q "^FAIL  scripts/db/staging-acceptance/sp-act-001.sql" <<<"$out" || fail "no FAIL summary line"
[ "$(state)" = "$before" ] || { diff <(echo "$before") <(state) >&2 || true; fail "the runner left something behind (without the fix)"; }
"${P[@]}" -f supabase/migrations/20270124200000_rehearsal_acceptance_order.sql >/dev/null || fail "20270124200000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270124200000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270124300000_referral_auto_confirm.sql >/dev/null || fail "20270124300000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270124300000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270125000000_sample_media.sql >/dev/null || fail "20270125000000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270125000000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126000000_ux13_groundwork.sql >/dev/null || fail "20270126000000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126000000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126100000_ux13_home_measurement.sql >/dev/null || fail "20270126100000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126100000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126300000_ux13_topics_interests.sql >/dev/null || fail "20270126300000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126300000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126400000_ux13_feedback_recognition.sql >/dev/null || fail "20270126400000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126400000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126500000_ux13_champions.sql >/dev/null || fail "20270126500000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126500000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126600000_ux13_home_recommendations.sql >/dev/null || fail "20270126600000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126600000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126700000_ir1_registration_name_guard.sql >/dev/null || fail "20270126700000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126700000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126800000_pts2_video_attention.sql >/dev/null || fail "20270126800000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126800000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270126900000_pkga_my_split_interest.sql >/dev/null || fail "20270126900000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270126900000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127000000_pkgb_shadow_engine.sql >/dev/null || fail "20270127000000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127000000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127100000_pkgc_reactions.sql >/dev/null || fail "20270127100000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127100000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127200000_pkgd_conversations.sql >/dev/null || fail "20270127200000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127200000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127300000_pkge_activity.sql >/dev/null || fail "20270127300000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127300000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127400000_pkgf_pilot_split.sql >/dev/null || fail "20270127400000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127400000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127500000_pkge_bell_count.sql >/dev/null || fail "20270127500000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127500000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127600000_pkga_earning_rules_compat.sql >/dev/null || fail "20270127600000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127600000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127700000_sp004_home_own_posts.sql >/dev/null || fail "20270127700000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127700000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127800000_sp004_ui_switches.sql >/dev/null || fail "20270127800000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127800000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270127900000_sp004_mentions.sql >/dev/null || fail "20270127900000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270127900000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128000000_sp004_design_v2.sql >/dev/null || fail "20270128000000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128000000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128100000_sp004_take_switches.sql >/dev/null || fail "20270128100000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128100000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128200000_sp004_creator_styling.sql >/dev/null || fail "20270128200000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128200000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128300000_sp004_take_sequence.sql >/dev/null || fail "20270128300000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128300000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128400000_sp004_take_report_evidence.sql >/dev/null || fail "20270128400000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128400000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128500000_sp004_live_camera.sql >/dev/null || fail "20270128500000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128500000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128600000_sp004_video_autoplay.sql >/dev/null || fail "20270128600000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128600000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128700000_sp004_clique_limit.sql >/dev/null || fail "20270128700000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128700000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128800000_sp004_mention_cleanup.sql >/dev/null || fail "20270128800000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128800000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270128900000_sp004_mention_recipient_acceptance.sql >/dev/null || fail "20270128900000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270128900000') on conflict do nothing" >/dev/null
"${P[@]}" -f supabase/migrations/20270129000000_sp005_interface.sql >/dev/null || fail "20270129000000 does not apply again"
q "insert into supabase_migrations.schema_migrations values ('20270129000000') on conflict do nothing" >/dev/null
if [ -n "${SP005A_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129100000_sp005_waitlist_application.sql >/dev/null || fail "20270129100000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129100000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005P_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129200000_sp005_program_switches.sql >/dev/null || fail "20270129200000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129200000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005I_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129300000_sp005_live_engine.sql >/dev/null || fail "20270129300000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129300000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005D_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129400000_sp005_split_journey.sql >/dev/null || fail "20270129400000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129400000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005L_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129550000_sp005_leaderboard_decisions.sql >/dev/null || fail "20270129550000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129550000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005C_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129580000_sp005_reaction_permanence.sql >/dev/null || fail "20270129580000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129580000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005H_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129600000_sp005_founder_intelligence.sql >/dev/null || fail "20270129600000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129600000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005A_WAVES_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129700000_sp005_waitlist_waves.sql >/dev/null || fail "20270129700000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129700000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005M_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270129800000_sp005_sequenced_mentions.sql >/dev/null || fail "20270129800000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270129800000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005R_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130000000_sp005_revised_engine.sql >/dev/null || fail "20270130000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130000000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005K_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130100000_sp005_leaderboard_categories.sql >/dev/null || fail "20270130100000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130100000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005HC_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130200000_sp005_dashboard_components.sql >/dev/null || fail "20270130200000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130200000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP005HG_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130300000_sp005_dashboard_glance.sql >/dev/null || fail "20270130300000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130300000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP007CV_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130400000_sp007_conversations_v2.sql >/dev/null || fail "20270130400000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130400000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP007VF_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130500000_sp007_visual_first.sql >/dev/null || fail "20270130500000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130500000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP007VP_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130600000_sp007_video_poster_backfill.sql >/dev/null || fail "20270130600000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130600000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP007VR_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130700000_sp007_video_poster_runner.sql >/dev/null || fail "20270130700000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130700000') on conflict do nothing" >/dev/null
fi
if [ -n "${SP007CF_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270130900000_sp007_clique_fast.sql >/dev/null || fail "20270130900000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270130900000') on conflict do nothing" >/dev/null
fi
if [ -n "${UX13FR_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131000000_ux13_first_run_interests.sql >/dev/null || fail "20270131000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131000000') on conflict do nothing" >/dev/null
fi
if [ -n "${DESIGNV3_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131100000_design_v3.sql >/dev/null || fail "20270131100000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131100000') on conflict do nothing" >/dev/null
fi
if [ -n "${V8RX_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131200000_v8_reactions_data.sql >/dev/null || fail "20270131200000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131200000') on conflict do nothing" >/dev/null
fi
if [ -n "${V8SR_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131300000_v8_small_reads.sql >/dev/null || fail "20270131300000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131300000') on conflict do nothing" >/dev/null
fi
if [ -n "${V8CH_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131400000_v8_champions_avatars.sql >/dev/null || fail "20270131400000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131400000') on conflict do nothing" >/dev/null
fi
if [ -n "${V81PX_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131600000_v81_post_extras.sql >/dev/null || fail "20270131600000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131600000') on conflict do nothing" >/dev/null
fi
if [ -n "${V81CH_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131700000_v81_champions_member.sql >/dev/null || fail "20270131700000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131700000') on conflict do nothing" >/dev/null
fi
if [ -n "${V81RX_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131800000_v81_reactions_member.sql >/dev/null || fail "20270131800000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131800000') on conflict do nothing" >/dev/null
fi
if [ -n "${V83VR_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131970000_v83_video_only_reactions.sql >/dev/null || fail "20270131970000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131970000') on conflict do nothing" >/dev/null
fi
if [ -n "${V83CP_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131980000_v83_comment_photos.sql >/dev/null || fail "20270131980000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131980000') on conflict do nothing" >/dev/null
fi
if [ -n "${PUSH_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270131990000_push_notifications.sql >/dev/null || fail "20270131990000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270131990000') on conflict do nothing" >/dev/null
fi
if [ -n "${AD_TEST_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270201000000_ad_test.sql >/dev/null || fail "20270201000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270201000000') on conflict do nothing" >/dev/null
fi
if [ -n "${VIDEO_MEASUREMENT_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270202000000_video_measurement.sql >/dev/null || fail "20270202000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270202000000') on conflict do nothing" >/dev/null
fi
if [ -n "${LONG_VIDEOS_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270203000000_long_video_pilot.sql >/dev/null || fail "20270203000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270203000000') on conflict do nothing" >/dev/null
fi
if [ -n "${AD_CAMPAIGNS_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270204000000_ad_campaigns.sql >/dev/null || fail "20270204000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270204000000') on conflict do nothing" >/dev/null
fi
if [ -n "${VIDEO_ADS_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270205000000_video_ads.sql >/dev/null || fail "20270205000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270205000000') on conflict do nothing" >/dev/null
fi
if [ -n "${SHARED_POSTS_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270206000000_shared_posts.sql >/dev/null || fail "20270206000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270206000000') on conflict do nothing" >/dev/null
fi
if [ -n "${CREATOR_PATH_ROLLED_BACK:-}" ]; then
  "${P[@]}" -f supabase/migrations/20270207000000_creator_path.sql >/dev/null || fail "20270207000000 does not apply again"
  q "insert into supabase_migrations.schema_migrations values ('20270207000000') on conflict do nothing" >/dev/null
fi
echo "PASS: without 20270124200000, only row 23 fails, naming the migration (policies_not_accepted); nothing kept"

# 3. Refused, changing nothing: another founder, and no founder given.
before=$(state)
out=$(run 00000000-0000-4000-8000-0000000000aa || true)
grep -q "refused: this database's launch founder is not the staging founder account" <<<"$out" || fail "it did not refuse another founder"
grep -q "^FAIL  scripts/db/staging-acceptance/sp-act-001.sql" <<<"$out" || fail "a refusal is not a FAIL in the summary"
out=$(run " " || true)
grep -q "refused: this database's launch founder is not the staging founder account" <<<"$out" || fail "it did not refuse a missing founder"
[ "$(state)" = "$before" ] || fail "a refusal changed something"
echo "PASS: the runner refuses a database whose founder is not the staging founder, changing nothing"

# 4. The static guard: a script that could persist is refused before anything connects, and nothing runs.
cat >"$PROBE/persists.sql" <<'SQL'
begin;
create table public.staging_acceptance_probe (id int);
commit;
SQL
printf 'scripts/db/staging-acceptance/sp-act-001.sql\n%s\n' "$(realpath --relative-to=. "$PROBE/persists.sql")" >"$WORK/MANIFEST"
out=$(STAGING_ACCEPTANCE_MANIFEST="$WORK/MANIFEST" run || true)
grep -q "A listed script could persist. Nothing was run." <<<"$out" || fail "the runner did not refuse a persisting script: $(tail -3 <<<"$out")"
! grep -q "=== scripts/db/staging-acceptance/sp-act-001.sql ===" <<<"$out" || fail "a script ran although another was refused"
[ "$(q "select to_regclass('public.staging_acceptance_probe') is null")" = t ] || fail "the persisting script ran"
bad() { printf '%s\n' "$2" >"$WORK/bad.sql"; ! scripts/db/staging-acceptance.sh --check "$WORK/bad.sql" >/dev/null 2>&1 || fail "the guard accepted $1"; }
bad "a COMMIT"                $'begin;\nselect 1;\ncommit;'
bad "END"                     $'begin;\nselect 1;\nend;'
bad "a statement after ROLLBACK" $'begin;\nrollback;\ninsert into t values (1);'
bad "no BEGIN"                $'insert into t values (1);\nrollback;'
bad "no ROLLBACK at the end"  $'begin;\nselect 1;'
bad "a second BEGIN"          $'begin;\nrollback;\nbegin;\nrollback;'
bad "\\connect"               $'begin;\n\\connect other\nrollback;'
bad "a shell escape"          $'begin;\n\\! touch x\nrollback;'
bad "\\copy"                  $'begin;\n\\copy t to x.csv\nrollback;'
bad "\\i"                     $'begin;\n\\i other.sql\nrollback;'
bad "\\gexec"                 $'begin;\nselect \'commit\' \\gexec\nrollback;'
bad "a pipe from \\o"         $'begin;\n\\o | cat\nrollback;'
bad "AUTOCOMMIT"              $'\\set AUTOCOMMIT on\nbegin;\nrollback;'
bad "COPY ... PROGRAM"        $'begin;\ncopy t from program \'id\';\nrollback;'
bad "dblink in a function"    $'begin;\ndo $$ begin perform dblink_exec(\'x\', \'insert into t values (1)\'); end $$;\nrollback;'
bad "PREPARE TRANSACTION"     $'begin;\nprepare transaction \'x\';\nrollback;'
bad "an \\ir before \\set embedded" $'begin;\n\\ir staging-acceptance/helpers.sql\nrollback;'
printf '%s\n' $'begin;\n-- commit; in a comment\nselect \'commit;\';\ndo $$ begin raise notice \'end;\'; end $$;\nrollback;' >"$WORK/good.sql"
scripts/db/staging-acceptance.sh --check "$WORK/good.sql" >/dev/null || fail "the guard refused COMMIT in a comment, a string or a function body"
scripts/db/staging-acceptance.sh --check scripts/db/staging-acceptance/sp-act-001.sql scripts/db/staging-acceptance/referral-auto-confirm.sql scripts/db/staging-sample-economics-acceptance.sql \
  scripts/db/staging-loyalty-acceptance.sql >/dev/null || fail "the guard refused a rolled back acceptance script"
! scripts/db/staging-acceptance.sh --check scripts/db/staging-review-fixture.sql >/dev/null 2>&1 || fail "the guard accepted the review fixture, which commits"
! scripts/db/staging-acceptance.sh --check scripts/db/staging-acceptance-accounts.sql >/dev/null 2>&1 || fail "the guard accepted the accounts script, which commits"
echo "PASS: the static guard refuses every persisting script before anything connects, and accepts the rolled back ones"

# 5. The hosted browser accounts: seed (sign-in capable, the password never printed), then remove.
PW="sa-test-$(openssl rand -hex 12)"
acc() { STAGING_FOUNDER_ACCOUNT_ID="${3:-$F}" STAGING_ACCEPTANCE_PASSWORD="$2" psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" \
        -f scripts/db/staging-acceptance-accounts.sql 2>&1; }
before=$(state)
out=$(acc seed short) && fail "seed accepted a short password"
grep -q "refused: give the run's password" <<<"$out" || fail "seed did not refuse a short password"
! grep -q short <<<"$out" || fail "seed printed the password"
[ "$(state)" = "$before" ] || fail "a refused seed changed something"
out=$(acc seed "$PW") || fail "seed: $(tail -3 <<<"$out")"
grep -q "STAGING ACCEPTANCE ACCOUNTS: SEEDED 9 accounts" <<<"$out" || fail "seed did not report its accounts: $out"
! grep -qF "$PW" <<<"$out" || fail "seed printed the password"
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "the gate is not closed after seed"
[ "$(q "select count(*) from auth.users u where u.email like 'acceptance-%@staging-acceptance.invalid'
          and u.raw_user_meta_data ->> 'staging_acceptance' = 'true' and u.encrypted_password = extensions.crypt('$PW', u.encrypted_password)
          and u.banned_until is null and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email')")" = 4 ] \
  || fail "the creator, two fresh accounts and the unconfirmed account cannot all sign in with the run's password"
[ "$(q "select string_agg(u.email || ':' || coalesce(a.cohort, '-') || ':' || coalesce(p.username, '-') || ':' || (u.email_confirmed_at is not null)::text
                         || ':' || (u.banned_until is not null)::text, ' ' order by u.email)
        from auth.users u left join ops.member_access a on a.user_id = u.id left join public.profiles p on p.id = u.id
        where u.email like '%@staging-acceptance.invalid' and u.email not like 'acceptance-follower-%'")" \
  = "acceptance-creator@staging-acceptance.invalid:tester:acceptance_creator:true:false acceptance-fresh-desktop@staging-acceptance.invalid:tester:-:true:false acceptance-fresh-mobile@staging-acceptance.invalid:tester:-:true:false acceptance-sample@staging-acceptance.invalid:-:acceptance_sample:true:true acceptance-unconfirmed@staging-acceptance.invalid:-:-:false:false" ] \
  || fail "the accounts are not as described"
[ "$(q "select count(*) from social.follows f join auth.users u on u.id = f.follower_id
        where u.email like 'acceptance-follower-%' and u.banned_until is not null
          and f.creator_id = (select id from auth.users where email = 'acceptance-creator@staging-acceptance.invalid')")" = 4 ] \
  || fail "the four followers (banned in Auth) do not follow the creator"
E=$(q "select id from auth.users where email = 'acceptance-creator@staging-acceptance.invalid'")
as_e() { q "select set_config('request.jwt.claims', '{\"sub\":\"$E\",\"role\":\"authenticated\"}', false); set role authenticated; select $1" | tail -1; }
[ "$(as_e "public.app_creator_insights(7) #>> '{attention,reached}' is null and (public.app_creator_insights(7) #>> '{attention,followers}')::int = 4")" = t ] \
  || fail "the creator's insights do not hide 4 viewers"
[ "$(as_e "public.app_my_referral_visibility() -> 'joined'")" = '["Acceptance Follower 1"]' ] || fail "the creator's referrals do not show follower 1"
# The sample creator: active for a subject no other sample creator holds, its one post published and visible, and the
# sample queue (paused) and the other creator's queued post untouched; the workflow's input query picks it first.
SA=$(q "select id from auth.users where email = 'acceptance-sample@staging-acceptance.invalid'")
[ "$(q "select m.kind || ':' || (m.retired_at is null)::text || ':' || (m.topic <> '$TOPIC')::text || ':' || m.created_by
        from ops.managed_accounts m where m.user_id = '$SA'")" = "sample_creator:true:true:staging-acceptance" ] \
  || fail "the acceptance sample creator is not an active sample creator of its own subject"
[ "$(q "select count(*) from ops.sample_post_queue x join social.posts s on s.id = x.post_id
        where x.user_id = '$SA' and x.status = 'published' and s.author_id = '$SA' and s.deleted_at is null and s.hidden_at is null")" = 1 ] \
  || fail "the acceptance sample creator has no published post"
[ "$(q "select (select paused::text from ops.sample_publishing where id) || ':' || string_agg(x.status, ',')
        from ops.sample_post_queue x where x.user_id = '$SC'")" = "true:approved" ] \
  || fail "seeding the sample creator touched the sample queue's switch or another creator's queued post"
[ "$(as_e "count(*) from public.app_sample_creators() where user_id = '$SA'")" = 1 ] || fail "members do not see the acceptance sample creator"
[ "$(q "select p.username || ' ' || x.id from ops.managed_accounts m join public.profiles p on p.id = m.user_id
        join lateral (select s.id from social.posts s where s.author_id = m.user_id and s.deleted_at is null and s.hidden_at is null
                      order by s.created_at desc limit 1) x on true
        where m.kind = 'sample_creator' and m.retired_at is null
        order by p.username = 'acceptance_sample' desc, m.topic limit 1" | cut -d' ' -f1)" = acceptance_sample ] \
  || fail "the workflow's input query does not pick the acceptance sample creator first"
out=$(acc seed "$PW" || true)
grep -q "refused: acceptance accounts are already here" <<<"$out" || fail "a second seed did not refuse"
out=$(acc remove "" 00000000-0000-4000-8000-0000000000aa || true)
grep -q "refused: this database's launch founder is not the staging founder account" <<<"$out" || fail "remove did not refuse another founder"
out=$(acc remove "") || fail "remove: $(tail -3 <<<"$out")"
grep -q "STAGING ACCEPTANCE ACCOUNTS: REMOVED; acceptance accounts left: 0" <<<"$out" || fail "remove did not report"
out=$(acc remove "") || fail "remove is not repeatable"
# What an account deletion always keeps, by design: the deletion register (one row per account, no address), the
# membership audit trail (granted, then removed, for each of the 7 members), the launch gate's recorded switch (one open
# and close pair for the seed), the product events (6 marked test data and the sample post's 1 marked simulated, their
# actor cleared) and the append-only sample records (provisioned and batch_loaded; one published attempt). Everything
# else is exactly as it was: the sample creator's registry row, queue row and post are gone with its account.
expected=$(echo "$before" | awk -F= -v OFS== '
  $1 == "ops.deletion_register" { $2 += 9 } $1 == "ops.member_access_events" { $2 += 14 }
  $1 == "ops.member_launch_events" { $2 += 2 } $1 == "analytics.events" { $2 += 7 }
  $1 == "ops.sample_actions" { $2 += 2 } $1 == "ops.sample_publish_log" { $2 += 1 } { print }' | sed '$d')
after=$(state)
[ "$(sed '$d' <<<"$after")" = "$expected" ] || { diff <(echo "$expected") <(sed '$d' <<<"$after") >&2 || true; fail "seed then remove left something behind"; }
[ "$(tail -1 <<<"$after")" = "$(tail -1 <<<"$before")" ] || fail "seed then remove changed a control in force"
[ "$(q "select count(*) from ops.member_launch_events where actor = 'staging-acceptance'")" = 2 ] \
  || fail "the seed's gate switch is not one recorded open and close pair"
[ "$(q "select string_agg(e.data_class, ',' order by e.data_class) from (select * from analytics.events order by id desc limit 7) e
        where e.actor_id is null")" = "simulated,test,test,test,test,test,test" ] \
  || fail "the kept product events are not test (or, for the sample post, simulated) data with their actor cleared"
[ "$(q "select (select count(*) from ops.managed_accounts where user_id = '$SA') + (select count(*) from public.profiles where username = 'acceptance_sample')
        + (select count(*) from ops.sample_post_queue where user_id = '$SA' or content_key = 'staging-acceptance-sample')
        + (select count(*) from social.posts where author_id = '$SA')")" = 0 ] \
  || fail "the acceptance sample creator, its queue row or its post is still there after remove"
[ "$(q "select count(*) from ops.managed_accounts m where m.user_id = '$SC' and m.retired_at is null")" = 1 ] \
  || fail "remove touched the other sample creator"
echo "PASS: the accounts seed signs in with the run's password (never printed), seeds a sample creator with a published post, and remove leaves every count as it was"

# 5b. Every subject already has an active sample creator (Staging once tx-0.3 is active and the review creators are
# seeded): row 15 makes room inside its rolled back transaction; the accounts seed (which commits) refuses instead.
"${P[@]}" >/dev/null <<'SQL'
do $$
declare r record; u uuid; i int := 0;
begin
  for r in select n.id from taxonomy.nodes n where n.version_id = taxonomy.active_version() and taxonomy.selectable_subject(n.version_id, n.id)
             and not exists (select 1 from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null and m.topic = n.id)
           order by n.id loop
    i := i + 1;
    u := gen_random_uuid();
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (u, 'sample-all-' || i || '@sample.invalid', now(), '{}');
    perform ops.provision_sample_creator('founder', u, r.id, 'sample_all_' || i, 'Sample All ' || i, 'A sample creator.', 'staging acceptance test');
  end loop;
end $$;
SQL
[ "$(q "select count(*) from taxonomy.nodes n where n.version_id = taxonomy.active_version() and taxonomy.selectable_subject(n.version_id, n.id)
        and not exists (select 1 from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null and m.topic = n.id)")" = 0 ] \
  || fail "the setup did not give every subject a sample creator"
vf_switches true
before=$(state)
out=$(run) || { echo "$out" | grep -E "FAIL|ERROR" | head -20 >&2; fail "the runner failed when every subject already has a sample creator"; }
grep -q "^PASS  scripts/db/staging-acceptance/sp-act-001.sql .*SP-ACT-001 ACCEPTANCE: PASS" <<<"$out" || fail "no PASS line when every subject already has a sample creator"
[ "$(state)" = "$before" ] || fail "the runner kept a change when every subject already has a sample creator"
samples() { q "select coalesce(md5(string_agg(format('%s|%s|%s|%s|%s', m.user_id, m.topic, m.retired_at, m.publishing_paused, p.username), ',' order by m.user_id)), '')
                from ops.managed_accounts m left join public.profiles p on p.id = m.user_id"; }
sample_posts() { q "select count(*) || '/' || coalesce(md5(string_agg(q.id::text || q.status, ',' order by q.id)), '') from ops.sample_post_queue q"; }
samples_before=$(samples)
sample_posts_before=$(sample_posts)
out=$(acc seed "$PW") || { echo "$out" >&2; fail "the accounts seed failed when every subject already has a sample creator"; }
grep -q "STAGING ACCEPTANCE ACCOUNTS: SEEDED" <<<"$out" || fail "the accounts seed did not seed the other accounts when every subject already has a sample creator"
grep -q "every content subject already has an active sample creator: no acceptance sample creator made, none touched" <<<"$out" \
  || fail "the accounts seed did not say it made no acceptance sample creator"
[ "$(samples)" = "$samples_before" ] || fail "the accounts seed changed a real sample creator"
[ "$(sample_posts)" = "$sample_posts_before" ] || fail "the accounts seed queued or changed a sample post"
[ "$(q "select count(*) from public.profiles where username = 'acceptance_sample'")" = 0 ] || fail "an acceptance sample creator was made with no free subject"
acc remove "" >/dev/null || fail "remove failed after a seed with no free subject"
# What an account deletion keeps, as above, less everything the sample creator would have added: 8 deletion register
# rows, the 7 members' audit trail, the gate's one open and close pair and the 6 marked test product events. With
# visual_first on, the creator's setup post is stored as a photo post with no file behind it (pg_temp.sa_post), so its
# deletion queues the usual 2 file removals (full and feed sizes), as any deleted photo post does.
expected=$(echo "$before" | awk -F= -v OFS== '
  $1 == "ops.deletion_register" { $2 += 8 } $1 == "ops.member_access_events" { $2 += 14 } $1 == "ops.media_deletions" { $2 += 2 }
  $1 == "ops.member_launch_events" { $2 += 2 } $1 == "analytics.events" { $2 += 6 } { print }' | sed '$d')
after=$(state)
[ "$(sed '$d' <<<"$after")" = "$expected" ] || { diff <(echo "$expected") <(sed '$d' <<<"$after") >&2 || true; fail "seed then remove with no free subject left something behind"; }
[ "$(tail -1 <<<"$after")" = "$(tail -1 <<<"$before")" ] || fail "seed then remove with no free subject changed a control in force"
[ "$(samples)" = "$samples_before" ] || fail "remove changed a real sample creator"
echo "PASS: when every subject already has a sample creator, row 15 retires one for its rolled back transaction only (nothing kept), and the accounts seed seeds the other accounts without making an acceptance sample creator or touching a real one; remove leaves every count as it was"

# 6. Never on member Production.
q "create schema if not exists env_identity; create table if not exists env_identity.marker (id boolean primary key)" >/dev/null
before=$(state)
out=$(run || true)
grep -q "refused: this is the member Production database" <<<"$out" || fail "the runner did not refuse member Production"
out=$(acc seed "$PW" || true)
grep -q "refused: this is the member Production database" <<<"$out" || fail "seed did not refuse member Production"
out=$(acc remove "" || true)
grep -q "refused: this is the member Production database" <<<"$out" || fail "remove did not refuse member Production"
[ "$(state)" = "$before" ] || fail "a Production refusal changed something"
echo "PASS: the runner and the accounts refuse member Production, changing nothing"
echo "Staging acceptance checks passed"
