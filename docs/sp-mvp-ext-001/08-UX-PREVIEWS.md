# SP-MVP-EXT-001 · 08 · UX previews

**Status: PROPOSAL.** These are interactive design previews, not production code
and not a founder approval. Every point value, multiplier, tier name, cooldown and
grace period shown is an illustrative example and is labelled "example" on screen.
All people, posts and numbers are sample data.

## How to view

* Open `docs/sp-mvp-ext-001/previews/index.html` in any browser. It is one
  self-contained file (about 550 KB). The app's own Inter and Archivo fonts and
  its sample tour photos are embedded, and the file makes no network requests.
* Use the dark bar at the top to switch screens (or the ‹ › buttons). "Reset
  screen" restores a screen's starting state (and replays the points animation on
  screen 9). The bar is not part of the app.
* Every onboarding step is live. Change the answers and the following steps and
  the step count change with them.
* Direct links: `index.html#s=b-share` opens Journey B at "What would you like to
  share?" and `index.html#s=12` opens screen 12. Adding `?shot=1` hides the bar
  and freezes animations, which is how the screenshots were taken.
* Screenshots are in `docs/sp-mvp-ext-001/previews/screens/`:
  * every screen and journey step at 390×844 and 1280×800 (device scale factor 2);
  * a full-length phone capture (`-390-full.png`, at 1x) wherever the page scrolls.
  * 102 PNGs, about 8 MB in total; the largest is 357 KB.
  * Journey files are named `00<journey><step>-journey-<journey>-<step>`, for
    example `00d05-journey-d-subjects-390.png`.
* Automated checks run on every screen at both widths. They found:
  * no horizontal page scroll;
  * no script errors;
  * zero axe-core violations (WCAG 2.0 to 2.2, A and AA rules).
* A scripted click-through checks the step logic:
  * adding Create and share to a learner turns 5 steps into 7;
  * choosing Teaching adds the two optional steps, making 9;
  * subjects are pre-filled from life areas;
  * the social sharer gets no outcome or background steps.

## Naming and principles used

* **Focus areas.** The member's own growth choices are called **focus areas**,
  never "goals", because "goals" already means creator qualification goals in My
  Split. This applies to the onboarding and Settings copy, to Discover ("For your
  focus areas") and to Control Center.
* **Priority.** Within focus areas, the optional star is called **Priority**, so
  that "focus" isn't used twice.
* **One account type.** Every member can create and consume. "What brings you to
  Splitpost?" only shapes the first suggestions and which short questions follow.
  It can be changed in Settings and never limits what anyone can post or follow.
* **Onboarding principle.** "Ask only what we need to establish the first
  meaningful connection. Learn the rest progressively." Every step is
  multi-select where it makes sense. Every step has Back and Skip and saves
  progress. Everything is editable later. Each journey ends at "People you might
  like", which is the first meaningful connection, then a summary.

## Design basis

* **Cobalt Signature**, using the role tokens in `src/index.css` and SP-UX-001
  section 6:
  * cobalt only on the header band, primary actions, the Connection Score chip,
    the My Split hero and the active navigation capsule;
  * ivory page, white cards and one soft cobalt-tinted shadow;
  * seafoam for Clique identity and apricot for Connection Points;
  * Lucide icons at stroke 2.
* **Latest layout from PR #196** (`claude/sp-ux-002-corrections`):
  * Home without the filter strip;
  * the new profile header;
  * Insights and Settings in the header band.
* **Five primary destinations, unchanged:** Home, Discover, Create, My Split and
  Profile. On phones they sit in the floating pill bar. From 900px wide there is
  a left rail plus a right context rail. No destination was added:
  * onboarding is the existing setup flow;
  * focus areas and the creator profile live in Settings;
  * content opportunities live in Insights, in the header band;
  * loyalty lives on Clique, Profile and My Split;
  * the founder tools live in Control Center.
* **Copy** is warm, plain and non-clinical. Outcomes are phrased as what people
  gain.
* **Accessibility basics:**
  * AA contrast from the approved token pairs;
  * a 2.5px focus ring;
  * 40 to 44px touch targets;
  * labelled controls, with `aria-pressed`, `role="checkbox"` and `role="switch"`;
  * dialogs with `aria-modal` that close on Escape;
  * a polite live region for confirmations;
  * reduced motion respected.

## Onboarding: the four journeys

Step 1 is today's "Set up your profile" (username and display name), unchanged.
Step 2 is the one new branching question, "What brings you to Splitpost?":
Learn and grow, Connect and explore, Create and share (multi-select). The
following steps are conditional:

| Choice | Steps it adds |
|---|---|
| Learn and grow | Life areas (8, multi-select), then optional focus areas (domain, then what you'd love more of, with optional Priority) |
| Connect and explore | Interests (sports, comedy, music, travel and more) |
| Create and share | What would you like to share? (5 purposes), then What do you enjoy creating content about? (subjects from the same taxonomy, optional specific topics) |
| Create, with Teaching or Inspiration chosen | Optional "How would you like your content to help people?" (matrix outcomes, phrased positively), then optional "What's behind your content?" (7 backgrounds plus one optional sentence, labelled self-described) |
| Everyone | People you might like (the first connection), then a summary |

**Deduplication.** A member who picks both Learn and Create chooses life areas
once. The subjects step is pre-filled from those areas, or from interests for a
Connect plus Create member, with a note saying so. The summary says life areas
were chosen once and serve both purposes.

### Step counts and time estimates

Each step shows "Step k of N" and the estimate ("about 1 minute in total" up to 6
steps, "about 2 minutes" above). The summary screen is not counted.

| Journey | Who | Steps | Optional steps | Estimate | Screens |
|---|---|---|---|---|---|
| A | Learner: Learn and grow only (Sarah) | **5**: Name, What brings you, Life areas, Focus areas, People | 1 (Focus areas) | about 1 minute | `00a01` to `00a06` |
| B | Teacher building an audience: Create and share, Teaching (Amara) | **7**: Name, What brings you, Share, Subjects, How content helps, Background, People | 2 | about 2 minutes | `00b01` to `00b07` (B starts at step 2; step 1 is `00a01`) |
| C | Social sharer: Connect and explore plus Create, Personal life (Kofi) | **6**: Name, What brings you, Interests, Share, Subjects, People | 0 | about 1 minute | `00c01` to `00c06` |
| D | Learn plus Create, Teaching and Inspiration (Jordan) | **9**: Name, What brings you, Life areas, Focus areas, Share, Subjects (pre-filled), How content helps, Background, People | 3 | about 2 minutes | `00d01` to `00d09` |

Journey C asks no problems and no outcomes, and finishes with no focus areas. It
also shows that completing onboarding with no focus areas is fine. Journey A shows
the private focus-area path. A member can also skip every optional step in any
journey.

**Challenge: Journey D is the longest at 9 steps.** Three of them are optional,
and two of those (How content helps and Background) only feed creator matching.
Following the founder's own principle, the simpler option is to move those two
steps out of onboarding. They would be offered in Settings › Your creator profile
and prompted once, after the creator's first post. That makes B 5 steps and D 7,
both about 1 minute. I recommend this. The previews show the founder's flow as
specified, so both options can be judged.

## Screens

| # | Screen | What it shows | Reuses | Deliberately left out |
|---|---|---|---|---|
| A to D | Onboarding journeys (above) | Intentions, conditional branches, live step count, skip and back on every step, saved progress, private focus areas, self-described background, deduplicated subjects, people to follow, summary | The existing setup flow (`SETUP_STEPS`, `SetupProgress`, logo top-left, no header band, Skip for now, "Your profile is ready") | No compulsory question, no self-rating, no problem-first questions, no "pick at least N", no verification of background |
| 3 | Settings › Discover and interests | A new "Your focus areas" card with up and down reorder, Priority star, remove and "Add a focus area". A "Use my focus areas in Discover" switch pauses suggestions without deleting anything. "Delete all focus areas" asks for inline confirmation and leaves an empty state. The existing interests and activity cards are kept | The existing `DiscoverSettingsPage` | No separate page or Settings row, no drag to reorder, no per-item privacy levels (always private) |
| 4 | Discover with focus areas | Four sections: For your focus areas (each tile says why), Creators who can help ("Suggested from what they post. Not a check of qualifications."), From your interests, and Something new | The existing Discover header, tabs, search, tiles, creator carousel and the "outside your interests" divider | No changes to Home, no new tab, no match scores, no "expert" labels |
| 5 | Why am I seeing this? | A private sheet: "Because you're working on healthier communication". It has Not relevant (with Undo) and Edit preferences | The existing sheet and toast | No reason codes, no feedback form |
| 6a | Create (unchanged) | The current Create screen untouched: no tag form and no AI wait | `ComposePage` | Nothing added |
| 6b | After publishing | The post is live at once. Under the author's own post sits a quiet "Suggested topics" row with "Review, optional" | The existing post card | No notification or blocking prompt; readers never see it |
| 7 | Optional topic corrections | Tap a topic to keep it, × to remove it (with Undo), or add one from a search of the controlled list. "Done" or "Not now". Says plainly that suggestions can be wrong and never change who sees the post on Home | The existing sheet, chips and search field | No free-text tags, no confidence scores |
| 8a | Clique loyalty | Your Clique with a private loyalty card. Per creator: tier (example), an 8-week consistency meter, what the next tier needs, a grace notice for a quiet creator, and Remove always visible. Slots and cooldown are explained, and "How loyalty works" expands | The existing Clique page, seafoam ring and chip | No leaderboard, no loss warnings on Remove |
| 8b | Loyalty on a creator profile | The PR #196 profile header for Lena, then "Your loyalty with Lena". Only the viewing member sees it | The PR #196 profile | No public tier or "top fan" badge |
| 9 | Points as you view | Home unchanged. On server confirmation: a +8 CP float, the score chip pops, and "+8 Connection Points · Loyal ×2 with Lena · example" | The existing Clique row, score chip, post card and recognition pattern | No sound, confetti or per-like points |
| 10 | My Split loyalty overview | A simulated, non-redeemable balance, loyalty by creator, this week's consistency, and "Rewards, coming later · examples only" with no numbers or money | The existing My Split hero and Simulated label | No prices or conversion rates |
| 11 | Control Center: topics and focus areas | Draft vs active version. A topic table with synonyms, mappings and status. Add, Merge and Deprecate. A mapping editor (focus-area outcome to topics, Core or Related). Publishing needs an audit note and is recorded in an audit history | The existing Control Center page and its section chips | No bulk import, no AI-proposed changes |
| 12 | Control Center: demand and supply (extended) | Three headline tiles. Per domain: **demand** (members seeking), **intended supply** (declared creators), **actual supply** (active creators posting classified content, plus eligible posts), members per active creator and a gap type (**Recruit** = few have declared; **Activate** = declared but not posting). "Declared vs observed" shows where declared and actual supply differ. "Acquisition opportunities" lists the top gaps. Groups under 5 show "fewer than 5" or "hidden". On phones the table becomes cards | The existing Control Center, Ecosystem Health cards and the "fewer than N" wording from Insights | No member-level drill-down, no list of who declared what, no raw posts-to-members ratios |
| 13 | Settings › Your creator profile (new) | Editable intentions, sharing purposes, subjects, how content helps, and self-described background. "Show on my profile" is off by default. "This never limits what you can post." Clearing it doesn't affect posts or followers | Existing Settings card, chip and switch patterns | No verification, no public subject badges by default |
| 14 | Insights: content opportunities (should-have, advisory) | Up to two ideas in the creator's own subjects, in bands ("Many members", "Some members"), never counts. Each has "Not for me", and the whole card can be turned off. "It isn't a trend or a promise of reach. Post what you care about." | The existing Insights page and cards | No viral or trending framing, no reach predictions, no exact numbers, nothing shown below the threshold |

## Simplicity choices and challenges worth noting

* **One branching question, not three journeys.** Members with several intentions
  answer each shared question once (life areas, subjects). There is no separate
  creator onboarding.
* **Outcomes, not problems.** Learners are asked what they'd love more of, and
  creators how their content could help. Problems stay internal to the Human
  Needs Matrix.
* **Priority instead of ranking.** One optional star. Reordering lives in
  Settings.
* **Self-described, private by default.** Creator background is never verified
  and never public unless the creator turns it on. This avoids implying expertise
  Splitpost hasn't checked, which matters for financial, medical and relationship
  advice.
* **Background only for Teaching or Inspiration.** The source is ambiguous about
  whether the background step follows every Create choice. The previews ask it
  only when Teaching or Inspiration is chosen, which keeps social sharers at 6
  steps.
* **Content opportunities are banded and opt-out.** Exact counts would invite
  gaming and could reveal small groups. Bands above the threshold give the same
  advice with less risk.
* **Founder gaps separate Recruit from Activate.** These are cheaper,
  different actions: inviting declared creators to post costs less than recruiting
  new ones.
* **Declared vs observed is a planning tool, not a judgement.** Observed supply
  depends on classification, which can be wrong. It is never shown per creator.
* **Classification stays invisible to readers.** Only the author sees suggested
  topics, and corrections are optional.
* **Loyalty is private and per creator.** Four tiers are shown because the source
  proposes four; three would be simpler.
* **Cooldown only when full (proposal).** With 25 places, a cooldown on every
  removal adds friction without benefit. "No instant restoration on rejoin"
  already stops slot cycling.
* **Rewards teaser has no numbers.**

## Open questions for the founder (recommendations in brackets)

1. Move "How content helps" and "Background" out of onboarding, to Settings plus
   a prompt after the first post? (Yes: Journey B drops to 5 steps and D to 7.)
2. Should "Show self-described background on my profile" default to off? (Yes.)
3. Ask the background step only after Teaching or Inspiration? (Yes, as previewed.)
4. Content opportunities: banded wording and a threshold of 20 or more members per
   idea before anything shows? (Yes. 5 is the floor for founder aggregates; a
   creator-facing card needs a higher bar.)
5. Four loyalty tiers or three? (Three.)
6. Cooldown on every removal, or only when the Clique is full? (Only when full.)
7. Keep the "viewing" progress line on Clique posts? (Test without it first.)
