#!/usr/bin/env bash
# TEST ONLY (a throwaway database of its own): the SP-PRODUCT-005 Staging review data
# (scripts/db/staging-review-data.sql), exactly as .github/workflows/staging-review-data.yml runs it, on a database
# shaped like staging (the loyalty activation done, the member documents required, a leaderboard notice version
# recorded and the SP-PRODUCT-005 switches on, as the founder's pre-steps leave Staging). Run by scripts/db/test.sh.
#
# Proves: check reports absent and changes nothing; every mode refuses member Production, another founder, an unknown
# mode and sign-in without a password, changing nothing. seed makes 15 registered review members, 8 registered
# applications, the history and this week's activity, and, seen as a review member through the member functions:
# Champions' weekly Overall, Top Creators and Top Supporters boards and My Clique populated (at least 8, 5, 5 and 5
# members; never referral points), a non-opted-in member never shown, the five multiplier tiers in My Split's
# connections, qualification progress partway to the real threshold, a reaction whose original was deleted by its
# creator (kept), a sequenced reaction whose line of text mentions a member, a qualified referral pending the
# founder's review, the reciprocal pattern flagged by the engine; the founder dashboard answers with non-zero activity
# and counts the review members as test accounts (none genuine); no review account is ever a settlement candidate
# and every review address is .invalid; the staging-safe check 137 passes. A second seed changes nothing. sign-in-open
# gives exactly the designated account a password (never printed) and sign-in-close clears it. remove deletes every
# registered account and application and leaves every table as it was before the seed, apart from the records an
# account deletion always keeps (named below), and the registries empty.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?Set DATABASE_URL to the throwaway test database server}"
case "$DATABASE_URL" in
  *supabase.co*|*supabase.com*) echo "Refusing to run: throwaway databases only." >&2; exit 1 ;;
esac
DB="${REVIEW_DATA_TEST_DB:-staging_review_data_test}"
ADMIN="${DATABASE_URL%/*}/postgres"
URL="${DATABASE_URL%/*}/$DB"
fail() { echo "FAIL: staging review data: $1" >&2; exit 1; }
psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" -c "create database $DB"
cleanup() { [ -n "${KEEP_DB:-}" ] || psql "$ADMIN" -q -X -c "drop database if exists $DB with (force)" >/dev/null 2>&1 || true; }
trap cleanup EXIT
P=(psql "$URL" -v ON_ERROR_STOP=1 -q -X)
q() { "${P[@]}" -At -c "$1"; }

# A database shaped like staging (as scripts/db/staging-acceptance-ux13-test.sh makes it).
"${P[@]}" -f scripts/db/bootstrap-roles.sql >/dev/null 2>&1 || true
"${P[@]}" -f scripts/db/bootstrap-supabase-stub.sql >/dev/null
for f in supabase/migrations/*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || fail "migration $f"; done
F=00000000-0000-4000-8000-00000000f001
O=00000000-0000-4000-8000-00000000f0a1
"${P[@]}" >/dev/null <<SQL
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key);
create schema if not exists cron;
create table if not exists cron.job (jobname text, schedule text, active boolean);
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
alter table auth.users add column if not exists encrypted_password text, add column if not exists banned_until timestamptz,
  add column if not exists aud text, add column if not exists role text, add column if not exists raw_app_meta_data jsonb,
  add column if not exists updated_at timestamptz;
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  provider_id text not null, provider text not null, identity_data jsonb not null, created_at timestamptz, updated_at timestamptz,
  unique (provider_id, provider));
alter table auth.identities owner to supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at) values ('$F', 'rd-founder@example.test', now(), '{}', now() - interval '400 days');
update public.profiles p set username = 'rd_founder', display_name = 'Test founder' where p.id = '$F';
update ops.member_launch_settings set founder_user_id = '$F' where id;
select ops.grant_member_access('$F', 'founder', 'staging-review-data-test');
insert into ops.age_attestations (user_id, wording_version, source) values ('$F', 'adult-v1', 'test') on conflict do nothing;
-- Another member's account and post (not review data): the seed and the removal never touch them.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('$O', 'rd-other@example.test', now(), '{}');
update public.profiles p set username = 'rd_other', display_name = 'Other member' where p.id = '$O';
insert into social.posts (author_id, body) values ('$O', 'Another member''s post.');
update ops.feature_switches set enabled = true where feature in ('sharing', 'progression');
update sim.reward_settings set paused = false where id;
SQL
for f in supabase/migrations/*.sql; do q "insert into supabase_migrations.schema_migrations values ('$(basename "$f" | cut -d_ -f1)') on conflict do nothing" >/dev/null; done
psql "$URL" -X -q -f scripts/db/staging-loyalty-activate.sql >/dev/null 2>&1 || fail "the loyalty activation"
# The founder's pre-steps on Staging: documents required, the leaderboard notice version recorded, the switches on.
"${P[@]}" >/dev/null <<'SQL'
select ops.set_policy_requirements('founder:test', '1.0', '1.4', '1.0', '1.0', 'review data test: required');
select ops.set_champions_privacy_versions('founder:test', array['1.4'], 'review data test: approved');
update ops.feature_switches set enabled = true
where feature in ('reaction_identity', 'profile_reactions', 'activity_feed', 'split_journey', 'guide_v2', 'champions_periods', 'live_points',
                  'reaction_permanence', 'founder_intelligence', 'sequenced_mentions', 'reactions', 'conversations', 'activity_centre',
                  'take_sequencing', 'mentions', 'community_champions');
SQL

q "select set_config('request.jwt.claims', '{\"sub\":\"$F\",\"role\":\"authenticated\"}', false); set role authenticated;
   select public.app_accept_current_policies('test', '$(q "select jsonb_object_agg(document, version) from ops.policy_requirements")'::jsonb)" >/dev/null

# Every table's row count (the removal must leave them as they were), and the controls in force.
state() {
  q "select string_agg(format('%s.%s=%s', n.nspname, c.relname,
            (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text),
          E'\n' order by n.nspname, c.relname)
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_'"
  q "select md5(string_agg(t, '|' order by t)) from (
       select (to_jsonb(s) - 'updated_at' - 'updated_by')::text t from ops.member_launch_settings s union all select row(f.*)::text from ops.feature_switches f
       union all select row(r.*)::text from sim.reward_settings r union all select row(x.*)::text from ops.policy_requirements x
       union all select row(v.*)::text from ops.champions_privacy_versions v union all select row(c.*)::text from sim.loyalty_cp_settings c) z"
}
rd() { STAGING_FOUNDER_ACCOUNT_ID="${3:-$F}" STAGING_REVIEW_SIGN_IN_PASSWORD="${4:-}" psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode="$1" -v who="${2:-}" \
       -f scripts/db/staging-review-data.sql 2>&1; }
id() { q "select user_id from ops.review_accounts where label = 'review-$1'"; }
as() { q "select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', false); set role authenticated; select $2" | tail -1; }

# 1. check before anything: absent, read only. Refusals change nothing.
before=$(state)
out=$(rd check) || fail "check refused: $out"
grep -q "^SP005 REVIEW DATA: absent$" <<<"$out" || fail "check did not report absent: $out"
out=$(rd drop || true); grep -q "refused: set -v mode=check, seed, remove, sign-in-open or sign-in-close" <<<"$out" || fail "an unknown mode was not refused: $out"
out=$(rd check "" 00000000-0000-4000-8000-0000000000aa || true); grep -q "refused: this database's launch founder is not STAGING_FOUNDER_ACCOUNT_ID" <<<"$out" || fail "another founder was not refused: $out"
out=$(STAGING_FOUNDER_ACCOUNT_ID= psql "$URL" -X -q -v ON_ERROR_STOP=1 -v mode=seed -f scripts/db/staging-review-data.sql 2>&1 || true)
grep -q "refused: STAGING_FOUNDER_ACCOUNT_ID is not set" <<<"$out" || fail "a missing founder id was not refused: $out"
out=$(rd sign-in-open hosted "$F" short || true); grep -q "refused: STAGING_REVIEW_SIGN_IN_PASSWORD is not set" <<<"$out" || fail "a short password was not refused: $out"
out=$(rd sign-in-open nobody "$F" "rd-test-$(openssl rand -hex 12)" || true); grep -q "refused: sign-in-open needs -v who=hosted, founder or media" <<<"$out" || fail "an unknown who was not refused: $out"
q "create schema env_identity; create table env_identity.marker (id int)" >/dev/null
out=$(rd seed || true); grep -q "refused: this is the member Production database" <<<"$out" || fail "member Production was not refused: $out"
out=$(rd check || true); grep -q "refused: this is the member Production database" <<<"$out" || fail "check on member Production was not refused: $out"
q "drop schema env_identity cascade" >/dev/null
[ "$(state)" = "$before" ] || fail "a check or a refusal changed something"
echo "PASS: check reports absent and changes nothing; an unknown mode, another founder, no founder id, a short password, an unknown sign-in group and member Production are refused, changing nothing"

# 2. Seed.
out=$(rd seed) || fail "seed: $(tail -8 <<<"$out")"
grep -q "^SP005 REVIEW DATA: present$" <<<"$out" || fail "seed did not report present: $out"
! grep -qiE "@sp005-review\.invalid|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}" <<<"$out" || fail "seed printed an address or an id"
[ "$(q "select external_access_approved from ops.member_launch_settings where id")" = f ] || fail "the gate is not closed after seed"
[ "$(q "select count(*) from ops.review_accounts")" = 15 ] || fail "not 15 registered review accounts"
[ "$(q "select count(*) from ops.review_waitlist_entries r join ops.waitlist_review w on w.waitlist_id = r.entry_id where w.decision = 'pending'")" = 8 ] \
  || fail "not 8 registered pending applications"
[ "$(q "select count(*) from ops.invitations")" = 0 ] || fail "an invitation was created"
[ "$(q "select count(*) from ops.review_accounts r join ops.member_access a on a.user_id = r.user_id where a.cohort in ('creator', 'fan') and a.status = 'active'")" = 15 ] \
  || fail "not every review account is an active creator or fan member"
[ "$(q "select count(*) from ops.review_accounts r where ops.champions_excluded(r.user_id) or analytics.class_for(r.user_id) <> 'test'")" = 0 ] \
  || fail "a review account is excluded from Champions, or not counted as a test account"
[ "$(q "select count(*) from ops.review_accounts r join auth.users u on u.id = r.user_id
        where u.email !~ '^review-[0-9]{2}@sp005-review\.invalid$' or coalesce(u.encrypted_password, '') <> ''")" = 0 ] \
  || fail "a review account has a deliverable address or a password"
[ "$(q "select count(*) from social.follows where follower_id = '$O' or creator_id = '$O'")" = 0 ] || fail "the seed touched another member"
GITA=$(id 07); HANA=$(id 08); KEMI=$(id 11); LOLA=$(id 12)
# Champions as Gita (a review member), through the member functions.
week=$(as "$GITA" "public.app_champions_period('week')")
[ "$(jq '.rows | length' <<<"$week")" -ge 8 ] || fail "the weekly Overall board has fewer than 8 members: $week"
[ "$(jq '.me.position != null and .show_in_champions' <<<"$week")" = true ] || fail "Gita is not on the weekly board: $week"
[ "$(jq '[.rows[] | select(.display_name == "Kemi Adeyemi" or .display_name == "Femi Cole" or .display_name == "Musa Ibrahim" or .display_name == "Omar Tahir")] | length' <<<"$week")" = 0 ] \
  || fail "a member who did not opt in is on the board: $week"
month=$(as "$GITA" "public.app_champions_period('month')")
[ "$(jq '.rows | length' <<<"$month")" -ge 8 ] || fail "the monthly board has fewer than 8 members: $month"
creators=$(as "$GITA" "public.app_champions_category('week', 'creators')")
[ "$(jq '.rows | length' <<<"$creators")" -ge 5 ] || fail "Top Creators has fewer than 5 members: $creators"
supporters=$(as "$GITA" "public.app_champions_category('week', 'supporters')")
[ "$(jq '.rows | length' <<<"$supporters")" -ge 5 ] || fail "Top Supporters has fewer than 5 members: $supporters"
clique=$(as "$GITA" "public.app_champions_period('clique')")
[ "$(jq '.rows | length' <<<"$clique")" -ge 5 ] || fail "My Clique has fewer than 5 creators: $clique"
[ "$(q "select count(*) from sim.champions_counted_entries('-infinity') e join ops.review_accounts r on r.user_id = e.member_id where e.category = 'referral'")" = 0 ] \
  || fail "referral points are counted on a board"
# My Split as Gita: every multiplier tier, and qualification partway to the real threshold.
conn=$(as "$GITA" "public.app_my_connections()")
[ "$(jq '[.relationships[].multiplier] | unique' <<<"$conn" | tr -d ' \n')" = "[1,1.5,2,2.5,3.75]" ] || fail "Gita's connections do not show every tier: $(jq -c '[.relationships[] | {display_name, multiplier}]' <<<"$conn")"
qual=$(as "$GITA" "public.app_my_qualification()")
[ "$(jq '.threshold == 500 and .qualified == false and .progress > 0.5 and .progress < 1' <<<"$qual")" = true ] || fail "Gita's qualification is not partway: $qual"
[ "$(as "$HANA" "(public.app_my_qualification() ->> 'progress')::numeric between 0.1 and 0.6")" = t ] || fail "Hana is not earlier on the journey"
[ "$(as "$LOLA" "(public.app_my_qualification() ->> 'progress')::numeric < 0.05")" = t ] || fail "Lola is not at the start of the journey"
[ "$(q "select count(*) from sim.loyalty_awards a where a.member_id = '$KEMI' and a.qualified_at > now() - interval '89 days'")" = 0 ] || fail "Kemi read something in her lapse"
# Reactions: a deleted original (kept), a kept original, a sequenced mention.
[ "$(q "select count(*) from social.reactions r join ops.review_accounts a on a.user_id = r.reactor_id where social.reaction_original_state(r.post_id) = 'deleted_by_creator'")" = 1 ] \
  || fail "no reaction with an original deleted by its creator"
[ "$(q "select count(*) from social.mentions m join social.take_segments t on t.take_id = m.item_id where m.mentioned_id = '$GITA'")" -ge 1 ] \
  || fail "no sequenced reaction mentions Gita"
# Referrals and the pattern the engine flags.
[ "$(q "select count(*) from sim.points_ledger l where l.member_id = '$GITA' and l.action = 'qualified_referral' and l.status = 'pending_review'")" = 1 ] \
  || fail "Gita's referral is not qualified and pending review"
[ "$(q "select count(*) from ops.registrations g where g.kind = 'referral' and g.referrer_id = '$HANA'")" = 1 ] || fail "Hana's referral is not recorded"
[ "$(q "select count(distinct a.member_id) from sim.loyalty_awards a join ops.review_accounts r on r.user_id = a.member_id where a.outcome = 'pending_review' and 'view_ring' = any (a.hold_reasons)")" = 2 ] \
  || fail "the engine did not hold the reciprocal pair"
[ "$(q "select count(*) from sim.loyalty_cp_cluster_flags f join ops.review_accounts r on r.user_id = f.account_id")" -ge 1 ] || fail "the closed cluster rule did not flag the pair"
# The founder dashboard: non-zero, review members counted as test accounts, never genuine.
dash=$(as "$F" "public.app_founder_intelligence(28)")
[ "$(jq '.groups.test.accounts >= 15 and .groups.test.points_period > 0 and .groups.genuine.points_period == 0' <<<"$dash")" = true ] \
  || fail "the founder dashboard does not count the review members as test accounts: $(jq -c '.groups' <<<"$dash")"
[ "$(q "select count(*) from sim.settlement_candidates(now() + interval '400 days', null) c where ops.is_review_account(c.member_id)")" = 0 ] \
  || fail "a review account's points are a settlement candidate"
[ "$(q "select count(*) from analytics.events e join ops.review_accounts r on r.user_id = e.actor_id where e.data_class <> 'test'")" = 0 ] \
  || fail "a review member's activity is recorded as genuine (actual) analytics"
"${P[@]}" -f supabase/tests/137_sp005_review_accounts.sql >/dev/null 2>&1 || fail "the staging-safe check 137 failed after the seed"
echo "PASS: seed makes 15 registered review members (creator or fan, .invalid, no password) and 8 pending applications (no invitation); as Gita: weekly and monthly Overall, Top Creators, Top Supporters and My Clique populated, non-opted-in members never shown, no referral points on a board, the five multiplier tiers, qualification partway to 500; a deleted original kept, a sequenced mention, a pending qualified referral, the reciprocal pair held and flagged; the founder dashboard counts them as test accounts, their analytics events are test data; no settlement candidate; check 137 passes"

# 3. A second seed changes nothing (the same week).
after=$(state)
out=$(rd seed) || fail "a second seed: $(tail -5 <<<"$out")"
[ "$(state)" = "$after" ] || { diff <(echo "$after") <(state) >&2 || true; fail "a second seed changed something"; }
echo "PASS: a second seed in the same week changes nothing"

# 4. Sign-in: open gives exactly the designated account the password (never printed); close clears it.
PW="rd-test-$(openssl rand -hex 12)"
out=$(rd sign-in-open hosted "$F" "$PW") || fail "sign-in-open: $out"
! grep -qF "$PW" <<<"$out" || fail "sign-in-open printed the password"
[ "$(q "select string_agg(r.label, ',') from ops.review_accounts r join auth.users u on u.id = r.user_id where u.encrypted_password like '\$2%' and u.encrypted_password = extensions.crypt('$PW', u.encrypted_password)")" = review-07 ] \
  || fail "the hosted password is not on Gita alone"
out=$(rd sign-in-open founder "$F" "$PW-founder") || fail "sign-in-open founder: $out"
out=$(rd sign-in-open media "$F" "$PW-media") || fail "sign-in-open media: $out"
[ "$(q "select count(*) from auth.users u join ops.review_accounts r on r.user_id = u.id where u.encrypted_password like '\$2%' and u.encrypted_password = extensions.crypt('$PW-media', u.encrypted_password)")" = 13 ] \
  || fail "the media password is not on the 13 other accounts"
out=$(rd sign-in-close media) || fail "sign-in-close media: $out"
[ "$(q "select string_agg(r.label, ',' order by r.label) from ops.review_accounts r join auth.users u on u.id = r.user_id where coalesce(u.encrypted_password, '') <> ''")" = review-07,review-08 ] \
  || fail "closing the media sign-in touched the hosted or the founder's"
out=$(rd sign-in-close all) || fail "sign-in-close all: $out"
[ "$(q "select count(*) from auth.users u join ops.review_accounts r on r.user_id = u.id where coalesce(u.encrypted_password, '') <> ''")" = 0 ] || fail "a password is left"
# With neither the hosted run nor the founder open, the media run's group is every review account (so each gets a picture).
out=$(rd sign-in-open media "$F" "$PW-media") || fail "sign-in-open media alone: $out"
[ "$(q "select count(*) from auth.users u join ops.review_accounts r on r.user_id = u.id where u.encrypted_password like '\$2%' and u.encrypted_password = extensions.crypt('$PW-media', u.encrypted_password)")" = 15 ] \
  || fail "the media password is not on all 15 accounts when no other group is open"
grep -q "^SP005 REVIEW MEDIA: absent$" <<<"$out" || fail "the media state is not reported absent before any upload: $out"
out=$(rd sign-in-close media) || fail "sign-in-close media: $out"
[ "$(q "select count(*) from auth.users u join ops.review_accounts r on r.user_id = u.id where coalesce(u.encrypted_password, '') <> ''")" = 0 ] || fail "a media password is left"
echo "PASS: sign-in-open gives the run's password to exactly the designated accounts (never printed); sign-in-close clears its own group, or all"

# 5. Remove: nothing left, every table as before the seed apart from what an account deletion always keeps.
out=$(rd remove) || fail "remove: $(tail -5 <<<"$out")"
grep -q "^SP005 REVIEW DATA: absent$" <<<"$out" || fail "remove did not report absent: $out"
[ "$(q "select (select count(*) from auth.users where email like '%@sp005-review.invalid') + (select count(*) from ops.review_accounts)
              + (select count(*) from ops.review_waitlist_entries) + (select count(*) from ops.waitlist_review where email like '%@sp005-review.invalid')")" = 0 ] \
  || fail "review data is left after remove"
# Kept on purpose, as after any account deletion: the launch gate's recorded open/close pairs, the membership audit, the
# deletion register, the simulated balance closure and its ledger reversal (closed ledger rows are kept), and the
# analytics events (their actor removed; recorded as test data, data_class 'test', since the accounts were registered
# before they acted).
KEPT='^(ops\.member_launch_events|ops\.member_access_events|ops\.deletion_register|sim\.balance_closures|sim\.points_ledger|analytics\.events)='
diff <(grep -vE "$KEPT" <<<"$before") <(state | grep -vE "$KEPT") >&2 || fail "remove left a table changed (above)"
[ -z "${SHOW_KEPT:-}" ] || diff <(echo "$before") <(state) >&2 || true
[ "$(q "select count(*) from ops.member_launch_events where actor = 'staging-review-data' and action = 'external_access_opened'")" \
  = "$(q "select count(*) from ops.member_launch_events where actor = 'staging-review-data' and action = 'external_access_closed'")" ] || fail "the gate's openings and closings are not paired"
echo "PASS: remove deletes every registered account and application and leaves every table as before, apart from the records an account deletion keeps"
echo "PASS: staging review data"
