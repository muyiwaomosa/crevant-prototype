# UX-42 Direct messaging: architecture and decisions

SP-UX-002 workstream 5, December 2, 2026. Branch `claude/sp-ux-002-dm` (from
`claude/sp-ux-002-impl` 97c582e). Builds on the read-only assessment
(`docs/sp-ux-002/direct-messaging-assessment.md` and SP-UX-002 section 5b on
`claude/sp-ux-002-assessment`) and on the founder's requirement that messages
are delivered in **real time**.

**Status.** Design for founder review plus a migration built **inactive**:
`supabase/migrations/20261231930000_direct_messages.sql` creates the
`direct_messages` switch **off**. Nothing here launches messaging, publishes a
privacy notice, or changes staging or Production. Launch, notice publication
and every Production change are the founder's (section 6).

## 1. Who may message whom (permission model)

### 1.1 Options compared

| Option | Rule | For creators bringing communities | Spam and harassment exposure | Rules a member must learn |
|---|---|---|---|---|
| A. Mutual follows only | Both follow each other | Fans can never reach a creator who has not followed them back | Lowest | One, but it blocks the main use |
| B. Open | Any member to any member | Fans reach creators | Highest: the most visible accounts get the most unwanted messages | One |
| C. Assessment proposal | Mutual follow or same Clique goes straight in; everyone else is a request | Good | Low | Three (mutual, Clique in either direction, request) |
| **D. Recipient's follow (recommended)** | **If the recipient follows you, your message goes straight to their inbox; otherwise it arrives as a message request they accept or decline** | Good: fans reach creators through requests, creators reach fans who follow them directly | Low: only people the recipient chose to follow reach them without a request | **One rule, based only on the recipient's own choice** |

**Recommendation: D.** It is simpler than C and safer: consent comes only from
what the *recipient* did (they followed you), never from what the sender did.
In C a fan who adds a creator to their own Clique would reach that creator
directly, which is the sender's choice, not the creator's. The Clique needs no
separate rule in D because a Clique always sits on top of a follow.

### 1.2 The full rule set (as built)

* **Members only, adults only:** both accounts have active pilot membership, a
  complete profile and accepted the current documents (the existing
  `social.current_member()` and `social.visible_members` rules).
* **"Who can message me"** (one setting): *Everyone* (default: people you
  follow go straight in, others as requests), *People I follow* (no requests),
  *No one*. A conversation already open stays open when the setting changes;
  the member can block or mute it.
* **Requests:** one per pair. The recipient sees the sender's profile and the
  first message only, and can **Accept**, **Decline** or **Block**. Replying is
  accepting. **Decline is silent**: the sender keeps seeing "Request sent" and
  cannot send another for 30 days (then the request is erased). An unanswered
  request expires after 30 days. If the recipient later follows the sender, the
  sender's next message opens the conversation.
* **No link in a first request**, and no links at all from accounts under 72
  hours old. Links are shown as plain text, never clickable, never previewed.
* **Blocking** (existing `app_block`): ends messaging both ways at once; the
  conversation disappears for both; no request is possible. Unblocking shows
  the conversation again; nothing sent while blocked exists, because sending
  is refused.
* **Reporting:** any message from the other member, with the existing reasons,
  into the existing moderation queue (section 3.4).
* **Standing:** a suspended member can read and delete but not send; a
  restricted member can keep talking in open conversations but cannot start
  new requests (founder decision D5). Suspended members are not reachable.
* **Rate limits:** 30 messages a minute and 300 an hour; 10 new requests a day
  (3 for accounts under 72 hours); a member with 5 requests declined in 7 days
  cannot send requests for 7 days. Refusals read "Please slow down and try
  again later." Reports: as today (10 an hour, 30 a day).

## 2. Real-time delivery

### 2.1 Options compared

| | Supabase Realtime **postgres_changes** | Supabase Realtime **Broadcast, private channels** (recommended) | **Polling** (assessment's plan) |
|---|---|---|---|
| How it works | Clients subscribe to row changes of `msg.messages`; Realtime checks each change against the subscriber's RLS | The send function, in the same transaction, emits a small signal to the recipient's private channel `dm:<member id>`; the client then reads the new messages through the normal `app_dm_thread` function | The client calls `app_dm_thread` / `app_dm_state` every 5, 15 or 60 s |
| Authorization | Needs `SELECT` on the message tables for `authenticated` plus RLS policies, and the tables in the `supabase_realtime` publication. **Breaks the repository rule** (and the member surface audit) that members reach no table except their own profile row; deletes are not filtered by RLS | One RLS policy on `realtime.messages` lets a member join **only** their own topic, only while the switch is on, through `public.app_dm_can_listen` (owner-run, membership checked). Clients cannot broadcast (no insert policy). Message content never leaves the definer functions | Unchanged: every read through owner-run functions |
| What crosses Realtime | Full message rows (bodies) | **No content**: `{conversation_id}` only | Nothing |
| Privacy | Bodies flow through the Realtime service and its logs | Signals are stored in `realtime.messages` for Supabase's short retention (days) **without any content**, so no second copy of a message escapes the deletion path | Best |
| Cost on the current plan (Pro organization; staging also in Pro since Nov 26) | Each change is checked once per subscriber, so database load grows with subscribers; same connection and message quotas | Included quotas, as published by Supabase (verify on the billing page before launch): Pro about 500 concurrent connections and 5 million messages a month, then about $10 per 1,000 connections and $2.50 per million messages; the spend cap stops usage at the quota instead of billing. Pilot scale (hundreds of members, a few thousand messages a day) is far inside: **$0 extra** | No Realtime cost, but steady load: 100 open threads polling every 5 s is 20 requests a second while idle |
| Latency | Sub-second | Sub-second signal plus one function call (about 100 to 300 ms) | Up to the poll interval (5 s in a thread, 60 s for the badge). **Does not meet "real time"** |
| Reliability | Change events are dropped silently on reconnect gaps; scales poorly with RLS | Best-effort delivery: a signal can be missed during a reconnect. Covered by catch-up reads (below), so nothing is lost; the signal only says "look now" | Robust and simple |

**Recommendation: Broadcast with private channels, signal only, with a
polling fallback.**

* The database is the only source of truth. The signal carries the
  conversation id and nothing else; the client fetches with
  `app_dm_thread(p_after => last seen)`, which applies every rule (membership,
  block, switch) at read time.
* The signal is emitted by `msg.signal` inside `app_dm_send`, `app_dm_accept`,
  `app_dm_unsend`, `app_dm_mark_read` and the moderator removal, never by a
  trigger (the hard exclusion "no triggers on msg tables" holds). It calls
  `realtime.send(payload, 'dm', 'dm:<member>', private => true)` only where
  the function exists, and a Realtime failure never fails the send. Because
  it is written in the sending transaction, a rolled-back send emits nothing.
* **Fallback:** while the channel is not `SUBSCRIBED` (error, timeout,
  closed, quota reached, Realtime disabled), the client polls at the
  assessment's cadence (5 s open thread, 15 s inbox, 60 s badge, paused while
  the tab is hidden). On every (re)subscribe and on tab focus it does one
  catch-up read. So delivery degrades to "within 5 s", never to "lost".
* **Production prerequisites (founder):** Realtime setting "Allow public
  access" turned **off** (private channels only); confirm the quotas on the
  billing page. Local integration runs exclude the Realtime container, so the
  migration creates the `realtime.messages` policy only where that table
  exists.

## 3. Data model, retention, deletion, moderation, privacy

### 3.1 Data model (schema `msg`, private, RLS on every table, no grants to `anon` or `authenticated`)

| Table | Holds | Deleted with an account |
|---|---|---|
| `msg.settings` | Who can message me | Cascades |
| `msg.conversations` | The pair (`member_lo < member_hi`, unique), status `request / active / declined`, who requested, times | The deleted member's slot becomes empty ("Deleted account"); the conversation goes when both are empty |
| `msg.participants` | Per member: last read, muted, cleared before | Cascades |
| `msg.messages` | Sender, body (1 to 2,000 characters, no control characters except new lines), sent time, unsent or removed time, client id for safe retries | **The deleted member's messages cascade** |
| `msg.hidden_messages` | "Delete for me" per message | Cascades |
| `msg.report_context` | The reported message and up to 10 earlier ones, for a report | Kept like other report snapshots (reporter and owner links cleared), erased with the report's data at 90 days after resolution unless on legal hold |

No column holds a count of messages for anyone, and no function returns
message totals (aggregate counts are founder decision D7, recommended none).

### 3.2 Retention

| Data | Kept |
|---|---|
| Messages | Until the sender unsends (15 minutes), a moderator removes it, both members have deleted it for themselves, or the sender's account is deleted |
| Unsent or removed messages | A placeholder with no text ("Message removed") |
| Requests unanswered | 30 days, then erased with their message |
| Declined requests | 30 days (the re-request cooldown), then erased |
| Report context | As every report: 90 days after resolution, longer only under a recorded legal hold |
| Realtime signals | Supabase's Realtime retention (days); ids only, no content |

`msg.purge_expired()` erases what is due; `app_dm_send` runs it, and the
service key may run it on a schedule (founder decision D8).

### 3.3 Deletion and the privacy request flow

* **Account deletion** (`app_founder_delete_member` on a deletion request,
  `ops.member_requests`): deleting the `auth.users` row cascades the member's
  messages, settings, participation and "deleted for me" rows. The existing
  deletion register row (`kind = 'account'`) already makes a restore
  re-delete the account, which cascades the messages again, so **no new
  register kind is needed for account deletion**.
* **Gap to close before launch (D9):** an *unsend*, a moderator removal or a
  purge after the last backup would come back after a restore, because the
  register has no `message` kind. Adding it changes the post-media drain
  (`supabase/functions/post-media/handler.ts` accepts only account, post and
  comment), the recovery converter and check 032, which means an Edge
  Function deployment to Production. Recommended before launch, as its own
  reviewed change.
* **Access requests** (a copy of my data): `msg.member_export(member)` returns
  the member's setting and every conversation with the other member shown by
  username only (or "Deleted account"), with the messages they sent and
  received. Server only; the founder runs it in the SQL editor when answering
  an access request, as with the rest of the copy.
* **The deletion consequences screen** should add "your private messages"
  (copy change only; the server already deletes them).

### 3.4 Moderation and reporting (existing governance)

* `app_dm_report(message, reason, details)` writes an ordinary
  `ops.content_reports` row (`target_type` widened to include `message`), so
  the existing queue, priority, one-open-report rule, rate limits, 90-day
  purge and legal hold all apply. The row's own `snapshot` holds **no message
  text**; the text and its context go to `msg.report_context`.
* Moderators read that context only through `app_mod_message_report(report)`,
  and **every opening is logged** in `ops.moderation_actions` as
  `viewed_message_report`. No moderator or founder function browses
  conversations.
* `app_mod_remove_message(report, note)` replaces the message with "Message
  removed" for both members and resolves its open reports (logged as `hide`).
  Enforcement uses the existing ladder (`app_mod_enforce` on the sender) with
  its notices and appeals. A removal itself sends no notice and is not
  appealable in this version (D6). The existing hide and restore functions
  refuse message reports without changing anything; dismiss works as for any
  report.
* Blocking reuses `social.blocks` unchanged; no change to `app_block`.
* **Hard exclusions, tested in check 059:** no trigger on any `msg` table; no
  points (`sim`), Discover, advertising (`ads`) or analytics function
  references `msg`; nothing in `msg` is callable by members.

### 3.5 What the privacy notice would need to say

> **UNPUBLISHED DRAFT. Not approved, not in force, not for members.** For the
> founder's v1.1 review only; publication is founder-reserved (D2).

* Section 2, What we collect: "**Private messages:** messages you send and
  receive, message requests, your 'Who can message me' setting, and when each
  message was sent and read."
* Section 3, How we use it: "Private messages are used only to deliver them to
  the people in the conversation, to keep Splitpost safe when a message is
  reported, and to answer your privacy requests. They never earn Connection
  Points, never affect what Discover shows, and are never used for
  advertising."
* Section 5, Who can see what: "A private message is visible only to the
  people in the conversation. Splitpost staff don't read messages; a moderator
  sees a message only when someone reports it, together with up to 10 earlier
  messages for context, and each viewing is recorded. Messages are encrypted
  when stored and sent, but they are **not end-to-end encrypted**. When a new
  message arrives, our provider's real-time service passes a notice with no
  message text to your open app."
* Section 6, Service providers: Supabase's real-time service, same region and
  terms as the database.
* Section 10 table: "Private messages | Until you unsend them (within 15
  minutes), both of you delete them, or the sender's account is deleted" and
  "Message requests not answered or declined | Erased after 30 days" and
  "Copies of reported messages | As other reports: 90 days after resolution".
* Section 10 text: "When you delete your account we also delete the private
  messages you sent; messages others sent you stay with them, shown as from a
  deleted account."
* Community Standards and Terms: the lines proposed in the assessment
  (section 4), with "Message people who follow you; others receive a request."

## 4. What was built (inactive)

Migration `20261231930000_direct_messages.sql`, switch `direct_messages`
**off**. Every member function except `app_dm_state` and `app_dm_can_listen`
refuses (`not_available`) while it is off; those two answer "off". Member
functions: `app_dm_state`, `app_dm_inbox`, `app_dm_thread`, `app_dm_send`,
`app_dm_accept`, `app_dm_decline`, `app_dm_mark_read`, `app_dm_mute`,
`app_dm_delete_for_me`, `app_dm_clear`, `app_dm_unsend`, `app_dm_set_who`,
`app_dm_report`, `app_dm_can_listen`; moderators: `app_mod_message_report`,
`app_mod_remove_message`. All owner-run with an empty search path, members
only, never `anon`. Checks, behaviour tests, a staging rollback and the
repository lists are in the same branch. No client screens are included; a
UI stays hidden while the switch is off.

## 5. Acceptance (staging, accounts A, B, C; A follows B; C follows A only)

1. Switch off: no entry point; every `app_dm_*` refuses or answers "off".
2. B messages A: straight to A's inbox (A follows B); A's open thread shows it
   within a second; with Realtime blocked, within 5 s.
3. C messages A: A has no follow of C, so it is a request; C cannot send a
   second; decline is silent; accept opens it both ways.
4. A third member cannot read, list or infer any A to B message.
5. Block ends messaging both ways and hides the conversation.
6. Report, moderator opening logged, removal, purge at 90 days.
7. Unsend within 15 minutes for both; delete for me only for me.
8. Account deletion removes the member's messages; reconciliation passes.
9. Points, Discover, ads and analytics unchanged by a messaging journey.

## 6. Founder-reserved decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | **Launch**: turning `direct_messages` on (Control Center switch, reason recorded), on staging and on Production | After acceptance and after D2; pilot week 3 or 4 |
| D2 | **Privacy notice v1.1, Standards and Terms lines** (section 3.5): approve and publish, with re-acceptance | Include in v1.1 so members accept once |
| D3 | Permission model | D, the recipient's follow (section 1) |
| D4 | Real-time transport | Broadcast with private channels, signal only, polling fallback; turn off Realtime "public access" on Production |
| D5 | Restricted members: may they keep messaging in open conversations? | Yes, but no new requests |
| D6 | Message removals: notify the sender and allow an appeal? | Not in this version; enforcement notices remain appealable |
| D7 | Aggregate message counts for the founder | None in the pilot |
| D8 | Scheduled purge (cron) on Production | Optional; sends already purge |
| D9 | Deletion register `message` kind (Edge Function deploy) | Before launch, as its own change |
| D10 | Applying `20261231930000` to staging and member Production (migration gates) | After review; it is independent of the held migrations |
| D11 | Limits: 2,000 characters, 15-minute unsend, 30-day request expiry, rate limits | As built |
