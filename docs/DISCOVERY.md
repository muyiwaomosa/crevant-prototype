# Discovery and sharing (IP-4b): review guide

Migration: `supabase/migrations/20261203000000_discovery.sql` (checksum recorded; merging approves it, D7). Part two of IP-4 (SP-TA-001 v2, WP-02 and CNT-10).

## Value and intent based discovery

Discover starts from what the member says they care about, not from popularity:

* **Value:** the member's interests (chosen in setup or on their profile).
* **Intent:** an optional "What are you here for today?" focus on the For you view. It shapes this visit only, is kept in the browser tab, and is never stored or sent anywhere except as the topic of that one request.
* **No popularity ranking:** follower counts and engagement play no part. Newest first, at most two posts per creator, so nobody dominates and new creators are seen.
* **A reason on every suggestion:** "Because you're interested in Money & business", "In Food & cooking, the topic you chose", or, without interests, "New in Travel. Choose interests to tailor this".

| View | What it shows | Requirements |
|---|---|---|
| For you (default) | Recent (30 days) categorized posts from members the viewer doesn't follow yet, in their interests or the chosen focus. Never their own posts, muted creators, hidden or uncategorized posts | DSC-06, DSC-08, DSC-09, DSC-11 |
| Creators | People, those sharing the member's interests first; browse by interest (unchanged ranking, now one view) | DSC-04 (creators' interests are their profile topics), DSC-06 |
| Content | Latest posts for a chosen topic | DSC-05, DSC-07 |
| Search, above the views | One box for people (name or username), posts (their words, PostgreSQL full text) and topics (the approved list) | DSC-07 |
| Share | The device share sheet where there is one, otherwise copy link. Recorded once per post and channel an hour (`post_shared` event), for contribution later | CNT-10 (share initiation) |

Discovery never changes Home: it only reads, and a test proves discovered creators don't reach Home without a follow (DSC-12).

> **Approved direction, not yet implemented (founder, December 9, 2026, formally approved and baselined; R3).** Decision 1 approves labelled, capped interest-based recommendations on Home, below unseen Clique, followed creators and reposts, at most 1 in every 5 positions, switchable off, with 100% coverage of eligible followed posts kept. Until it ships, the text above describes current behavior and DSC-12 stands. See the [SP-UX-002 v1.3 decision register](sp-ux-002/v1.3/00-DECISION-REGISTER.md).

## Assessments requested by the founder

* **Optional interest prioritization.** Delivered in its lightest form, the per-visit focus. A stored ranking of interests would add a settings screen and a migration for little gain at pilot scale; recommend revisiting with pilot data rather than building it now.
* **Privacy-conscious search instrumentation.** Not built. Today nothing about a search is stored (the browser journey checks this). If search quality needs measuring, the recommended design records only counts per day (searches, searches with no results, result type opened), never the words, the member or the results, in a separate aggregate table. That is a small change for the intelligence package (IP-8) and needs no personal data.

## Not in this package

* **Public previews** of shared posts for signed-out visitors (CNT-11) need an anonymous database function, which changes the rule that visitors can call nothing. That is a security decision for the founder. Until then a shared link opens the post for signed-in members, and others are asked to sign in.
* **Link visits and qualified referrals** from shares are recorded with the contribution package (IP-6).
* **Blocked creators** join the exclusions when blocking exists (IP-3).

## Evidence (local)

Database suite with the new `019_discovery.sql` and `150_discovery.sql` (interests, focus, two per creator, reasons, exclusions, search, shares, Home untouched), rollback chain 83 passed with the new `rollback-discovery-test.sh`, Auth integration 135, unit tests including For you, search and share, and the content browser journey's discovery steps (For you with a focus, search, share recorded once, nothing about the search stored).

## Discover corrections (SP-GAM-002 section 10)

Three founder-reported issues. App change in `src/app/discover.tsx` and
`src/app/discoverSearch.ts`; database change in
`supabase/migrations/20261231000000_discovery_corrections.sql` (checksum
recorded, held from member Production).

| Issue | Cause | Fix |
|---|---|---|
| Eligible posts don't appear when searching associated topics | `app_search_posts` (20261203000000) matches a topic only when its whole label contains the whole search (`strpos(lower(label), lower(query))`), and the app matched topics the same way. "fitness tips", "food and cooking", "style" or "travelling" reached no topic, so the topic's posts were missing unless their text had every word. | The app works out which approved topics a search names (word starts, the slug, "&" or "and", a longer form of a label word: `matchingTopics`) and adds each named topic's posts, found by the topic's own label and kept only if they carry that topic (`searchPostsWithTopics`, at most three topics). Same eligibility as before: live posts by visible members, never muted creators. Works on every database version, so no database change for this one. |
| Newly registered members don't appear when searching relevant interests | People search (`app_discover_people`, 20261124000000) matched only the username and display name. A new member has no posts, so nothing else could surface them by what they are about. | 20261231000000: a search also matches a word of the member's public bio or "why follow" (3 letters at least), what they post about (`social.creator_topics`), and the topics of their live posts, using the same topic rule. Hidden profile details stay hidden. Name matches come first while searching; otherwise the order is unchanged. Not matched: interests (below). |
| Topics appear inside the People tab | People had a "Browse by interest" row of topic chips, and a search showed topics, people and posts together whichever tab was open. | People shows people only. A search shows the open tab's kind of result: For you, posts; People, people; Topics, the topics named and their posts. Switching tabs keeps the search. A topic's "People into" link and Home's Getting started still open People narrowed to that interest, said in one line with Show everyone. |

### Interests are not searched (founder decision needed)

Interests (`social.member_topics`) personalise For you and order People.
Members see them on profiles and Discover rows, but they have no setting for
whether others may *find* them by interest, and the interest picker does not
say so. People search therefore never matches interests, so a new member who
only chose interests (no bio, no posting topics, no posts) is still not found
by searching that interest. Matching interests needs a founder decision on
disclosure and a visibility setting; until then, members are found by what
they chose to make public, and the existing "People into" link (browse by
interest) is unchanged.

### Member Production

20261231000000 is listed in `supabase/members-held-migrations.txt`: staging
receives it, member Production does not until a reviewed change removes the
line (`docs/MEMBER-PRODUCTION.md`). The app needs no database change to fix
the first and third issues there; the second is fixed on member Production
when the migration is released.

### Evidence (local)

`supabase/tests-local/410_discovery_corrections.sql` (bio and why follow,
posting topics, live-post topics, never interests, hidden details, name
search, browse by interest and privileges unchanged), staging check
`supabase/tests/047_discovery_corrections.sql`, rollback
`scripts/db/staging-rollback-discovery-corrections.sql` (restores the
20261124000000 function exactly) with `scripts/db/rollback-discovery-corrections-test.sh`
chained first in `rollback-test.sh`, unit tests in
`src/app/discoverSearch.test.ts` and `src/app/app.test.tsx`.
