# SP-PRODUCT-007 section 1: visual first (audit and migration proposal)

## Status (Dec 23, 2026): D1 to D4 approved for Staging; implemented

**Founder decision B1 (Dec 23, release mode): the composer rule follows the switch.** The client reads `visual_first`
from `app_features` (`visualFirst`). On: exactly as below (Create offers Library, Photo and Video; the caption alone
waits). Off, or absent where the migration isn't applied (member Production today): members post exactly as before this
release: text alone publishes, the "Add a photo or video" line never shows, creator styling (Aa) is offered as before,
and Create's Quick Picks add a fourth tile, **Text** (soft cobalt, `--color-pick-text`), which opens Create on its text
box. No database change: the server refusal already keys off the switch. Tests: `src/app/app.test.tsx` (both states, the
classic and the Porcelain composer), `e2e/photo-journey.e2e.cjs` (off then on), `e2e/sp004b-reaction-journey.e2e.cjs`
step 7 and hosted J7 (Text expected only while off).

The founder approved D1 to D4 for a Staging build. Member Production is not approved.

* Migration `supabase/migrations/20270130500000_sp007_visual_first.sql`, behind a new switch **visual_first, created off**.
  The switch exists so the rule can be turned off in seconds (no rollback needed), so Production stays unchanged while
  the migration is held, and so the many existing database fixtures that publish text posts keep working. Turning it on
  for Staging is a founder action in Control Center.
* While on: `app_create_post` refuses `media_required` for a new original without a photo or video (a repeat of a stored
  request is answered first). A written take still publishes: `app_create_reaction` marks its own call with a
  transaction-local setting that members cannot set through the API and clears it straight after. Official posts use
  their own functions and keep text.
* Owner-only helper `social.post_listable(uuid)`: a post is listable when the switch is off, or it has media, or it is by
  the Official account, or it is a take whose original has media, is itself a take, is Official or is gone.
* Every shared listing reads it: Home (`app_home_feed_page`, `app_feed_items_page`, `app_feed_page`, `app_feed`,
  `app_feed_resurfaced`, `app_home_priority`, `ops.home_suggest`), the Clique strip (`app_unseen_creators`,
  `app_catch_up`), Discover (`app_discover_feed`, `app_discover_content`, `app_discover_topic_posts`, `app_popular_posts`,
  `app_topic_posts`, `discover.rank`), search (`app_search_posts`, `app_search_all`), reposts (`app_member_shares_page`),
  profiles and counts (`app_member_posts_page`, `app_member_posts`, `app_member_posts_kind_page`,
  `app_member_post_counts`, the member always seeing all of their own), and recommendations (`app_suggested_creators`,
  `app_discover_people`, `app_discover`, `app_discover_people_cards`; a creator with only text posts stays findable by
  name). A post's own page, moderation and saved posts are unchanged.
* Each listing reads the switch once per query (`(select not ops.feature_on('visual_first')) or social.post_listable(s.id)`), so with the switch off the plans and timings are as before (the 1,000-creator strip plan test: about 150 ms locally, limit 500). With it on, the helper runs per candidate post: fine at Staging's size, but on the strip plan test's synthetic 50,000 posts it took about 8.5 s locally, so it needs a faster form (for example a stored, indexed flag) before any member Production release.
* On staging the switch is turned on or off with the owner-only workflow `staging-sp007-switch.yml` (recorded like a Control Center change; see docs/RELEASE-GOVERNANCE.md). Production's switch stays the founder's.
* Nothing stored changes and nothing is deleted. Rollback: switch off; full removal
  `scripts/db/staging-rollback-sp007-visual-first.sql` (tested by `scripts/db/rollback-sp007-visual-first-test.sh`).
* Tests: `supabase/tests/139_sp007_visual_first.sql` (member check), `supabase/tests-local/99990_sp007_visual_first.sql`.
* Hosted suites: `sp-ux-002-v13` J7 never publishes words alone. With visual_first on it checks there is no text option
  on Create (with it off, B1: Text is offered last and Publish is ready for words alone), and that Publish waits and says why, then posts a photo made in the browser at run
  time when photos are open, or a two second video made at run time with ffmpeg when they are not, and checks the
  caption on the posted card; with photos open it then publishes a run-time video post too (videos open) and checks
  its caption and the video above it the same way. P7's "text posts in three sizes" is superseded by visual first: with no text post on
  Home, it checks that every card leads with its photo or video and the caption sits beneath (with visual_first on,
  Home must list no text post); the size check still runs on any text post Home shows. `sp-act-001` row 21 reports skip
  when no photo is offered.


Status: PROPOSAL. No migration file is added. The database change below needs the founder's separate approval
before anyone writes it, and Production needs a further separate approval after Staging.

## Plain words, for approval

1. **New posts.** From the change on, the server refuses a new original post that has no photo or video. Captions
   stay optional. Reactions (written, photo or video) and comments are unaffected. The founder's Official posts in
   Control Center stay as they are (their own table and function, not member posts).
2. **Old text posts are kept, never deleted.** Every existing text post, its comments, reactions, reposts, reports,
   moderation history and every Connection Point already earned stays exactly as stored. No row is changed.
3. **Where old text posts stop appearing.** Home (following and Clique), Discover (all tabs, topics, popular,
   latest), search results, other people's view of a profile, creator recommendations, the Clique "unseen" strip
   and catch up. Reposts of a text post stop surfacing too.
4. **Who still sees them.** The author, on their own profile (with an honest count) and by direct link. Anyone with a
   direct link to the post still sees it if they could before (no broken links, notifications or Activity items).
   Moderators see everything as now.
5. **Creators with no photo or video** drop out of the recommendation lists only. Their account, followers, Clique
   memberships and direct profile stay.
6. **Counts and pages** are computed by the same filter on the server, so totals, "load more" and empty states stay
   accurate. That is why the filtering is done in the database, not the app.
7. **Points.** Nothing is reversed. No new earning rule. Reading or reacting to a post that is now hidden from feeds
   simply cannot happen through feeds; existing ledger rows stay.
8. **Rollback** is one migration that restores the previous function bodies. No data to restore, because none is
   changed.

Decisions requested:

- **D1** Approve the server rule above (media required for new originals).
- **D2** Reactions whose *original* is a standalone text post: proposed to hide them from feeds and Discover too (they
  would show the text original inline, which is "resurfacing"), but keep them on the reacting member's own profile.
- **D3** Direct links to an old text post stay viewable by anyone who could view it before (proposed). The
  alternative, author only, would break notification and Activity links.
- **D4** Official posts keep text (proposed; they are the founder's announcements, not member posts).

## Audit: where posts are created

All member originals go through one database function, `public.app_create_post`, in four overloads:

| Overload | Defined at | What it does now |
|---|---|---|
| `(p_body)` | `supabase/migrations/20261117000000_social_core.sql:524` | text post |
| `(p_body, p_request_id)` | `supabase/migrations/20261119000000_publishing_request_ids.sql:39` | text post, idempotent |
| `(p_body, p_request_id, p_media, p_media_description)` | `20261127000000_post_photos.sql:410`, replaced in `20261213000000_video_posts.sql:633` | photo or video; `p_media is null` falls through to the text overload |

Client callers:

- `src/app/api.ts:5229` `createPost` (text), `createPhotoPost`, `createVideoPost` (same RPC with `p_media`).
- `src/app/publishingStore.tsx:41-44` (Create and the porcelain composer) and `src/app/pages.tsx:352-355` (Home's inline
  composer) pick one of the three.
- Not originals, unchanged: `app_create_reaction` (`api.ts:5667`), `app_create_sequenced_reaction` (`api.ts:5632`),
  `app_create_comment_reaction` (`api.ts:5825`), comments, `app_repost` (`20261202000000_content.sql:454`; a repost
  stores no new post). Official posts use `social.official_posts` (`20261225000000_official_account.sql:218`).

Data shape: `social.posts.media_kind` is `photo`, `video` or null (null is a text post,
`20261127000000_post_photos.sql:83`). Reactions are posts with a row in `social.reactions`
(`20270127100000_pkgc_reactions.sql:120`, `original_post_id` is the post reacted to).

So the definition used everywhere below is:

```
standalone text post := s.media_kind is null
                        and not exists (select 1 from social.reactions x where x.post_id = s.id)
```

## Audit: where posts are read

None of these filter on `media_kind` today (checked: zero references in the latest definitions).

| Surface | RPC (latest definition) | Client |
|---|---|---|
| Home feed | `app_home_feed_page` `20270127700000_sp004_home_own_posts.sql:260`, `app_home_page` `:368`, `app_feed_items_page` `20261225000000_official_account.sql:602`, `app_feed_page` `20261201000000_relationships.sql:382`, `app_feed` `20261127000000_post_photos.sql:959` | `api.ts:4843`, `4877` |
| Home resurfaced / Clique first | `app_feed_resurfaced` `20261231500000_ux_refinement.sql:1077`, `app_home_priority` `20261201000000_relationships.sql:466` | `api.ts:6108`, `5468` |
| Clique strip and catch up | `app_unseen_creators` `20261201000000_relationships.sql:469`, `app_catch_up` `20261127000000_post_photos.sql:962` | `api.ts:7427`, `7438` |
| Discover | `app_discover_feed` `20270118100000_discover_eligibility.sql:727`, `app_discover_content` `:857`, `app_discover_topic_posts` `:970`, `app_discover_for_you` `20270117000000_creator_post_labels.sql:753`, `app_popular_posts` `20270126300000_ux13_topics_interests.sql:628`, `app_topic_posts` `:564` | `api.ts:6123`, `5928`, `6145` |
| Search | `app_search_posts` `20261203000000_discovery.sql:190`, `app_search_all` `20270126300000_ux13_topics_interests.sql:712` | `api.ts:5936` |
| Profiles | `app_member_posts` `20261127000000_post_photos.sql:961`, `app_member_posts_page` `20261130000000_foundation_v2.sql:813`, `app_member_posts_kind_page` `20270129000000_sp005_interface.sql:204`, `app_member_post_counts` `:240` | `api.ts:4924`, `5778`, `5792` |
| Creator recommendations | `app_suggested_creators` `20261211000000_unified_onboarding.sql:158`, `app_discover_creators` `20270126300000_ux13_topics_interests.sql:763`, `app_discover_people` `20261231000000_discovery_corrections.sql:119`, `app_discover_people_cards` `20270118100000_discover_eligibility.sql:1084`, `app_sample_creators` `20270121000000_sample_creators.sql:327` | `api.ts:5211`, `6154`, `6882` |
| Reposts | repost rows join `social.posts` inside the feed and profile functions above; counts in `app_member_post_counts` | |

Why not filter in the app: every one of these returns pages (`p_limit` plus a cursor) or totals. Dropping rows in the
browser would give short or empty pages while more exist, wrong "Originals" counts and false empty states. So the
frontend does no read filtering; it all goes in the migration.

## Proposed migration (not written; for approval)

One forward migration, Staging first:

1. **Helper.** `social.post_is_listable(p_post social.posts)` (stable, `security definer`, `search_path = ''`, no grants
   to `anon`/`authenticated`): true unless the row is a standalone text post, or (D2) a reaction whose original is a
   standalone text post.
2. **Insert rule.** In `app_create_post(p_body, p_request_id)` and `(p_body)`: raise `media_required` (P0001) for a new
   post. The idempotent replay branch stays first, so a retry of a request stored before the change still returns
   its id. The media overload is unchanged (it already requires a stored upload); its `p_media is null` fallthrough
   now meets the same refusal. Reactions use their own functions and are untouched.
3. **Reads.** `create or replace` each read RPC above with `and social.post_is_listable(s)` where it selects posts (and
   on the reposted post for repost rows), except when `s.author_id = v_uid` on the author's own profile functions.
   Signatures, return shapes and names stay identical (API contract unchanged).
4. **Counts.** `app_member_post_counts`: originals counted with the same predicate for viewers; the author's own
   count includes their text posts. Repost counts exclude reposts of unlistable posts.
5. **Recommendations.** The creator functions require at least one live listable original (`exists (...)` on
   `social.posts`), so creators with only text posts drop out of suggestions only.
6. **Untouched.** `app_post` (single post by link), comments, Activity, notifications, moderation views, reports,
   the points ledger and engine, `social.posts` rows and constraints. No `delete`, no `update` of data, no new
   switch, no Edge Function.
7. **Index.** None needed at current volume; `media_kind` is read from the row already fetched. Revisit if plans show
   otherwise.

Client errors: add `media_required` to the error map with the wording "Add a photo or video to post." (the composer
already prevents it, so this is a backstop).

## Rollback

A second migration, prepared alongside, that `create or replace`s every touched function with its previous body
(copied verbatim from the migrations cited above) and drops `social.post_is_listable`. No data restore is needed
because no row is written. Safe to run at any time; the client works with either version.

## Production compatibility

- Member Production must keep working when the frontend ships before the migration: the composer change is client
  only and needs no new RPC. Photos and video are open for members on Production (Gate 4), so members can still post.
- No new RPC is introduced, so no `isMissingFunction` fallback is needed; read RPCs keep their names and shapes.
  Existing rpc-ahead fallbacks (`api.ts:4850`, `4879`, `4931`, `5786`, `5794`, `5930`, `5938`, `6110`, `6125`, `6148`,
  `6157`, `6884`) are unaffected.
- `scripts/e2e/production-schema-compat.sh` must pass against the Production schema with the new client.
- The migration follows the normal two-stage process: Staging apply and checks, then a separate Production approval.

## Frontend change in this PR (no database)

- `src/app/media.tsx`: while visual_first is on (founder decision B1: only then), an original post needs a photo or video in every composer variant (classic, simple, porcelain,
  Home inline). Publish stays disabled with the line "Add a photo or video to post. The caption is optional." (or a
  paused wording if media is off). Reactions keep text. Control Center Official posts pass `allowText`.
- The creator styling panel (Aa) is no longer offered on Create, because it styled standalone text posts only.
  Existing styled posts still render with their saved style for their owners.
- No client read filtering (see above).

## Risks

- **Staging photos.** Photos are founder only or off on Staging; video is on. Test members on Staging can publish
  only video until photos are opened for them.
- **Hosted suites** that publish text posts through the UI will fail once this frontend is on Staging; suites that call
  `app_create_post` with text directly will fail only after the migration. Both need media or seeded fixtures (see
  test plan).
- **Shadow engine and analytics** that count posts by kind keep counting stored text posts; no change proposed.

## Test plan

- Unit (this PR): text alone cannot publish, the hint shows, nothing is sent; photo posts publish once with request
  ids; reactions and Official posts still accept text; no Aa on Create.
- Database (with the migration): rolled back SQL tests that (a) `app_create_post` without media raises
  `media_required` and a stored request id still replays; (b) each read RPC omits a seeded text post for another
  viewer, includes it for the author's own profile, and pages and counts match; (c) repost of a text post is not
  listed; (d) a creator with only text posts is absent from each recommendation function and still visible by id;
  (e) no rows changed (row counts and a checksum of `social.posts`, `social.reactions`, the points ledger before and
  after); (f) rollback restores previous behaviour.
- Local e2e and hosted: switch fixtures to video (Staging) or seeded posts; keep every assertion.

## Hosted acceptance with visual_first on (Dec 23, 2026)

The Staging acceptance SQL suite (workflow "Staging acceptance", suite sql or all) now includes
`scripts/db/staging-acceptance/sp007-visual-first.sql`. It reads visual_first as Staging has it, never changes a switch,
and refuses while it is off. Inside one rolled back transaction it checks: a text post is refused with media_required
and stores nothing, a written take still publishes; Home, Following, the older feed, the Clique strip and catch up,
Discover (feed and content), search and reposts leave standalone text posts and takes on them out; a photo post comes
with its caption; others see a profile's photo posts with counts that match, an empty grid with zero counts for a
creator with only text posts, and one post per page with no repeat; owners still see their own text posts, takes and
counts; recommendations leave text-only creators out while name search still finds them; a text post's link still
opens; on Staging's own content, everything Discover and search return is listable; the standalone text posts stored
on Staging are still there, none deleted since the switch was turned on; and nothing stored changed while all of this
was read.

The other acceptance scripts and the hosted account seeds publish their setup posts through `pg_temp.sa_post`
(scripts/db/staging-acceptance/accounts-lib.sql): the member's own app_create_post first, and, only when visual first
refuses it with media_required, the same post stored as the member's photo post (an upload record with no file, so
the app shows its missing-picture state). SP-UX-002 v1.3 J7 publishes through the app with a run-time photo or video (above).

## Clique strip performance (Dec 23, 2026; Production blocker; Staging-scoped migration 20270130900000)

With visual_first on, the Clique strip (`public.app_unseen_creators`) called `social.post_listable` once for every
unseen post from every followed creator. On representative data (one fan following 1,000 creators) that took 1.2 to
1.7 s, far past the targets (ideal under 300 ms, typically under 500 ms, p95 under 1 s).

Migration `20270130900000_sp007_clique_fast.sql` stores the rule instead of working it out per read:

* `social.posts.listable` (not null, default true), kept by triggers on posts (media kind, author, and the take
  link on update), on reactions (a written take on a photo or video becomes listable) and on the official account
  (its posts change with it). The rule itself is `social.post_listable_rule(uuid)`: the same rule as
  `social.post_listable` without the switch. The backfill sets every existing post.
* The partial index `posts_listable_by_author (author_id, created_at desc) where deleted_at is null and listable`.
* `app_unseen_creators` reads `s.listable` only while visual_first is on; with it off it runs 20270130500000's query
  word for word. Same signature, grants, owner-run stable form; it writes nothing.
* `social.post_listable` and every other listing are unchanged, so the visual first SQL tests (139 and the rolled back
  acceptance) pass as they were. Visibility, privacy, membership, blocks and sample rules are the same query as before.

Benchmarks (local Postgres 16, one fan following 1,000 creators, 15 timed runs after a warm one; "photo mix" means one
post in three is a photo, the rest text):

| Posts | Photo mix | visual_first | Before median / p95 | After median / p95 |
|---:|---|---|---:|---:|
| 50,000 | all text | on | 1,244 / 1,543 ms | 3.9 / 5.9 ms |
| 50,000 | one in three | on | 942 / 1,112 ms | 16.5 / 18.8 ms |
| 50,000 | all text | off | 39 / 110 ms | 39 / 108 ms |
| 50,000 | one in three | off | 41 / 106 ms | 88 / 171 ms |
| 100,000 | all text | on | 1,705 / 1,803 ms | 4.0 / 5.8 ms |
| 100,000 | one in three | on | 1,702 / 1,770 ms | 27.0 / 28.5 ms |
| 100,000 | all text | off | 53 / 122 ms | 51 / 120 ms |
| 100,000 | one in three | off | 54 / 123 ms | 54 / 121 ms |

The switch off path is the same query before and after (the 50k one-in-three row is run to run noise). The plans:
before, the strip's top Nested Loop took 6.9 s under EXPLAIN ANALYZE with `post_listable` evaluated per candidate post
(an index lookup on posts_pkey plus its take and official account subplans each time); after, the same join with
`s.listable` as a plain filter, 61 ms under EXPLAIN ANALYZE. The migration applied in 1.5 s at 50k posts and 3.6 s at
100k.

The client already loads the strip on its own (`CliqueRow` in src/app/pages.tsx, its own reads), so the Home feed never
waits for it; `src/app/app.test.tsx` now proves it: with the strip's read held, the feed's posts are on screen, and the
strip fills in once the read returns.

Rollback: `scripts/db/staging-rollback-sp007-clique-fast.sql` (phrase `REMOVE STAGING SP007 CLIQUE FAST`), tested by
`scripts/db/rollback-sp007-clique-fast-test.sh`. Member check: `supabase/tests/142_sp007_clique_fast.sql`. Local
behaviour: `supabase/tests-local/99992_sp007_clique_fast.sql`. Held from member Production until its own release.
