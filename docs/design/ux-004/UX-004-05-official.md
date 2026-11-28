# UX-004-05: The official Splitpost account and official distribution

Status: built and tested on a throwaway database; **staging only**. Migration
`supabase/migrations/20261225000000_official_account.sql` is held from member
Production (`supabase/members-held-migrations.txt`), because Production
deployment is separately governed. Sponsored ads (`ads.*`) are untouched.

Screenshots (sample people and numbers, the real members area in the test
harness `e2e/harness/official`, made by `scripts/e2e/official-screenshots.sh`):

| | Desktop (1440) | Mobile (390) |
|---|---|---|
| Welcome post at the top of Home | `official/home-welcome-desktop.png` | `official/home-welcome-mobile.png` |
| Official badge on the profile | `official/profile-badge-desktop.png` | `official/profile-badge-mobile.png` |
| Control Center panel | `official/control-panel-desktop.png` | `official/control-panel-mobile.png` |

## 1. Design

**Three distribution types, kept apart.**

| Type | Where it appears | Order |
|---|---|---|
| Organic | Home: the member's own and followed creators' posts, unseen Clique posts first | Newest first (unchanged) |
| Official | A labelled **From Splitpost** space above the feed, at most 3 items | Welcome first, then newest delivery. Never by popularity |
| Sponsored | The existing labelled ad slot | Unchanged |

Home's feed function (`app_feed_items_page`) now leaves out posts by the
official account (also when someone you follow reposts one), so official
content never takes a place in the chronological feed or in Clique-first.
Official items come only from `app_official_feed`, rendered by `OfficialSlot`
(`src/app/official.tsx`) with a "From Splitpost" heading, an **Official** badge
and a Dismiss button. Official posts are ordinary posts otherwise: they open,
can be liked, commented on, saved, shared, reported, and are on the official
profile.

**The account.** One account, `@splitpost`, display name "Splitpost", the app
icon (`public/media/brand/icon-192.png`) as its picture, and an **Official**
badge (`OfficialBadge`, `src/app/officialContext.tsx`) beside its name on posts,
the welcome post and the profile. The badge comes only from the server
(`app_official_account`); a name or a picture can never make anyone official.
The official profile offers Follow/Unfollow only: the account is not a
creator, so it cannot be added to a Clique or supported (refused by the
database as well).

**Onboarding.** Steps 3 and 4 of first-time setup say: "You'll follow
Splitpost for updates; you can unfollow any time." When the member saves or
skips setup for the first time, `app_set_profile_details` follows the
official account (recorded in `social.official_auto_follows`, so automatic
follows are told apart from intentional ones) and delivers the welcome post.
Step 5 shows the Splitpost card with an Unfollow button straight away.
Unfollowing works as for anyone and opts the member out of official items;
following again works too. Existing members are not followed automatically.

**The welcome post.** Written once by the setup with the founder-approved
principles (Discover, Connect, Create, Contribute, Earn, word for word). Home
renders it as a card listing the five principles with a **Take the app tour**
button (`useTour().start()`; `tour.tsx` is not edited), **Open the post** and
**Dismiss**.

**The welcome rule (and every official item):** an item stays at the top of
Home until the member dismisses it or **14 days after it was delivered**,
whichever is first. After that it is only on the official profile. The rule
is enforced by the server (`app_official_feed`), so it is the same on every
device.

**Control Center** (`OfficialPanel` in `src/app/control.tsx`, linked as
"Official announcements"): the account with followers, automatic follows and
eligible members; a composer (text, photo or video through the existing
upload pipeline: the founder uploads with their own account exactly as for a
normal post); the audience (everyone who follows Splitpost, or a selected
audience by cohort, membership age and whether setup is complete) with a live
"Reaches N members now"; "Make this the welcome post" when there is none;
the list of official posts with audience, recipients, dismissals, Edit and
Withdraw (with a recorded reason); and the recorded actions. Counts only: the
panel never shows who received or dismissed anything.

## 2. Security model

* **Account creation (decision).** The migration creates **no auth user and
  no profile**. Inserting auth users in a migration would put an
  environment-specific identity (and a credential) into a shared file and
  would run on every environment the migration reaches. Instead the founder
  creates the account and runs an **owner-only, recorded setup function**
  (`ops.setup_official_account`). Until then nothing happens anywhere: no
  account, no follows, no slot, publishing refuses with
  `official_not_set_up`.
* `ops.setup_official_account(user, actor)`: no role can call it (`public`,
  `anon`, `authenticated` and `service_role` are all revoked), so it runs only
  as the database owner in the SQL Editor. It refuses an account that is
  unconfirmed, has no profile, is or was a pilot member, or has any activity
  (posts, comments, follows, Clique, points, registrations), an actor label
  containing an email address, and a second official account. It names the
  account, disables its sign-in (`auth.users.banned_until`, where Supabase
  Auth has the column), publishes the welcome post once, and records
  `account_set_up` (a rerun records `account_refreshed` and changes nothing
  else).
* **The designation can't be obtained by members.** `social.official_account`
  is a one-row table with row level security, no member privileges, and only
  the setup writes it (check 041 searches every function). The official
  account is never a pilot member: a trigger refuses any `ops.member_access`
  row for it, so even signed in it is refused by every member function
  (`no_pilot_access`) and can't post outside the founder's recorded path.
  Members see it through a separate branch of `social.visible_members` and
  `social.listed_members` (blocks and suspensions apply; the member branch is
  unchanged, so the pilot-membership audit still holds).
* **Impersonation.** A trigger on `public.profiles` refuses, for everyone but
  the official account, a username or display name that reads as "splitpost"
  after lower-casing, mapping look-alike characters (0 1 3 4 5 7 $ @ ! |) and
  dropping everything but letters (`splitpost_official`, `Spl1t P0st`,
  `the.splitpost.team`). Existing names are only checked when changed. The
  app gives the same answer before sending (`usernameProblem`,
  `displayNameProblem`). `official` was already a reserved username.
* **Founder-only publishing.** `app_founder_official_publish`, `_edit`,
  `_withdraw`, `_status` and `_audience_count` all start with
  `social.current_founder()` (the founder cohort with active membership).
  Publishing is idempotent per request id, limited to 20 a day, and media must
  be the founder's own stored upload (a member's upload is refused).
* **Approved audiences only.** `social.official_audience_valid` accepts only
  the keys `cohorts` (founder, creator, fan, tester), `min_member_days`,
  `max_member_days` and `onboarding` (complete or incomplete); anything else
  (interests, topics, identity, activity, beliefs, location) is refused with
  `invalid_audience`. Eligible members: active, unexpired, not suspended, and
  following the official account. Delivery is a snapshot at publishing.

## 3. Audit

`ops.official_actions` (append-only: update, delete and truncate are refused)
records every setup, publish, edit and withdrawal with the founder's account,
the kind, media kind, the audience criteria and the recipient count, and the
withdrawal reason. Edits also keep the earlier text in `social.post_edits`.
Withdrawal deletes the post everywhere (profile, slots, post page) through
the normal deletion path, so the deletion register and media cleanup apply.

## 4. Exclusions (official activity never counts)

| Where | How |
|---|---|
| Connection Points, referrals | A trigger on `sim.points_ledger` drops any award (never a reversal) whose member or creator is the official account. Liking, commenting on, saving, reposting and sharing official posts award nothing; the automatic follow does not qualify a referral (the referral waits for the referred member's first genuine follow, as before). |
| Qualification (`sim.goal_values`) | Reads the ledger (above), Cliques (the official account can't be in one) and eligible members (it is never a member). |
| North Star (`ops.connections`) | Pairs involving the official account are left out (so also creator and contribution insights). |
| Founder overview | Activation, follows (7 days, by source), posts, creators posting and meaningful comments leave the official account out; official figures are reported apart under `official`. Members, scorecard and activation denominators read memberships, which the official account never holds. |
| Activation | Follows of the official account never count towards "follows three creators" or the previous consumer metric. |
| Advertising revenue (SP-UX-004 acceptance, 20261227000000) | No content ad is served on an official post (`app_ad_for`), so no content impression ever names the official account as the creator when the founder attributes campaign revenue. A trigger on `sim.revenue_entries` refuses any simulated revenue entry whose creator is the official account (`official_not_a_creator`): the founder's manual entry, campaign attribution and corrections alike. Feed ads, members' posts, the caps and every split are unchanged. |

`analytics.events` keeps recording official activity with its account ids
(as it does for every account); nothing computes metrics from it today. If a
report is built on it later, it should filter `social.official_account`.

### Acceptance refinements (20261227000000)

After the founder's staging review: the official account must not create
financial expectations or take part in member reward allocations (the
revenue safeguards above), and it carries a system-controlled bio and link in
bio. `ops.setup_official_account` now also sets (through the server-only
helper `social.set_official_bio_and_link`), for the official account
only, the bio "Don't just post. Get your split. Discover. Connect. Create.
Contribute. Earn." and the link `https://splitpost.ca` (first-time setup is
not marked done); the migration applies the same to an official account
already set up, so staging needs no rerun. Members read them through
`app_member_details` and `app_member_website`, like any profile. Held from
member Production with 20261225000000. Tests:
`supabase/tests-local/370_official_refinements.sql`,
`supabase/tests/043_official_refinements.sql`; rollback
`scripts/db/staging-rollback-official-refinements.sql` (phrase
`REMOVE STAGING OFFICIAL REFINEMENTS`, run before the official account's own
rollback) with `scripts/db/rollback-official-refinements-test.sh`.

## 5. Tests

* `supabase/tests-local/360_official_account.sql` (behaviour, throwaway
  databases): before setup nothing happens; setup refusals and owner-only
  privilege; one account; reserved names; no membership, no member functions
  as the official account; onboarding follow and welcome delivery, once; no
  points, no referral; liking, commenting, saving, reposting, sharing and
  opening official posts leave the ledger, `sim.goal_values`, the founder
  overview's organic figures, activation, the scorecard and the North Star
  unchanged (with a positive control: a creator's post still awards, the
  genuine follow qualifies the referral); Home organic; no Clique or Support;
  founder-only publishing, audiences (sensitive keys refused), counts,
  retries, photos through the pipeline; edit, withdraw, dismiss, the 14-day
  rule; unfollow, report and block; counts-only status; append-only audit;
  visitors refused. Removing the ledger guard, the overview exclusions or the North Star exclusion was checked to make it fail.
* `supabase/tests/041_official_account.sql` (read-only, staging-safe): private
  tables, the singleton, owner-only setup, only the setup writes the record,
  no membership, the guards present and enabled, the view branches, the
  reserved-name rule, approved audiences, Home and the North Star, founder and
  member checks, recording.
* Registries: 005, 011, the member surface audit, 070 counts, members checks.
* `scripts/db/staging-rollback-official-account.sql` with
  `scripts/db/rollback-official-account-test.sh` (in `rollback-test.sh` and the
  integration test's rollback order). The restored definitions were checked to
  be identical to those before the migration.
* `src/app/official.test.tsx`: badge, welcome post (principles, tour, dismiss),
  disclosure, unfollow, profile actions, Control Center panel (audience,
  counts, publish, withdraw with a reason).
* Browser journeys: unchanged, because the local stack they use never sets the
  official account up (nothing changes until it is). The screenshot harness
  exercises the real pages.

## 6. Staging setup (founder)

After the migration is applied to staging:

1. Supabase dashboard (staging) > Authentication > Users > Add user: an email
   used only for Splitpost's official account, a long random password you
   don't keep, **Auto Confirm User** on. Copy the user's id.
2. SQL Editor (staging), as the owner:
   `select ops.setup_official_account('<user id>', 'founder');`
   It returns the welcome post's id. Check: `select action, occurred_at from
   ops.official_actions order by id;` shows `published` and `account_set_up`.
3. Do **not** grant the account membership (it is refused anyway).
4. In the app, Control Center > Official announcements shows the account. New
   members who finish setup from now on follow it and see the welcome post.
   To reach existing members, publish an announcement (they receive it only
   if they follow Splitpost).

Rollback (staging only): `scripts/db/staging-rollback-official-account.sql`
(check, then apply with `REMOVE STAGING OFFICIAL ACCOUNT`). It restores the
earlier definitions and removes the official records; the account's auth
user, profile, posts and follows stay but are invisible (delete the user in
the dashboard if wanted).

## 7. Decisions for the founder

1. **Unfollow opts out of official items.** Announcements go only to members
   who follow Splitpost (new members do, automatically). Platform notices
   that every member must see regardless (for example policy changes) would
   need a separate, mandatory notice channel; not built.
2. **Display names containing "splitpost"** are refused for everyone else (for
   example "Splitpost fan Jane"). Narrower or wider rules are a one-line change.
3. **14-day window** for the welcome post and announcements.
4. **Existing members** are not followed automatically; only new members
   finishing setup.
5. **Member Production**: the migration stays held until you release it.
