# SP-MVP-EXT-001 · 08 · UX previews

**Status: PROPOSAL.** These are interactive design previews, not production code
and not a founder approval. Every point value, multiplier, tier name, cooldown and
grace period shown is an illustrative example and is labelled "example" on screen.
All people, posts and numbers are sample data.

## How to view

* Open `docs/sp-mvp-ext-001/previews/index.html` in any browser. It is one
  self-contained file (about 520 KB): the app's own Inter and Archivo fonts and
  the app's own sample tour photos are embedded, and it makes no network requests.
* Use the dark bar at the top to switch screens (or the ‹ › buttons). "Reset
  screen" restores a screen's starting state (and replays the points animation on
  screen 9). The bar is not part of the app.
* Direct links: `index.html#s=4` opens screen 4. Adding `?shot=1` hides the bar
  and freezes animations, which is how the screenshots were taken.
* Screenshots are in `docs/sp-mvp-ext-001/previews/screens/`: every screen at
  390×844 and 1280×800 (device scale factor 2), plus a full-length phone capture
  (`-390-full.png`, at 1x) for screens that scroll. 46 PNGs, about 4 MB in total,
  the largest 357 KB.
* Automated checks run on every screen at both widths: no horizontal page scroll,
  no script errors, and axe-core (WCAG 2.0 to 2.2 A and AA rules) with zero
  violations.

## Design basis

* **Cobalt Signature**, using the role tokens in `src/index.css` and SP-UX-001
  section 6: cobalt only on the header band, primary actions, the Connection Score
  chip, the My Split hero and the active navigation capsule; ivory page, white
  cards with the one soft cobalt-tinted shadow; seafoam for Clique identity;
  apricot for Connection Points. Type scale 12 / 13 / 15 / 17 / 20 / 26 / 34 to 40,
  radii 10 / 16 / 22 / 28, Lucide icons at stroke 2.
* **Latest layout from PR #196** (`claude/sp-ux-002-corrections`): Home without the
  filter strip, the new profile header (cover band, overlapping rounded-square
  picture, identity, one counts card, then actions), Insights and Settings in the
  header band.
* **Five primary destinations, unchanged**: Home, Discover, Create, My Split,
  Profile. The floating pill bar on phones, the left rail plus right context rail
  from 900px. No new destination was added: goals live in onboarding and in
  Settings, loyalty lives on the existing Clique screen, profile and My Split, and
  the founder tools live in Control Center.
* **Copy**: warm, plain, non-clinical. Outcomes are phrased as aspirations ("Healthier
  communication", "Paying off debt") rather than problems or diagnoses.
* **Accessibility basics**: AA contrast from the approved token pairs, visible
  2.5px focus ring, 40 to 44px touch targets, labelled controls, `aria-pressed`
  and `role="switch"` for toggles, dialogs with `aria-modal` and Escape to close,
  a polite live region for confirmations, reduced motion respected.

## Screens

| # | Screen | What it shows | Reuses | Deliberately left out |
|---|---|---|---|---|
| 1 | Registration: life areas | Step 2 of 5 (new, optional). Eight life areas as a multi-select grid, "Just here for fun? Skip to interests" link near the top and a full-width "I'm just here for interests" button, Back, Skip for now, Continue, "Progress saved", "Only you see this" | The existing setup flow (`SETUP_STEPS`, `SetupProgress`, logo top-left, no header band, Skip for now) | No compulsory question, no self-rating, no ranking of areas, no "pick at least N" |
| 1b | Registration: interests only | The existing interests step ("What are you into?") reached directly, with Personal stories added to the list and a note that skipping life areas is fine | Existing interests step and topic list | No nudge back to goals |
| 1c | Registration: done, no goals | Completion with zero goals, saying plainly that Home is the people you follow and goals can be added later in Settings | Existing completion card and "People to follow" step | No "complete your profile" pressure or percentage |
| 2 | Goals: progressive depth | Relationships opens into Marriage, Dating, Parenting, Friendships & family (multi-select). Each chosen domain asks one aspiration question with multi-select outcomes, "Something else? Tell us in your own words", and an optional Focus star per outcome. Finances and Career stay collapsed with a one-line summary | Setup card, chips (`pick`), seafoam privacy note | No "what's wrong" question first. Problems are mapped behind the scenes from the outcome (the Human Needs Matrix row), so the member is never asked to name a struggle. No severity or frequency questions. Focus is a nudge, never a filter |
| 3 | Settings › Discover and interests | New card "What you're growing in": reorder (up and down buttons, not drag), Focus star, remove, Add a goal. "Use my goals in Discover" switch pauses without deleting. "Delete all goals" with an inline confirmation and an empty state. Existing "Your interests" and "Your activity in Discover" cards stay | The existing `DiscoverSettingsPage` (same title, subtitle, card style, the existing activity switch and reset) | No separate goals page, no new Settings row, no per-goal privacy levels (goals are always private) |
| 4 | Discover with goals | Sections: For your goals (each tile carries "For healthier communication"), Creators who can help ("Suggested from what they post. Not a check of qualifications."), From your interests, and "Something new, outside your usual" | The existing Discover header, For you / People / Topics tabs, search, photo-left tiles, "Creators to discover" carousel, the "outside your interests" divider | No goal badges on Home, no new tab, no scores or match percentages, no "expert" labels |
| 5 | Why am I seeing this? | A private sheet: "Because you're working on healthier communication", what the post is about, "Jordan doesn't know what you're working on", Not relevant and Edit preferences. Not relevant hides the tile with Undo | Existing sheet pattern (bottom sheet on phone, centred dialog on desktop), toast | No reason codes, no "never show this creator", no feedback form |
| 6a | Create (unchanged) | The current Create screen, untouched: no tag form, no AI wait, Post publishes at once | Existing `ComposePage` including its existing optional topic picker | Nothing added |
| 6b | After publishing | "Posted. It's on your followers' Home now." Under the creator's own post, a quiet row: "Suggested topics" with dashed chips and "Review, optional" | Existing post card and success message | No notification, no badge, no blocking prompt. Only the author sees the row |
| 7 | Optional topic corrections | Sheet: tap a chip to keep it, × to remove (with Undo), add from a search of the controlled topic list. "Done" or "Not now". States clearly that topics never change who sees the post on Home, and that suggestions can be wrong and don't rate the post | Existing sheet, chips, search field | No free-text tags (topics come from the controlled list), no confidence scores, no purpose or perspective fields for creators to fill |
| 8a | Clique loyalty | The existing Your Clique screen with a private "Loyalty with each creator" card: per creator tier and multiplier (example), an 8-week consistency meter (caught up, missed, no new posts), what the next step needs, a grace notice for a quiet creator ("on hold, not lost"), Remove always visible with an inline confirmation that says loyalty restarts at New if re-added. "Slots and cooldown" explains the cooldown. "How loyalty works" expands | Existing Clique page title and subtitle, seafoam ring and chip, Remove | No leaderboard, no countdown pressure, no "you'll lose X points" warning on Remove, no streak-loss alerts |
| 8b | Loyalty on a creator profile | The PR #196 profile header for Lena, then a private "Your loyalty with Lena" card (only the viewing member sees it; Lena never does) | PR #196 profile header, counts card, Following and In your Clique actions | No public tier, no "top fan" badge, nothing in the creator's insights |
| 9 | Points as you view | Home unchanged. A thin progress line shows a qualified view in progress; on server confirmation a "+8 CP" float rises, the score chip pops to 1,248 and "+26 today", and the post shows "+8 Connection Points · Loyal ×2 with Lena · example". A footnote explains that likes, saves and reopening don't add more | Existing Clique row, Connection Score chip, post card, the "+N Connection Points with a check" recognition and the CSS-only pop and float animations | No sound, no confetti, no per-like points, no countdown timer. The progress line is a proposal and could be dropped if it encourages staring |
| 10 | My Split loyalty overview | Cobalt hero "Connection Points 1,248 · Simulated · Not redeemable yet. Points have no cash value." Loyalty by creator (tier, meter, streak), This week, and a dashed "Rewards, coming later · coming later, examples only" teaser listing kinds of rewards with no numbers or money | Existing My Split hero with the apricot seam, cards, Simulated label | No prices, no points-to-dollars, no partner logos, no "you could earn" projections |
| 11 | Control Center: topics and goals | Active v3 vs Draft v4 cards; topic table with synonyms, mappings, posts and status (Active, New in draft, Merging, Deprecating); Add, Merge, Deprecate; a mapping editor (outcome to topics, Core or Related); a publish panel listing the draft's changes with a required audit note, then an audit history | Existing Control Center page, its section chips and `Panel` card style | No bulk import, no AI-suggested taxonomy changes, no per-topic weights beyond Core and Related, no scheduling |
| 12 | Control Center: demand and supply | Filters, three headline tiles, a table by domain: members seeking, active creators, eligible posts, members per active creator (one cobalt bar), suggestion-to-follow rate, and status (Unmet, Served, Suppressed). Groups under 5 show "fewer than 5" and "hidden". "Where to find more creators" lists the top three gaps. A privacy note says 5 is a floor, not a guarantee. On phones the table becomes cards | Existing Control Center and Ecosystem Health cards; the existing "fewer than N" suppression wording from Insights | No member-level drill-down, no raw posts-to-members ratios, no per-creator rankings |

## Simplicity choices and challenges worth noting

* **One place for goals.** Onboarding captures them once; Settings edits them.
  There is no goals hub, no progress tracking against goals and no "goal
  achieved" moments. Consumption is not evidence of a life outcome.
* **Outcomes only, not problems.** Asking "What would you love more of in your
  marriage?" gets the same matching signal as "What's going wrong?" with far less
  sensitive disclosure. Recommend the founder keeps problems internal to the
  Human Needs Matrix.
* **Focus instead of ranked priorities.** A star per goal is easier than ranking,
  and never excludes anything. Reordering in Settings is optional.
* **No step 2 by default for existing members.** The old "what brings you here"
  step was retired by BL-005 for being a drop-off point. The new step is
  skippable in one tap and existing members get it only from Settings. Measure
  completion and abandonment in the pilot before making it more prominent.
* **Classification stays invisible to readers.** Only the author sees suggested
  topics; readers see the existing single topic line. Corrections are entirely
  optional and never delay or affect Home distribution.
* **Loyalty is private and per creator.** No public tiers or fan rankings, which
  avoids status pressure and creator-side manipulation. Four tiers are shown
  because the source proposes four; three (New, Regular, Loyal) would be simpler
  to explain and test.
* **Cooldown only when full (proposal).** With 25 places and most members using
  far fewer, a cooldown on every removal adds friction without preventing
  anything. The preview shows it applying only when the Clique is full, plus "no
  instant restoration" on rejoin, which already blocks slot cycling.
* **Grace without loss aversion.** Quiet creators pause the meter; members are
  never warned about losing a streak, and Remove never shows what they would lose.
* **Rewards teaser has no numbers.** It names kinds of rewards only, to avoid any
  promise of value or redemption.
* **Founder tools are tables, not dashboards.** Comparable ratios only (members
  per active creator), one hue, a text status with an icon, and suppression shown
  explicitly rather than silently dropped.

## Open questions for the founder (recommendations in brackets)

1. Should the goals step appear in onboarding for new members at all during the
   pilot? (Yes, but skippable and measured; drop it if completion falls.)
2. Four loyalty tiers or three? (Three.)
3. Cooldown on every removal, or only when the Clique is full? (Only when full.)
4. Show the "viewing" progress line on Clique posts? (Test without it first; it
   can encourage staring at a post rather than reading it.)
5. Tier names (New, Regular, Loyal, Devoted are placeholders). (Keep plain names;
   avoid status words like "Top fan".)
