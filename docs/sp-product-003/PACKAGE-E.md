# SP-PRODUCT-003 v3.1 Package E: the Activity Centre (Staging)

Migration `20270127300000_pkge_activity.sql`, held from member Production until a separate release approval.
Everything new sits behind one switch, `activity_centre`, created off. Off, there is no bell and `/app/activity` is not
found; nothing below can be read or written.

## What it changes

* **A bell in the header**, beside Settings, on phones and desktop. Its count is what others did since the member last
  opened Notifications, plus comments since then in conversations they follow on other members' posts that
  Notifications does not already list (Package D). Each thing counts once, and opening Notifications clears the whole
  count; a conversation's own unread count still clears only when it is read. It shows 99+ beyond 99. (Corrected by
  20270127500000 after Staging acceptance run #28, E1: before it, a comment on the member's own post counted twice and
  opening Notifications left 1 on the bell.)
* **The count reuses the members area's 60 second background refresh** (`useBackgroundRefresh` in
  `src/app/connection.tsx`, the same timing the Connection Score has always used: every 60 seconds while the page is
  visible, and when the member comes back, at most every 20 seconds). No email, push or paid notification service.
* **Three tabs at `/app/activity`:**
  * **Notifications:** likes, comments, reposts and takes on the member's posts, replies to their comments, new
    followers and @mentions, newest first, each linking to the post, comment or profile. New ones are marked; opening
    the tab marks Notifications seen. A reward summary at the top shows today's Connection Points from the member's
    existing points activity (no money figure) and links to My Split.
  * **Conversations:** the discussions the member follows (their own posts, ones they commented in, ones they chose to
    follow), unread first, each with Continue or its unread count, and their five most recent comments.
  * **My Activity:** the member's own comments, takes, reposts, likes and saves, each on the post it was on.
* **What is left out:** the member's own actions in Notifications, blocked and suspended members (both ways), deleted
  posts and comments, comments the post's creator hid, and conversations the member muted. Everything covers the last
  90 days.

## Mentions

There was no mention feature before. Package E counts an @mention when a post or comment contains `@username` as a
whole word (so `x@ana` and `@ana_b` are not mentions of `ana`). Nothing is stored and nothing is sent: the mention
shows only in the mentioned member's Notifications.

## What it does not change

* No earning rule, balance, award, ledger or payment. The reward summary only reads what My Split already reads.
* No existing function, table or screen is changed. The only new record is `social.activity_seen` (when each member
  last opened Notifications).

## Tests

* `supabase/tests-local/890_pkge_activity.sql`: off by default; one notification of each kind; never one's own or a
  blocked member's; new since last opened and the bell's counts; muted conversations and hidden comments left out;
  paging and limits; My Activity; reading changes nothing live.
* `supabase/tests/107_pkge_activity.sql`: Staging safe catalog check.
* `scripts/db/rollback-pkge-activity-test.sh`: the Staging rollback (`REMOVE STAGING PACKAGE E`), 15 checks.
* `src/app/api.pkge.test.ts`, `src/app/packageE.test.tsx`: the calls and their fallbacks, the bell (counts, 99+,
  the 60 second refresh), each tab, paging and keyboard tabs.

## The bell correction (20270127500000)

`social.bell_unread_after` counts unread comments in one followed conversation after a time, as
`social.conversation_unread` does, less replies to the member's own comments and comments that @mention them.
`app_activity_summary` sums it over followed conversations on other members' posts, from when Notifications was last
opened. The app clears both parts of the count when Notifications opens. Nothing is written. Tested by
`supabase/tests-local/910_pkge_bell_count.sql` (fails on the earlier function with `{"new": 1, "unread_replies": 1}`),
the Staging check `supabase/tests/109_pkge_bell_count.sql`, the bell test in `src/app/packageE.test.tsx` and the B to F
acceptance's E rows. Staging rollback: `scripts/db/staging-rollback-pkge-bell-count.sql` (phrase
`REMOVE STAGING PACKAGE E BELL FIX`), tested by `scripts/db/rollback-pkge-bell-count-test.sh`. Held from member
Production with Package E.

## Founder acceptance on Staging

1. Deploy the database (`Deploy database to staging`, branch `staging`, mode `apply`, then `check`).
2. With `activity_centre` off: no bell in the header; `/app/activity` shows not found.
3. Turn on `activity_centre`. From a second account, like, comment on, repost and add a take on a post of the first
   account, follow it, and mention it (`@username`) in a post. Within a minute, the first account's bell shows the count.
4. Open the bell: each appears under Notifications in words, newest first, marked New, and each opens the right post,
   comment or profile. The bell's count clears.
5. With `conversations` on, reply to a comment of the first account: the bell counts it; Conversations lists the
   discussion with its unread replies first.
6. My Activity lists the second account's own likes, comments, reposts, takes and saves.
7. Mute a conversation or hide a comment (Package D): it leaves Notifications.
8. Turn `activity_centre` off again at any time from the Control Center; the bell goes away.
