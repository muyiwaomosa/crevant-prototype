# SP-PRODUCT-004 v1.1, backend addition B1: @mentions

Status: built for Staging as migration 20270127900000 (held from member Production), following this note with the proposed defaults. The design note came first; the section "As built" at the end records where the build differs. Production needs separate founder approval.

## What exists today

There is no mention storage. The Activity Centre (Package E, `social.activity_items`) finds mentions by matching the member's current username against the text of posts and comments from the last 90 days, on every read:

- a mention is `@handle` at the start of the text or after a character that is not a letter, digit or underscore, so `name@example.com` is not a mention;
- blocked and suspended members are left out in both directions (through `social.visible_members`, covered by local test 890);
- deleted and moderator-hidden posts and comments are left out, and so are comments in conversations the member muted;
- the member's own posts and comments never alert them.

Nothing earns from a mention today, and nothing below changes that.

## What the current approach can't do

These are limits of deriving mentions from text, not observed incidents.

- **Renamed handles (potential risk).** A username can be changed and the old one is released; nothing records who held it before. After a rename, mentions written to the old handle stop reaching the member. If someone else later takes the released handle, older posts that mention it would show in the new holder's Notifications as if they were addressed to them. **Insufficient data:** with no handle history I can't tell whether any handle has been reused on Staging or Production. It needs a rename followed by reuse within 90 days, so it is unlikely at pilot scale, but it is real.
- **Cost.** Every Notifications read scans 90 days of post and comment text with a pattern per member. Fine at pilot volume, but it grows with content.
- **Edits.** A mention added by editing a post appears at the post's original time, and one removed by an edit disappears without a trace. That's acceptable, but it isn't a decision anyone has made.

## Proposal

### Storage

A new table, `social.mentions`, holding one row per member mentioned in one item:

| column | meaning |
|---|---|
| `item_kind` | `post` or `comment` |
| `item_id` | the post or comment |
| `mentioned_id` | the member mentioned (a stable member id, never a handle) |
| `author_id` | who wrote the item |
| `created_at` | when the mention was recorded |

The primary key is (`item_kind`, `item_id`, `mentioned_id`), so a member gets at most one alert per item however many times they are named in it. Function-only access, row level security on, and nothing granted to members directly.

### Writing

There are no new arguments and no new calls from the app. Mentions are recorded from the text the existing publish, take, comment, reply and post edit functions already store, in the same transaction:

- handles are read with today's rule, so email addresses are left alone;
- each handle is resolved to a member id **at the time of writing**, so a later rename or reuse never moves a mention to someone else;
- the author is never recorded, and neither is anyone the author can't see (blocks in either direction, suspended or inactive members, unknown handles);
- at most 10 distinct members per item (anything beyond that is still plain text, just with no alerts);
- on an edit, newly named members are added and members no longer named are removed. A member who stays named keeps their single alert.

Because nothing about the call changes, the app keeps working against a database without this migration (Production compatibility).

### Reading

With the `mentions` switch on, the two `mention` branches of `social.activity_items` read from `social.mentions` instead of the text. Every rule is checked again **at read time**:

- the item is still live (not deleted, not hidden);
- the author is still visible to the member (blocks made after the mention take effect at once);
- comments in muted conversations are still left out.

Off, Notifications works exactly as it does today.

### Suggestions while writing

`app_mention_suggestions(query, limit ≤ 8)` would offer the people the member is connected to first (Clique, then people they follow and their followers), then other visible members, matched on handle or name prefix. Only `social.visible_members` are ever offered. It reads nothing else and writes nothing.

### What does not change

- No points, rewards, ledgers or awards. Mentions earn nothing, and the tests will check the ledgers are untouched.
- Post and comment text is stored exactly as typed. Display keeps linking `@handle` the way it does today.
- Attribution, takes, blocks, mutes, moderation and privacy rules are unchanged.

## Rollout and way back

- One migration, created with `mentions` off and held from member Production. It ships with its own Staging check, rollback script and rollback test, plus the usual registry entries.
- Turning the switch off brings back today's behaviour. The full rollback drops the table and restores every function it replaced.
- **No backfill is proposed.** Mentions are recorded from the moment the migration is applied. Older mentions still read as text in their posts and comments, and while the switch is off they still alert the way they do today. A backfill would have to resolve old handles against today's usernames, which is the very reuse risk described above.

## Decisions for the founder

1. **Backfill:** none (recommended), or a one-off backfill of the last 90 days that accepts the handle reuse caveat.
2. **Edits:** whether a member newly named in an edit is alerted (proposed: yes, once; a member already alerted is not alerted again).
3. **Cap:** 10 alerted members per item (proposed).

Until these are answered, the build follows the proposed defaults. All three can be changed in one place before release.

## As built (Dec 13, 2026)

- **Recording is done by triggers**, not by changing the publish, comment and edit functions. One trigger on `social.posts` and one on `social.comments` run after an insert or an edit of the text, in the same transaction, and call owner-run functions in the `ops` schema (`ops.record_mentions`, `ops.mention_handles`), next to `ops.standing_guard`. This keeps every publish function untouched and catches every way text is written, including takes. The `social` schema keeps its rule that its functions run with the caller's privileges.
- **Recording runs whatever the switch says**, from the moment the migration is applied. The switch only decides what Notifications reads. That way turning it on later doesn't start from an empty table.
- **The time of a mention** is when it was recorded. A member newly named in an edit is alerted at the time of the edit, once.
- **Read time checks**: the post or comment is live and not hidden, the conversation isn't muted, the author is still visible to the member (blocks made later apply at once), and a comment already listed as a comment on their post or a reply to them isn't listed twice.
- **Suggestions** (`public.app_mention_suggestions`) rank the member's Clique, then people they follow, then their followers, then other visible members, matched on the start of a handle or of a word in the name, at most 8. With nothing typed after @, only connected people are offered. Empty while the switch is off.
- **App**: every place a member writes offers people while an @handle is being written and fills the handle in when one is chosen: the simplified composer (composer_v2), the older composer, and the shared box used for comments, replies and conversations. One component does the suggesting (`src/app/mentionSuggest.tsx`), so the rules are the same everywhere: an email address is never treated as a mention, the handle is followed by exactly one space, and nothing is asked while the switch is off or a send is in progress.
- **Tests**: local test 940 (recording rules, the 10 cap, edits, comments, renames and handle reuse with a text-reading control that shows the risk, deleted posts, later blocks, suggestions, no ledger change), Staging check 113, rollback script and test (17 checks), an app test for the suggestions in the simplified composer, and one for comment boxes and the older composer (including the switch off). Unit tests cover finding the handle being written and inserting the chosen one.

## Deletion and evidence (SP-PRODUCT-004A, Dec 16, 2026)

Founder decision, Dec 16: when a post or comment is deleted, its rows in `social.mentions` are deleted too, while moderation evidence is kept. Built as migration 20270128800000, held from member Production like 20270127900000.

- **Deleting.** When a member deletes a post or comment (or the deletion register replays a deletion), or a post or comment is removed outright (including by cascade, for example a post's comments, or account deletion), its mention rows are deleted in the same transaction, by triggers on `social.posts` and `social.comments`.
- **Evidence.** If a report of that post or comment still keeps its snapshot (`ops.content_reports.snapshot`, kept for 90 days after the report is resolved, longer under a legal or safety hold), the rows stay. They are the record of who was mentioned, by member id, which the snapshot's text alone can't give once a handle is renamed or reused. They never reach Notifications, which shows only live content. When the retention purge (`ops.purge_expired_report_data`) erases the last kept snapshot of a deleted item, its rows go too. That's the only place a snapshot is erased. Check 009 allows no trigger on reports that acts on content, so the release lives in the purge itself and not in a trigger on reports.
- **Hidden is not deleted.** A moderator's hide (`hidden_at`) leaves the rows in place, through the hide, the purge and any restore. Notifications already leaves hidden content out.
- **Restore.** If a deleted item is restored (the deletion register's replay, or a moderator's restore), it's recorded again from its text with the same rules as when it was written: blocks, suspension, at most 10, never the author. The rows are dated when the item was written, so a restore alerts no one anew. An item whose rows were kept (held or hidden) keeps them exactly.
- **Existing rows.** The migration removes the rows of posts and comments that were already deleted or removed when it was applied, unless they're held or hidden, and reports the count. Nothing is backfilled.
- **Known limits.** Deleting the author's or the mentioned member's account still deletes their mention rows through the table's foreign keys, as before, whatever a report holds. The report keeps its snapshot, but `target_owner_id` and `reporter_id` become null. Deleting a report row by hand isn't done by any function. If it happens, rows it held stay until the item is deleted again or removed.

## Suggestions and Clique privacy (SP-PRODUCT-004A, Dec 16, 2026)

Suggestions keep their behaviour: Clique first, then people the caller follows, then their followers, then other visible members once something is typed, and only `social.visible_members`. The first rank changes in one way: it's **only the caller's own Clique** (creators the caller keeps in their Clique).

Before this, a member who kept the caller in *their* Clique was also ranked first and marked as connected. Whether someone keeps you in their Clique is private to them, and the order and the `connected` flag showed it. Such a member is now ranked like anyone else. A Clique needs a follow, so they're normally one of the caller's followers (third rank), indistinguishable from any other follower. Without a follow, they're another visible member, offered only once something is typed. Everyone visible can still be found by typing. Suggestions aren't limited to the Clique.

There's no per-member "can be mentioned" or "discoverable" setting in the schema, so suggestions and recording follow visibility and blocks only.

The rollback, `scripts/db/staging-rollback-sp004-mention-cleanup.sql` (tested by `scripts/db/rollback-sp004-mention-cleanup-test.sh`), drops the triggers and their functions and restores the purge and `app_mention_suggestions` exactly as 20261124000000 and 20270127900000 wrote them. Rows already released stay released. Tests: local test 992 and Staging check 122.

## Recipient acceptance (SP-PRODUCT-004A, Dec 16, 2026)

Reviewer finding on PR #340, Dec 16: the mentioned member's acceptance has to be checked on its own, not only the author's. Authors already must have accepted every required version (`social.current_member` refuses otherwise). The member they name may not have accepted Member Privacy Notice 1.4-interim yet, which is the version that discloses mentions, so before this a row about them could be stored before they had been told. Built as migration 20270128900000, held from member Production like 20270127900000 and 20270128800000.

- **Rule.** `ops.record_mentions` records a member only if they have accepted a privacy version of 1.4 or later (`ops.policy_acceptances`, document `privacy`). The major and minor numbers are read from the version text, so `1.4-interim`, `1.5-interim` and `2.0` count, and `1.3-interim` doesn't. A version that doesn't read as major.minor never counts. Every earlier rule stays the same: visible members only, no block either way, never the author, at most 10 in the order named (a member who hasn't accepted takes no place), and an edit removes members no longer named. Recording runs whatever the mentions switch says, as before.
- **Not tied to what's required.** The rule doesn't read `ops.policy_requirements`. It holds whichever happens first on a database, requiring 1.4-interim or applying the migrations, and it keeps holding if a later version is required.
- **Accepting later.** When a member accepts later, nothing is backfilled. They're recorded the next time a post or comment naming them is edited, or a deleted one is restored, because both read the text again. An item written before they accepted and never edited is never recorded for them.
- **Existing rows.** The migration deletes rows already recorded for members who haven't accepted privacy 1.4 or later and reports the count. The exception is rows of an item that a kept report snapshot holds as moderation evidence (`ops.mention_item_held`, 20270128800000), which stay.
- **Switch off.** With the mentions switch off, Notifications still reads mentions from the text, as before. That stores nothing, and a member who hasn't accepted the required versions can't open Notifications until they do.
- **Accounts that never accept.** The official account, sample creators and the launch founder (who is exempt from accepting) are recorded only if they have a privacy acceptance of 1.4 or later.

The rollback, `scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql` (tested by `scripts/db/rollback-sp004-mention-recipient-acceptance-test.sh`), puts `ops.record_mentions` back exactly as 20270127900000 wrote it. Rows the cleanup removed stay removed. Tests: local test 993 and Staging check 123. Local tests 940 and 992 now give their members a privacy 1.4-interim acceptance so they can be recorded.
