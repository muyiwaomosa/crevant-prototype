# SP-UX-002: Home reposts, dedup, Reposts tab (technical assessment)

Read-only assessment, December 1, 2026, against `origin/main` e302159 (what
app.splitpost.ca runs). Items: UX-32, UX-40, UX-33, UX-34, UX-36. No code or
migration has been changed.

## 1. What Home runs today

| Piece | Where | Rule |
|---|---|---|
| `app_feed_items_page` (Production body) | `20261202000000_content.sql:513-584` | Own and followed posts at `created_at`. Plus a repost entry (`reposted` CTE, 548-557) for a post whose creator V does **not** follow, placed at the **current** `social.reposts.created_at` of the earliest active followed repost. One reposter is named and there is no count. Not in `clique`. |
| Same function, held version | `20261225000000_official_account.sql:529-600` | The same rule plus `not social.is_official(...)`. It is held, so Production still has the 20261202 body. No migration after 20261225 redefines it, and M only names it in a comment (`ux_baseline.sql:45`). |
| `app_feed_resurfaced` (M, replaced by M2) | `20261231500000_ux_refinement.sql:1011-1077` | Verified: it takes the first active followed share, timed at that sharer's `repost_firsts.first_at`. That share must be within 7 days of the post **and** in the last 7 days. V must not have saved, commented, reposted or shared before it. Official posts, own posts, and muted or invisible creators or sharers are excluded. It applies even when V follows the creator. It returns `other_sharers`, a count with no names. It is not paged and is capped at 50 rows. |
| Client merge | `src/app/pages.tsx:49-62` `mergeFeed`; `HomeFeed` 197-321 | Merges the feed pages with the resurfaced posts, sorted newest activity first. A seen-set keeps the first occurrence. The Clique-first group (`app_home_priority`) is skipped through `hide`. `PostList.more` (101-118) filters ids already loaded. |
| Attribution | `components.tsx:183-189`, `SharedBy` 345-360 | "David reposted" / "David and 1 other reposted" / "David and 2 others reposted". |
| Filters | `FeedPage` `pages.tsx:175-187` | Home has had **no Following / My Clique tabs** since the founder's Nov 26 decision (commit ac21923). Its parts are the "all" feed, the Clique row and the Clique-first group. `p_filter='clique'` still works on the server but no screen calls it. |

Current strings:
* Repost toast: `content.tsx:362`, "Reposted. It now appears in your followers' Home feeds."
* Undo toast: "Repost undone."
* Tour: `tour.tsx:191`, "Repost puts a post in your followers' Home once, credited to the creator. +N…"
* Reposts empty state: `pages.tsx:809`
* Boost: `boost.tsx:167,181`

## 2. Dedup findings (UX-40)

| # | Case | Prevented? | Evidence |
|---|---|---|---|
| 1 | Several reposters | **Partly.** Each function returns one row per post (`distinct on (post_id)`). When the creator isn't followed, the items-page row and the resurfaced row have the same time, the stable sort keeps the feed row, and the card shows only "A reposted": the "and N others" is lost. Outside the 7-day window there is never a count. "David and Sarah" can't be shown because no second name is returned. | content.sql:548-557; mergeFeed sort + seen-set |
| 2 | Original vs repost | **Yes, client-side only.** Two server functions can return the same id, and `mergeFeed` keeps the newer one. The Clique-first group vs the rest is handled by `hide`. Nothing is deduplicated at server assembly. | pages.tsx:49-62, 215-216 |
| 3 | Repeated resurfacing | **No (confirmed defect).** (a) The items page uses the current repost time, so when the only followed reposter undoes and redoes, the card jumps back to the top. The newer feed row wins the merge, so M2's fix doesn't cover it. (b) If the *first* followed sharer undoes, both functions re-anchor to the next sharer's later time and the card moves up again. (c) When the 7-day window ends, the resurfaced row disappears and a followed creator's card drops back to `created_at`. (d) Unfollowing the anchoring sharer re-anchors the card later. | content.sql:548-557; ux_refinement.sql:1036-1046, 1063 |
| 4 | Pagination and refresh | **Yes for ids** (keyset on `(at, id)`, seen-set, `more()` filter). Positions are not stable, though: an anchor that moves (3a, 3b) shows up on the next refresh as a move to the top. | pages.tsx:101-118 |
| 5 | Following vs Clique | **Yes, by absence.** There are no filter tabs, `clique` excludes reposts, and the Clique-first group is hidden from the rest. | pages.tsx:211-216 |

Also, if the first followed reposter is blocked or suspended, the items-page
row is dropped instead of falling to the next reposter (content.sql:576,
`rp.id is not null`), and the resurfaced row is dropped too (inner join on
`sp`).

**Existing data:**
* `social.repost_firsts` is append-only and keyed by reposter and post. It can give a stable recipient-level anchor with no new table: the earliest `first_at` among the reposters V follows, undone reposts included.
* `social.post_views` and `post_opens` can't record "introduced into Home". They hold the first view from any surface (Discover, profile, post page). Gating on them would break D3, which resurfaces a post even for people who follow its creator.
* No distribution table exists: coverage is definitional (`intelligence.sql:148`).
* The only case the derived anchor can't cover is 3(d), unfollowing the anchoring reposter. Covering it would need a per-recipient table written from the client. That isn't recommended.

## 3. Recommended change (one migration, M4)

**A migration is necessary.** The client never receives the first-ever time
for reposts of creators V doesn't follow (`repost_firsts` is private), so it
can't stop 3(a) and 3(b). It also can't produce a second name.
`app_feed_items_page` must not be touched because the held 20261225 replaces
it.

The smallest option:

1. **New `public.app_home_feed_page(p_before_at, p_before_id, p_limit, p_filter)`**
   * **Columns:** the same as `app_feed_items_page`, plus `reposters jsonb` (up to 2 `{id, username, display_name}`) and `reposter_count int`.
   * **Rule per post P and viewer V:**
     * `fr` holds the `repost_firsts` rows of reposters V follows who are visible (`visible_members`) and not muted by V.
     * `anchor = min(fr.first_at)`, but only when at least one of those reposts is still active.
     * When V's own post or V doesn't follow the creator, the entry goes at `anchor`.
     * When V follows the creator, the entry goes at `anchor` if the anchor is within 7 days of P's creation and V didn't engage with P before it (M's four checks). Otherwise it stays at `created_at`.
     * Attribution is shown only on entries placed at the anchor.
     * `clique` filter: originals only.
     * Official posts are excluded dynamically, as M does (`to_regclass`).
     * `group by post id`, so the server returns one row per post. Paged on `(at, id)`.
   * **Effects:**
     * Undo/redo, extra reposts and later refreshes no longer move the card.
     * The "in the last 7 days" expiry is dropped, so the card no longer falls back after 7 days. This is a business-rule detail the founder should confirm.
2. **`app_features()`** (latest in 20261217, not held) is replaced to add `profile_reposts` (UX-33).
3. **`app_member_shares_page`** (M, not held) is replaced for UX-33.
4. **List M4** in `supabase/members-independent-migrations.txt`.

The migration touches no held function, no table, and no award path. `app_feed_resurfaced` stays for older clients.

**Client changes:**
* `api.feed` calls the new function and falls back to `app_feed_items_page` + `app_feed_resurfaced`. `mergeFeed` stays as the defensive dedup.
* `SharedBy` takes the names: "David reposted", "David and Sarah reposted", "David and 2 others reposted".

## 4. Items

| Item | Classification | Migration | Notes |
|---|---|---|---|
| UX-32 Home with reposts | **Mostly satisfied.** Plus a **confirmed defect** (3a-3c) and a **frontend refinement** (copy) | Yes, M4 `app_home_feed_page` | Reposts already reach Home: content.sql for creators V doesn't follow, M/M2 for followed ones. It is chronological, has no recommendations, and originals aren't displaced. Copy: the toast becomes "Added to your Reposts."; the tour becomes the founder's line. "It appears on your profile" is only true for the owner until UX-33 ships, so ship that wording with UX-33. My Clique showing reposts by Clique members, or bringing back Following/My Clique tabs, would be a **business-rule change** that reverses Nov 26/D3. |
| UX-40 Dedup and consolidation | **Confirmed defect** + **backend dependency** | Yes (same M4) | Section 2. The anchor is per recipient and post. Later reposts only update the names. |
| UX-33 Reposts tab for visitors | **Backend dependency** + **privacy/policy dependency** | Yes (replace `app_member_shares_page`, add switch) | Verified own-only: `ux_baseline.sql:183-186` raises `not_found`, and the client loads it only when `m.isMe` (`pages.tsx:671,674`). Details below. |
| UX-34 Simplify Reposts view | **Frontend refinement** | No | Details below. |
| UX-36 Self-repost | **Already satisfied** | No | `app_repost` raises `cannot_repost_own` (`content.sql:441-443`); the card shows a disabled control (`content.tsx:450-457`). No change. |

**UX-33, server change.**
* `p_member <> v_uid` is allowed only while `ops.feature_on('profile_reposts')` is on, the reposter is in `visible_members` (blocks both ways, not suspended), and their `profile_details.hidden_at` is null.
* The rows keep M's filters: post live (`deleted_at is null` also covers moderation hides), creator in `visible_members` for the viewer, active reposts only (undo removes the row).
* Viewer fields such as `liked_by_me` are computed for the visitor.
* The `profile_reposts` switch is added to the `feature_switches_feature_check` list (as M3 did) and created **off**. The founder changes it through `app_founder_set_switch`.
* **Client:**
  * Load shares for visitors.
  * Treat `not_found` as "no tab".
  * The owner's "Only you can see this" note (`pages.tsx:800`) follows `app_features().profile_reposts`.

**UX-33, notice line.** Replace the v1.1 draft bullet
(`privacy-notice-covers-draft.md`, "Reposts tab visible to others") with this
Section 5 bullet:

> * The posts you repost are listed on your profile, under Reposts, for signed-in members who can see your profile: not people you've blocked or who blocked you. Undoing a repost removes it from the list.

The switch stays off until v1.1 is approved, published and required.

**UX-34.** The elements are profile-specific, not shared navigation:
* `OwnerEntries` (`pages.tsx:1224-1259`) is rendered at `pages.tsx:747` **after both tab panels**, so it shows under the Reposts content on your own profile only.
* It holds three rows: "Insights", "Help & getting started" (with the Getting started progress and App tour) and "Settings". It sits under the heading "Only you see this".

Proposal: render it only with the Posts tab, or drop it. Each row stays reachable elsewhere:
* **Insights:** header icon (`MemberArea.tsx:470`).
* **Settings:** header gear (471).
* **Help & getting started:** Settings list (`pages.tsx:1277`).
* **Getting started:** `HomeOnboarding` on Home (`pages.tsx:224`).

## 5. Regression risks

* **Feed ordering.** The new anchor rule changes positions:
  * a followed creator's resurfaced post no longer falls back after 7 days;
  * undo/redo no longer bumps it.
* **Coverage commitment.** Every own and followed post must stay in the "all" feed exactly once. Assert this in a test.
* **Reward attribution.** M4 is read-only and never calls `sim.award`. Dedup changes the display only. The repost award and D11's reversal are untouched.
* **Pinned tests:**
  * `supabase/tests/018_content.sql`, `041_official_account.sql` (body checks on `app_feed_items_page`, which stays unchanged)
  * `051_ux_baseline.sql`, `052_ux_refinement.sql` (`app_member_shares_page` source and own-only checks need updating)
  * `tests-local/140_content.sql`, `360_official_account.sql`, `440_ux_baseline.sql`, `450_ux_refinement.sql`
  * `src/app/app.test.tsx:4561-4646` (reposted-by), `7966-8042` (owner-entries order), `8138-8164` (shared tab), `9019-9055` (mergeFeed)
  * `e2e/content-journey.e2e.cjs`
* **Performance.** The anchor CTE runs on every page. It is indexed by the `repost_firsts` primary key and `follows`. Check at pilot scale with `EXPLAIN`.
* **Held release.** If 20261225 is released later, it still replaces only `app_feed_items_page`, which the new client no longer calls first.

## 6. Acceptance criteria

* **UX-32.**
  * A followed member's repost of a creator V doesn't follow appears once, labelled, with the creator shown as author.
  * A followed creator's post resurfaces once, within 7 days, unless V engaged first.
  * No official posts appear, and My Clique shows originals only.
  * The new strings appear.
* **UX-40 multi-account test** (staging, accounts A, B, C, D, V, creator X that V doesn't follow; V follows A to D):
  * A, B and C repost one post of X's. V sees exactly **one** entry: "A and 2 others reposted" at A's first time.
  * The result is the same after a refresh, with page size 1 (through `p_limit`) across pages, and in `clique` (no entry there).
  * D reposts: still one entry, now "A and 3 others reposted", in the same position.
  * A undoes: the entry keeps its position and shows "B and 2 others reposted". A redoes: no move.
  * The same holds for a post by a creator V follows, within 7 days.
* **UX-33.**
  * Switch off: a visitor gets `not_found` and sees no tab.
  * Switch on: a visitor sees the member's active reposts. A blocked visitor (either way), a suspended or profile-hidden reposter, and a hidden or deleted original all give no row.
  * Undo removes the row.
* **UX-34.** The Reposts panel has no Insights, Help, Settings or Getting started rows, and each of them is still reachable through the header and Settings.
* **UX-36.** Reposting your own post returns `cannot_repost_own`; the control stays disabled (`content.tsx:450-457`, "You can't repost your own post").
