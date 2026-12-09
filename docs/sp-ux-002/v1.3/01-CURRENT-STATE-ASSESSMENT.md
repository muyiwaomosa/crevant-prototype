# D1 · Current-state assessment

SP-UX-002 v1.3, December 9, 2026. Read from the code on `claude/opening-posts` (main as of PR #276) and the approved documents. For each requirement: what exists, what we reuse, what changes, what is new, what it depends on, and any risk or conflict. Decision numbers refer to the [review pack](README.md); the founder's decisions of the same day are in the [decision register](00-DECISION-REGISTER.md).

Legend: **Exists** (already true), **Modify** (exists, needs change), **New** (nothing to build on).

## WP1 · Personalization and navigation

### 2.1 My Interests

| | |
|---|---|
| Exists | "Tune For you" is a one-line prompt (`TuneDiscoverPrompt`, `src/app/progressive.tsx:209`), shown from a member's third Discover visit. It opens `MakeSplitpostYoursPage` (`src/app/makeYours.tsx:107`), an eight-section page. Interests are stored in `social.member_topics` (the 17 legacy slugs only), with focus areas in `focus.*` and Discover settings in `discover.member_settings`. Switches `focus_areas`, `member_preferences` and `creator_profiles` are on; `goal_discover` is off. |
| Reuse | The approved consent wording for sensitive areas (left unticked by default), the save and rate-limit pattern of `makeYours.tsx`, and the taxonomy reader. |
| Modify | Replace "Tune For you" wording everywhere with My Interests / Personalize your feed / Choose the things you love to see more of. / Done. Collapse the eight sections to one screen: search, selected, browse by category, subcategory chips. |
| New | Interests at taxonomy-node level (category or subcategory). `member_topics` holds only 17 legacy slugs, so the 5 newer interests and every subcategory cannot be saved today. A new member-only table, with the legacy rows carried over by their `legacy_slug` (no loss). |
| Depends on | D3 taxonomy (tx-0.3 active). |
| Risk / conflict | Sensitive categories (Faith, Health & wellness: high; Family, Relationships: elevated) must keep explicit consent and must never be inferred, shown on profiles or used for ads. The prototype asks once, in plain words, when a member first picks one. |

### 2.2 Back navigation

| | |
|---|---|
| Exists | `BrowserRouter` with no scroll restoration. `useLoad` refetches on every mount, so returning to a list reloads it and loses the place. Only one `navigate(-1)` exists (`PostPage`, when arriving from Discover). Many Back links go to fixed routes; the Help page's Back says "Your profile" wherever you came from. Other members' profiles, Settings sub-pages and Insights have no Back control. Discover writes filters with `replace`, so Back skips them. Search state is lost on Back. The profile tab is local state. UX-38 "keep place" works only on Discover For you. |
| Reuse | UX-38's keep-place approach, generalised. |
| Modify | One Back control everywhere: go to the previous in-app screen, or to the screen's natural parent when there is none (a shared link). Filters, search query and profile tab move into the URL, written with push, so Back restores them. A small per-location cache shows the last list immediately while it refreshes, and scroll is restored per history entry. |
| New | Nothing visible beyond the missing Back buttons. |
| Risk | Low. Must be tested journey by journey (the four in 2.2 plus every Settings page); the prototype demonstrates all four. |

## WP2 · Home and Discover

### 3.1 Unified Home feed

| | |
|---|---|
| Exists | Already one feed, no tabs (UX-49): unseen Clique posts first (7 days, cap 20), then followed posts newest first. Reposts from people you follow appear once, at the first repost. No ranking. One ad slot. |
| Reuse | All of it. |
| New | Suggested posts from a member's interests (decision 1). |
| Conflict | "Home always stays the people you follow, newest first" and "Discovery never changes Home" are approved wording (RELATIONSHIPS.md "One Home, Clique first", DISCOVERY.md, CONTENT.md, CONSTITUTION-DRAFT §3.2, SP-TA-001:254, SP-DESIGN-001:20). Needs your approval and a wording update. |

### 3.2 Distribution protection

| | |
|---|---|
| Exists | The 100% follower coverage promise is asserted by tests, not measured in Production. Reach is measured. |
| New | A daily coverage measure and an automatic safeguard (D4 §2). |
| Risk | Without measurement, suggestions could quietly crowd out followed posts. The safeguard switches suggestions off if coverage drops. |

### 3.3 Clique strip

| | |
|---|---|
| Exists | `CliqueRow` (`src/app/pages.tsx:363`): 40 px circles, 10 px gaps, seafoam ring when unseen, 18 px count chip, dashed Edit Clique circle. |
| Modify | Pictures 40 → 46 px (54 px with ring). Same spacing, same ring, same chip, same Edit Clique. About 8 px more height. |

### 3.4 Home header

| | |
|---|---|
| Exists | Cobalt Signature header with Insights and Settings. Feedback was removed on December 1 (commit 835421a); an end-to-end test asserts it's absent. Create is the centre nav item. |
| Modify | Feedback and Create (decisions 3 and 4). Insights and Settings move into the Profile owner area. |
| Conflict | Reverses the December 1 decision. |

### 3.5 Discover

| | |
|---|---|
| Exists | Pill tabs For you / People / Topics. Search exists but per tab. No See All. Emerging creators: at most 2 posts per creator with rotation and a cold-start slot every 5th position, but only while `goal_discover` is on (it's off). |
| Reuse | The search RPCs, follow buttons, topic icons (`src/app/topicIcons.ts`), the emerging-creator rotation rules. |
| Modify | Replace tabs with three horizontal sections: Explore Topics, Popular Posts, Creators to Discover, each with See All to its own page. One search across creators, topics and posts. |
| New | See All pages with filters; topic and subcategory pages (no topic route exists; Discover uses `?topic=`). |
| Risk | "Popular" alone favours established creators. Recommendation: at least 1 in 3 creator cards and 1 in 6 popular posts come from new creators, using the existing rotation rules, switched on independently of `goal_discover`. |

## WP3 · Publishing and post experience

### 4.1 Universal composer

| | |
|---|---|
| Exists | One `PostComposer` (`src/app/media.tsx:367`); the format follows the attachment. Order today (UX-02): identity, text, add photo/video, preview, topic, publish, so the caption sits **above** the media. Alt text is never asked for. Photos: up to 25 MB in, resized to 1,600 px and 1.5 MB out. Video: up to 300 s, 720p, resumable upload. Topic labels are written after the post is created. |
| Reuse | Every validation, upload, processing and moderation step, unchanged. |
| Modify | Once media is attached, show it first with the caption directly under it. Topics up to 3 (decision 5). |
| Risk | Layout only. The publish pipeline does not change. |

### 4.2 Post layout

| | |
|---|---|
| Exists | `PostItem` (`src/app/components.tsx:128`) is used almost everywhere. Caption is above media today. |
| Modify | Media above caption; view count onto the media; tags under the caption. |

### 4.3 Share and Save

| | |
|---|---|
| Exists | **Already met.** Share and Save render only in the bottom bar (`components.tsx:347`, `ShareAction` and `SaveButton`); nothing is drawn on pictures or videos. Bar order: Like, Comment, Repost, Share (when sharing is on), Save, then the eye "N viewers" (`PostViewsButton`, `src/app/postInsights.tsx:153`). |
| Modify | Nothing in the bar except decision 2 (the eye moves to the media). |

### 4.4 Public views

| | |
|---|---|
| Exists | `app_post_viewer_counts`: unique viewers, public, shown from 5, switch `post_viewer_counts` on. Qualified views are private by an earlier privacy decision and are never shown to creators. |
| Modify | Move to a compact overlay, bottom-left of media; for text posts, bottom-left of the text panel. Same numbers, no viewer identities, no suggestion that views earn points. |

### 4.5 Reusable post component

| | |
|---|---|
| Exists | `PostItem` plus three duplicates: `PostTile` (`src/app/tiles.tsx:49`, dormant), the older `src/components/PostCard.tsx` (used by the older `src/pages/*` screens) and two repost attribution renderers (`SharedBy`, `components.tsx:382`, and `sharedAt`). |
| Modify | One component with two sizes (full, and a preview for Discover rows). Retire `PostTile`, route the older screens to the same component or retire them, and keep one repost line: "<member> reposted" above the original creator. |

### 4.6 Topic tags

| | |
|---|---|
| Exists | `MAX_POST_TOPICS = 2` (`src/app/api.ts:747`), enforced in the database (`too_many_post_topics`, `supabase/migrations/20270117000000_creator_post_labels.sql:292`). Model: one subject, up to 2 tags under it. Tags are not shown on posts; only the legacy topic text is, and it isn't clickable. Creator labels are owner-only. |
| New | Public, clickable tags; 3 topics across categories (decisions 5 and 6); topic routes. |

## WP4 · Content taxonomy

| | |
|---|---|
| Exists | tx-0.2 active: 22 interests, 81 topics, loaded with parent links. Ten interests have a single placeholder child (Food, Tech, Learning, Music, Film, Comedy, Gaming, Fashion, Books, Travel). Ids are permanent: dropping one is refused, so we deprecate or merge. Seeds in `docs/sp-mvp-ext-001/taxonomy/`, loader `scripts/taxonomy/load.mjs`. Posts store topic **ids**, so labels can change without touching rows. A separate legacy list (`social.topics`, 17 slugs) still feeds `posts.topic`, `member_topics`, `creator_topics` and `ads.context_topics`. `docs/sp-ux-002/CONTENT-TAXONOMY-ALIGNMENT.md` is cited by other documents but does not exist. |
| New | tx-0.3 (D3). |
| Risk | Keeping the legacy 17-slug list in step: each tx-0.3 topic maps to its interest's legacy slug where one exists (17 of 22 do). |

## WP5 · Profile

| | |
|---|---|
| Exists | `ProfileHeader` (`src/app/pages.tsx:919`). Cover 12:5 on phones, 3:1 on desktop, stored at 1500 × 600 with a focal point; uploads open to all members since December 5. Picture 96 px with a 4 px paper ring, overlapping the cover edge. **Tabs are already Posts and Reposts only.** Stats are Followers and Following. |
| Modify | Cover 2:1 on phones, 5:2 on desktop (desktop now matches the stored 1500 × 600 exactly; phones crop a little from the sides around the focal point, so no re-upload). Picture 108 px, same embedded position. Clearer name, username, relationship, bio, creator topics, Follow and Clique buttons, and a Posts count. |
| Conflict | Showing Connection Scores would conflict with CONNECTION-SCORE-PRIVACY (`profile_scores` is off). We show only Followers, Following and Posts. Private interests and earnings never appear. |

## WP6 · Community

### 7.1 Quick Feedback

| | |
|---|---|
| Exists | `ops.feedback`: categories problem, improvement, praise; statuses new, reviewing, planned, resolved, closed; limits 3 per 10 minutes and 10 per day; founder-only and private. Reachable only from Help. |
| Modify | Header entry (decision 4); four types (feature, experience, bug, general) mapped onto the table; member-visible status list. |

### 7.2 Feedback recognition

| | |
|---|---|
| Exists | Nothing. The closest pattern is the founder's referral review (`RewardsReviewPage`, `src/app/split.tsx:853`). |
| Conflict | The ledger's constraints only accept approved earning actions, so a new `sim.point_rules` action is needed. Rewards Rules changes need a new version and member re-acceptance (§11); fan pool eligibility (§9) and the legitimacy rules (§6) apply. 50 points equals 5 referrals or about 12 qualified views. The reward job must not read `ops.feedback` directly, because that breaks its privacy boundary; it reads a founder-approved award record instead. (Decision 8.) |

### 7.3 Community Champions

| | |
|---|---|
| Exists | Nothing. Leaderboards are prohibited in five approved documents (decision 9). Exclusion helpers exist: `ops.is_sample`, `ops.is_synthetic`, `ops.is_managed`, `social.is_official`, `analytics.reporting_class`. |
| New | Period totals over issued points, a member preference, a My Split entry. |

## Section 8 · Design standards

Cobalt Signature tokens, the 5 primary destinations (Home, Discover, Create, My Split, Profile; `src/app/MemberArea.tsx:701`) and lucide icons all carry over. The prototype adds no destinations and no new tabs. Empty, loading and error states are shown for topics, profiles, search, See All and feedback.

## Section 10 · Metrics

| | |
|---|---|
| Exists | `analytics.events` are written only by server triggers. WACC (`ops.connections`) is measured and does not use qualified views. `social.follow_events.source` already records discover and search. `analytics.activation_measures` exists. |
| Missing | No app session concept and no publishing funnel events, so time in app, return rate by session and composer drop-off can't be measured today. D4 §10 proposes server-side events only, no new analytics service. |
