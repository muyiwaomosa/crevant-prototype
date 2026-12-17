# SP-PRODUCT-004: your own posts on Home (backend change)

Status: built for Staging, behind the switch `home_own_posts` (created off). Held from member Production until a separate release approval.

## Why

The founder's correction of December 13, 2026: a member's original posts and takes should appear in their own chronological Home feed like every other eligible post. That has to hold whatever device or browser session they use and however long ago they posted.

The first Phase 1 build (PR 310) showed a just-published post on Home from the publishing tab only. It kept the ids in session storage, for 24 hours, at most 10. That kept the backend unchanged, but it couldn't work across devices. This change moves the decision to the server and removes those limits.

## What changes

Migration `20270127700000_sp004_home_own_posts.sql`:

1. **Switch** `home_own_posts`, created off. Off means Home is exactly as before: it never shows the member's own posts (UX-43).
2. **`public.app_home_feed_page`**: with the switch on and the default list (`all`), it also returns the member's own original posts and takes, at their publishing time. Ordering and paging stay on `(activity_at, id)` alongside everything else, so pagination works unchanged.
   - Each post appears once: own posts come only from the new branch, and every other branch still leaves them out.
   - The member's reposts are still never a source.
   - Following and My Clique don't change.
   - Deleted, moderator-hidden (`hidden_at` sets `deleted_at`) and official-account posts are left out, as everywhere else.
3. **`public.app_home_page`**: the rows and order are still exactly `app_home_feed_page`'s. The member's own posts are never recorded as served (`analytics.home_served`) and never counted in the suggestion share. The SP-UX-002 v1.3 Home measurement keeps measuring relationship rows only.
4. **`public.app_features`** names `home_own_posts`.

No new call, no new argument and no change to the answer's shape. The app on member Production keeps working with or without the migration.

## Rewards and views

Nothing here reads or writes points, rewards, views, balances, awards or ledgers. Viewing your own post can't earn anything, because each earning and view path refuses the member's own posts on its own:

- `app_mark_viewed`
- reading sessions
- video sessions
- loyalty
- takes

The local test also proves that loading Home writes no ledger row and no view.

## The app

- Home trusts the server's list. While `home_own_posts` is on, own rows from the server are shown. While it's off, the app still drops them defensively (UX-43's safeguard is kept).
- The session store is now just a bridge for immediate feedback. It has no age or count limit.
  - It holds the ids the server confirmed in this tab until Home's own list includes them (`settlePublished`).
  - Each post is read back from the server before it's shown, so a deleted one never comes back.
  - A full page only takes bridged posts at least as new as its last row.
- Founder control panel: "Your posts on Home".

## Tests

- `supabase/tests-local/930_sp004_home_own_posts.sql` (11 checks):
  - the switch is created off;
  - off is unchanged;
  - on places own posts among followed posts by time, whatever their age;
  - own rows are marked `is_mine`;
  - deleted and hidden posts stay out;
  - reposts are never a source;
  - Following and My Clique are unchanged;
  - paging two at a time gives the same list, once each;
  - measurement records followed posts only;
  - no ledger rows or views are written;
  - viewing your own post records nothing.
- `supabase/tests/111_sp004_home_own_posts.sql`: the Staging-safe read-only check. It's also listed in `supabase/members-checks.txt`.
- `scripts/db/rollback-sp004-home-own-posts-test.sh` (17 checks): the rollback refuses in the unsafe cases. Otherwise it restores `app_features`, `app_home_feed_page` and `app_home_page` exactly and keeps every record.
- App tests:
  - switch on: own posts from the server are shown once and the bridge settles;
  - switch off: the defensive drop still works;
  - unit tests for the store with no limits.

## Turning it on in Staging

Founder control panel, "Your posts on Home", with a reason. Switching it off again puts Home back exactly as before.

## Rollback

- Everyday: turn the switch off.
- Full removal on Staging: `scripts/db/staging-rollback-sp004-home-own-posts.sql`. It refuses once the switch has been changed, because the switch history is kept. In that case, turn the switch off instead.
