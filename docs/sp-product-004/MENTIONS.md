# SP-PRODUCT-004 v1.1, backend addition B1: @mentions

Status: design note, written before any mentions code (Phase 1, milestone 1.4). Staging only once built. Production needs separate founder approval.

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

There are no new arguments and no new calls from the app. The existing publish, take, comment, reply and post edit functions record mentions from the text they already store, in the same transaction:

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
