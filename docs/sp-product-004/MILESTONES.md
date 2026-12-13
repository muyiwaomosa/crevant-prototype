# SP-PRODUCT-004 v1.1: development milestones

Status: in development (authorized December 13, 2026). Staging only. Production deployment, any spending and any change to live economics need separate founder approval.

The founder's scope document and visual references are private and are not in this repository. This plan is written from them in engineering terms only.

Ground rules for every milestone:

- Backend contracts are preserved by default. Any backend addition is written up below first, then built in its own PR with its own migration and switch.
- Reward economics, attribution (including the 50/50 take split), privacy, blocks, mutes and security checks are unchanged. Mentions earn no Connection Points. No dollar balance anywhere.
- Each milestone gets its own Staging review and its own way back: a feature switch where the change is behind one, otherwise a revert of the frontend PR.
- No product discovery is repeated and no approved decision is reopened.

## Phase 1: core experience

| # | Milestone | Switch / rollback | Backend | State |
|---|---|---|---|---|
| 1.1 | In-view confirmations: delete post, comment and reply, remove from Clique, remove repost, discard draft. Sheet on phones, centred dialog on desktop, focus and position kept on Cancel, retry on failure | Frontend revert | None | PR 310 |
| 1.2 | New posts on Home and Profile straight after publishing, once, by publication time, surviving a refresh; "View your take in Home" after a take | Frontend revert | None | PR 310 |
| 1.2b | Founder correction: own posts and takes in Home on every device and session, whatever their age; no 24 hour or 10 post limit | `home_own_posts`, off by default | B2, built ([HOME-OWN-POSTS.md](HOME-OWN-POSTS.md)) | PR 310 |
| 1.3 | Simplified composer: opens on "What's on your mind?", identity, Camera, Library, @, Publish kept above the keyboard, compact topic chip that expands inline when a topic is needed, same media limits, takes in the same composer with the credited original | `composer_v2`, off by default (20270127800000) | None | Built, next PR |
| 1.4 | @mentions in posts, comments and replies: suggestions near the cursor, keyboard and touch, connections first, email addresses left alone, one alert per person per item in the Activity Centre, no self alerts | New switch `mentions`, off by default | B1 ([MENTIONS.md](MENTIONS.md)) | Built (20270127900000, held from member Production): recording, Notifications behind the switch, suggestions in the simplified composer. Suggestions in comment boxes are not built yet |
| 1.5 | Profile Posts and Reposts as a grid: 3 columns on phones, 2 with large text, more on wide screens; photo, video poster with duration, text excerpt, take and repost marks; Back keeps the grid position; Saved stays private | `profile_grid`, off by default (20270127800000) | None (the existing lists carry what a tile needs) | Built, next PR |

## Phase 2: visual redesign

The founder approved the original visual references for implementation (Dec 13): Phase 2 proceeds without a further approval gate. Screenshots go with each completed milestone and are kept outside this repository.

| # | Milestone | Switch / rollback | State |
|---|---|---|---|
| 2.1 | Design tokens: cobalt for identity, seafoam for relationships, white for reading; type, spacing, elevation; light and dark | `design_v2`, off by default (20270128000000) | Built: light tokens behind `data-design="v2"` (src/app/designV2.css), contrast checked; dark tokens come with 2.5 |
| 2.2 | Home, Discover, Profile, My Split, My Clique in the new system | `design_v2` | Built (first pass): Your Clique continues the cobalt band with seafoam rings, borderless soft cards, bold headings, a round cobalt Create action, the profile cover in the new cobalts; Discover, My Split and My Clique take the tokens. Profile grid text tiles now show as tiles (with the switch off too) |
| 2.3 | Immersive content and slide-up conversations | `design_v2` | In progress: on Home and other lists a photo post runs edge to edge, the byline and caption (up to three lines) on a dark gradient over it, the actions in white below and Add your take as a full-width button where the repost menu would offer it. The post's own page keeps the full caption. Text posts keep the white card. Video and slide-up conversations next |
| 2.4 | Connection Points reachable from Home | `design_v2` | Built, then revised to the approved baseline (VISUAL-BASELINE.md): a three-row Home header (wordmark and all three icons; the Connection Points strip, which folds away while scrolling down; My Clique). First pass was a pill in the cobalt header (the same figure, name, Simulated label and sheet; a pause still shows on the pill). Home's header shows the wordmark, the pill and the bell on phones; Insights and Settings stay in the header of every other screen. My Clique follows as a cobalt band with large seafoam-ringed pictures and Edit |
| 2.5 | Remaining screens, tablet and desktop rail, dark mode | `design_v2` | Visual concepts for founder approval first, against VISUAL-BASELINE.md |
| 2.6 | Editorial text posts, automatic formatting | `design_v2` | Built: statement, headline and reading treatments decided only by length and the first line break (`src/app/textPostFormat.ts`); no automatic word emphasis |
| 2.7 | Creator styling (Aa in the composer: emphasis, four backgrounds, alignment, live preview) | its own switch | Next |

My Split keeps the approved corrections: points only, "Simulation only • No cash value", and the creator earning limit is not shown as a membership ceiling.

## Phase 3: enhanced Add Your Take

| # | Milestone | Switch / rollback | Backend |
|---|---|---|---|
| 3.1 | Stronger reaction screen: credited original playable above "Your take", distinct Publish take | `take_v2` | None |
| 3.2 | Direct camera and microphone, photo and video recording, live picture in picture preview | `take_capture` | B3 below |
| 3.3 | Before, after, both, alongside and interactive commentary; independent recording and original playback; repeated pause, comment, resume | `take_sequencing` | B3 below |

Phase 3 schema changes get a separate written review before they are built, as the scope requires.

## Backend additions to document before building

- **B1 Mentions.** Written up in [MENTIONS.md](MENTIONS.md): a mentions table keyed by stable member ids, recorded by triggers on posts and comments whenever the existing publish, comment and edit calls write text (no new arguments, no publish function replaced), checked at write and again at read, one alert per member per item, never to the author, no points, no backfill proposed. Three small decisions are listed there for the founder; the build follows the proposed defaults until then.
- **B2 Own posts on Home across devices.** Approved and built (founder correction, Dec 13): Home's list holds the member's own original posts and takes behind `home_own_posts`. See [HOME-OWN-POSTS.md](HOME-OWN-POSTS.md).
- **B3 Take capture and sequencing.** Recorded commentary segments and their timing against the original. Needs its own migration, storage rules within existing media limits, and the reaction attribution left as it is.

## Genuine blockers

None at present for Phases 1 and 2.

Known limits, stated plainly:

- Camera and microphone behaviour (Phase 3) can't be fully proven in CI's headless browser. Real device checks on Staging will be needed; until then that evidence is insufficient, not passed.
- Production release of any milestone needs founder approval.
