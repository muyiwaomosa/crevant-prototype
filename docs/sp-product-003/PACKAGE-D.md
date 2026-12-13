# SP-PRODUCT-003 v3.1 Package D: enhanced conversations (Staging)

Migration `20270127200000_pkgd_conversations.sql`, held from member Production until a separate release approval.
Everything new sits behind one switch, `conversations`, created off. Off, the post page shows comments exactly as
before; nothing below can be written.

## What it changes

* **Threaded comments and direct replies.** Reply under any comment. A thread shows on screen as a comment and its
  replies, each reply saying who it answers ("Replying to Ana"). Replies are ordinary comments, written through
  `app_add_comment` (the same text rules, the 60 an hour limit and request ids), with their place in the thread kept in
  `social.comment_replies`.
* **Follow and mute.** Each conversation has Follow and Mute. With no choice made, a member follows the conversations
  on their own posts and those they have commented in. Mute stops unread counts for that conversation.
* **Unread replies.** The post page says how many replies are new since the member last read it and marks each new
  one; opening the conversation marks it read. `app_my_conversations` lists the followed conversations with their
  unread counts for the Activity Centre (Package E).
* **Comment deep links.** Every comment has Link, which copies `/app/post/:id?comment=<id>`. Opening it brings that
  comment into view, highlighted.
* **Pinned comments.** The post's creator can pin one first comment (not a reply) to the top. A new pin replaces the
  old one.
* **Creator moderation.** The post's creator can hide someone else's comment on their post, together with its
  replies, and show it again. A hidden comment is seen only by the creator (marked "Hidden from others") and by its
  author (told "Hidden by the creator"). Nobody can reply into a hidden thread except the creator. Hiding unpins.
  Governance removal (`deleted_at`) and reports are unchanged.
* **Share a comment as a take.** With Reactions on, Share as your take opens Create with the comment quoted above the
  post it was written on. The take is a Package C reaction to that post (`app_create_comment_reaction` calls
  `app_create_reaction`): the same rules, one take per member per post, and the same attribution, to the post's
  creator. The comment's author is credited on the card. A deleted comment shows as no longer available, a hidden one
  as not available, and neither is shown.

Communities stay part of posts; there is no standalone community feature.

## What it does not change

* No earning rule, balance, award, ledger or payment. Replies earn exactly what a comment earns today (the same
  `meaningful_comment` recognition after posting), nothing more.
* `app_comments`, `app_add_comment` and `app_delete_comment` are untouched. Member Production keeps the flat list.
* No feed function is changed. Take cards read quoted comments in batches (`app_take_comments`, at most 100 a call)
  only where the server names `conversations`.

## Decisions for the founder's review

1. **Who gets the attribution when a comment is shared.** The take reacts to the post, so the 50/50 split in the pilot
   simulation is with the post's creator, as Package C records it. The comment's author is credited visibly but takes
   no share. If the founder wants the comment's author to share, the simulation needs a rule for three-way splits
   first.
2. **Sharing a comment uses the member's one take on that post.** This follows Package C's one take per member per
   original, which keeps duplicate reward prevention simple.
3. **A deleted first comment takes its replies off the page,** as a hidden one does. Replies are kept in the database
   and come back if a governance removal is reversed.

## Tests

* `supabase/tests-local/880_pkgd_conversations.sql`: off by default; threads, idempotency, same post only; follow,
  mute, none, defaults; unread counts and reading; the member's conversations; pins and hiding, who sees what, no reply
  into a hidden thread; blocks; sharing a comment as a take, its attribution and cards; nothing live changes.
* `supabase/tests/106_pkgd_conversations.sql`: Staging safe catalog check.
* `scripts/db/rollback-pkgd-conversations-test.sh`: the Staging rollback (`REMOVE STAGING PACKAGE D`), 20 checks.
* `src/app/api.pkgd.test.ts`, `src/app/packageD.test.tsx`: the calls and their fallbacks, threads, pins, hiding,
  follow and mute, replies, deep links, sharing, and the quoted comment cards.

## Founder acceptance on Staging

1. Deploy the database (`Deploy database to staging`, branch `staging`, mode `apply`, then `check`).
2. With `conversations` off, a post page shows comments as before.
3. Turn on `conversations`. On a post with comments, reply to a comment, then reply to that reply: both sit under the
   first comment, each naming who it answers.
4. As the post's creator, pin a comment (it moves to the top) and hide another (others no longer see it or its
   replies; its author is told). Show it again.
5. From a second account, Follow, then have the first account reply: the second account sees "1 new reply" and a New
   mark when it opens the post. Mute stops it.
6. Copy a comment's Link and open it: the page scrolls to that comment.
7. With Reactions also on, Share as your take on someone else's comment: the take quotes the comment, credits its
   author, and embeds the post.
8. Turn `conversations` off again at any time from the Control Center; comments stay, shown as a flat list.
