# SP-UX-002: Discover, tour, media, cover and sign-out assessment

Read-only assessment of `origin/main` at `e302159` (what app.splitpost.ca runs).
No app code, migration or database was changed. Each finding has one class:
**Satisfied**, **Defect**, **Frontend** (refinement), **Rule** (business-rule
change), **Backend** (backend or data dependency) or **Privacy** (privacy or
policy dependency).

---

## A. UX-38 Discover intelligence

### A1. Declared interest signals

| Signal | Stored | Written by | Used by For you? |
|---|---|---|---|
| Interests at setup (at most 5 topics) | `social.member_topics` (`20261123000000_profile_details.sql:79`) | `app_set_profile_details` via `api.saveDetails` (`profileDetails.tsx:242`, setup) | **Yes**: tier 1 membership |
| Interests changed later | same table, replaced in full (delete + insert) | same function (`profileDetails.tsx:410`, Edit profile) | Yes, same |
| "What I post about" (at most 3) | `social.creator_topics` (`20261211000000:25`) | `app_set_creator_topics` | No: creator suggestions and people search only |
| Topic chosen in Topics tab | URL only (`?topic=`) | not stored | Only for that request (`p_topic`) |
| Waitlist "interests" | `ops.waitlist.interests` | waitlist form | No; these are motivations (`reach_followers`...), not topics |

There is no separate "registration interests" record: setup and later edits
write the same rows, and `member_topics.added_at` is the only history. There
is no explicit "less of this topic" preference. **Satisfied** as a starting
point.

### A2. Observed interest signals

| Signal | Table | Topic derivable? | Used for ranking today? |
|---|---|---|---|
| Saved | `social.saves (member_id, post_id, saved_at)`, index by member and time | Yes, `posts.topic` | **No** |
| Commented | `social.comments (author_id, post_id, created_at, deleted_at)`, index `comments_by_author` | Yes | **No** |
| Reposted | `social.reposts (reposter_id, post_id, created_at)`, index by reposter and time | Yes | Only as **other members'** reposts lifting a post (`social.discover_repost_lift`), never the viewer's own taste |
| Shared outside | `social.shares` | Yes | No |
| Liked | `social.likes (user_id, post_id, created_at)` | Yes | No (only `liked_by_me` for display) |
| Viewed | `social.post_views` (first view, `visible`/`played`) | Yes | No (Home's unseen-first only) |
| Opened | `social.post_opens` (first open) | Yes | No |
| Video watches | `sim.video_sessions` (Connection Points machinery) | Yes | No |

**Finding (Backend):** no observed signal personalises For you today. Every
one exists already, so refinement needs **no new tracking**; it needs SQL.

### A3. How `app_discover_feed` orders content today

`20261231500000_ux_refinement.sql:1284-1389`, replacing M's `20261231400000:283`:

1. **Eligibility:** live posts with a topic, under 30 days old (`:1318`), not
   the viewer's own, creator not followed and not muted; creator visible (no
   block either way, not suspended) through `social.visible_members`.
2. **Tier:** 1 if a topic was chosen, the member has no interests, or the
   post's topic is in `member_topics`; else 2.
3. **Creator cap:** at most 2 posts per creator across both tiers (`:1329`),
   newest first.
4. **Exploration:** tier 2 is added **only while tier 1 has fewer than 6
   posts** (`:1337`).
5. **Order:** tier, then round (every creator's first post before anyone's
   second), then the daily rotation `md5(author_id || UTC day)`, then recency.
6. **Repost lift (UX-26):** within its tier and round, a post under 7 days old
   moves up at most 2 places: `round(least(2, log2(1 + Σ decay)))` over
   distinct legitimate reposters (not the author, visible, good standing, no
   integrity flag in 30 days, account 7+ days old).
7. **Page:** `p_limit` 30 (app), maximum 50 (`:1386`); **no cursor**.

No likes, views, follower counts, score, points or earnings are read; checks
033 and 034 hold (they forbid `sim.goal_*`, qualifications and earnings in
`app_discover*`).

### A4. Gaps against the intended experience

| Intended | Today | Class |
|---|---|---|
| Declared interests as the starting point | Yes | Satisfied |
| Observed behaviour refines over time | Nothing observed is used | Backend |
| Exploration beyond interests preserved | Tier 2 disappears once tier 1 has 6 posts: a member with active interests sees **no** exploration | Rule |
| Fair exposure for emerging creators | Daily rotation, 2-per-creator cap, no follower or popularity input | Satisfied |
| No popularity; no score, followers or earnings | Only the bounded, decaying repost lift | Satisfied |
| No excessive repetition per creator | 2 per creator | Satisfied |
| No excessive repetition per topic | No topic cap; posts the member already saved, commented on or reposted are **not excluded** and reappear for up to 30 days | Rule (small) |
| Not optimised for time spent | No dwell or watch time is used | Satisfied (keep views, opens and watches out of any new rule) |

### A5. Privacy

The notice (`MEMBER-PRIVACY-NOTICE.md`) says Splitpost collects "saves,
reposts and shares" and "which posts you've seen and video completion"
(line 23) and uses information "to run Splitpost: ... Discover" (line 39).
Using the viewer's **own** saves, comments and reposts to tailor **their
own** Discover is arguably within "run Discover", but it is a new inference
(interest profiling from behaviour) that the notice doesn't describe, and
interests are named as optional information the member controls (line 78).
**Privacy:** add one line before shipping, e.g. *"Discover starts from the
interests you choose and also uses the topics of posts you saved, commented
on or reposted in the last 30 days. It never uses likes, views, watch time,
points or your Connection Score."* The founder decides whether this is a
required version (which triggers re-acceptance under `20261231200000`) or an
informational update. `CONNECTION-SCORE-PRIVACY.md` is unaffected.

### A6. Smallest rules-based design

Computed on read inside `app_discover_feed`; no new table, no stored profile:

* **Affinity topics:** up to 3 active topics **not** in the member's declared
  interests, each with at least 2 distinct posts (not their own) the member
  saved, commented on (live comment) or reposted in the last 30 days. One
  post counts once however many actions. Ties break by most recent action,
  then topic `sort_order`. Never likes, views, opens, shares outside or
  watches.
* **Use, bounded:** affinity posts join tier 1 but fill at most a third of
  tier 1 (10 of 30), after declared-interest posts within each round, so they
  **never displace** declared interests. A member with no declared interests
  (everything is already tier 1) gets only an in-band nudge of at most 1 place.
* **Exploration floor (Rule):** tier 2 always gets at least 4 of 30 places
  (every 7th position), not only when tier 1 is short. Affinity never
  reduces it.
* **Repetition (Rule):** exclude posts the member already saved, commented on
  or reposted; keep the 2-per-creator cap and the rotation.
* **Reason:** "Because you've engaged with posts about {topic}" (the member
  sees only their own inference).
* **Unchanged:** eligibility, exclusions, rotation, repost lift, signature,
  columns.

**Migration: yes, demonstrably** (SQL changes). Smallest option: one new
migration (e.g. `20261231700000_discover_affinity.sql`) that
`create or replace`s `public.app_discover_feed(text, integer)` with the same
signature, optionally adds a server-only helper
`social.discover_topic_affinity(uuid)` (security invoker, no grants), and is
listed in `supabase/members-independent-migrations.txt`. It reads only
`social.*` tables, so checks 033 and 034 stay green; add a check that the
function never reads `likes`, `post_views`, `post_opens` or `sim.*`.
`app_discover_empty_reason` doesn't need to change. Held migrations
20261223000000 to 20261227000000 are untouched.

**Acceptance:** a member with interest Food who saved 2 Travel posts sees
Travel posts in tier 1 below Food in each round and at most 10 of 30; still
sees at least 4 tier 2 posts; never sees a post they saved; ordering is
unchanged for a member with no engagement. **Risks:** filter bubbles (the
exploration floor guards against this); a sparse pilot dataset making
affinity look random; test 052 assertions on M2's order.

---

## B. UX-38 Discover presentation

| Requirement | Exists | Gap | Class |
|---|---|---|---|
| 3-column grid | `PostTile` (`tiles.tsx:47`, `aspect-square`) in the profile grid (`pages.tsx:124`, `grid-cols-3 gap-1`) | For you renders full `PostItem` cards (`discover.tsx:220-243`) | Frontend |
| Photo previews | `PhotoThumb` (`media.tsx:894`): feed copy (at most 800 px), `loading="lazy"`, `object-cover` | none | Satisfied |
| Video thumbnails | `VideoThumb` (`video.tsx:109`): stored poster (`-poster.jpg`, optional; `media.poster` flag), else a `<video preload="metadata">` first frame (BL-004) | First-frame fallback loads metadata for each video tile: lazy-mount it when visible | Frontend |
| Branded text tiles | `PostTile` text tile: tint by id, display face, container-query clamp (UX-17) | none | Satisfied |
| Fair text/photo/video mix | none | Server order ignores media kind; reordering in the client would break the fair rotation | Rule (defer) |
| Tap opens full post with actions | Tile links to `/app/post/:id` (full `PostItem`) | Reason line is lost in the grid: carry it into the tile's accessible name and show it on the post page via router state | Frontend |
| Scroll kept on return | `BrowserRouter` (no `ScrollRestoration`); `ForYou` refetches on every mount (`useAsync`, `discover.tsx:248`) | Cache the last For you response in module state (keyed by UTC day), store `scrollY` per `location.key` in `sessionStorage` (pattern: `FaceView.tsx:47-56`) | Frontend |
| People / Topics / Search | Tabs and search kept in URL (`discover.tsx:45-160`) | Keep; Topics posts may use the same grid | Satisfied |
| Lazy loading, pagination | Images lazy; For you has **no cursor** (30 rows) | 30 tiles (10 rows) is enough; "load more" needs `p_offset` or a cursor on the RPC | Backend (defer) |
| Tier 2 label | `TierDivider` | Keep as a full-width row between two grids | Frontend |

**Acceptance:** 3 columns at 360 px and in the 600 px desktop column; every
tile is a link with a name; Back from a post returns to the same tile; tier 2
is labelled; no layout shift. **Risks:** tests on `discover-reason` and
`PostResults`; video first-frame cost; `PostTile` already applies the official
welcome tile.

---

## C. UX-30/31 Tour

### Current stops (`tour.tsx:142-246`, version `interactive-1`, "Tour · n of 12")

1 Home · 2 Your Clique · 3 Discover · 4 Create · **5 Like and comment
(practice)** · **6 Repost (practice)** · **7 Share (practice)** · 8 Connection
Points · 9 My Split · 10 Boost your score · 11 Insights · 12 Settings.

**Pages 5–7** are the three practice stops: each redraws the same example
post (`PracticePost`) with one action and a points line. That's the
repetition the founder sees. **Defect (inconsistent controls):** the primary
button reads "Skip this step" on a practice stop until the action is tried,
then "Next"; elsewhere "Next"; the last reads "Done"; "Skip tour" sits top
right; Escape also dismisses (`tour.tsx:814, 839, 700-708`).

### Proposed (9 stops, `interactive-2`)

| # | Key | Stop | Copy (draft) |
|---|---|---|---|
| 1 | `home` | Home | "Home is for your relationships: posts and reposts from people you follow, with your Clique first." |
| 2 | `clique` | Your Clique | unchanged |
| 3 | `discover` | Discover | "Discover is for your interests: posts and people you don't follow yet, starting from the interests you chose. Every creator gets a fair turn, and every post says why it's there." |
| 4 | `create` | Create | unchanged |
| 5 | `respond` | Like, comment, repost and share (one optional practice) | "Like and comment to respond. Repost content you want others to discover. It appears on your profile and can reach people who follow you. Share sends a link outside Splitpost." + the points facts |
| 6 | `points` | Connection Points | unchanged |
| 7 | `split` | My Split | unchanged |
| 8 | `boost` | Boost your score | unchanged |
| 9 | `insights-settings` | Insights and Settings | merged; "take the tour again" line |

Controls: **Back** (hidden on stop 1), **Next**, **Finish** on the last stop,
always the same labels; **Exit tour** separate (top right, also Escape),
resumable as today. Practice never gates or relabels Next. (Frontend)

**Repost copy (Privacy, copy):** "It appears on your profile" holds only for
the member themselves: `app_member_shares_page` refuses anyone else
(`20261231400000:185`, "only the member may read their own list"). Either
say "It's listed on your profile" or open the Reposts tab to others, which is
a backend change plus a notice line. The founder decides.

**Version and progress: no SQL.** `app_mark_tour_step` accepts any version
matching `^[a-z0-9][a-z0-9._-]{0,31}$` and step `^[a-z0-9][a-z0-9_-]{0,39}$`
(`20261231500000:1123`). The client discards a saved step from another
version (`tour.tsx:343, 412`), so a member mid-tour would silently restart at
1 of 9. **Smallest fix:** a client map from `interactive-1` keys to
`interactive-2` (`engage`, `repost`, `share` to `respond`; `insights`,
`settings` to `insights-settings`; others as they are), applied to the server
and local records. Completed and dismissed milestones don't depend on the
version, so a bump never re-offers the tour.

**Acceptance:** 9 stops; the same three controls on every stop; Exit and
Escape dismiss and resume; a member saved at `share` resumes at stop 5 of 9.
**Risks:** `app.test.tsx:5812, 5986-5989, 6086-6090` ("of 12"),
`journey.test.ts`; the sandbox allow-list (`tour.tsx:266-288`).

---

## D. UX-35 Image presentation

**Root cause (Defect):** `PostItem` always passes `frame="4/3"`
(`components.tsx:246`), so `PostPhoto` forces a 4:3 box (`media.tsx:226`)
with `object-cover` (`:266`). Portrait and square photos are cropped in every
card: Home, Discover, profile list, resurfaced and **reposted** cards (same
`PostItem`) and the post page itself (`pages.tsx:1056`). The full viewer is
correct (`object-contain`, `max-h-[75vh]`, `:284`). Videos are correct
(`clampRatio`, 0.5 to 2.4, `max-height: 75vh`, `video.tsx:145, 198`).

`width` and `height` **are stored** (`social.media_uploads`, returned by
`social.post_media_json`), so the true ratio is known before load.

**CSS-only fix (Frontend):** drop the forced 4:3 in `PostItem`; use the
photo's ratio clamped to 4:5 to 1.91:1 (the existing non-frame branch, plus
an upper bound), with `max-height: 75vh` and the width rule videos use.
Inside the box use `object-contain` on a neutral letterbox (`bg-ink-100`)
whenever the ratio was clamped, so nothing is cut off. Grid tiles stay square
crops by design. No media processing change.

**Acceptance:** a 3:4, 1:1 and 16:9 photo show whole in a card and a reposted
card; no layout shift (box sized from metadata); tap still opens the viewer.
**Risks:** feed height grows with tall photos; visual baselines; SP-UX-001 6.3
names the 4:3 inset frame, so it needs a design note.

---

## E. UX-37 Default cover

Drawn by `ProfileCover` and `coverFor` (`tiles.tsx:108, 126`): an SVG
viewBox 400×150 (`slice`), cobalt field, two 35% circles and the apricot seam
at y 72 to 84, varied by member id. It sits behind any custom cover in
`MemberCover` (`covers.tsx:98`) in a band of `aspect-[12/5]`, `desk:aspect-[3/1]`
(`pages.tsx:877`). The 88 px rounded avatar overlaps by `-mt-11` (44 px, half)
at bottom left (`pages.tsx:882`); the skeleton mirrors it (`:826-827`).

**Constraints (Frontend):** change only `ProfileCover` and `coverFor`; keep
the band ratios, the overlap and the skeleton; keep the art decorative
(`aria-hidden`) and stable per member id; keep it behind custom covers (the
`profile_covers` switch stays off in Production, so the default is what
everyone sees); keep key shapes clear of the avatar's lower-left 44 px; brand
colours only, AA isn't needed (no text). Tests: `insightsCovers.test.tsx`,
`cover-journey.e2e.cjs`.

---

## F. UX-39 Sign out

**Today:** sign-out is only on **Your account** (`/app/account`,
`AccountPage`, `src/public/auth/AccountPage.tsx:21-32`): Sign out
(`scope: 'local'`) and Sign out of all devices (`'global'`), then
`navigate('/sign-in', { replace: true })`. Settings (`pages.tsx:1267`) lists
Your account and other links plus Take the tour; it has **no** Sign out.
Account deletion is elsewhere, in **Your data and privacy** (`/app/privacy`,
`account.tsx:477`), so it's already separated.

**Needed (Frontend):** a standalone **Sign out** button near the bottom of
Settings, in its own section below the list, reusing the same handler
(`local`) and the same redirect. No delete action on that screen. After
sign-out, `AuthProvider`'s `onAuthStateChange` sets `signed-out` and
`RequireAuth` (`AuthUi.tsx:188`) redirects every `/app/*` route to sign in.
**Risk:** module-level caches (cover links, media links, the For you cache
proposed in B) survive in the tab. Clear them on sign-out so a second account
in the same tab never sees the first one's data.

**Tests:** Settings shows Sign out and calls `signOut({ scope: 'local' })`,
then lands on `/sign-in`; Back after sign-out to `/app/settings` redirects to
sign in; no delete control on Settings; the existing
`auth-pages.test.tsx:376` stays.

---

## Summary

| Item | Classes | Migration |
|---|---|---|
| A Discover intelligence | Backend, Rule, Privacy | **Yes:** replace `app_discover_feed` (same signature) |
| B Discover grid | Frontend; pagination Backend (defer) | No |
| C Tour | Frontend, Defect; repost copy Privacy | No |
| D Images | Defect, Frontend | No |
| E Cover | Frontend | No |
| F Sign out | Frontend | No |
