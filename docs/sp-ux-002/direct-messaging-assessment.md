# UX-42: Private direct messaging (assessment)

SP-UX-002 workstream 5, read-only assessment, December 1, 2026. Baseline:
Production `main` `e302159`, branch `claude/sp-ux-002-assessment`. Nothing
was changed: no app code, migration, database or setting.

**The founder's detailed messaging requirements did not reach this
assessment.** Section 2 is a **proposal** to reconcile with them item by item
before anything is built.

## 1. Classification

**New functional capability (class B + P + F, not a refinement).** Nothing
exists to extend:

* No messaging table or function in any of the 56 migrations: no
  `conversation`, `message` or `thread` objects in `social.*`, `ops.*` or
  `public.app_*`. "Conversation" appears only as comment copy
  (`src/app/boost.tsx`, `src/app/relationships.tsx`).
* `ops.content_reports.target_type` accepts only `post`, `profile`, `comment`
  (20261206 line 85), so a message can't be reported today.
* The privacy notice v1.0 (section 2) lists no private communications; it is a
  **new data category**.
* No realtime: the client uses no Supabase `channel()` or realtime
  subscription anywhere (`src/`); the only interval is the clock tick in
  `src/state/store.tsx`.

What it **reuses**: blocks (`social.blocks`, two-way), mutes, follows and
Clique, `ops.member_standing` / `ops.standing_guard` (suspensions), the
`social.rate_check` pattern, the moderation queue with snapshot, 90-day purge
and `legal_hold`, enforcements and appeals, the deletion register
(20261216), `ops.feature_switches` with `app_founder_set_switch` (reason
recorded), the member requests flow (`app_submit_member_request`) for access
and export, and the age gate (adults only, Terms section 5).

## 2. Minimum viable scope (proposal)

| Area | MVP proposal | Not in MVP |
|---|---|---|
| Form | 1:1 text-only between adult members | Groups, media, voice, reactions, edits |
| Who can start | **Recommended (option C):** mutual follow or same Clique (either direction) goes straight to the inbox; anyone else lands in **Message requests** | — |
| Requests | One pending request per pair; recipient sees sender profile and first message only; **Accept** (thread opens both ways), **Decline** (silent; sender can't re-request for 30 days), **Block** from the request | Request previews in notifications |
| Opt-out | Settings: "Who can message me": Everyone (requests) / People I follow back and my Clique / No one | Per-audience lists |
| Inbox | Conversation list (latest first), unread count per conversation and in total; tab **Requests** with count | Search, folders, pinning |
| Thread | Messages oldest to newest, paginated 50; sent time; "Sending / failed, retry" | Read receipts, typing indicators |
| Length | 1 to 2,000 characters; control characters refused (same regex as reports) | Rich text |
| Links | Shown as **plain text, not clickable, no preview**; first message of a request may not contain a link | Link previews, unfurling |
| Delete | **Delete for me** (hides from my view) and **Unsend within 15 minutes** (removes for both, replaced by "Message removed"); reported copies survive in the snapshot | Unlimited unsend |
| Mute | Mute a conversation (no unread badge contribution) | Snooze |
| Block | Existing block ends messaging both ways at once; thread hidden for both; no request possible | — |
| Report | Report a message (reasons as today) → existing queue with snapshot of that message plus up to 10 preceding messages in the thread | Report whole conversation |
| Notifications | **In-app unread badge only** on the header icon | Email, push |

**Why option C suits creators bringing communities:** creators arrive with
audiences who follow them but whom they may not follow back. Mutual-only
(option A) would cut fans off; open messaging (option B) invites spam to the
most visible accounts. Requests let fans reach a creator while the creator
controls the inbox; the "No one" setting covers creators who want none.

## 3. Security requirements

* **Access:** tables in a new `msg` schema, RLS enabled, all privileges
  revoked from `anon` and `authenticated`. Every read and write goes through
  `public.app_dm_*` security-definer functions (`set search_path = ''`,
  `auth.uid()` checked as participant, `authenticated` only, never `anon`),
  matching the 20261231400000 hardening rule. No service-role reads from the
  client; no view or table exposed through PostgREST.
* **Checks on send:** both accounts active and not suspended
  (`ops.member_standing`), not blocked either way, recipient setting allows
  it or an accepted conversation exists, switch on, rate limits.
* **Encryption:** encrypted at rest and in transit by the platform
  (Supabase). **Not end-to-end encrypted**; members must be told plainly.
* **Moderator access:** only through a report. The moderator sees the
  snapshot in the existing queue, never browses threads. No `app_mod_*` or
  founder function reads `msg.messages` directly. Each opening of a message
  report snapshot writes a row to `ops.moderation_actions` (action
  `viewed_message_report`). The founder Control Center gets no message
  browser; only aggregate counts if approved (section 5).
* **Abuse:** sends 30 a minute and 300 an hour per member; new requests 10 a
  day; accounts under 72 hours old: 3 requests a day and no links; a member
  with 5 declined or blocked requests in 7 days can't send requests for 7
  days (shown as "try again later").
* **Account deletion:** messages the member sent are deleted, their
  participant rows removed; the other member sees "Deleted account" and
  "Message removed". A register row (`kind = 'message'`, ids only) keeps a
  restore from bringing them back; reconciliation check 032 extended.
* **Retention (proposed):** messages kept while both accounts exist, until
  deleted by the sender; "delete for me" hidden rows purged when both sides
  have deleted. Reported snapshots: 90 days after resolution unless
  `legal_hold`. Requests declined or expired (30 days) are erased.
* **Data export:** messages a member sent and received are included in the
  privacy request answer (`app_submit_member_request`), with the other
  participant shown only by username.

## 4. Privacy and policy

**One acceptance round:** these lines join privacy notice **v1.1** and Rules
1.2 / Terms and Standards updates in the same re-acceptance, not a separate
round. Proposed exact lines:

* Section 2, What we collect, new paragraph: "**Private messages:** messages
  you send and receive, message requests, and your messaging settings, with
  the time of each."
* Section 3, How we use it: "Private messages are used only to deliver them
  to the people in the conversation, keep Splitpost safe when a message is
  reported, and answer your privacy requests. **They never earn Connection
  Points, never affect what Discover shows you or anyone else, and are never
  used for advertising.**"
* Section 5, Who can see what: "A private message is visible only to the
  people in the conversation. Splitpost staff don't read messages; a
  moderator sees a message only when someone reports it, together with up to
  10 earlier messages in that conversation for context, and that access is
  recorded. Messages are encrypted when stored and sent, but they are **not
  end-to-end encrypted**."
* Section 10 table, new row: "Private messages | Until you or the sender
  deletes them, or either account is deleted. A reported message's copy: 90
  days after the report is resolved (longer only under a recorded legal or
  safety hold)."
* Section 10 table, new row: "Message requests you declined or that expired |
  Erased after 30 days."

**Community Standards** section 2: "**Message** members who follow you back
or are in your Clique; others receive a request they can accept or decline.
Blocking someone stops messages both ways." Section 3: "Report a post,
comment, **private message** or profile." Section 1 already covers
harassment, spam and sexual content; add "unwanted repeated messaging" to
harassment. **Terms** section 6: "Send private messages. Don't use messages
to advertise, solicit payment or contact people who declined your request."

## 5. Hard exclusions, enforced technically

| Exclusion | Enforcement | Test |
|---|---|---|
| No Connection Points | No trigger of any kind on `msg.*` tables; `sim.award*` never references `msg` | Catalog test: `pg_trigger` on `msg.*` is empty; `pg_proc.prosrc` of every `sim.*` function has no `msg.` |
| No Discover influence | `app_discover*`, `app_discover_feed`, `app_discover_people` and the M4 affinity read never reference `msg` | Catalog test over those functions' `prosrc` and `pg_depend` |
| No advertising | `ads.*` functions never reference `msg` | Same catalog test over `ads.*` |
| No intelligence or analytics | No `events_*` trigger on `msg.*`; nothing writes to `analytics.*` | Catalog test; `analytics.events` unchanged after a messaging journey |
| Aggregate counts (founder decides) | If approved: one founder function returning daily totals of messages and active conversations, no member ids, small cells suppressed (below 5) | Function returns no identifiers |

Recommendation: collect **no** counts in the pilot unless the founder needs
one KPI; if so, daily totals only.

## 6. Implementation

**One migration** (next free timestamp after SP-UX-002 M4 and M5),
`direct_messages`:

* Tables: `msg.conversations` (pair key `least/greatest` unique, status
  `request|active|declined`, `requested_by`), `msg.participants` (last read
  message, muted, deleted-for-me cursor), `msg.messages` (body, created,
  `unsent_at`), `msg.settings` (who can message me), `msg.request_events`
  (declines, for the abuse limit).
* `ops.content_reports.target_type` gains `message`; snapshot built in
  `app_report` for that type; `ops.deletion_register.kind` gains `message`.
* Functions: `app_dm_inbox`, `app_dm_requests`, `app_dm_thread`, `app_dm_send`,
  `app_dm_accept`, `app_dm_decline`, `app_dm_mark_read`, `app_dm_mute`,
  `app_dm_delete_for_me`, `app_dm_unsend`, `app_dm_unread_count`,
  `app_dm_settings_get/set`; block function extended to close conversations.
* Switch `direct_messages` added to the `feature_switches` check, **off**,
  returned by `app_features`; every `app_dm_*` refuses while off.
* Tests: `supabase/tests/0xx_direct_messages.sql` (RLS denial for a third
  member, anon denied, definer-only, catalog exclusions, block, suspension,
  rate limits, deletion and register, report snapshot, purge).

**Client:** routes `/app/messages` (inbox with Requests tab),
`/app/messages/:id` (thread), request view, report sheet (reuses the existing
report sheet), Settings row "Who can message me". **Entry points (Cobalt
Signature):** a message icon in the header band, **first of the three**
utilities (Messages, Insights, Settings), with an unread badge; plus a
**Message** button on other members' profiles beside Follow. The bottom
navigation stays five items.

**Freshness:** **polling, not realtime.** While a thread is open, re-read
every 5 s (pause when the tab is hidden); inbox every 15 s while open; the
header badge every 60 s. No realtime is used today; adding it means
publication, realtime RLS and connection limits to secure and test. Polling
reuses the existing definer-function path. Realtime can come later.

**Effort:**

| Part | Days |
|---|---|
| Migration and SQL tests | 4 |
| Client screens, header icon, profile button, settings, polling | 5 |
| Moderation queue: message snapshot view and access logging | 1 |
| E2E journeys (accounts A, B, C: mutual, request accept and decline, block, report, unsend, deletion), axe | 2 |
| Policy lines, copy, staging and member Production apply | 1 |
| **Total** | **13 engineering days** (plus founder review) |

## 7. Pilot schedule impact

The calendar to Dec 23 has no slack: M, M2, M4 and possibly M5 gates,
packages G and Q on Dec 16, acceptance Dec 17 to 19, threats already flagged
in `docs/DELIVERY-TRACKER.md`. Thirteen days started Dec 2 finish about Dec
18, after the last migration gate (Dec 16) and in the middle of acceptance.
Adding it now would mean either a **fourth migration gate** in Dec 11 to 16
or slipping acceptance; it also adds a new data category to notice v1.1,
which is due Dec 12.

**Recommendation: fast-follow, not pilot launch.**

* **Pilot launch (Dec 23):** no messaging. Optionally include the notice and
  Standards lines in v1.1 now (Dec 12), so members accept once and no extra
  round is needed later (lines describe messaging "when available").
* **Build Dec 29 to Jan 15**, staging acceptance with three accounts, member
  Production behind the switch **off**, then switch on in **pilot week 3 or
  4** with a recorded reason.
* Not recommended: shipping in the Dec 22 release with the switch off. It
  adds migration and security review risk to the critical gate for no member
  benefit.

Risks of fast-follow: creators asking for it in week 1 (mitigation: say it's
coming); a second acceptance round if the lines miss v1.1. Risks of adding
now: slipping M2/M4 or acceptance, an under-tested private data surface on
day one, and moderation load with no message tooling rehearsed.

## 8. Acceptance criteria and regression risks

Acceptance (staging, accounts A, B, C; A and B mutual follow, C follows A
only):

1. With the switch off, no entry point shows and every `app_dm_*` refuses.
2. A messages B: delivered to B's inbox; B's badge updates within 60 s, the
   open thread within 5 s.
3. C messages A: lands in A's Requests; C can't send a second until A acts;
   decline is silent to C; accept opens the thread both ways.
4. A third account can't read, list or infer any A–B message (RLS and
   function tests; direct table access denied).
5. A blocks B: neither can send; thread hidden for both; unblock does not
   restore delivery of anything sent while blocked (nothing was accepted).
6. B reports a message: appears in the queue with its snapshot and context;
   the opening is logged; after resolution plus 90 days the snapshot is
   purged unless on legal hold.
7. Unsend within 15 minutes removes for both; "delete for me" only for me.
8. Deleting B's account removes B's messages, writes register rows, and
   reconciliation passes.
9. Connection Points, Discover results, ad choice and `analytics.events` are
   byte-for-byte unchanged by a messaging journey (catalog and journey tests).
10. Rate and new-account limits refuse with "Please slow down".
11. A suspended member can read but not send; axe clean on all new screens.

Regression risks: the block function change (must still end follows and
Clique); the `content_reports` check change (existing post, comment and
profile reports); the header band layout at 320 px with three icons;
polling load on Supabase (bounded by hidden-tab pause); the purge job now
covering message snapshots; check 032 extended to a new register kind.
