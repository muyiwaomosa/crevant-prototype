# SP-MVP-EXT-001 · 08 · UX previews (revision 3)

**Status: PROPOSAL.** Interactive design previews, not production code and not a
founder approval. Revision 3 applies the founder direction of Dec 3 (second
message), sections 1, 3, 5 (P16 to P18), 7.8 and 7.9, and delivers items 4
(simplified onboarding previews) and 8 (My Split, creator profile and points
feedback previews) of section 12.

Every point value, boost, limit and duration on screen is **illustrative** and
carries an "illustrative" label. None is an approved economic parameter. In the
build they would come from versioned configuration marked unapproved (stream C2),
never from code. All people, posts and numbers are sample data.

## How to view

* Open `docs/sp-mvp-ext-001/previews/index.html` in any browser. It is still one
  self-contained file (about 551 KB). The app's Inter and Archivo fonts and its
  sample tour photos are embedded, and it makes no network requests.
* Use the dark bar at the top to switch screens, or ‹ ›. "Reset screen" restores
  a screen's starting state (and replays points feedback on 9a to 9c). The bar is
  not part of the app.
* Direct links: `index.html#s=o-intro`, `index.html#s=10b`. Adding `?shot=1` hides
  the bar and freezes animation; that is how the screenshots were taken.
* Screenshots are in `docs/sp-mvp-ext-001/previews/screens/`: every screen at
  390×844 and 1280×800 (device scale factor 2), plus a full-length phone capture
  (`-390-full.png`, reduced to 1x) where the page scrolls. 77 PNGs, about 7.8 MB,
  largest 354 KB. The 102 PNGs of revision 2 were removed.
* Checks run on every screen at both widths: no horizontal page scroll, no script
  errors, zero axe-core violations (WCAG 2.0 to 2.2, A and AA rules).
* A scripted click-through (12 checks, all passing) confirms the logic:
  the Create and share path is 7 steps and unticking it gives 5; Skip on the
  intro and on What matters drops the dependent steps, leaving 4; a fourth
  current priority is refused; the observed summary cannot be allowed until a use
  is ticked, and withdrawal turns it off; the Not earned filter shows only
  not-earned entries.

## Principles applied

* **Invisible Intelligence.** The Human Needs Matrix, intention types and
  capability mappings still sit underneath. The member sees interests, a few
  optional priorities, and plain reasons ("Because family life matters to you").
  No question asks about problems, development goals or who someone wants to
  become.
* **Familiar Rewards.** My Split reads like Scene+, PC Optimum or Starbucks
  Rewards: big balance, how it works, active boosts, progress to the next
  benefit, recent earnings, full points activity, rewards availability.
* **Predictable Earning.** Base points continue on every eligible new Clique
  post. When a boost is used up the screens say so and say that base earning
  continues. Nothing implies earning has stopped.
* **One member identity.** No member is labelled creator or consumer. "Create and
  share" is one optional choice among three, and Settings calls the creator side
  "What you share", not "creator profile".
* **Cobalt Signature** unchanged: role tokens from `src/index.css`, cobalt only on
  the header band, primary actions, the points card and the My Split hero;
  seafoam for Clique and progress; apricot for points and boosts; Lucide icons.
  Layout follows PR #196. Five primary destinations unchanged.
* **Value proposition.** "Discover what matters. Stay connected. Get rewarded."
  appears on the first onboarding step and as the Discover subtitle's first
  phrase; "Don't just post. Get your split." stays the signature on the first
  step, the final onboarding step and the My Split header.

## Terminology applied

| Avoid | Used in the previews |
|---|---|
| Who do you want to become? / life areas to grow in | **What matters to you?** (onboarding step 3, Settings) |
| What areas of life do you want to improve? | **Make Splitpost yours** (the Settings page title) |
| What are your personal goals? / focus areas | **What would you like to see more of** (Content ideas), **Right now** for priorities |
| What problems do you want to solve? | **What are you interested in right now?** (onboarding step 4) |
| What value do you intend to contribute? | **What do you love to share?** (onboarding step 5, Settings) |
| Personal growth journey | Not used anywhere |
| Loyalty multiplier | **Points boost** |
| Qualified consumption | **Eligible posts**, "Eligible for points" on a post |
| Loyalty tier | **Boost status** |
| Ledger | **Points activity** |
| Membership cooldown | **Next available Clique slot** |

"Focus areas", "Learn and grow", "working on", "help people", "Creators who can
help" and the tier names (New, Regular, Loyal, Devoted) no longer appear.

## Onboarding: one recommended flow

Replaces journeys A, B, C and D (and the combined learner plus creator journey).

| Step | Screen | Asked of | Notes |
|---|---|---|---|
| 1 | Set up your profile | Everyone | Unchanged step, with the value proposition above the fields |
| 2 | What would you like to do on Splitpost? (optional) | Everyone | Learn and explore, Connect with people, Create and share. Multi-select. Only Create and share adds steps. "Skip the questions" link |
| 3 | What matters to you? | Everyone | Interests in eight groups from everyday fun (comedy, music, food) to relationships, money, work, health, faith, learning and community. **No upper limit.** Express consent, unticked, once per sensitive group (relationships, money, health, faith), as 09 section 6 requires |
| 4 | What are you interested in right now? (optional) | Anyone who chose something in step 3 | Up to three current priorities. They lift relevance; nothing is excluded |
| 5 | What do you love to share? | Create and share only | Subjects pre-selected from step 3 (no double picking), optional specialties |
| 6 | What kind of posts do you like to make? | Create and share only | Content purposes: Teach and explain, Inspire and encourage, Share my life, Entertain, Start conversations |
| 7 | People you might like | Everyone | First meaningful connection; skippable |
| Done | You're all set | Everyone | Summary, what stays private, what comes later, points in three lines |

* **Length:** 5 steps without Create and share ("about 1 minute"), 7 with it
  ("under 2 minutes"). Revision 2 ranged from 5 to 9. Timing still needs real
  usability testing.
* **Skip paths:** every step after step 1 has Skip. Skipping step 2 removes the
  sharing steps; skipping step 3 removes step 4. "Skip the questions" on step 2
  goes straight to the end (screen `00o09`): "You skipped the questions. That's
  completely fine." Only a username and display name are required.
* **Deferred to progressive prompts:** background, experience, qualifications and
  what you hope people take away. One dismissible prompt on the member's own
  profile after their third post (illustrative), with Not now and Don't ask again
  (screen `00o10`). Everything is also in Settings › What you share.
* **Not asked:** problems, development goals, self-rating, "pick at least N".

## Screens

| File prefix | Screen | What it shows |
|---|---|---|
| `00o01` to `00o08` | Onboarding steps 1 to 7 and Done | The flow above, Create and share path (Amara) |
| `00o09` | Skip path | Everything skipped; Splitpost still works |
| `00o10` | Later prompt | Progressive profiling for background, on the member's own profile |
| `03` | Settings › Make Splitpost yours | What matters (any number), Right now (up to 3), the step 2 choices, Use these in Discover, the existing activity controls, Clear all with confirmation |
| `04`, `05` | Discover, Why am I seeing this? | Sections For you, People you might like, More you might enjoy, Something new. Reasons in plain words, private, with Not for me |
| `06a`, `06b`, `07` | Create, After publishing, Topic corrections | Unchanged from revision 2 |
| `08a` | Your Clique: points boosts | Per creator: Building or Boost status, boosted posts left, used-up boost with "You're still earning 4 points per eligible post", quiet creator paused not lost, new creator. Clique places and Next available Clique slot. Remove always available |
| `08b` | Creator profile | Lena chose to show "Shares about" and "Posts to". Below, private to the viewer: "Your points with Lena", Boost status, boosted posts left, base and boosted values |
| `09a` | Points feedback: boost | Small inline confirmation on the post and a quiet toast: "+8 · 4 base + 4 boost with Lena · confirmed", "1 boosted post left with Lena this week" |
| `09b` | Points feedback: base continues | "+4 · base. Boosted posts with Priya are used up this week. You're still earning 4 points per eligible post." |
| `09c` | Points feedback: pending | "Points pending · a quick check first", link to what it means |
| `10a` | My Split points account | Balance with Simulated label and the statement "Pilot points are simulated. They have no current monetary value and can't be redeemed.", How it works (three instructions), Your points boosts, Next benefit, Recent earnings, Rewards availability (now: none; later: not decided) |
| `10b` | Points activity | All, Earned, Pending, Not earned filters. Entries with base and boost split, a pending entry, three not-earned entries with reasons, a Boost status milestone and a reversal. "What earns points" lists every material restriction |
| `10c` | Why no points? | "You already earned points on this post", and the other reasons |
| `10d` | Pending review | What pending means, that nothing is needed, what happens either way |
| `11`, `12` | Control Center | Unchanged apart from wording: "Topics and interests", "members interested (demand)" |
| `13a` | Settings › What you share | Subjects and Kind of posts, each with its own "Show on my profile" switch, **off by default** (P16, P17). Background and experience, and what you hope people take away, are private with no display option. Description limited to **200 characters** |
| `13b` | Summary from your posts: review (P18) | The observed summary shown for review. Two separate, unticked uses: suggest me to people, show on my profile. Allow is disabled until one is ticked. States that individual public posts may still appear in Discover by topic |
| `13c` | Summary on: withdraw | Date allowed, current uses, Withdraw permission (stops use at once and deletes the summary) |
| `14` | Insights: Content ideas | Renamed from content opportunities; "What members would like to see more of" |

### Points model shown (illustrative only)

* **Base points:** 4 per eligible new Clique post, once per post, uncapped.
* **Boost status:** reached after 3 weeks of enjoying a creator's new posts.
  Gives 2× on up to 3 of that creator's eligible posts a week. After those,
  base points continue. A worked week: 10 posts from one creator with 3 boosted
  earns 3 × 8 + 7 × 4 = 52.
* **Two states only:** Building (progress in weeks) and Boost status. Quiet
  creators pause progress. Boost status belongs to one creator and does not
  transfer.
* **Member levels** (the six levels and the "Contributor" pill on the Home
  score card) are left out of these screens because they are being reassessed
  (direction 7.9 and 8). The Home card now shows the points balance only.

## Changes against revision 2

1. Onboarding: four journeys (5 to 9 steps) replaced by one flow (5 or 7 steps).
   "What brings you to Splitpost?" with Learn and grow, Connect and explore,
   Create and share became an optional "What would you like to do on Splitpost?"
   with Learn and explore, Connect with people, Create and share.
2. Life areas, domains, "What would you love more of" outcomes and the Priority
   star removed from onboarding. Replaced by one "What matters to you?" interest
   step with no limit, and an optional "Right now" step with up to three.
3. Interests limit ("we suggest three or more") and the earlier five-interest and
   three-subject limits removed.
4. Express consent per sensitive group shown in onboarding (was described in 09
   but not previewed).
5. "How would you like your content to help people?" and "What's behind your
   content?" removed from onboarding; moved to a later prompt and to Settings.
   Background description limit 160 → 200 characters.
6. Creator settings renamed "What you share". New separate display switches for
   subjects and content purposes, both off by default. Background display switch
   removed (stays private). New observed-summary review with opt-in and withdraw.
7. Creator profile: four tiers, ×1.5 to ×3 multipliers, 8-week meter and "week
   streak" removed. Now shows Lena's opted-in subjects and purposes, and the
   viewer's Boost status and boosted posts left.
8. Clique: tiers replaced with Building and Boost status; "Slots and cooldown"
   became "Clique places" with the Next available Clique slot.
9. Points feedback: the +8 CP float, score pop, viewing progress line and tier
   chip removed. Replaced by a quiet inline confirmation and toast that separate
   base and boost points, plus base-only and pending variants.
10. My Split: "Loyalty by creator", streaks and "This week" coverage removed.
    Added How it works, Your points boosts, Next benefit, Recent earnings, Points
    activity (new screen), Why no points (new), Pending review (new) and a
    rewards availability section with no values.
11. Discover and Why this: "For your focus areas", "Creators who can help" and
    "Because you're working on…" replaced with plain wording.
12. Settings: "Discover and interests" with "Your focus areas" became "Make
    Splitpost yours".
13. "example" labels became "illustrative" everywhere.

## Open wording questions (recommendations in brackets)

1. Intro choices: keep "Learn and explore" or use "Discover and learn" to echo
   "Discover what matters"? (Keep "Learn and explore"; it reads as an activity.)
2. "Share my life" vs "Everyday life and moments" for the expressive purpose.
   Asking questions and celebrating are folded into "Start conversations" and
   "Share my life"; informing into "Teach and explain". Is that enough, or do
   they need their own purposes? (Folded is simpler; revisit after pilot data.)
3. "Boost status · 2× points" or just "2× boost" on chips? (Keep Boost status
   on Clique and profile, "boost" in toasts.)
4. Should boosted posts refresh weekly ("Back on Monday") or per credited week
   relative to the creator's cadence? This is a model question for C2 with a
   wording consequence. (Weekly is easiest to explain.)
5. Pending wording: "a quick check first" vs "pending review". (Use "quick
   check" in feedback, "Pending review" as the screen title.)
6. "Right now" vs "Current priorities" as the Settings heading. ("Right now",
   matching the onboarding question.)
7. Content opportunities renamed "Content ideas". (Yes; less commercial.)
8. Background description: direction asks for 200 characters unless an existing
   constraint justifies 280. The integration branch stores up to 280
   (`20270104200000_creator_profile_store.sql`). The previews use 200; stream A2
   needs to align the check or record why 280 stays.
9. Consent wording per sensitive group needs legal review (09 section 6).
10. Should the Home points card keep the name "Connection Points" or shorten to
    "Your points"? (Keep the currency name on the card and My Split; say
    "points" elsewhere.)
