# SP-UX-001 — Founder Experience Refinement

Change register and assessment, prepared for founder review on November 30,
2026. **Nothing here is implemented.** Development starts only after the
founder approves the assessment, the decisions in section 4 and a visual
direction.

* **Interactive design preview** (mock data, two visual directions, phone and
  desktop): https://claude.ai/artifact/CB38Fvnens7ok17UPQ5XFb
* **Screenshots of the current app** (local stack, seeded demo data):
  section 7.
* **Separation from the economy release.** SP-GAM-003 finishes under its own
  authorization sequence (`docs/SP-GAM-003-RELEASE.md`). No SP-UX-001 change
  ships inside it. Item UX-00 is the one exception the founder is asked to
  consider, because it corrects member copy that contradicts the newly
  approved Rules 1.1.
* External pilot onboarding stays controlled until SP-UX-001 is implemented,
  tested and accepted.

Production context that shapes this assessment:
* Member Production holds 20261223000000 to 20261227000000, so the official
  @splitpost account and its welcome post do **not** exist there. Staging has
  them.
* Production has three members.

## 1. Summary

| ID | Requirement | Classification | Frontend only? | Effort | Priority |
|---|---|---|---|---|---|
| UX-00 | Member copy still describes supporter goals and redeemable referrals | **Defect (rules accuracy)** | Yes | S | **P0, with the release** |
| UX-01 | Welcome appears twice | Usability refinement | Yes | S | P1 |
| UX-02 | Five new welcome cards | Usability refinement | Yes | S–M | P1 |
| UX-03 | Tour appears twice; tour content | Refinement + content | Yes | M | P1 |
| UX-04 | Repost "does nothing" | Defect (feedback) + refinement | Partly | M | P1 |
| UX-05 | One Share action (followers, outside, copy link) | Usability refinement | Yes | S–M | P1 |
| UX-06 | Post views and viewer intelligence | New capability | No | M | P2 |
| UX-07 | Inline commenting | Usability refinement | Yes | S–M | P1 |
| UX-08 | Display picture ring renders incorrectly | **Defect (visual)** | Yes | S–M | P1 |
| UX-09 | Compact branded Connection Score | Usability refinement | Yes | S–M | P1 |
| UX-10 | Profile cover + display picture | New capability | No (default cover: yes) | L (default: S) | P2 |
| UX-11 | Discover shows no unfollowed creators | Not a defect: approved rule + tiny content | Partly | S–M | P1 (empty state) |
| UX-12 | Unified My Split | Refinement + new read data | Partly | M + M–L | P1 (structure), P2 (data) |
| UX-13 | Case-preserving usernames | New capability | No | M | P3 |
| UX-14 | Show/hide password | Usability refinement | Yes | S | P1 |
| UX-15 | Design system, signature components, states, microinteractions | Refinement across the app | Yes | L (phased) | P1 foundation |
| UX-16 | "Your account" opens outside the app, in the public site layout | Defect (navigation) | Yes | S | P1 |
| UX-17 | Setup shows a raw timestamp ("Created 11/30/2026, 5:20:37 PM"); the Score card has two unlabelled bars; own-profile text tiles cut off mid-word | Defects (polish) | Yes | S | P1 |

Effort: S under a day, M one to three days, L more than three days.

**What can ship as frontend only:** UX-00, 01, 02, 03, 05, 07, 08, 09, 14, the
structure of 12, the empty state of 11, the default cover of 10, and the
design system. That covers most of what the founder will see.

**What needs backend work and founder approval:**
* UX-04: a profile "Shared" list.
* UX-06: post insights.
* UX-10: custom covers.
* UX-11: Discover fallbacks.
* UX-12: category totals and settlement history.
* UX-13: usernames.

## 2. Register

Each entry gives the current behaviour, the implementation, the root cause,
the proposed solution, what can be reused, dependencies and risks, the impact
on business and economic rules, privacy and governance, and acceptance
criteria.

### UX-00. Member copy contradicts Rules 1.1 (found during this assessment)

* **Current behaviour.** Three places still describe the goals model:
  * The app tour's "Earn" step: "You meet all the goals for supporter
    earnings…" (`src/app/tour.tsx:65-70`).
  * Welcome card 4: "Meet all the required goals…", with art showing
    "Reviewed at 5 of 5" (`src/app/welcome.tsx:34-36, 262-266`).
  * Setup step 6, "How My Split works": "Some, like a referral, become
    redeemable after a quick review". It calls `MySplitIntro` without
    `unified`, so it always shows the legacy wording
    (`src/app/profileDetails.tsx:326`, `src/app/onboarding.tsx:117`).

  Also stale: `src/app/guide.tsx:54-55, 141` and the legacy `HOW_IT_WORKS`
  text in `src/app/split.tsx`.
* **Root cause.** The copy was written for the goals framework and d6-v1.
  Rules 1.1 (approved Nov 29) qualifies supporters at 2,500 CP after a review
  and has one kind of point.
* **Proposed solution.** Copy-only changes:
  * the tour's Earn step points to 2,500 CP and review, using numbers from
    `useConnection()`, not hard-coded ones;
  * welcome card 4 drops goal counts (UX-02 replaces it anyway);
  * setup step 6 passes `unified`;
  * the stale guide lines are corrected.
* **Rules impact.** Brings the copy into line with Rules 1.1; no rule changes.
* **Acceptance.** No member-facing text describes supporter goals or
  redeemable referrals while `unified_economy` is true. Every number in the
  tour equals the server's schedule.
* **Recommendation.** Approve this as a small separate PR, merged right after
  step 11 of the release session. It deploys to the app only, with no
  database change.

### UX-01. The welcome appears twice

* **Current behaviour.** `WelcomeIntro` (five faces) shows full screen after
  email confirmation, before profile setup (`src/app/MemberArea.tsx:79-91`).
  Then setup itself is titled "Welcome to Splitpost", and its last step is
  another explainer, "How My Split works" (`MemberArea.tsx:300`,
  `profileDetails.tsx:214, 323-339`). On staging (not Production), the
  official welcome post on Home shows the same five faces a second time
  (`src/app/officialWelcome.tsx:18-35`).

  "Seen" is stored in the browser only (`welcome.tsx:285-301`), so a second
  device shows the welcome again while setup is unfinished.
* **Root cause.** Two accepted decisions both reuse `WelcomeIntro`: SP-UX-002
  before setup, and the Nov 28 founder acceptance for the welcome post
  (`docs/FOUNDER-ACCEPTANCE-2026-11-28.md` rows Home and 1). The setup card
  and step 6 add a third welcome-like moment.
* **Proposed solution.**
  * One welcome: the five new cards (UX-02) right after registration, before
    setup.
  * Setup gets a plain title ("Set up your profile"). Step 6 becomes a short
    "how points work" summary or is removed, since the tour now teaches this.
  * The official welcome post shows its own text, not the carousel.
  * Store "welcomed" on the account so it never repeats on another device.
    That's one column, or reuse `profile_details.onboarded_at` as the marker:
    once set, never show it again.
* **Reuse.** `WelcomeIntro` swipe and keyboard handling, `welcomeParts`.
* **Risks.** It supersedes the Nov 28/29 acceptances, which needs explicit
  founder approval.
* **Rules, privacy.** None if `onboarded_at` is reused. A new column would be
  a minor data point.
* **Acceptance.** A new member sees the welcome exactly once, on any device,
  and Home never shows it.

### UX-02. Five new welcome cards

* **Proposed solution.**
  * Replace the five faces with the founder's copy (screens 1 to 5) and the
    final button "Welcome to Splitpost".
  * Full-screen on cobalt (direction B) or ivory (direction A), using the
    split icon and simple brand geometry drawn in SVG, with no new images.
  * Swipe, Back/Next, arrow keys, a progress bar, Skip, a live region
    ("Card 2 of 5"), and reduced-motion support.
* **See it.** Preview → Welcome. Also Preview → Join → Continue.
* **Rules.** The copy promises no income, payouts, reach or ownership.
  "Opportunities to share in the value" is the furthest it goes, and the
  final card reads alongside the existing early-access disclosure.
* **Acceptance.** All five cards are reachable by swipe, button and keyboard.
  axe passes. With reduced motion there's no smooth scroll. Completion is
  stored (UX-01).

### UX-03. The tour appears twice; tour content

* **Current behaviour.** There's one tour implementation (`src/app/tour.tsx`).
  On Production, Home shows the "New here? Take the tour" offer. Once it's
  dismissed or finished, a compact "Take the tour" button stays on Home
  permanently, by design (`tour.tsx:124-160`). On staging, the welcome post
  adds a second "Take the app tour" button. "Seen" is stored in the browser
  only.
* **Root cause.** Two entry points and a permanent compact entry, both
  accepted on Nov 28/29.
* **Proposed solution.**
  * One offer, once. After Start, Not now or Done, Home shows no tour UI.
    Replay from Help (already there) and from Settings.
  * Remove the tour button from the welcome post.
  * Rewrite the stops: Home (predictable feed), Discover, Following and
    Clique, Creating and engaging, How points are earned, Clique ×5, Score
    and 2,500 qualification, My Split (points vs simulated money).
  * Every number comes from `useConnection()` (`app_points_schedule`,
    `app_connection_progress`), so there's nothing to drift from gam2-v1.
* **See it.** Preview → Home: the inline tour card after the welcome.
* **Acceptance.**
  * Home never shows more than one tour entry, and none after completion.
  * Every number in the tour matches the server's schedule.
  * The tour degrades gracefully where the schedule RPC is missing.

### UX-04. Repost "does nothing"

* **Current behaviour.** A repost is recorded (`app_repost`,
  `20261202000000_content.sql:426-454`) and earns 5 CP (25 in a Clique),
  within the daily limits. But:
  * **No confirmation.** A toast appears only if points were awarded, so on
    a capped, paused or limited day nothing at all happens visibly.
  * **Rarely distributed.** It reaches a follower's Home only if that
    follower does not already follow the creator, and only in "All", not "My
    Clique" (`content.sql:548-557`). In a small cohort where everyone follows
    everyone, it reaches almost nobody.
  * **Not on the profile.** It doesn't appear on the reposter's profile
    (`app_member_posts_page` returns own posts only).
  * **Attribution and undo** are fine.
  * **Undo keeps the points.** Unreposting doesn't reverse the award.
* **Root cause.** The deliberate Home rule (no duplicate posts for people who
  already follow the creator), plus no feedback and no profile surface.
* **Proposed solution.**
  * Always confirm where the share went: "Shared with your followers. N of
    them will see it in Home." That's frontend.
  * Add a "Shared" tab on the profile. This needs a new read function,
    `app_member_reposts_page`.
  * Founder option: let a share resurface an already-followed post once,
    labelled "David shared", within 7 days. This changes Home ordering
    (decision D3).
* **Rules.** Unchanged: 5 CP once per member and post. Whether undo should
  reverse the award is decision D4.
* **Privacy.** A public "Shared" tab makes reposts visible on the profile. The
  notice's "Who can see what" section should say so.
* **Acceptance.**
  * A confirmation appears within 1 second every time.
  * The share appears on the reposter's profile.
  * A follower who doesn't follow the creator sees it labelled.
  * Undo removes it everywhere.
  * Points are exactly per gam2-v1.

### UX-05. One Share action

* **Proposed solution.** Repost and share merge into one Share button that
  opens a sheet:
  * **Share with my followers:** `app_repost`. The sheet becomes "Undo share"
    when already shared.
  * **Share outside Splitpost:** the existing tokenized link and
    `navigator.share`.
  * **Copy link:** the same token, with channel `copy_link`.

  Each option states its points honestly: 5 once (25 in a Clique) for
  followers; 5 only when someone you shared with engages; copying earns
  nothing by itself.
* **Reuse.** `ShareButton.share()`, `Modal`, `RepostedBy`, `useRecognize`.
* **Rules.** None changed. Copy link keeps the share token, so it earns only
  through verified engagement.
* **See it.** Preview → Home → Share.
* **Acceptance.**
  * Three options.
  * Copy link produces a URL with the share token.
  * No option earns on the click itself.
  * The existing repost and share tests pass.

### UX-06. Post views and viewer intelligence

* **Current behaviour.** Splitpost records the first view per member per post
  (`social.post_views`; a view counts when at least half the post is on
  screen for two seconds, or a video plays for three seconds). It also
  records the first open (`social.post_opens`). Creators see aggregates in
  Insights: followers reached, returning viewers, and views per top post,
  where views means unique viewers. No viewer identities are shown anywhere.
* **What can be derived now, and what needs new counting:**

  | Metric | Now? |
  |---|---|
  | Unique viewers | Yes (views ∪ opens) |
  | Unique engaged viewers | Yes (comments, saves, reposts, shares, video completions) |
  | Passive viewers = unique − engaged | Yes |
  | Engagement rate = engaged ÷ unique | Yes |
  | Total views | **No.** Only first views are stored. Needs a per-member, per-post, per-day counter, so re-renders and repeat visits can't inflate it |
* **Proposed solution.**
  * A new `app_post_insights(post)`, author only and aggregate only, opened
    from a small eye count on the creator's own post card. It appears on own
    posts only, keeping cards simple.
  * Suppress figures until at least 5 people have viewed, because a
    25-member pilot makes small numbers identifying.
  * Add total views as a per-day counter.
* **Privacy.** Aggregates are covered by the notice ("which posts you've
  seen… to show insights", and creators see totals, "never who"). **Viewer
  identities are not covered.** They would need a documented privacy review
  like `docs/CONNECTION-SCORE-PRIVACY.md`, a new notice version with member
  re-acceptance (the mechanism now exists), and preferably a "hide my views"
  setting (decision D5).
* **Rules.** None. Views never earn.
* **See it.** Preview → Home → the eye count.
* **Acceptance.**
  * Exact counts for a known fixture.
  * Passive is never negative.
  * Non-authors are refused.
  * Nothing shows under the threshold.
  * No member id appears in any response.

### UX-07. Inline commenting

* **Current behaviour.** The comment control on feed cards links to the post
  page. The composer lives only there (`src/app/components.tsx:254-265`,
  `pages.tsx:813-826`).
* **Proposed solution.**
  * Expand `TextComposer` under the card, one card at a time, showing the
    latest comments with "View all".
  * Add a live hint: "N more characters to count as meaningful". This only
    mirrors the server's 20-character rule; the server stays the authority.
  * Show "+3 confirmed" only after the server confirms the award.
* **Rules.** Unchanged: validation, moderation, the 7-day duplicate check and
  points all stay server-side.
* **See it.** Preview → Home → Comment (type 20 or more characters).
* **Acceptance.**
  * Comment from Home and Discover without navigating.
  * The count updates.
  * A retry doesn't duplicate.
  * A comment under 20 characters earns 0.
  * A restricted member sees the restriction message.
  * axe passes.

### UX-08. Display picture ring renders incorrectly

* **Current behaviour.** There are 8 or more avatar renderings at about 12
  sizes. Rings are drawn on wrapper spans around an inline-level avatar
  (`components.tsx:178`, `pages.tsx:332-336, 678`, `MemberArea.tsx:500`).
* **Root cause.** The inline avatar sits on the text baseline, so the wrapper
  gains 4 to 7px of descender space. It becomes taller than wide (for example
  40×46), and the `rounded-full` ring draws an off-centre oval with a thick
  bottom edge. One raw image in the Control Center lacks `object-cover`
  (`control.tsx:768`).
* **Proposed solution.** One `Avatar`:
  * a fixed square box, `inline-flex`, `aspect-square`, `overflow-hidden`,
    `leading-none`;
  * the image set to `object-cover`;
  * the ring drawn on the avatar itself as an outer box-shadow, so it never
    shifts or clips the image;
  * a ring prop: `none`, `white`, `brand`, or `clique` (seafoam).

  Replace the wrapper rings and the raw images.
* **Acceptance.**
  * At every size from 20 to 128px the box is square (±0.5px) and the ring
    is concentric.
  * Visual snapshots of text, photo and video cards, the profile, the Clique
    strip and the nav.

### UX-09. Compact, branded Connection Score

* **Current behaviour.** The Connection card sits on Home, expanded by
  default, at about 200 to 240px. Above it sit the welcome post (on staging),
  the Clique row, the tour entry and the getting-started guide, so the first
  post is far below the fold. The collapse setting isn't per member.
* **Important distinction.**
  * The **Connection Score** is the net lifetime sum of settled, approved or
    recognized awards. It excludes pending and reversed awards.
  * "**+today**" and "**this month**" are gross sums of awards created in
    that period, including pending ones.

  They can legitimately differ, so they must be labelled as different things.
* **Proposed solution.**
  * One compact, tappable row:
    * the split mark;
    * "Connection Score" with the score;
    * the level;
    * a thin bar to the next milestone (2,500 before qualifying, the next
      level after);
    * "+N today", labelled as points.
  * Tapping opens a detail sheet that links to My Split.
  * The Clique tip and the limits move to the tour and My Split.
  * Home keeps one progress element only.
* **See it.** Preview → Home → the score row (about 80px, in both
  directions).
* **Acceptance.**
  * At most 80px tall at 375px wide.
  * The score equals `app_connection_progress.score`.
  * On a fresh account, the first post is visible above the fold on a
    375×667 screen.

### UX-10. Profile cover and display picture

* **Current behaviour.** There's no cover. The profile has a 96px tinted band
  "designed without a cover photo", with the 88px avatar overlapping it
  (`pages.tsx:661-712`).
* **Proposed solution, in two steps.**
  * **Step 1 (frontend, S).** Make the band and display picture one identity
    block:
    * branded default covers (the split seam over a brand tint chosen by
      member id);
    * the display picture overlapping;
    * a clean hierarchy: picture and actions, name and handle, bio, counts.
  * **Step 2 (backend, L).** Custom covers built on the avatar pipeline:
    * a private `covers` bucket, JPEG, about 300 KB, 1500×500;
    * a `social.profile_covers` table;
    * begin, commit, remove and list functions;
    * a cover action in the avatar Edge Function, which strips EXIF;
    * reposition as a re-crop (reusing the `AvatarEditor` crop maths at
      3:1).

    Removals and account deletion go through the `ops.media_deletions`
    queue, not the manual cleanup that avatars use today. That's an existing
    gap worth closing for avatars too. A moderator Hide must also hide the
    cover.
* **Privacy.** Add "cover image" to the notice's list and retention row
  before release.
* **Dependencies.** An Edge Function deploy to staging and Production, which
  is a founder-approved step.
* **See it.** Preview → Profile (phone and desktop).
* **Acceptance.**
  * Upload, reposition, replace and remove work on iOS Safari and Android
    Chrome.
  * Output ≤300 KB with no EXIF.
  * The default cover shows when none is set.
  * There's no horizontal scroll at 360, 768 or 1280px.
  * A moderator Hide removes both images.
  * A removed file is gone within 15 minutes.

### UX-11. Discover shows no unfollowed creators

* **Current behaviour, which is correct under the approved rules**
  (`app_discover_content`, `20261204000000_previews_and_search.sql:34-96`).
  For you shows posts that are:
  * from creators the member does **not** follow;
  * **tagged with a topic** (topics are optional, and the composer defaults
    to "No topic");
  * under **30 days** old;
  * matching the member's interests;
  * limited to 2 per creator, in a daily fair rotation, with no engagement
    ranking.

  With three Production members who mostly follow each other, For you is
  empty, and that's expected.
* **Classification.** Not a defect. It's the approved Discovery rule (DSC-06:
  Home is relationships, Discover is new relationships) meeting very little
  content.
* **Proposed solution.**
  * (a) **Empty-state diagnosis (frontend):** "You already follow everyone on
    Splitpost so far. Their posts are in Home." It links to People.
  * (b) **A topic nudge in the composer (frontend):** "Add a topic so new
    people can find this".
  * (c) **Founder option (migration):** when your interests yield nothing,
    widen once to all topics, labelled "Outside your interests".
  * (d) **Founder option (migration):** a 90-day window while the network is
    small.

  None of these adds popularity ranking.
* **Acceptance.**
  * In a seeded three-member set, a member following nobody sees every
    eligible post.
  * A member following everyone sees the explanation.
  * Hidden, muted, blocked and own posts never appear.

### UX-12. Unified My Split

* **Current behaviour.** One long page. Under the unified economy it opens
  with a dollars-first hero, then score, levels, ways to earn, history,
  referrals and help. The score appears up to three times. Creator and
  supporter earnings are separate blocks. History lacks the Clique, economy
  and held flags, and shows `video_completion` as a raw key (a defect).
* **Proposed solution.**
  * **Frontend, M.** A single narrative page: **Activity → Contribution →
    Connection Points → Reward eligibility → Earnings**.
    * A points-first hero: score, today, this month, % to 2,500.
    * Three swipeable insight panels:
      * where points came from;
      * eligibility;
      * simulated rewards: locked, unlocked and on hold, with creator and
        supporter kept apart.
    * Activity history with plain labels and tags: Clique ×5, Reviewed, and
      Recognition only for points earned before Rules 1.1.
    * Fix the history labels.
  * **Backend, M–L.** Three new read functions, all additive, all own-data
    and security definer:
    * `app_my_points_breakdown`, which gives category totals including Clique
      support;
    * `clique`, `economy` and `held` columns on the points history;
    * `app_my_settlements`, a monthly statement of CP settled and simulated
      cents.
* **Rules.**
  * No conversion rate is ever shown.
  * Estimated, simulated, settled and locked figures stay labelled
    separately.
  * Every dollar figure is marked Simulated.
  * The ledger and settlement rules are unchanged.
* **See it.** Preview → My Split.
* **Acceptance.**
  * The first screen shows points and eligibility before any dollar amount.
  * Category totals reconcile with the score for fixture accounts.
  * Every gam2-v1 action has a label.
  * Both economy settings still work.

### UX-13. Case-preserving usernames

* **Current behaviour.** Usernames must be lowercase `[a-z0-9_]{3,30}`
  (`20261107000000_profiles_and_ops.sql:93-95`), and the form forces
  lowercase (`registration.ts`, `api.ts:1303`). Lookups already lowercase
  their input, so `/app/u/Alice` resolves.
* **Proposed solution.**
  * Keep `username` as the lowercase key, so links, uniqueness, reserved
    names and impersonation checks are untouched.
  * Add a `username_display` column (same characters plus capitals, with
    `lower(username_display) = username`).
  * The save stores both.
  * Reads show the display form, while links keep the key.
* **Risks.** About 30 read functions return `username`. Exposing the display
  form through `visible_members` limits the change. Extend the official
  look-alike check for case tricks (`I` vs `l`).
* **Acceptance.**
  * "DavidJames" displays as @DavidJames.
  * "davidjames" is then refused.
  * Both URLs open the same profile.
  * Every existing link works.
  * Reserved names are refused in any case.

### UX-14. Show/hide password

* **Current behaviour.** No toggle on any of the five password inputs: sign
  in, register (password and confirm), and set password (new and confirm),
  all using `Field` in `src/public/auth/AuthUi.tsx`.
* **Proposed solution.** A `PasswordField` with a button inside the input:
  * Show/Hide, using lucide eye icons, which are already a dependency;
  * `aria-pressed` and an accessible name;
  * `type="button"` so it never submits;
  * a 44px target;
  * the same `autoComplete` values;
  * hidden by default, and hidden again on submit.
* **See it.** Preview → Join.
* **Acceptance.**
  * Keyboard reachable, with a correct name and state.
  * Never submits or clears the value.
  * Autofill still works in Safari and Chrome.

### UX-15. Design system and UI refinement (WP7)

See section 3.

### UX-16. "Your account" leaves the app (found in the screenshots)

* **Current behaviour.** `/app/account` renders in the public marketing
  layout. It has the site header with an "Opens Soon" button and the waitlist
  footer, and no member navigation (screenshot `10-account-mobile`).
* **Proposed solution.** Render the account page inside the member shell. The
  page content itself stays as it is.
* **Acceptance.** The member navigation is present on the account page, and
  no waitlist or marketing elements show while signed in.

### UX-17. Small polish defects (found in the screenshots)

* **Setup step 1.** It shows "Your profile is ready. Created 11/30/2026,
  5:20:37 PM". Show a friendly date, or no date (`02-onboard-06-mobile`).
* **Connection Score card.** It shows two progress bars without labels: today
  out of 200, and progress to the next level (`03-home-top-mobile`). UX-09
  replaces the card.
* **Own-profile grid.** Text tiles are cut off mid-word
  (`08-profile-own-mobile`). Clamp at a word boundary, ending with an
  ellipsis.

## 3. Visual audit and design system (WP7)

### 3.1 Audit of the current app

These findings come from the code and the screenshots in section 7.

| Area | Finding |
|---|---|
| Tokens | Two parallel token sets exist in `src/index.css`. The app uses the older one: `ink-*` 1,021 times and `brand-*` 273 times. The founder-approved `sp-*` role tokens are used only 9 times. Both define nearly the same ivory and ink with slightly different values (`ink-900 #13191b` vs `sp-ink #1b2430`) |
| Type scale | Ad hoc. Text sizes include 11, 12, 12.5, 13, 13.5, 14, 15 and 16px as arbitrary values (`text-[13px]` 209 times, `text-[12.5px]` 20 times) alongside Tailwind's `text-sm`/`text-base`. There's no defined hierarchy |
| Semantic colour | No success, warning or error tokens. Tone is carried by spark (apricot) and heart red |
| Shape | `rounded-2xl` and `rounded-full` dominate. Cards, chips and inputs share radii, so nothing signals hierarchy |
| Icons | Lucide throughout (good), with stroke widths from 1.8 to 3 and sizes from 18 to 22px |
| Avatars | 8 or more renderings, plus the ring defect (UX-08) |
| Home | Up to seven stacked blocks before the first post (UX-09) |
| My Split | A cash-first hero, repeated score, and a long scroll (UX-12) |
| Signature components | Points, score, Clique and rewards each use generic cards. Apart from the logo, nothing reads as Splitpost |
| Motion | `pop`, `rise` and `float` keyframes with a global reduced-motion override (good). No consistent feedback on save, share or follow |
| Desktop | Mostly a stretched phone column |

### 3.2 Proposed unified design system

Build on the approved brand and introduce no new brand. Retire the parallel
`brand-*`/`ink-*` scale by mapping it onto role tokens in one pass.

* **Colour (roles).**
  * primary cobalt `#2447A6` (raised `#3156B5`, deep `#172F70`);
  * surface ivory `#FAF7F1`, card white;
  * ink `#1B2430`, muted `#4E5A68`;
  * seafoam `#A8D9CF` / tint `#E7F4F1` for Clique and relationships;
  * apricot `#F6B888` (text `#94481A`) for the split seam and Connection
    Points only;
  * semantic: success `#24704F`, warning `#8A5A00`, danger `#B3261E`.

  All text pairs at least 4.5:1, which is already checked by
  `src/public/landing/tokens.test.ts`.
* **Type.** Archivo for display (direction A uses its condensed width),
  Inter for text. Scale: 12 caption, 13 meta, 15 body, 17 subhead, 20 and 26
  titles, 34 to 40 hero. Line height 1.5 for text and 1.05 to 1.15 for
  display. Weights 400, 600 and 700 to 800.
* **Space.** A 4px base: 4, 8, 12, 16, 20, 24, 32. A 16px page gutter.
* **Radius.** 10 inputs and chips, 14 media, 18 to 22 cards and sheets
  (direction B), pill for actions.
* **Elevation.** None (A), or one soft card shadow and one sheet shadow (B).
* **Icons.** Lucide at 20px (actions) and 22px (navigation), stroke 2.
* **Touch.** At least 40px for inline actions and 48px for navigation.
* **Breakpoints.** Phone; 900px and up for desktop (navigation rail, feed,
  context rail).
* **Motion.** 150 to 250ms ease-out, one "pop" for confirmed actions, none
  for unconfirmed, and nothing with reduced motion.
* **States.** Branded empty, loading (skeletons with fixed heights, so the
  layout doesn't jump), error and success patterns, each with a next action.

### 3.3 Two visual directions (founder choice, decision D1)

| | A · Ivory Editorial | B · Cobalt Signature |
|---|---|---|
| Idea | Content on paper. Calm, premium and quiet | Confident brand presence. Expressive and recognizable |
| Surfaces | Ivory throughout; hairline dividers instead of cards | Cobalt header band; white cards on warm ivory |
| Type | Condensed Archivo headlines | Heavy Archivo at normal width |
| Brand accents | Cobalt for actions; apricot only for the split seam | Cobalt score chip; seafoam Clique; apricot progress |
| Navigation | Flat bar with an apricot seam marking the active item | Floating pill bar with a tinted active capsule |
| Risk | Can feel understated if overused | Busier; needs discipline to keep content first |

Both directions are fully interactive in the preview. Recommendation:
direction B's signature components (score chip, split hero, Share sheet) on
direction A's content surfaces. That gives a recognizable Splitpost with a
calm feed. The choice is the founder's.

### 3.4 Signature components and reusable inventory

* **Signature components:**
  * the Connection Score row;
  * the My Split hero with the split seam;
  * the points flow ("Activity → … → Earnings");
  * the Clique ring (seafoam) and chip;
  * contribution confirmations ("+3 confirmed", only after the server
    confirms);
  * the Share sheet;
  * the profile identity block;
  * the simulated-money label.
* **Reusable inventory:**
  * `Avatar` (one, with ring variants);
  * `PostCard` (byline, text, media, actions, inline comments);
  * `ActionButton`;
  * `Sheet` (built from the existing `Modal`);
  * `Chip`;
  * `ScoreRow`;
  * `InsightPanel` and its carousel;
  * `LedgerItem`;
  * `EmptyState`, `Skeleton` and `Toast` (consolidating `Toasts.tsx`);
  * `PasswordField`;
  * `CoverIdentity`.

  Built on the existing `src/components/ui.tsx`, with no new dependencies or
  animation libraries.

### 3.5 Measurable visual acceptance criteria

* Only role tokens remain in `src/app` and `src/components`, with no
  arbitrary `text-[…px]` sizes.
* axe WCAG 2.2 AA is clean on every main screen.
* Every interactive target is at least 40px (48px for navigation).
* There's no layout shift while the feed loads (skeleton heights match).
* Reduced motion removes all transform animation.
* The JS bundle grows by no more than 15 KB gzip.
* Avatar boxes are square at every size (UX-08).
* Home shows the first post above the fold at 375×667 (UX-09).

## 4. Founder decisions needed before development

| # | Decision | Recommendation |
|---|---|---|
| D1 | Visual direction A, B or the hybrid | The hybrid: B's signature components on A's surfaces |
| D2 | Supersede the Nov 28/29 acceptances (welcome post carousel, permanent tour entry, My Split order, Connection card on Home) | Supersede |
| D3 | Should a share resurface a post for followers who already follow the creator (labelled, once, within 7 days)? | Yes, labelled and once only |
| D4 | Should undoing a share reverse its 5 CP? (Today it doesn't.) | Yes, reverse on undo within the same day |
| D5 | Viewer identities on post insights | Not now. Aggregates only, with a threshold of 5 |
| D6 | Discover fallbacks (wider topics, a 90-day window) | Ship the empty state and topic nudge now; decide fallbacks after a week of content |
| D7 | Custom cover images (bucket, Edge Function, notice update) | Branded default now; custom covers in phase 3 |
| D8 | Case-preserving usernames (display column) | Approve, phase 3 |
| D9 | UX-00 copy fix immediately after activation | Approve |

## 5. Recommended delivery sequence

Each phase is a reviewed PR set, staging-verified before Production. All are
separate from the SP-GAM-003 release.

1. **Phase 0, with the release (after approval of D9).** UX-00 copy fix.
2. **Phase 1, foundation and defects (frontend only, about 1 week).**
   * the design tokens consolidated;
   * `Avatar` (UX-08);
   * `PasswordField` (UX-14);
   * a single welcome (UX-01, UX-02);
   * a single tour with server numbers (UX-03);
   * the compact score row (UX-09);
   * share confirmation and the Share sheet (UX-04 feedback, UX-05);
   * inline comments (UX-07);
   * the Discover empty state and topic nudge (UX-11 a, b);
   * the profile identity block with a default cover (UX-10 step 1).
3. **Phase 2, My Split and Home polish (frontend, about 1 week).**
   * the My Split narrative (UX-12 frontend);
   * microinteractions;
   * empty, loading and error states;
   * the desktop three-column layout.
4. **Phase 3, backend additions (migrations, each with checks, rollback and
   staging first).**
   * the profile "Shared" tab (UX-04);
   * post insights (UX-06);
   * My Split data (UX-12);
   * custom covers (UX-10 step 2);
   * usernames (UX-13);
   * Discover fallbacks if approved (UX-11 c, d).

External pilot onboarding stays controlled until phases 1 and 2 are accepted.

## 6. Principles check

Every proposal above keeps to the founder's principles:
* **Feed order.** Chronological Home, interest-based Discover with visible
  reasons, and no engagement ranking.
* **Economic claims.** No promise of reach, income, ownership or payouts.
* **Points.** Shown only once confirmed by the server.
* **Accounting.** One account identity, and one My Split that unifies the
  presentation without changing the accounting.

## 7. Screenshots of the current app

Captured at commit 167ef56 on a local Supabase stack with demo data (five
members, 21 posts, follows, a Clique and real point awards). The local stack
has every migration, like staging. A curated set is in `docs/sp-ux-001/current/`;
the full set of about 160 is kept outside the repository.

| Screenshot | Shows | Register |
|---|---|---|
| ![](sp-ux-001/current/02-onboard-01-mobile.png) | The current five-card welcome, before setup | UX-01, UX-02 |
| ![](sp-ux-001/current/02-onboard-06-mobile.png) | Straight after it, setup headed "Welcome to Splitpost" again, with a raw timestamp | UX-01, UX-17 |
| ![](sp-ux-001/current/02-onboard-10-mobile.png) | Setup's last step, "How My Split works": a third explainer | UX-00, UX-01 |
| ![](sp-ux-001/current/03-home-tour-offer-mobile.png) | A new member's Home: score card, tour offer and checklist before any post | UX-03, UX-09 |
| ![](sp-ux-001/current/03-home-top-mobile.png) | Home after the tour: the permanent "Take the tour", the large score card with two unlabelled bars, and the oval avatar ring | UX-03, UX-08, UX-09 |
| ![](sp-ux-001/current/04-avatar-zoom4x-1-mobile.png) | The avatar ring defect at 4×: a 40×46 pill around a round photo | UX-08 |
| ![](sp-ux-001/current/04-postcard-mobile.png) | A post card today | UX-05, UX-07, UX-15 |
| ![](sp-ux-001/current/05-repost-feedback-1.5s-mobile.png) | After tapping repost: a toast with "+5 Connection Points" only, covering the next card; nothing says it was shared | UX-04 |
| ![](sp-ux-001/current/05-reposter-profile-mobile.png) | The reposter's own profile: the repost isn't there | UX-04 |
| ![](sp-ux-001/current/06-discover-default-mobile.png) | Discover For you: only creators not followed, as designed | UX-11 |
| ![](sp-ux-001/current/08-profile-own-mobile.png) | Own profile: tinted band, no cover; text tiles cut mid-word | UX-10, UX-17 |
| ![](sp-ux-001/current/09-mysplit-top-mobile.png) | My Split's first screen | UX-12 |
| ![](sp-ux-001/current/10-account-mobile.png) | "Your account" in the public site layout | UX-16 |
| ![](sp-ux-001/current/12-empty-home-mobile.png) | Empty Home for a member with no follows | UX-15 |
| ![](sp-ux-001/current/03-home-top-desktop.png) | Desktop Home: a stretched phone column | UX-15 |
