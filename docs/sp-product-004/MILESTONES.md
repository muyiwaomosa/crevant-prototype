# SP-PRODUCT-004 v1.1: development milestones

Status: in development (authorized December 13, 2026). Staging only. Production deployment, any spending and any change to live economics need separate founder approval.

The founder's scope document and visual references are private and are not in this repository. This plan is written from them in engineering terms only.

Ground rules for every milestone:

- Backend contracts are preserved by default. Any backend addition is written up below first, then built in its own PR with its own migration and switch.
- Reward economics, attribution (including the 50/50 take split), privacy, blocks, mutes and security checks are unchanged. Mentions earn no Connection Points. No dollar balance anywhere.
- Each milestone gets its own Staging review and its own way back: a feature switch where the change is behind one, otherwise a revert of the frontend PR.
- No product discovery is repeated and no approved decision is reopened.

## Consolidated tracker

One view of the whole approved scope: the original v1.1 plan, the approved visual baseline, creator styling and the
later founder instructions. Kept up to date in the same branches as the work (no separate documentation PRs).

**Stages**, in order. Each item shows the furthest it has reached:

- **Local**: built and tested on the development machine only.
- **Pushed**: on a development branch; CI only runs once a PR is opened.
- **CI**: a PR is open and all seven required checks passed.
- **Merged**: in `staging`.
- **Staging**: merged, its migration applied and its Staging check passing. Behind a switch unless stated.
- **Accepted**: the founder accepted it on Staging. Nothing has reached this stage yet.
- **Production**: released to members. Needs separate founder approval. Nothing in SP-PRODUCT-004 is here.

**Branches and merge order.** Each branch reaches Staging through its own PR, in this order, because each switch
migration rewrites `app_features` on top of the one before:

1. `claude/sp004-mentions-comments` (no migration): merged as PR 313
2. `claude/sp004-baseline` (no migration): PR 314, brought up to date with staging after 313
3. `claude/sp004-takes` (20270128100000, check 115): merged as PR 315
4. `claude/sp004-creator-styling` (20270128200000, check 116; already contains 2 and 3)
5. `claude/sp004-take-sequence` (20270128300000, check 117; already contains 2 to 4). Also changes the post-media
   function (clip links), which Staging deploys with the merge.
6. `claude/sp004-camera-cp` (no migration; contains 5): the original Connection Points card and the live camera.

### Phase 1: functional improvements

| Item | Stage | Branch / PR | Switch | Depends on | Open decisions | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- |
| New posts on Home and Profile (1.2, 1.2b) | Staging | PR 310 | `home_own_posts` (on) | | | Own posts and takes appear once, newest first, on every device, surviving refresh; measurement leaves them out (check 111) |
| In-view deletion and removal confirmations (1.1) | Staging | PR 310 | none (revert) | | | Sheet on phones, dialog on desktop, focus and position kept on Cancel, retry on failure |
| Simplified composer (1.3) | Staging | PR 310 | `composer_v2` (on) | | | Same limits and publish calls; topic chip inline; tools above the keyboard (check 112) |
| Profile Posts and Reposts grids (1.5) | Staging | PR 310 | `profile_grid` (on) | | | 3 columns on phones, 2 with large text; Back keeps position; Saved stays private (check 112) |
| Mentions: recording, alerts, suggestions in the simplified composer (1.4a) | Staging | PR 312 | `mentions` (off) | | Backfill, edits, cap ([MENTIONS.md](MENTIONS.md)); proposed defaults in use | One alert per person per item; never self or blocked; at most 10; no points (check 113, local test 940) |
| Mentions: autocomplete in comments, replies, conversations and the older composer (1.4b, 1.4c) | Merged (PR 313, all seven checks green; no migration, so nothing to apply) | `claude/sp004-mentions-comments`, PR 313 | `mentions` | 1.4a | | Same suggestions and rules in every box; email addresses ignored; nothing while off |
| Intermittent Add Your Take availability investigation | Pushed: confirmed defect fixed (a failed availability read never retried); open risks and missing data written up in [TAKES.md](TAKES.md) | `claude/sp004-takes` | `reactions` | | Staging reports (post, screen, time) if it still happens after the fix | Root cause found and written up; fix behind tests; the button shows whenever the server allows a take |

### Phase 2: visual redesign

All behind `design_v2` (on Staging, off). Approved screens are built from the baseline; the remaining screens need
founder-approved concepts first, which never blocks functional work.

| Item | Stage | Branch / PR | Depends on | Open decisions | Acceptance criteria |
| --- | --- | --- | --- | --- | --- |
| Tokens and first pass (2.1, 2.2) | Staging | PR 312 | | | Every text pair WCAG AA; app unchanged with the switch off (check 114) |
| Three-row cobalt header and scrolling (2.4) | Pushed | `claude/sp004-baseline` | 2.1 | Scrolling approved | Wordmark and all icons; strip folds on scroll down, returns on scroll up; Clique scrolls with the page |
| Connection Points strip and My Clique band | Pushed (strip), Staging (band, PR 312) | `claude/sp004-baseline` | 2.4 | Desktop strip width (with desktop concept) | Same figure, Simulated label and sheet; Clique ring and unseen badge |
| Editorial text posts (2.6) | Pushed | `claude/sp004-baseline` | 2.1 | | Format chosen only by length and first line break; never automatic emphasis |
| Creator styling through Aa (2.7) | Pushed: storage, reading, display, and the Aa panel with live preview in the simplified composer (marks follow edits; saved after publish; a refused save leaves the post plain) | `claude/sp004-creator-styling` | 2.6, take switches migration | | Bold, cobalt, seafoam underline on chosen words; four backgrounds, each AA; left or centre; live preview; invalid styles show plain (check 116, local test 950) |
| Immersive photo posts (2.3) | Staging (first pass), refinements Pushed | PR 312, `claude/sp004-baseline` | 2.1 | | Edge to edge, byline on gradient, menu beside the name |
| Immersive video posts | Not started | | 2.3 | Concept needed | Same treatment as photos; playback and completion counting unchanged |
| Slide-up conversations | Not started | | 2.3, conversations | Concept needed | Comments open over the post; same threads, mutes and pins |
| Discover, Create, Profile and other creators' profiles | First pass only (tokens) | PR 312 | 2.1 | **Concepts needed** | As approved concepts |
| My Split, Connection Points and My Clique screens | First pass only (tokens) | PR 312 | 2.1 | **Concepts needed** | Points only, "Simulation only, no cash value"; no earning limit shown as a ceiling |
| Authentication, onboarding and welcome tour | Not started | | 2.1 | **Concepts needed** | As approved concepts; same sign-in and safeguards |
| Notifications, Settings and Help | Not started | | 2.1 | **Concepts needed** | As approved concepts |
| Desktop, tablet and dark mode | Not started (dark tokens missing) | | 2.1 | **Concepts needed** | As approved concepts; dark pairs AA |

### Phase 3: camera and reactions

| Item | Stage | Branch / PR | Switch | Depends on | Open decisions | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- |
| Redesigned Add Your Take screen (3.1) | Pushed | `claude/sp004-takes` | `take_v2` | | | Original playable and credited on top, "Your take" section, Publish take; the original's video counts no completion (tested) |
| Direct camera and microphone access (3.2) | Pushed | `claude/sp004-takes` | `take_capture` | 3.1 | | Clear message when refused or no camera; file picker always left; camera released on stop, cancel or leaving |
| Photo and video capture (3.2) | Pushed | `claude/sp004-takes` | `take_capture` | | | Recordings pass the existing type, size and length checks unchanged; stops at the length limit |
| Live picture in picture reactions (3.2, 3.3) | Pushed: while recording (3.2) and as a published piece alongside the original (3.3) | `claude/sp004-takes`, `claude/sp004-take-sequence` | `take_capture`, `take_sequencing` | | D1 approved (separate recording, original by reference) | Original plays in a corner while recording; viewers see the member's clip over the original; never copied in |
| The five reaction modes: before, after, before and after, picture in picture, pause and comment (3.3) | Pushed: table, publish function, readers, clip links, editor, player, feed playback (check 117, local test 960, rollback 16/16) | `claude/sp004-take-sequence` | `take_sequencing` | 3.1, video posts on for clips | D1 to D4 approved | Up to 10 pieces; clips total 5 minutes; text pieces allowed; the creator's take setting applies; an intro never needs the original played first; plays as one video |
| Interactive pause, comment and resume (3.3) | Pushed, as above | `claude/sp004-take-sequence` | `take_sequencing` | | | Original freezes at each chosen moment, the comment plays over it, it resumes from the same moment; pauses a second apart, inside the original |
| Preview, retake and publishing | Pushed: whole-take preview, per piece retake (camera or file), text edit, move, delete; publish uploads clips through the existing pipeline and stores the take in one call, once per request id | `claude/sp004-takes`, `claude/sp004-take-sequence` | `take_capture`, `take_sequencing` | 3.2 | | Preview before publishing; one-tap retake; nothing published twice on retry; clips already uploaded are reused |

### Phase 4: testing and release

| Item | Stage | Notes |
| --- | --- | --- |
| Automated regression testing | Ongoing | Full unit suite green on every branch after each was brought up to date with staging (2267 baseline, 2284 takes, 2304 styling, 2323 sequence); local SQL tests 940, 950 and 960; rollback tests for every migration. Seven required CI checks run on each PR |
| Staging deployment and database verification | Done for PRs 310 and 312 (checks 111 to 114 pass) | Next: 115, 116 and 117 with the takes, styling and sequence PRs |
| Header jitter on Home (founder report, Dec 14; high priority before visual acceptance) | Fixed in the styling PR (116), then superseded: the strip itself is removed (row below) | **Confirmed defect, fixed.** The points strip folded by changing the header's height, which moved the feed and the scroll position, which unfolded it again. Now it slides over a fixed space and needs a deliberate scroll. Hook tests (old loop and bottom bounce), an app test, and a Chromium check on phone, tablet and desktop: old code 56 toggles in 3 s near the bottom, new code none. Real phones still to check with the rest of real-device testing |
| Connection Points back to the original card (founder decision, Dec 14) | Pushed on `claude/sp004-camera-cp` | Strip and folding removed from the header; the original card (balance or score, Simulated disclosure, progress, today, sheet) sits right below My Clique. Only this component reverts: cobalt header, Clique rings, icons, editorial posts and immersive media stay. App test covers placement, the empty header and the sheet |
| Live camera across Create Post and Add Your Take (founder decision, Dec 14) | Pushed on `claude/sp004-camera-cp` | **Confirmed defect fixed:** Camera was a file input with a camera hint, which some devices open as the photo library. Now Camera always opens the live viewfinder (rear first for a post, front first for a take, switchable where the device has both) with Photo and Video modes, sound, a timer to the 5:00 limit, then Retake or Use. Library alone opens existing media; the camera never falls back to it. Plain explanations for a refused camera, a refused microphone, no camera, a camera in use, an insecure page and a browser that can't record. Files go through the same checks, limits and upload; sequencing reuses the same camera. 13 camera tests and an app test. **Acceptance needs real iPhone (Safari) and Android (Chrome) checks** |
| Real-device testing | **Not started** | Needs real phones (iPhone Safari, Android Chrome): live camera in Create Post and Add Your Take (both cameras, both modes, permissions refused and allowed, retake), sequence recording and playback, and the Home header. Until then, insufficient evidence, not passed |
| Visual acceptance against approved concepts | Screenshots for the baseline (private review page) | Remaining screens wait for concepts |
| Founder acceptance | Not started | Per item, on Staging, switch by switch |
| Production readiness and deployment | Not started | Needs founder approval; every SP-PRODUCT-004 migration is held from member Production |

### Reconciliation with the v1.1 scope and later approvals

- **Backlog (non-critical):** on desktop the unfolded strip sits over the top of the left rail's first item, as the
  taller header did before the fix; a rail that follows the strip would be tidier.
- **Missing, not started:** immersive video and slide-up conversations; screens needing concepts (Discover, Create,
  profiles, My Split, Connection Points, My Clique, authentication, onboarding and welcome tour, Notifications,
  Settings, Help, desktop, tablet, dark mode); real device testing.
- **Potential risks (not defects):** a clip-heavy take uses the existing video limits (15 video uploads and 5 video
  posts a day), so a member can publish about one full ten-clip take a day; moderators reviewing a reported take see
  its caption and original, but the report snapshot does not yet include its clips (a hidden take keeps them as
  evidence); sharing a comment as a take stays a quick take (no sequence).
- **Waiting on founder decisions:** mentions (backfill, edits, cap); approval of the remaining screen concepts.
  Takes D1 to D4 are approved.
- **Nothing in the original scope has been dropped.** Creator styling, the three-row header, the folding strip and
  the takes switches are approved additions and are tracked above.

### Critical path

1. Staging PRs in merge order, each merged when its checks pass, with the Staging database run after each
   migration: mentions-comments (merged, 313), baseline (314), then takes (115), styling (116), sequence (117).
   All four remaining branches are rebuilt on the current staging and pushed.
2. Real-device testing of capture and sequence playback on Staging (phones), then founder acceptance of takes.
3. Concepts for the remaining screens, founder approval, then build. This is the longest stretch.
4. Founder acceptance switch by switch; Production approval.

## Phase 1: core experience

| # | Milestone | Switch / rollback | Backend | State |
|---|---|---|---|---|
| 1.1 | In-view confirmations: delete post, comment and reply, remove from Clique, remove repost, discard draft. Sheet on phones, centred dialog on desktop, focus and position kept on Cancel, retry on failure | Frontend revert | None | PR 310 |
| 1.2 | New posts on Home and Profile straight after publishing, once, by publication time, surviving a refresh; "View your take in Home" after a take | Frontend revert | None | PR 310 |
| 1.2b | Founder correction: own posts and takes in Home on every device and session, whatever their age; no 24 hour or 10 post limit | `home_own_posts`, off by default | B2, built ([HOME-OWN-POSTS.md](HOME-OWN-POSTS.md)) | PR 310 |
| 1.3 | Simplified composer: opens on "What's on your mind?", identity, Camera, Library, @, Publish kept above the keyboard, compact topic chip that expands inline when a topic is needed, same media limits, takes in the same composer with the credited original | `composer_v2`, off by default (20270127800000) | None | Built, next PR |
| 1.4 | @mentions in posts, comments and replies: suggestions near the cursor, keyboard and touch, connections first, email addresses left alone, one alert per person per item in the Activity Centre, no self alerts | New switch `mentions`, off by default | B1 ([MENTIONS.md](MENTIONS.md)) | Built (20270127900000, held from member Production): recording, Notifications behind the switch, suggestions in every place a member writes: both composers, comments, replies and conversations (branch `claude/sp004-mentions-comments`) |
| 1.5 | Profile Posts and Reposts as a grid: 3 columns on phones, 2 with large text, more on wide screens; photo, video poster with duration, text excerpt, take and repost marks; Back keeps the grid position; Saved stays private | `profile_grid`, off by default (20270127800000) | None (the existing lists carry what a tile needs) | Built, next PR |

## Phase 2: visual redesign

The founder approved the original visual references for implementation (Dec 13): Phase 2 proceeds without a further approval gate. Screenshots go with each completed milestone and are kept outside this repository.

| # | Milestone | Switch / rollback | State |
|---|---|---|---|
| 2.1 | Design tokens: cobalt for identity, seafoam for relationships, white for reading; type, spacing, elevation; light and dark | `design_v2`, off by default (20270128000000) | Built: light tokens behind `data-design="v2"` (src/app/designV2.css), contrast checked; dark tokens come with 2.5 |
| 2.2 | Home, Discover, Profile, My Split, My Clique in the new system | `design_v2` | Built (first pass): Your Clique continues the cobalt band with seafoam rings, borderless soft cards, bold headings, a round cobalt Create action, the profile cover in the new cobalts; Discover, My Split and My Clique take the tokens. Profile grid text tiles now show as tiles (with the switch off too) |
| 2.3 | Immersive content and slide-up conversations | `design_v2` | In progress: on Home and other lists a photo post runs edge to edge, the byline and caption (up to three lines) on a dark gradient over it, the actions in white below and Add your take as a full-width button where the repost menu would offer it. The post's own page keeps the full caption. Text posts keep the white card. Video and slide-up conversations next |
| 2.4 | Connection Points reachable from Home | `design_v2` | **Reverted by founder decision (Dec 14) to the original standalone card below My Clique; the header strip is gone.** History: built, then revised to the approved baseline (VISUAL-BASELINE.md): a three-row Home header (wordmark and all three icons; the Connection Points strip, which folds away while scrolling down; My Clique). First pass was a pill in the cobalt header (the same figure, name, Simulated label and sheet; a pause still shows on the pill). Home's header shows the wordmark, the pill and the bell on phones; Insights and Settings stay in the header of every other screen. My Clique follows as a cobalt band with large seafoam-ringed pictures and Edit |
| 2.5 | Remaining screens, tablet and desktop rail, dark mode | `design_v2` | Visual concepts for founder approval first, against VISUAL-BASELINE.md |
| 2.6 | Editorial text posts, automatic formatting | `design_v2` | Built: statement, headline and reading treatments decided only by length and the first line break (`src/app/textPostFormat.ts`); no automatic word emphasis |
| 2.7 | Creator styling (Aa in the composer: emphasis, four backgrounds, alignment, live preview) | its own switch | Next |

My Split keeps the approved corrections: points only, "Simulation only • No cash value", and the creator earning limit is not shown as a membership ceiling.

## Phase 3: enhanced Add Your Take

| # | Milestone | Switch / rollback | Backend |
|---|---|---|---|
| 3.1 | Stronger reaction screen: credited original playable above "Your take", distinct Publish take. **Built** on branch `claude/sp004-takes` (switch 20270128100000, check 115); the original's video plays there without counting towards a qualified completion | `take_v2` | None |
| 3.2 | Direct camera and microphone, photo and video recording, live picture in picture preview. **Built** on branch `claude/sp004-takes`: recordings go through the existing upload checks; the original plays in a corner and is never copied in; camera released on stop or cancel. Real device checks on Staging still needed (insufficient evidence until then) | `take_capture` | No table (see TAKES.md) |
| 3.3 | Before, after, both, alongside and interactive commentary; independent recording and original playback; repeated pause, comment, resume | `take_sequencing` | B3 below |

Phase 3 schema changes get a separate written review before they are built, as the scope requires. That review is [TAKES.md](TAKES.md): 3.1 and 3.2 need only switches; 3.3 waits for founder decisions D1 to D4.

## Backend additions to document before building

- **B1 Mentions.** Written up in [MENTIONS.md](MENTIONS.md): a mentions table keyed by stable member ids, recorded by triggers on posts and comments whenever the existing publish, comment and edit calls write text (no new arguments, no publish function replaced), checked at write and again at read, one alert per member per item, never to the author, no points, no backfill proposed. Three small decisions are listed there for the founder; the build follows the proposed defaults until then.
- **B2 Own posts on Home across devices.** Approved and built (founder correction, Dec 13): Home's list holds the member's own original posts and takes behind `home_own_posts`. See [HOME-OWN-POSTS.md](HOME-OWN-POSTS.md).
- **B3 Take capture and sequencing.** Recorded commentary segments and their timing against the original. Needs its own migration, storage rules within existing media limits, and the reaction attribution left as it is.

## Genuine blockers

None at present for Phases 1 and 2.

Known limits, stated plainly:

- Camera and microphone behaviour (Phase 3) can't be fully proven in CI's headless browser. Real device checks on Staging will be needed; until then that evidence is insufficient, not passed.
- Production release of any milestone needs founder approval.
