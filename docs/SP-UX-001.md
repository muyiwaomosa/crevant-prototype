# SP-UX-001 — Founder Experience Refinement

Change register, decision register and implementation baseline. **Revision 3,
November 30, 2026.** The founder has decided D1 to D11 and **authorized
implementation** of the December 23 baseline (section 7). The visual direction
is final: **Direction B, Cobalt Signature**.

* **Design preview, Cobalt Signature** (mock data, phone and desktop):
  https://claude.ai/artifact/CB38Fvnens7ok17UPQ5XFb
* **Screenshots of the current app:** section 9.

**Separation.** SP-GAM-003 finishes under its own authorization sequence
(`docs/SP-GAM-003-RELEASE.md`). No SP-UX-001 change ships inside it. UX-00,
the Rules 1.1 copy correction (D9), is a separate PR released immediately
after SP-GAM-003 step 11.

**Production context:**
* Member Production holds 20261223000000 to 20261227000000. The official
  @splitpost account and its welcome post do not exist there; staging has
  them.
* Production has three members.

## 1. Decision register

| # | Decision | Founder outcome (Nov 30) | Where it lands |
|---|---|---|---|
| D1 | Visual direction | **Approved: Direction B, Cobalt Signature.** No further directions to be explored | Section 6, every work package |
| D2 | Supersede the Nov 28/29 welcome, tour, My Split and Connection Score acceptances | **Approved.** The welcome shows once per account, across devices and interrupted onboarding | UX-01, UX-03, UX-09, UX-12 |
| D3 | Shared content resurfaces once, with attribution, including for members who already follow the creator | **Approved in principle.** Keep the original post identity, engagement and attribution. No duplicates or excessive resurfacing. Speak of eligibility, never of guaranteed views | UX-04 |
| D4 | Reversing share points when a share is removed | **Not approved yet.** Assess a contribution-integrity policy first | UX-18 (recommendation for decision) |
| D5 | Post intelligence | **Aggregate insights approved first.** Viewer identities are a separate, later capability with privacy controls; they stay in the long-term direction | UX-06 |
| D6 | Discovery | **Revise.** A progressive experience: interest-matched content, then clearly labelled content outside interests, then creator and people discovery. Empty states give the real reason. No popularity ranking | UX-11 |
| D7 | Profile covers | **Approved for MVP scope.** Branded default first, then custom covers in the backend phase | UX-10 |
| D8 | Case-preserving usernames | **Approved.** Keep case-insensitive uniqueness, existing URLs, reserved names and impersonation safeguards | UX-13 |
| D9 | Rules 1.1 copy correction | **Approved.** A separate PR, released right after SP-GAM-003 step 11, under the normal testing and release controls | UX-00 |
| D10 | MVP baseline and external pilot readiness | **Approved, with basic creator insights added to the December 23 baseline** (existing data only, no new view counting) | Sections 7 and 8 |
| D11 | Contribution integrity for shares | **Approved in principle.** Undoing a share before settlement reverses its award; settled points aren't clawed back; re-sharing never earns twice. It takes effect only with the next planned policy revision, with no separate re-acceptance cycle | UX-18 |

## 2. Summary of the register

Effort: S under a day, M one to three days, L more than three days. "Lane"
refers to the delivery plan in section 7: F for frontend, B for backend
migration.

| ID | Requirement | Classification | Needs a migration? | Effort | Lane | Phase |
|---|---|---|---|---|---|---|
| UX-00 | Copy that contradicts Rules 1.1 | Defect (rules accuracy) | No | S | — | 0 |
| UX-01 | One welcome per account | Refinement | **Yes, small** (account milestone) | S + S | F4, B1 | 1 |
| UX-02 | Five new welcome cards | Refinement | No | S–M | F4 | 1 |
| UX-03 | One tour, account-level, server numbers | Refinement + content | **Yes, small** (shares B1) | M | F4, B1 | 1 |
| UX-04 | Sharing that distributes, resurfaces once and shows on the profile | Defect (feedback) + new capability | **Yes** | M + M | F5, B2 | 1 |
| UX-05 | One Share action | Refinement | No | S–M | F5 | 1 |
| UX-06 | Aggregate post intelligence | New capability | **Yes** | M (+ S instrumentation) | B4, B8, F9 | 2 |
| UX-07 | Inline commenting | Refinement | No | S–M | F5 | 1 |
| UX-08 | Avatar ring defect, one Avatar | Defect (visual) | No | S–M | F2 | 1 |
| UX-09 | Compact Connection Score | Refinement | No | S–M | F5 | 1 |
| UX-10 | Profile identity: default cover, then custom covers | New capability | Step 1 no; step 2 **yes** | S, then L | F6, B6 | 1, then 3 |
| UX-11 | Progressive Discovery | Refinement + new capability | **Yes** | M | B3, F7 | 1 |
| UX-12 | Unified My Split | Refinement + new read data | Structure no; data **yes** | M + M–L | F8, B7 | 2 |
| UX-13 | Case-preserving usernames | New capability | **Yes** | M | B5 | 3 |
| UX-14 | Show/hide password | Refinement | No | S | F3 | 1 |
| UX-15 | Cobalt Signature design system, states, microinteractions, desktop | Refinement across the app | No | L (phased) | F1, F10 | 1–2 |
| UX-16 | "Your account" opens outside the app | Defect (navigation) | No | S | F3 | **1** |
| UX-17 | Raw timestamp, unlabelled bars, cut-off profile tiles | Defects (polish) | No | S | F3 | **1** |
| UX-18 | Contribution integrity for shares (D4) | Policy assessment | Yes, if adopted | S | B9 | 3, after D11 |

**Corrections from revision 1:**
* UX-01 and UX-03 were classed as frontend only. A per-account, cross-device
  "shown once" needs a small server record, so each now needs a small
  migration.
* UX-05's acceptance criteria said no option earns on the click. That
  contradicted the approved internal-share award, which earns 5 CP when the
  member shares with followers. Corrected.
* UX-07 proposed a character-count prompt. It's removed, so the composer
  never invites comments written for points.
* UX-16 and UX-17 are now explicitly in Phase 1.
* The two pilot-readiness statements are reconciled into one (section 8).

## 3. Register

### UX-00. Copy that contradicts Rules 1.1 (D9 approved)

* **Current behaviour.** Three places describe the goals model:
  * the tour's Earn step: "You meet all the goals for supporter earnings…"
    (`src/app/tour.tsx:65-70`);
  * welcome card 4: "Meet all the required goals…", with "Reviewed at 5 of 5"
    (`src/app/welcome.tsx:34-36, 262-266`);
  * setup step 6: "Some, like a referral, become redeemable after a quick
    review". `MySplitIntro` is called there without `unified`
    (`src/app/profileDetails.tsx:326`, `src/app/onboarding.tsx:117`).

  Also stale: `src/app/guide.tsx:54-55, 141` and the legacy `HOW_IT_WORKS` in
  `src/app/split.tsx`.
* **Change.** Copy only:
  * the Earn step describes 2,500 Connection Points and a review, with
    numbers read from `useConnection()`;
  * card 4 drops goal counts;
  * setup step 6 passes `unified`;
  * the guide lines are corrected.

  Nothing is shown as a goal while `unified_economy` is true.
* **Release.** A separate PR, merged right after SP-GAM-003 step 11. Normal
  CI, the browser journeys, and a staging check of the tour and setup step.
  It deploys only to the app; there's no database change.
* **Acceptance.**
  * No member-facing text describes supporter goals or redeemable referrals
    while the unified economy is on.
  * Every number in the tour equals the server's schedule.

### UX-01. One welcome per account (D2)

* **Current behaviour.** Three welcome-like moments in a row:
  * the five-card `WelcomeIntro` before setup (`src/app/MemberArea.tsx:79-91`);
  * setup headed "Welcome to Splitpost" (`MemberArea.tsx:300`);
  * setup's last step, "How My Split works" (`profileDetails.tsx:214, 323-339`).

  On staging the official welcome post repeats the cards on Home
  (`src/app/officialWelcome.tsx:18-35`). "Seen" is stored only in the browser
  (`welcome.tsx:285-301`). So a second device, cleared storage or an
  abandoned setup all show the cards again.
* **Change.**
  * One welcome: the five new cards (UX-02), right after registration and
    before setup.
  * Setup is retitled "Set up your profile". Step 6 is removed, because the
    tour teaches this now.
  * The official welcome post shows its own text, not the cards.
* **Persistence (corrected).** An account-level record, `social.member_milestones`
  (member, `welcome_completed_at`, `tour_completed_at`, `tour_dismissed_at`),
  with two own-data functions:
  * `app_my_milestones`;
  * `app_mark_milestone(kind)`, which is idempotent and records only the
    first time.

  The welcome records completion when the last card is finished or skipped,
  before setup starts. An interrupted setup therefore never shows the
  welcome again, on any device. Browser storage remains only as an offline
  fallback. Existing members are backfilled as welcomed, because every
  account with `profile_details.onboarded_at` has seen it.
* **Privacy.** Two timestamps about your own use of the app. This is covered
  by the notice's "how you use Splitpost" category; no notice change is
  needed.
* **Acceptance.**
  * A new member sees the cards exactly once, whether setup is finished or
    abandoned, and on a second device.
  * Existing members never see them again.
  * Home never shows them.
  * A replay from Help doesn't reset the record.

### UX-02. Five new welcome cards

* **Change.**
  * The founder's copy for screens 1 to 5, ending with the button "Welcome to
    Splitpost".
  * Full-screen cobalt with ivory type, using the split geometry drawn in
    SVG, with no new image files.
  * Swipe, Back/Next, arrow keys, a progress bar, Skip, a live region ("Card 2
    of 5") and reduced-motion support.
* **Rules.** No promise of income, payouts, reach or ownership.
* **Acceptance.**
  * Every card is reachable by swipe, button and keyboard.
  * axe passes.
  * No animation with reduced motion.
  * Completion is recorded (UX-01).

### UX-03. One tour, remembered per account (D2)

* **Current behaviour.**
  * On Production, the "New here?" offer is followed by a compact "Take the
    tour" link that stays on Home permanently (`src/app/tour.tsx:124-160`).
  * On staging the welcome post adds a second tour button.
  * "Seen" is stored per browser.
* **Change.**
  * The offer shows once per account, using the same milestone record as
    UX-01. After Start, Not now or Done, Home shows no tour UI.
  * Replay from Help and Settings.
  * The tour button is removed from the welcome post.
  * New stops:
    1. Home (posts from people you follow, newest first);
    2. Discover;
    3. Following and Clique;
    4. Creating and engaging;
    5. How points are earned;
    6. Clique ×5 after 24 hours;
    7. Connection Score and 2,500 qualification;
    8. My Split (points, eligibility, simulated rewards).

    Every figure comes from `app_points_schedule` and
    `app_connection_progress`. Where those aren't available, the stop
    describes the idea without numbers.
* **Acceptance.**
  * At most one tour entry, once per account, across devices.
  * No tour UI after completion or dismissal.
  * Every number matches the server.

### UX-04. Sharing that distributes (D3)

* **Current behaviour.**
  * A repost is recorded and earns 5 CP (25 in a Clique) once per member and
    post (`app_repost`, `20261202000000_content.sql:426-454`).
  * It reaches a follower's Home only if the follower doesn't already follow
    the creator (`content.sql:548-557`). That's almost nobody in a small
    group.
  * It never appears on the sharer's profile.
  * The only feedback is a points toast, and only when points were awarded.
* **Approved behaviour.**
  * **One card per post.** A share never creates a new post. The card keeps
    the original id, creator, time, comments, saves and counts.
  * **Resurfacing, once.** When someone a member follows shares a post, it
    moves to the top of that member's Home once, labelled "[Name] shared".
    This applies even if they already follow the creator.
  * **Limits on resurfacing:**
    * once per member per post, ever: a second share by someone else adds a
      name ("Marcus and 2 others shared"), but doesn't move the card again;
    * only within 7 days of the original post;
    * not if the member has already engaged with the post;
    * never in "My Clique" (unchanged);
    * mutes and blocks apply as today.
  * **Profile.** A "Shared" tab lists the member's shares, newest first, each
    attributed to its creator. Undoing a share removes it from the tab and
    stops further resurfacing.
  * **Feedback** speaks only of eligibility: "Shared with your followers. It
    now appears in their Home feeds." It never gives a count of people who
    will see it.
* **Backend (lane B2).**
  * A redefinition of `app_feed_items_page`, built on the Production version
    (20261202000000) and reconciled with the held 20261225000000 version.
    The latter excludes official posts, so both must carry the change.
  * A resurfacing record per member and post, `social.feed_resurfaced`, so
    "once" holds across sessions.
  * A new `app_member_shares_page`.
* **Privacy.** The "Shared" tab makes shares visible on the profile. Add one
  line to the notice's "Who can see what" in its next version; until then,
  the tab shows only on your own profile.
* **Acceptance.**
  * A share by someone you follow moves the post to the top of your Home
    once, labelled, even if you follow the creator.
  * A second share doesn't move it again.
  * There's never a duplicate card.
  * Counts and comments are the original post's.
  * The "Shared" tab lists it.
  * Undo removes it from the tab.
  * The confirmation never states a number of viewers.

### UX-05. One Share action (criteria corrected)

* **Change.** One Share button opens a sheet with three options:

  | Option | What it does | Points (gam2-v1, unchanged) |
  |---|---|---|
  | Share with my followers | `app_repost`; becomes "Undo share" when shared | **5 CP when you share, once per post** (25 in your Clique after 24 hours), within 3 a day and the daily limits |
  | Share outside Splitpost | The existing tokenized link, `navigator.share` | 5 CP only when another signed-in member opens it and engages; nothing for the share itself |
  | Copy link | The same tokenized link, channel `copy_link` | As above: nothing for copying |

  The sheet says exactly this, in plain words.
* **Acceptance (corrected).**
  * The sheet has three options.
  * "Share with my followers" earns exactly per gam2-v1, once per member and
    post.
  * "Share outside Splitpost" and "Copy link" earn nothing at the moment of
    sharing or copying, and earn only through verified downstream
    engagement.
  * Copy link produces a URL carrying the share token.
  * Points feedback appears only after the server confirms an award.

### UX-06. Aggregate post intelligence (D5)

* **Change.**
  * A creator-only, aggregate-only `app_post_insights(post)`, opened from a
    small view count on the creator's own post cards. Cards stay simple.
  * Figures are suppressed below 5 viewers, because a 25-member pilot makes
    small numbers identifying.
* **Data support:**

  | Insight | Supported by existing data? | How |
  |---|---|---|
  | Unique viewers | **Yes** | `social.post_views` ∪ `social.post_opens` (first view or open per member) |
  | Unique engaged viewers | **Yes** | Distinct members across comments, saves, shares (`social.reposts`, `social.shares`) and video completions; engagers who never logged a view are added to the viewers |
  | Passive viewers | **Yes** | Unique viewers minus unique engaged viewers, never negative |
  | Engagement rate | **Yes** | Engaged ÷ unique viewers |
  | Follower vs non-follower reach | **Yes, exactly** | Follower status at the time of the view, from `social.follow_events` (append-only follow and unfollow history) |
  | Clique vs general reach | **Yes, exactly** | Clique status at the time of the view, from `social.clique_members` (`added_at`, `removed_at` history) |
  | Returning viewers (per post) | **No** | Only the first view per member and post is stored. Needs instrumentation (lane B8) |
  | Returning viewers (across a creator's posts) | **Yes** | Already in `app_creator_insights` |
  | Total views | **No** | Needs the same instrumentation: one row per member, post and day, so re-renders and repeat visits can't inflate it (B8) |
* **Baseline scope (D10).** December 23 ships the five existing-data
  insights: unique viewers, engaged and passive viewers, engagement rate,
  follower versus non-follower reach, and Clique versus general reach. Total
  views and per-post returning viewers need new counting (B8) and move to
  January 8.
* **Viewer identities.** These stay in the product direction as a separately
  assessed capability. It needs:
  * a documented privacy review like `docs/CONNECTION-SCORE-PRIVACY.md`;
  * a notice version with member re-acceptance (the mechanism now exists);
  * a "hide my views" setting;
  * exclusion of blocked pairs;
  * founder approval.

  It isn't in this baseline.
* **Acceptance.**
  * Exact figures for a known fixture.
  * Passive is never negative.
  * Follower and Clique splits use status at view time.
  * Non-authors are refused.
  * Nothing shows below 5 viewers.
  * No member id appears in any response.

### UX-07. Inline commenting (prompt removed)

* **Change.**
  * The comment control expands `TextComposer` under the card, one card at a
    time, with the latest comments and "View all".
  * There's no character counter or points hint. The placeholder invites a
    real reply ("Reply to Ada…").
  * After the server confirms a meaningful-comment award, a small "+3
    Connection Points" confirmation appears. Nothing appears for comments
    that don't earn, so there's nothing to chase.
  * The 20-character meaningful rule, the 7-day duplicate check, moderation
    and limits all stay server-side and unchanged.
* **Acceptance.**
  * Comment from Home and Discover without navigating.
  * The count updates.
  * A retry doesn't duplicate.
  * No visible counter or points prompt before posting.
  * Points feedback only after confirmation.
  * A restricted member sees the restriction message.
  * axe passes.

### UX-08. One Avatar (visual defect)

* **Root cause, confirmed in screenshots.** Rings are drawn on wrapper spans
  around an inline avatar. The text line adds about 6px, so the ring becomes
  a 40×46 pill around a round 40px photo (`components.tsx:178`,
  `pages.tsx:332-336, 678`, `MemberArea.tsx:500`). One raw image lacks
  `object-cover` (`control.tsx:768`).
* **Change.**
  * One `Avatar`: a fixed square, `inline-flex`, `aspect-square`,
    `overflow-hidden`, `leading-none`, with the image `object-cover`.
  * The ring is drawn on the avatar itself as an outer shadow.
  * Ring variants: `none`, `surface`, `cobalt`, and `clique` (seafoam).
  * All wrapper rings and raw images are replaced.
* **Acceptance.** At every size from 20 to 128px the box is square (±0.5px)
  and the ring is concentric, confirmed by snapshot tests.

### UX-09. Compact Connection Score (D2)

* **Change.**
  * One tappable row on Home:
    * the split mark;
    * "Connection Score" with the lifetime score;
    * the level;
    * one labelled bar to the next milestone (2,500 before qualifying, then
      the next level);
    * "+N points today".

    Under Cobalt Signature it's a cobalt chip, the one coloured component at
    the top of Home.
  * Tapping opens a sheet that links to My Split.
  * Score and points are labelled as different things. The score is net and
    lifetime; "today" is the gross points earned today.
  * The Clique tip and the limits move to the tour and My Split.
* **Acceptance.**
  * At most 80px tall at 375px wide.
  * The score equals `app_connection_progress.score`.
  * On a fresh account, the first post is visible above the fold at 375×667.

### UX-10. Profile identity (D7)

* **Step 1 (frontend, Phase 1).**
  * One identity block: a branded default cover (the split seam over a cobalt
    field, varied by member id) with the display picture overlapping it.
  * Hierarchy: picture and actions, name and @username, bio, relationship
    counts.
* **Step 2 (backend, Phase 3).** Custom covers on the avatar pipeline:
  * a private `covers` bucket (JPEG, about 300 KB, 1500×500);
  * `social.profile_covers`;
  * begin, commit, remove and list functions;
  * a cover action in the avatar Edge Function that strips EXIF;
  * reposition as a 3:1 re-crop, reusing the `AvatarEditor` maths.

  Removals and account deletion go through `ops.media_deletions`. A
  moderator Hide hides the cover too. The notice gains "cover image" in its
  list and retention row before release. The Edge Function deploy is a
  founder-approved step.
* **Acceptance.**
  * The default cover shows when none is set.
  * Upload, reposition, replace and remove work on iOS Safari and Android
    Chrome.
  * Output ≤300 KB with no EXIF.
  * No horizontal scroll at 360, 768 or 1280px.
  * A Hide removes both images.
  * A removed file is gone within 15 minutes.

### UX-11. Progressive Discovery (D6)

* **Current behaviour, which follows the approved rule.** For you shows posts
  from creators the member doesn't follow, with a topic, under 30 days old,
  matching their interests, at most 2 per creator, in a daily fair rotation
  (`20261204000000_previews_and_search.sql:34-96`). With three members who
  follow each other, it's correctly empty, but the empty state doesn't say
  why.
* **Change: three tiers, each labelled, in this order.**
  1. **In your interests.** Unchanged eligibility.
  2. **Outside your interests.** When tier 1 has fewer than 6 posts, the same
     rules without the interest match, under a labelled divider: "New on
     Splitpost, outside your interests".
  3. **Creators to discover.** When tiers 1 and 2 together have fewer than 6
     posts, a people section of creators the member doesn't follow. Those
     matching the member's interests come first, then everyone else. Each
     shows a reason ("Posts about Food", "New to Splitpost") and Follow.

  Ordering in every tier stays recency plus the daily fair rotation. There's
  no popularity, engagement or score ranking. Home and Discover stay
  separate: followed creators never appear in For you.
* **Empty states give the real reason.** The server returns a reason code
  alongside the results:
  * `follows_everyone`: "You follow everyone on Splitpost so far. Their posts
    are in Home." Links to Home.
  * `no_recent_posts`: "Nobody you don't follow has posted in the last 30
    days."
  * `no_topics`: "New posts haven't been given a topic yet." The composer
    gains a gentle topic prompt.
  * `outside_interests_only`: shown through the tier 2 label.
* **Backend (lane B3).** `app_discover_content` gains a `tier` and a `reason`
  per row, plus an empty-reason function, all built on the Production
  definition. It keeps every exclusion: own posts, muted, blocked, hidden,
  suspended.
* **Acceptance.**
  * In a seeded three-member set, a member following nobody sees tier 1 then
    tier 2, labelled.
  * A member following everyone sees `follows_everyone` and tier 3 people.
  * Ordering never reads engagement.
  * Hidden, muted, blocked and own posts never appear.

### UX-12. Unified My Split (D2)

* **Frontend (F8).** One narrative page: **Activity → Contribution →
  Connection Points → Reward eligibility → Earnings.**
  * A points-first hero.
  * Three swipeable insight panels: where points came from, eligibility, and
    simulated rewards (locked, unlocked and on hold, with creator and
    supporter kept apart).
  * Activity history with plain labels and tags: Clique ×5, Reviewed, and
    "Recognition only" for points earned before Rules 1.1.
  * Fixes the `video_completion` label defect.
* **Backend (B7).** Additive, own-data, security definer:
  * `app_my_points_breakdown`, category totals including Clique support;
  * history columns `clique`, `economy`, `held`;
  * `app_my_settlements`, a monthly statement of CP settled and simulated
    cents.

  Until B7 ships, the "where points came from" panel uses the history the
  app already loads and is labelled "Recent".
* **Rules.**
  * No conversion rate.
  * Estimated, simulated, settled and locked figures are labelled
    separately.
  * Every dollar figure is marked Simulated.
  * Ledger and settlement rules are unchanged.
* **Acceptance.**
  * Points and eligibility appear before any dollar amount.
  * Category totals reconcile with the score for fixture accounts.
  * Every gam2-v1 action has a label.
  * Both economy settings still work.

### UX-13. Case-preserving usernames (D8)

* **Change.**
  * `username` stays the lowercase key, so links, uniqueness, reserved names
    and the impersonation check are untouched.
  * A new `username_display` column (letters, digits and underscores,
    capitals allowed, with `lower(username_display) = username`).
  * The save stores both. `visible_members` exposes the display form, so most
    read functions change in one place. Links keep the key.
  * The official look-alike check is extended for case tricks (`I` and `l`).
* **Acceptance.**
  * "DavidJames" displays as @DavidJames.
  * "davidjames" is then refused.
  * `/app/u/davidjames` and `/app/u/DavidJames` open the same profile.
  * Every existing link works.
  * Reserved and official names are refused in any case.

### UX-14. Show/hide password

* **Change.** A `PasswordField` on all five password inputs (sign in,
  register and confirm, set password and confirm):
  * an inside button with an eye icon, labelled Show/Hide;
  * `aria-pressed`;
  * `type="button"`;
  * a 44px target;
  * the same `autoComplete`;
  * hidden by default and again after submit.
* **Acceptance.**
  * Keyboard reachable, with a correct name and state.
  * Never submits or clears the value.
  * Autofill still works in Safari and Chrome.

### UX-15. Cobalt Signature across the app

See section 6.

### UX-16. "Your account" inside the app (Phase 1)

* **Change.** Render `/app/account` in the member shell, with no marketing
  header or waitlist footer.
* **Acceptance.** Member navigation is present on the page.

### UX-17. Polish defects (Phase 1)

* Replace "Created 11/30/2026, 5:20:37 PM" in setup with no date.
* Label the Score card's bars (UX-09 replaces the card).
* Clamp own-profile text tiles at a word boundary.

### UX-18. Contribution integrity for shares (D4 → D11)

**Facts today:**
* "Share with my followers" earns once per member and post, ever, on a unique
  source key. Re-sharing after undo never earns again.
* Undo doesn't reverse the award.
* The existing reversal path (used for deleted comments and hidden posts)
  writes a compensating entry and never touches a settled award
  (`20261205000000_rewards.sql:176`).
* External shares earn only on verified downstream engagement, and can't be
  "removed".
* Caps already limit exposure: 3 shares a day, 100 CP per creator a day, 200
  CP a day.

**The gap.** Sharing and immediately undoing keeps 5 CP (25 in a Clique) for
content that was barely distributed. That's at most 3 a day.

| Option | How it works | Economics | Complexity |
|---|---|---|---|
| A. Status quo | Undo keeps the points | Small, bounded leak; rewards non-distribution | None |
| **B. A share earns while it stands** (recommended) | Undoing a share before its points settle writes a compensating reversal, through the existing path. Settled awards are never reversed (the settlement boundary). Re-sharing never earns again (the existing once-only key). Verified downstream awards for external shares are separate and unaffected. Repeated share and undo by one member shows in the existing review triage and holds | Closes the leak without clawing back settled value; consistent with "removed content loses its points" | One trigger on undo, reusing the comment-deletion pattern |
| C. Delayed award | Award a share only after it has stood for 24 hours | Closes the leak; delays feedback | Needs a scheduled job and a pending state |
| D. Award only on downstream engagement | Internal shares earn like external ones | Most rigorous | Changes the approved rules and the Rules text |

**Decision (D11): option B, approved in principle.** It doesn't take effect
until the next planned policy revision (section 7, January), which bundles
Rules 1.2 with the privacy notice additions (shares on the profile, cover
image) into a single member re-acceptance. Until then, current behaviour
stays (option A).

**Edge cases and how the rule handles them:**

| Case | Behaviour |
|---|---|
| Undo before settlement | A compensating reversal through the existing path, writing one entry, once |
| Undo after settlement | No reversal; settled points are final |
| Undo while the award is on hold for review | Reversed. The hold is closed as resolved |
| Re-share after undo | No new award: the once-only source key already exists |
| Share, undo, share, undo repeatedly | At most one award and one reversal ever, for each member and post |
| Concurrent share and undo (two devices) | The unique share row and the once-only award key serialise them. The reversal is idempotent (it skips anything already reversed), so there's never a double reversal or an orphan award |
| The creator deletes the original post | The sharer's legitimately earned award stands; they did nothing wrong. The share stops resurfacing, and it's hidden from the Shared tab because the post is gone |
| Moderation hides the original post | Existing behaviour: awards on hidden posts are reversed for everyone (Rules 1.1 §8, ineligible content). Restored on a successful appeal, as today |
| The sharer is suspended or restricted | Existing standing guard: they can't share. Their earlier awards follow the existing hold and review process |
| Daily cap after a reversal | A reversed share doesn't free daily capacity. Caps count awards made that day, so share, undo, share can't be used to farm |
| Awards made before the rule takes effect | Never reversed. The rule applies only to shares created after the effective date, which is stored with the rule version |

**Implementation (B9, January).** One trigger on undo, reusing the
comment-deletion reversal pattern, conditioned on the effective date. It also
needs:
* a behaviour test covering every row above;
* a staging check;
* a rollback script.

## 4. Acceptance criteria common to every work package

* axe WCAG 2.2 AA is clean on every changed screen, in both themes the app
  supports.
* Every target is at least 40px (48px for navigation).
* There's no layout shift while content loads.
* Reduced motion removes transform animation.
* Points feedback appears only after server confirmation.
* No copy promises reach, income, ownership or payouts, and every dollar
  figure is marked Simulated.
* The existing unit, browser, database and rollback suites pass, and each
  new migration has a staging check, a local behaviour test and a tested
  rollback.

## 5. Implementation impact

* **Frontend.**
  * `src/index.css` tokens.
  * `src/components/ui.tsx`, which gains Avatar, Sheet, Chip, Toast,
    ScoreRow, InsightPanel, LedgerItem and PasswordField.
  * `MemberArea.tsx` (shell, header, navigation).
  * `pages.tsx` (Home, profile, post).
  * `discover.tsx`, `split.tsx`, `connection.tsx`, `welcome.tsx`,
    `tour.tsx`, `guide.tsx`, `content.tsx`, `components.tsx`.
  * `src/public/auth/*` (password field).

  Tests to update: `app.test.tsx`, `auth-pages.test.tsx`,
  `official.test.tsx`, `tour.test.tsx`, plus the browser journeys.
* **Backend.** Seven independent migrations: B1, B2, B3, B4, B5, B6 and B7.
  B8 and B9 are optional.
  * Each one is independent of the held migrations. Where it redefines a
    function that the held 20261225000000 also redefines, both versions are
    reconciled.
  * Each goes to staging first, then member Production under the existing
    workflow with founder approval.
* **Edge Function.** Only B6, the cover action in the avatar function.
* **Privacy notice.** Two one-line additions in the next version: shares on
  the profile, and cover image.
* **No change** to points values, caps, qualification, settlement, the
  ledger or the allocation rules.

## 6. Cobalt Signature design system (D1 approved)

### 6.1 Every colour comes from the approved brand

No parallel palette. Every signature component maps to an existing token in
`src/index.css`.

| Role | Token (existing) | Value | Used for |
|---|---|---|---|
| Primary | `sp-primary` / `brand-600` | #2447A6 | Header band, primary buttons, active navigation, the Score chip, My Split hero |
| Primary raised | `sp-primary-raised` / `brand-500` | #3156B5 | Pressed and hover states, focus ring |
| Primary deep | `brand-800` | #172F70 | Text on tints, shadows tinted cobalt |
| Primary tint | `brand-50` | #EEF2FB | Active navigation capsule, ghost buttons, icon wells |
| Surface | `sp-bg` / `paper` | #FAF7F1 | Page background (ivory) |
| Card | `card` | #FFFFFF | Content surfaces |
| Ink | `sp-ink` | #1B2430 | Text |
| Muted | `sp-muted` | #4E5A68 | Secondary text |
| Relationship | `sp-secondary` / `sp-secondary-tint` | #A8D9CF / #E7F4F1 | Clique ring and chip, relationship indicators |
| Split accent | `sp-accent` / `sp-accent-text` | #F6B888 / #94481A | The split seam, progress fill on cobalt, Connection Points |

**Additions** (semantic, not brand): success #24704F, warning #8A5A00 and
danger #B3261E. These are new tokens for status messages only. They pass
4.5:1 on ivory and white.

**Corrections in the preview** to match the tokens:
* Direction B's background was #F4F1EA; it's now ivory #FAF7F1.
* The active navigation tint is now `brand-50`.

The retired `ink-*` and `brand-*` duplicates are mapped onto these roles in
one pass, so the app ends with one token set.

### 6.2 System

* **Type.** Archivo 800 for display and numbers, Inter for text. Scale: 12
  caption, 13 meta, 15 body, 17 subhead, 20 and 26 titles, 34 to 40 hero.
  Line height 1.5 for text and 1.05 for display. No arbitrary sizes.
* **Space.** A 4px base (4, 8, 12, 16, 20, 24, 32) and a 16px page gutter.
  Cards have 12px between them on phone and 16px on desktop.
* **Radius.** 10 inputs and chips, 16 media, 22 cards and sheets, 28 the
  profile picture, pill for actions and navigation.
* **Elevation.** One card shadow, tinted cobalt and very soft; one sheet
  shadow; one floating navigation shadow. Borders are 1px warm hairlines.
* **Icons.** Lucide, stroke 2, 20px for actions and 22px for navigation,
  centred on a 40px target with label baselines aligned.
* **Navigation.**
  * Phone: the floating pill bar, with a cobalt icon and label on a
    `brand-50` capsule for the active item. Create is the centre action.
  * Desktop (900px and up): a left rail with labels, a 600px content column
    and a right context rail (Clique, how points work). It's designed for the
    width, not a stretched phone.
* **Cobalt used selectively.** Cobalt fills only the header band, primary
  actions, the Score chip, the My Split hero and the active navigation
  capsule. Everything else is ivory and white, with cobalt for text and
  icons.

### 6.3 Signature components

* **Connection Score chip:** cobalt, the split mark, the score in Archivo and
  an apricot progress seam.
* **My Split hero:** cobalt, with the diagonal apricot split seam behind the
  number.
* **Points flow:** "Activity → … → Earnings" as a step rail.
* **Clique identity:** a seafoam ring on avatars and a seafoam chip.
* **Contribution recognition:** "+3 Connection Points" with a check, after
  server confirmation.
* **Share sheet**, **Profile identity** (cover with an overlapping
  rounded-square picture) and the **Simulated** label.

### 6.4 Microinteractions

All are 150 to 250ms ease-out, CSS only, with no animation library, and none
with reduced motion:
* **Save:** icon fill plus one pop, on confirmation.
* **Share:** the sheet rises; then the confirmation toast.
* **Follow:** the button morphs to "Following".
* **Join Clique:** the seafoam ring draws in.
* **Points confirmed:** the chip fades in with a check.
* **Qualification milestone:** a one-time banner in My Split.
* **Upload:** a progress ring on the avatar or cover.
* **Insight panels:** scroll-snap with dots.

### 6.5 States

Every list has a branded empty state with a reason and a next action. Loading
uses fixed-height skeletons. Errors say what failed and how to retry.
Success uses the toast.

### 6.6 Visual acceptance

* Only role tokens in `src/app` and `src/components`, with no arbitrary
  `text-[…px]`.
* Cobalt fills appear only in the five places in 6.2.
* The bundle grows by no more than 15 KB gzip.
* Avatar boxes are square at every size.
* The first post is above the fold at 375×667.
* Desktop uses the three-column layout from 900px.

## 7. Implementation plan (authorized November 30)

**How the work is organised.**
* All baseline work goes to one integration branch,
  `claude/sp-ux-001-baseline`. The staging app is pointed at it for
  acceptance.
* Nothing reaches app.splitpost.ca until the founder accepts on staging and
  the baseline migration is applied to member Production. This matters
  because app.splitpost.ca builds from main.
* Frontend and backend run in parallel.
* The baseline database changes are consolidated into **one migration**, to
  avoid four approval cycles. It gets one behaviour test, one staging check
  and one tested rollback.
* **Progressive acceptance (founder instruction, Nov 30).**
  * As each work package passes its tests, it's merged into the integration
    branch, and the `staging` branch is moved to it. The founder can review
    it on the staging app the same day.
  * Each package is reported with what to look at and its acceptance list.
    Findings are fixed in the next package or straight away.
  * Packages that need migration M fall back to the current behaviour on
    staging until M is applied there (Dec 8).
  * December 17 to 19 are reserved for integrated end-to-end acceptance and
    regression.

### Work packages (December 23 baseline)

| WP | Contents | Register items | Depends on | Acceptance (summary) | Target |
|---|---|---|---|---|---|
| **R** | Finish the economy release: test member journey, progression off and economy on, resume points, end-to-end Connection Points check, release record | SP-GAM-003 | Founder session | Release guide steps 9 to 12; a confirmed gam2-v1 economy award | Dec 1 |
| **M** | Baseline migration: member milestones (welcome and tour), share resurfacing and the Shared list, progressive Discovery (tiers and reasons), aggregate post insights from existing data | UX-01, 03, 04, 06, 11 (backend) | — | Behaviour test of every acceptance row in those items; staging check; rollback; Production deploy simulation passes | Built Dec 5; staging Dec 8; Production Dec 10 (founder gate) |
| **A** | Cobalt Signature foundation: one token set, type scale, header band, floating navigation and desktop rail, card, sheet, toast, skeletons; one Avatar; PasswordField; account management inside the app; polish defects | UX-08, 14, 15 (foundation), 16, 17 | — | Section 6.6 criteria; square avatars; axe clean | Dec 3 |
| **B** | One welcome and one tour, per account; setup simplified | UX-01, 02, 03 | A; M locally | Shown once per account across devices and interrupted setup; tour numbers from the server | Dec 5 |
| **C** | Home: Score chip, post card, Share sheet with confirmation, resurfaced shares, inline comments | UX-04, 05, 07, 09 | A; M locally | Each item's acceptance list | Dec 9 |
| **D** | Progressive Discovery UI and reason-based empty states | UX-11 | A; M locally | Tiers labelled; reasons match the server | Dec 10 |
| **E** | Basic creator insights: per-post sheet and Insights summary (unique, engaged, passive, rate, follower and Clique splits; 5-viewer threshold) | UX-06 | A; M locally | Exact figures on a fixture; nothing below 5 viewers | Dec 11 |
| **F** | Profile identity with the branded default cover, profile Shared tab; My Split narrative (using existing data) | UX-04 (tab), 10 step 1, 12 frontend | A, C | Each item's acceptance list | Dec 14 |
| **G** | States, microinteractions, desktop layout across every screen; accessibility and performance pass | UX-15 | B to F | Section 4 and 6.6 criteria | Dec 16 |
| **S** | Staging acceptance: founder review, fixes | All | A to G, M on staging | Founder acceptance checklist (prepared with WP G) | Dec 17 to 19; fixes Dec 21 |
| **P** | Production release: merge the integration branch to main | All | S; M on Production | Release checklist; journeys pass on Production | Dec 22 |
| — | External onboarding gate (PB-4) | — | P and the existing readiness gates | Section 8 | **Dec 23** |

**Feasibility with insights added.**
* Lane B: the consolidated migration M is about 8.5 days of engineering, run
  in parallel with frontend packages A to D. Including insights (B4) adds
  about 2 days to M and about 1 day to the frontend, as package E. It still
  fits.
* Contingency: about one working day before staging acceptance.
* The main risk is calendar time for the two migration gates (staging Dec 8,
  Production Dec 10). A slip of more than two days there moves acceptance,
  not engineering.

**Critical path:** A → C → F → G → S → P, with M feeding B to E. M must reach
Production by December 10 so that P can follow acceptance without waiting.

### January 8 release (after the baseline)

| Item | Register |
|---|---|
| Custom cover images (bucket, functions, Edge Function, deletion queue) | UX-10 step 2 |
| Case-preserving usernames | UX-13 |
| My Split category totals, history flags, settlement statement | UX-12 backend |
| View counting: total views and per-post returning viewers | UX-06, B8 |
| Advanced analytics beyond the five baseline insights | UX-06 |
| Share integrity rule (D11), with Rules 1.2 and the privacy notice additions in one re-acceptance | UX-18 |

### Decisions that genuinely need the founder

1. **Staging and Production apply of migration M**, including the checksum
   approval. Target Dec 8 and Dec 10.
2. **Staging acceptance of the baseline**, Dec 17 to 19.
3. **Production release** of the integration branch, Dec 22.
4. **External onboarding**, Dec 23, under the existing readiness gates.
5. **Rules 1.2 and the privacy notice revision** for the January release (D11,
   the Shared tab, covers).

Everything else proceeds without a separate approval: frontend work on the
integration branch, local and CI testing, and staging app deployments of the
integration branch.

### Migration M release

Migration `20261231400000_ux_baseline.sql` (branch `claude/sp-ux-001-m`) holds
all of work package M. It is independent of the migrations held from member
Production: it only creates objects (`social.member_milestones`,
`social.audience_figures` and eight member functions) and replaces nothing.
Share resurfacing is a new function, `app_feed_resurfaced`, so
`app_feed_items_page` (which the held 20261225000000 replaces) is untouched.
The held official account is read only where its table exists (staging), so
official posts never resurface. Both applies use the existing workflows; no
new script is needed.

**Staging** ([Deploy database to staging](../.github/workflows/deploy-db-staging.yml)):
1. Mode `plan`: the pending list is exactly `20261231400000`.
2. Mode `apply`: the staging checks run after it, including `051_ux_baseline.sql`
   (PASS, twice) and the member surface audit (213 member functions, none for
   visitors).
3. Run the verify query below.

**Member Production** ([Deploy database to member Production](../.github/workflows/deploy-db-members-production.yml)),
at the founder's gate, after a backup:
1. Mode `plan` with the reviewed commit: the pending list is exactly
   `20261231400000`. The log names the five held migrations (20261223000000 to
   20261227000000) as held, and they stay held.
2. Mode `apply` (`APPLY TO MEMBER PRODUCTION`): every member check runs after
   it, including `051_ux_baseline.sql` (listed in `supabase/members-checks.txt`).
3. Run the verify query below.

**Verify (read only).** Run it in the SQL Editor; it changes nothing.

```sql
begin read only;
select
  (select count(*) from supabase_migrations.schema_migrations where version = '20261231400000') as recorded,        -- 1
  to_regclass('social.member_milestones') is not null as milestones_table,                                          -- true
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('app_my_milestones', 'app_mark_milestone', 'app_member_shares_page',
     'app_feed_resurfaced', 'app_discover_feed', 'app_discover_empty_reason', 'app_post_insights', 'app_my_audience_summary')
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')) as member_functions,                                 -- 8
  (select count(*) from social.member_milestones where welcome_completed_at is not null) as welcomed,
  (select count(*) from social.profile_details where onboarded_at is not null) as onboarded,                       -- welcomed = onboarded just after the apply
  has_table_privilege('anon', 'social.member_milestones', 'SELECT') or has_table_privilege('authenticated', 'social.member_milestones', 'SELECT') as table_open; -- false
rollback;
```

**Rollback (staging only, never Production).**
`scripts/db/staging-rollback-ux-baseline.sql` runs in mode `check` first, then
in mode `apply` with the phrase `REMOVE STAGING UX BASELINE`. It refuses if a
later migration is recorded, or if a member has recorded a welcome or tour
milestone (records are kept). Otherwise it removes only the migration's own
objects and record. It is tested by `scripts/db/rollback-ux-baseline-test.sh`
in `scripts/db/rollback-test.sh`.

## 8. External pilot readiness (reconciled)

Revision 1 said two different things: "until SP-UX-001 is implemented,
tested and accepted", and "until phases 1 and 2 are accepted". The proposal
is one criterion:

**External pilot onboarding stays controlled until the SP-UX-001 MVP
baseline (section 7) is accepted on staging by the founder and released to
member Production.** Items after the baseline are listed, scheduled, and
don't gate onboarding.

Decision D10 approved this, with basic creator insights added to the
baseline. December 23 remains the target, subject to staging acceptance and
the existing readiness gates (PB-4).

## 9. Screenshots of the current app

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
