# SP-UX-001 — Founder Experience Refinement

Change register, decision register and implementation baseline. **Revision 3,
November 30, 2026.** The founder has decided D1 to D11 and **authorized
implementation** of the December 23 baseline (section 7). The visual direction
is final: **Direction B, Cobalt Signature**.

* **Design preview, Cobalt Signature** (mock data, phone and desktop):
  https://claude.ai/artifact/CB38Fvnens7ok17UPQ5XFb
* **Screenshots of the current app:** section 9.
* **Revision 4, December 1, 2026** (section 10): the founder's experience
  refinement request (register items UX-19 to UX-29), the Post Insights metric
  availability assessment, a fourth migration for the baseline
  (`20261231500000`, proposed, not written) and a phased plan. The founder
  granted **visual acceptance of Cobalt Signature on December 1**; functional
  acceptance is pending (staging, Dec 17 to 19).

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
| D1 | Visual direction | **Approved: Direction B, Cobalt Signature.** No further directions to be explored. **Dec 1: visual acceptance granted** on the integrated build (staging, `5053a0a`); functional acceptance pending | Section 6, every work package |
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

> **Approved direction, not yet implemented (founder, December 9, 2026, formally approved and baselined; R3).** Decision 1 adds labelled, capped recommendations to Home after relationship content. Not yet built. See the [SP-UX-002 v1.3 decision register](sp-ux-002/v1.3/00-DECISION-REGISTER.md).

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
| Custom cover images (bucket, functions, Edge Function, deletion queue). **Revision 4: brought forward to the baseline as UX-19 (section 10)** | UX-10 step 2 |
| Case-preserving usernames | UX-13 |
| My Split category totals, history flags, settlement statement | UX-12 backend |
| View counting: total views and per-post returning viewers. **Revision 4: part of the Phase 2 attention instrumentation (section 10.3)** | UX-06, B8 |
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

## 10. Revision 4: Experience refinement (founder request, Dec 1)

Assessed against the integrated build `claude/sp-ux-001-baseline` at
`5053a0a` (what staging runs), with migration M (`20261231400000`) as the
database baseline.

### 10.0 Status and constraints

* **Cobalt Signature: visual acceptance granted by the founder on December 1.**
  Functional acceptance is pending and happens in the integrated acceptance
  (Dec 17 to 19). Section 6 stays the design system; UX-28 amends 6.3 (the
  My Split hero loses the diagonal seam).
* **Constraints that every item below keeps:**
  * the held migrations 20261223000000 to 20261227000000 stay held, and no
    proposal redefines anything they create or replace (`app_feed_items_page`,
    `app_set_profile_details`, `app_founder_overview`, `app_founder_activation`,
    `app_ad_for`, `app_my_campaign_report`, the official-account objects);
  * Rewards Rules 1.1 economics are unchanged: no points value, cap,
    multiplier, target, settlement or ledger change. Anything economic goes to
    Rules 1.2 (January);
  * `profile_scores`, advertising, real payments and historical conversion stay
    off;
  * individual viewer identity is a separate future capability (D5);
  * no fabricated metric, missing data is never shown as zero, and the
    5-viewer threshold of `social.audience_figures` is preserved for every new
    audience figure.

### 10.1 Register items

Package letters continue section 7: **H** header and Insights hub, **I**
engagement bar, Repost and Post Insights, **J** Boost your score and My
Split, **K** interactive tour, **L** sheets, **N** profile covers, **Q** the
copy register, **M2** the migration `20261231500000` (10.4).

| ID | Requirement | Classification | Migration? | Effort | Package | Phase |
|---|---|---|---|---|---|---|
| UX-19 | Custom profile cover: upload, reposition, replace, remove | New capability (D7 step 2, brought forward) | **Yes** (M2) + Edge Functions | L | N, M2 | 1 (Production switch per F2) |
| UX-20 | Home header: Insights and Settings icons, no + Create; one destination each | Refinement | No | S | H | 1 |
| UX-21 | Interactive contextual tour | Replaces UX-03's inline tour and Getting started on Home | **Yes, small** (M2: tour progress) | L | K | 1 (release valve: 10.5) |
| UX-22 | Boost your score | New capability (read-only) | **Yes** (M2: one read function) | M | J, M2 | 1 |
| UX-23 | Engagement order and the eye on every card (viewer counts for everyone who may see the post: F3, approved Dec 1) | Refinement | **Yes, small** (M2: `app_post_viewer_counts`) | S | I, M2 | 1 |
| UX-24 | Post Insights: Overview, Audience, Attention | Extends UX-06 | Phase 1 **yes** (M2); Phase 2 instrumentation | M, then L | I, M2; Phase 2 | 1, 2, 3 |
| UX-25 | Repost restored as its own action; Share is external only | Refinement (reverses UX-05's single Share) | **Yes, small** (M2: resurface once under undo and redo) | S–M | I, M2 | 1 |
| UX-26 | Repost as a bounded secondary Discovery signal (F4, approved Dec 1) | Change to D6 | **Yes** (M2: `app_discover_feed` replaced) | M | M2 | 1 |
| UX-27 | Swipe-down dismissal for every bottom sheet | Refinement | No | S | L | 1 |
| UX-28 | My Split simplification | Refinement of UX-12 | No | M | J | 1 |
| UX-29 | App-wide copy review | Copy | No | M | Q | 1 |

#### UX-19. Custom profile covers (D7 step 2, brought forward)

* **Requirement.** Upload, reposition (focal point), replace and remove a
  cover on your own profile. The branded default (`ProfileCover`, `coverFor`
  in `src/app/tiles.tsx`) shows whenever there is no cover, the cover is
  hidden, the switch is off, or the read fails.
* **Implementation (reuses the avatar pipeline, `docs/AVATARS.md`).**
  * Client: pick, crop to a 1500×600 (2.5:1) JPEG with `photoPrep.ts`
    (re-encoding in a canvas drops metadata), drag to set a focal point.
  * The avatar Edge Function gains `cover/upload`, `cover/remove` and
    `cover/links`: a header check for exactly 1500×600, a full decode under
    hard limits, a fresh encode to at most 300 KB. Only the re-encoded bytes
    are stored, so no EXIF, GPS or ICC data survives (as `image.ts` does for
    avatars).
  * Repositioning changes only the stored focal point (no re-upload); the
    image is drawn with `object-position` from it, at 3:1 on desktop and about
    2.4:1 on phones.
  * Database (M2, 10.4): private bucket, `social.profile_covers`, authorised
    uploads, rate-limit events, member, service and moderator functions,
    deletion queue entries, report holds, a `profile_covers` switch.
* **Dependencies.** M2 on staging and Production; avatar and post-media
  function deploys (founder steps); the privacy notice line "cover image"
  before the switch is turned on in Production (decision F2).
* **Acceptance.**
  * Upload, reposition, replace and remove work on iOS Safari and Android
    Chrome, with the progress ring and a keyboard alternative for
    repositioning (arrow keys move the focal point).
  * The stored file is exactly 1500×600, at most 300 KB, with no EXIF (tested
    with a GPS-tagged input).
  * Replace and remove queue the old file; it's gone within 15 minutes of the
    drain. Account deletion queues the current file.
  * A moderator Hide of the profile hides the cover; the moderator's removal
    deletes it and notifies the member.
  * A file referred to by a kept profile report isn't deleted while the hold
    lasts.
  * No anon access to the bucket, the tables or any function; links are
    short-lived and issued only for visible members.
  * The default cover shows when the switch is off. No horizontal scroll at
    360, 768 or 1280px.

#### UX-20. Home header: Insights and Settings

* **Requirement.** The header band shows the logo, then an **Insights** icon
  (`/app/insights`) and a **Settings** icon (`/app/account`, which already
  holds the account, privacy settings and replays). The + Create button
  (`MemberArea.tsx`, `header-create`) is removed; Create stays the centre of
  the navigation bar and the rail.
* **One destination each.** Insights is content, audience, connections and
  performance. My Split is points, contributions, qualification and earnings.
  So the Insights page loses "Your support" (to My Split, contributions) and
  "Monetization" (to My Split, earnings), which duplicate My Split today
  (`insights.tsx`, the sections at lines 576 and 618).
* **Dependencies.** None (frontend only).
* **Acceptance.** Two labelled 40px icon buttons with accessible names; no
  + Create in the header; no figure appears on both Insights and My Split;
  axe clean.

#### UX-21. Interactive contextual tour

* **Requirement.** A guided tour that spotlights real elements (the rest
  dimmed), moves between screens, and includes small practical interactions.
  Stops: Home, Clique, Discover, Create, engagement (Like, Comment), Repost,
  Share, Connection Points, My Split, Insights, Settings. Skippable,
  resumable, replayable from Help and Settings, accessible. It replaces the
  inline tour card and the Getting started block on Home (`guide.tsx`
  `HomeOnboarding`, used in `pages.tsx`).
* **Implementation.**
  * A client-side engine: targets by `data-tour` attributes (already on the
    navigation), a spotlight overlay, a dialog card with Back, Next, Skip and
    "Step 3 of 11", and route changes through the router.
  * **Sandbox for demo actions.** During practice steps the tour wraps the app
    in a sandbox API provider: every mutating method (like, comment, repost,
    share link, record share, save, follow, Clique, create post, video
    session, view marking, open) resolves locally with a simulated result and
    never reaches the network. Demo cards are fixture posts labelled "Example"
    with ids that don't exist on the server. A unit test asserts that a full
    tour run makes no RPC call other than the milestone and tour-progress
    calls.
  * **State.** Completion keeps using `social.member_milestones`
    (`tour_completed_at`, `tour_dismissed_at`), so members who completed or
    dismissed the current tour keep that record. Resuming on another device
    needs the step: M2 adds `tour_version` and `tour_step` to the same table
    with `app_mark_tour_step`. Without M2 the step is kept on the device only.
  * Figures come from the server as today (`app_points_schedule`,
    `app_connection_progress`, and UX-22's read function).
* **Accessibility.** Focus moves to the card and stays in it; Esc skips; the
  step is announced in a live region; the spotlight never hides the target's
  name; reduced motion removes transitions; every practice step has "Skip
  this step".
* **Dependencies.** H, I and J (the surfaces it points at); M2 for resume.
* **Acceptance.** Every stop reachable by keyboard and screen reader; a
  practice like, repost or share produces no server write, no points and no
  relationship; leaving mid-way and signing in on another device resumes at
  the same stop; completion and dismissal are recorded once; a replay doesn't
  reset the record; Home shows no Getting started block.

#### UX-22. Boost your score

* **Requirement.** One sheet, opened from the Home Score chip, My Split and
  the tour, answering: what is my score, why it matters, how to increase it,
  how close I am to qualifying, and what to do next.
  * Per earning activity: what to do, general and Clique points, the Clique
    condition (the multiplier after the minimum Clique age), the daily limit
    and how many are left today. Read from the server, never hard-coded.
  * Earning versus non-earning is explicit: Like (0 CP) and Original post
    (0 CP) are listed as "earns no points".
  * Personalised next steps from existing data (remaining daily capacity,
    whether any Clique membership has passed the minimum age, posts the member
    could save or share from `app_my_contribution_insights`). Never a prompt
    to repeat actions for points, never an earnings promise.
  * Progress: score, level, progress to the target, points this period,
    recent qualifying contributions, and the server-confirmed award.
* **What exists today.** `app_connection_progress` (score, qualifying score,
  target, level, progress, today, this month, daily limit, Clique multiplier,
  levels); `app_points_schedule` (general, Clique and daily cap per action,
  **but only actions with points above 0**, so Like is missing);
  `app_my_points_history` (recent contributions); `app_latest_award`
  (confirmation). **Missing from any member read:** the Clique minimum age
  (24 hours; the share sheet falls back to a hard-coded 24,
  `content.tsx:364`), the per-creator daily cap (100 CP), the video rules (10
  seconds, 90%), the duplicate window (7 days), the meaningful-comment length
  (20 characters, `social.meaningful_comment`), the zero-point actions, and
  usage against each daily cap.
* **Backend.** One read-only function in M2, `app_boost_overview()` (10.4).
* **Dependencies.** M2 (until then it falls back to the two existing reads,
  and the missing rules are described without numbers).
* **Acceptance.** Every number equals the server's rule version; Like shows as
  non-earning; "left today" matches the ledger; no number is shown when the
  read fails; no dollar figure in the sheet; axe clean.

#### UX-23. Engagement order and the eye

* **Requirement.** On every card, the post page and every format (text,
  photo, video, resurfaced, Discover, Saved, profile tabs): **Like → Comment →
  Repost → Share → Save → Visibility (eye)**. Today the order is Save,
  Comment, Share, Like, eye (`components.tsx`, `PostItem`).
* **The eye (decision F3, approved December 1).** Every member who may see a
  post sees the eye and its unique-viewer count once the post has 5 or more
  viewers ("48 viewers": viewers, never views, since only each member's first
  view is recorded). Below 5 it shows no number on your own posts and no eye
  on other members' posts; never a 0 or an estimate. On your own posts the eye
  opens Post Insights (creator only); on other members' posts it is a plain
  label with an accessible name such as "48 viewers". The figure is the
  server's (`app_post_viewer_counts`, M2), counted exactly as Post Insights
  counts unique viewers, read in batches of up to 100 posts for the cards on
  screen and cached for two minutes. The function answers only for posts the
  caller may see, by the post page's rules (`app_post`): live (not deleted by
  its author and not hidden by a moderator, which sets `deleted_at`), by a
  member visible to the caller (complete profile, active membership, not
  suspended, no block either way). Nothing is returned for any other post or
  below 5, and no member id ever. Showing the count to other members needs the
  privacy notice line in `docs/sp-ux-001/privacy-notice-covers-draft.md`
  ("Other lines the same v1.1 needs") before it ships to member Production.
* **Dependencies.** UX-25 (the Repost control).
* **Acceptance.** The same order everywhere (one test across formats); each
  control keeps its permission checks (no repost of your own post; Share only
  while sharing is on; restricted members see the restriction); 40px targets;
  accessible names include the counts.

#### UX-24. Post Insights: Overview, Audience, Attention

* **Requirement.** Three swipeable views (scroll-snap with tabs and dots, also
  operable by keyboard), each figure defined in plain words, estimates labelled
  as estimates, nothing below the 5-viewer threshold, and "Not measured yet"
  (never 0) where data doesn't exist.
* **What each figure needs:** section 10.2.
* **Phase 1 (Dec 23):** every figure classed A or D in 10.2, through one new
  read function in M2 (`app_post_insights_detail`), with the existing
  `app_post_insights` as the fallback. The Attention view shows video
  first-watch estimates and says, for text and photo posts, "Viewing time
  isn't measured yet".
* **Phase 2 (January):** total views, per-post repeat viewing, active viewing
  time and all-plays video watch time, after the instrumentation in 10.3 and
  the privacy notice change.
* **Phase 3:** individual viewer identities (10.3), only after privacy review
  and founder approval.
* **Acceptance.** Exact figures for a known fixture; nothing below 5; no member
  id in any response; non-authors refused; "Not measured yet" for every Phase 2
  figure; swipe, tabs and arrow keys all switch views.

#### UX-25. Repost as its own action

* **Requirement.** Repost (internal distribution: `app_repost` and
  `app_unrepost`, unchanged) is a separate control from Share (outside
  Splitpost and Copy link: `app_share_link`). One active repost per member and
  original; undo and redo create no second card and no second award. The
  profile tab "Shared" is renamed **Reposts**.
* **Guarantees already held by the server (verified):**
  * one active repost per member and post: the `social.reposts` primary key
    (`reposter_id`, `post_id`), and `app_repost` returns early when it exists;
  * no duplicate points: the award's source key `repost:<member>:<post>` is
    unique in `sim.points_ledger`, so a redo never earns
    (`20261205000000_rewards.sql`, lines 76 and 211);
  * no duplicate card: `app_feed_resurfaced` returns one row per post;
  * repost and undo are rate limited together (60 an hour,
    `social.content_rate_check`).
* **Gap found.** `app_feed_resurfaced` keeps no state: it resurfaces at the
  *current* first followed repost's time. Undoing and redoing deletes and
  re-inserts the row with a new `created_at`, so the card moves to the top of
  followers' Home again (no duplicate, but not "once"). M2 records each
  member's first repost time per post (an append-only table filled by a
  trigger) and replaces `app_feed_resurfaced` (M's own function, not held) to
  use it.
* **Points copy.** Unchanged gam2-v1: 5 CP (25 in a Clique after the minimum
  age), 3 a day; Share earns only on verified downstream engagement. D11
  (undo reverses an unsettled award) still waits for Rules 1.2.
* **Acceptance.** Repost and Share are separate controls; repost, undo, repost
  gives one award, one card, and moves the card at most once; the Reposts tab
  lists active reposts; the confirmation never states a viewer count.

#### UX-26. Repost as a bounded Discovery signal (decision F4: approved December 1, now Phase 1)

* **Requirement.** Unique legitimate reposts may lift a post slightly within
  For you; they never override interest tiers, fair exposure, recency or
  integrity, and are not a popularity ranking.
* **The rule, as built in M2** (`social.discover_repost_lift` and
  `app_discover_feed`, replaced with the same signature, so no client change):
  1. **M's order stays primary.** Tier (in your interests, then outside them),
     then the round (every creator's newest post before anyone's second; at
     most two per creator), then, inside each tier and round (a *band*), M's
     position: the daily fair rotation of creators, then recency. Eligibility
     and exclusions are M's, unchanged.
  2. **Which reposts count.** One per member per post (the reposts primary
     key), only while the repost is active, aged from that member's *first*
     repost of the post (`social.repost_firsts`), so undoing and redoing never
     counts twice or refreshes it. Only reposts first made in the last 7 days.
     Never the author's own. Only reposters who are visible to the viewer
     (complete profile, active membership, not suspended, no block with the
     viewer), with no block either way with the author, in good standing (no
     restriction or suspension in force, read from moderation), with no
     integrity flag in the last 30 days (`sim.integrity_flags`: reciprocal
     engagement, pair concentration, referral lockstep, repetitive content,
     artificial playback), and whose account was at least 7 days old when
     they first reposted. Points, awards, holds and every other economy
     record are never read (distribution never reads progression, checks 033
     and 034).
  3. **The signal.** Each counted repost weighs `1 - age / 7 days` (linear
     decay to 0). `signal = min(2, log2(1 + sum of weights))`, and
     `places = round(signal)`: one fresh repost gives 1 place (kept while its
     weight is at least 0.42, about 4 days), three fresh reposts give 2, and
     nothing gives more than 2.
  4. **The nudge.** Only for posts under 7 days old. Inside its band a post is
     placed as if it stood `places` earlier (order: tier, round, M's position
     minus places, then the lifted post first on a tie, then M's position). So
     a post moves at most 2 places, up or down, and only within its tier and
     round: it never crosses a tier or a round, never adds a post for a
     creator, and followers, likes, views, Connection Score, points and
     rewards play no part.
* **Tests.** `supabase/tests-local/455_ux_refinement_amend.sql`: three fresh
  reposts move the last post of a round exactly 2 places and six move it no
  further; a post older than 7 days is never lifted; round-two posts stay
  after every round-one post however often reposted; at most two posts per
  creator; tiers hold; a creator with ten followers, ten likes and six
  reposts moves 2 places and no further, while followers and likes alone move
  nothing; undo and redo neither double-count nor refresh; self-reposts, new
  accounts, flagged, restricted, suspended and blocked-by-author reposters
  never count; a 6-day-old pair gives no place. Check 052 holds the order
  expression and the exclusions; the rollback restores M's body.

#### UX-27. Swipe-down dismissal for bottom sheets

* **Requirement.** Every bottom sheet (the shared `Sheet` in
  `src/components/ui.tsx`: Share, Post Insights, the Score sheet, Boost, the
  cover editor) gets a visible drag handle and closes when dragged down past
  25% of its height or flicked; otherwise it springs back. The close button,
  Esc and focus return stay. With reduced motion the sheet follows the finger
  but closes without animation. Content scrolled inside the sheet never
  triggers dismissal unless it's at the top.
* **Acceptance.** Works on iOS Safari and Android Chrome; the handle has an
  accessible name and a keyboard action; axe clean.

#### UX-28. My Split simplification

* **Requirement.** The first screen answers four questions: points earned, how
  close to qualifying, earnings (simulated, labelled), and how to earn more
  (the Boost your score action). The diagonal seam graphic and the excess text
  go (`splitNarrative.tsx`, the hero); details move into expandable or
  swipeable panels. "Connection Score · lifetime" becomes "Connection Score"
  (also "Score (lifetime)" in `connection.tsx`).
* **Kept distinctions.** Score versus eligibility (qualifying score, target,
  review), actual income (zero), simulated estimates, settled amounts and
  locked amounts, each labelled. No points-to-cash rate.
* **Support intentions (decision 5, approved December 1).** "What you've
  earned" names the founder's distinctions: **Actual income** (sub-row "Paid
  to you") and **Simulated earnings** (sub-rows "Not settled yet" and
  "Settled", or "Accumulated so far" without the one-currency economy). Below
  them, apart and collapsed by default, **Potential monthly support**: the
  non-binding support intentions members recorded for you (`app_my_audience`:
  the count and each amount, e.g. "$5 a month · 2"), with one line:
  "Non-binding expressions of interest. Not earnings, a subscription, a
  commitment or a payment." The Insights hub no longer shows them (no monetary
  line on Insights). The founder's and investors' views keep reading the same
  data unchanged.
* **Acceptance.** The four answers above the fold at 375×667; no dollar figure
  before points and eligibility; every dollar figure marked Simulated; both
  economy settings still render.

#### UX-29. App-wide copy review (placeholder)

* The copy register is produced separately at
  `docs/sp-ux-001/copy-register.md`. Package Q applies it after H to L land
  and before G's final pass. Acceptance: every changed string is traceable to
  a register row; no copy promises reach, income or payouts.

### 10.2 Metric availability

Classes: **A** available from existing data (already returned by a
function); **D** derivable from existing data (stored, not yet returned);
**T** requires additional event tracking; **DB** requires a database or API
change; **P** requires privacy or governance approval. A figure can carry more
than one.

**What is recorded today (the facts the table rests on):**
* **Views are first-only.** `social.post_views` has the primary key
  (`viewer_id`, `post_id`): one row per member and post, ever, written when
  half the card is on screen for 2 seconds in a visible tab (`views.ts`,
  `ViewTracker.tsx`), or after 3 seconds of playback. `social.post_opens` is
  also first-only. **Nothing records total views, repeat views, or how a
  member reached the post** (feed, Discover, search, resurfaced card,
  profile).
* **External share taps are recorded, as intents.** `social.shares` gets a row
  (channel `copy_link` or `share_sheet`, at most one per member, post and
  channel an hour) from `app_record_share`, which `app_share_link` calls
  **before** the device share sheet opens (`content.tsx`, `link()`). A
  cancelled share sheet is still recorded. `sim.share_links` holds one token
  per member and post; `sim.share_opens` records signed-in members who opened
  a token; a verified share is a ledger entry `external_share`.
* **Video watch progress exists only for eligible first watches.**
  `sim.video_sessions` keeps merged played intervals (`covered`), reported
  while the page is visible and checked against real time. A session opens
  only for another member's video of at least 10 seconds that the viewer
  hasn't been rewarded for yet. Repeat plays, own plays and short videos
  aren't recorded.
* **No viewing time for text or photos** is recorded anywhere.
* **The privacy notice** (Interim v1.0,
  `docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md`) lists "which posts
  you've seen and video completion", and activity records used to "show
  insights". It doesn't mention viewing time, how much of a video was
  watched, repeat viewing, or creators seeing view counts. Its "Who can see
  what" section mentions neither view counts nor cover images.

| # | Metric | Class | Source, or what is missing |
|---|---|---|---|
| **Overview** ||||
| O1 | Unique viewers | A | `app_post_insights.unique_viewers` (post_views ∪ post_opens ∪ engagers), at 5 or more |
| O2 | Total views | T, DB | Not recorded: post_views and post_opens keep the first view only. Needs a record per member, post and day (10.3) |
| O3 | Engaged viewers | A, DB | `engaged_viewers` counts comments, saves, reposts, external share taps and video completions, **not likes**. Recommended: count likes as engagement in insights (they still earn nothing), in M2 |
| O4 | Viewed without engaging | A | `passive_viewers`, never negative |
| O5 | Engagement rate | A | `engagement_rate` (engaged ÷ unique) |
| O6 | Likes | A | `social.likes`; `like_count` on every post read |
| O7 | Comments | A | `social.comments` (live); `comment_count` |
| O8 | Saves | D, DB | `social.saves`; returned only in `app_creator_insights.top_posts` (top 3). Added to M2's detail function |
| O9 | Reposts | A | `social.reposts`, `repost_count` (active reposts; undone ones are deleted) |
| O10 | External shares | D, T, DB | Share-link taps from `social.shares` and distinct sharers from `sim.share_links` (D); verified shares from the ledger's `external_share` (D). Completed shares need recording after the share sheet resolves (T); labelled "share taps" until then |
| O11 | Attributable downstream engagement | D, T, DB | Through share links: openers in `sim.share_opens` who then engaged (D). Through reposts and resurfaced cards: which card a viewer came from isn't recorded (T, DB) |
| **Audience** ||||
| U1 | Followers vs non-followers | A | Status at view time, `social.follow_events` |
| U2 | Clique vs general | A | `social.clique_members` history |
| U3 | New vs returning | D, DB, T | New = this post is the viewer's first view of any of the creator's posts (post_views and post_opens across the creator's posts), returning otherwise (D, in M2). Returning to *the same* post isn't recorded (T) |
| U4 | Discovery vs existing-connection reach | D, T, DB | Proxy: non-follower at view time = discovery, follower = existing connection (D). The surface (Discover, search, resurfaced, profile, link) isn't recorded (T); share-link reach is derivable from `sim.share_opens` |
| U5 | Engaged vs passive | A | As O3 and O4 |
| U6 | Individual viewer identities | DB, P | The data exists (post_views); disclosure needs the D5 review (10.3) |
| **Attention, video** ||||
| V1 | Average watch time | D, T, DB, P | First eligible watches from `sim.video_sessions.covered` (D, labelled an estimate). All plays need new recording (T) and a notice line (P) |
| V2 | Total watch time | D, T, DB, P | As V1 |
| V3 | Completion rate | D, DB | Sessions with outcome recognized, pending_review or limit_reached, or coverage at 90% or more, over sessions |
| V4 | Average % watched | D, DB | Coverage ÷ duration per session |
| V5 | Retention curve | D, DB | Share of sessions covering each 5% of the timeline, from `covered`; at 5 or more sessions |
| V6 | Drop-off points | D, DB | From V5 (the largest falls) |
| V7 | Repeat viewing | T, DB, P | Not recorded (at most one rewarded session per viewer) |
| **Attention, text and photo** ||||
| X1 | Average active viewing time | T, DB, P | Not recorded |
| X2 | Meaningful viewing sessions | T, DB, P | Not recorded (definition in 10.3) |
| X3 | Repeat viewing | T, DB, P | Not recorded |
| X4 | Active attention vs background tabs, refreshes and duplicates | T | The first-view rule is already gated on a visible tab; durations need the heartbeat in 10.3 |
| **Insights hub** ||||
| H1 | Followers, new followers, follow sources | A | `app_creator_insights.attention` (`follow_events.source`) |
| H2 | Followers reached | A | `app_creator_insights.attention.reached` |
| H3 | Returning viewers across posts | A | `app_creator_insights.retention.returning` |
| H4 | Clique members, active supporters | A | `app_creator_insights.retention` |
| H5 | Connections this week and last | A | `ops.connections` through `app_creator_insights` |
| H6 | 30-day audience summary | A | `app_my_audience_summary` (at 5 or more) |
| H7 | Top posts | A, DB | `app_creator_insights.top_posts` returns raw per-post view counts **without the 5-viewer threshold**. M2 adds a thresholded list |
| H8 | Total views and viewing time across posts | T, DB, P | As O2 and X1 |
| H9 | Posts published | A | `app_creator_insights.attention.posts` |

**Counts (37 figures; classes overlap):** A 18, D 11, T 13, DB 20, P 8.
Phase 1 can show every A and D figure (29 of 37, some partly); the 8 that need
new tracking or approval only (O2, V7, X1 to X4, H8, U6) wait for Phase 2 or
3.

**Notable gaps:** total views (O2) and repeat viewing aren't recorded at all;
"external shares" are link taps, not completed shares; video watch data covers
only first eligible watches; text and photo viewing time doesn't exist; the
surface a view came from isn't recorded; `app_creator_insights.top_posts`
bypasses the threshold; likes are outside "engaged".

### 10.3 Implications by capability

**Custom cover upload (UX-19).**
* *Database:* private bucket `profile-covers` (JPEG only, 300 KB);
  `social.profile_covers` (member, unique path, `focal_x` and `focal_y` from 0
  to 1, updated time); authorised uploads committable for 15 minutes; an
  append-only events table for a 10-changes-a-day limit; a `profile_covers`
  feature switch, off.
* *Security:* no storage policies for anyone (as for avatars); the Edge
  Function re-checks the member with the database on every call and alone
  holds the service key; paths are chosen by the database; links are
  short-lived and issued only for visible members (hidden, suspended and
  blocked excluded). Input at most 1 MB, an exact 1500×600 header check,
  decode limits, a fresh encode (EXIF and GPS can't survive).
* *Cleanup:* replace and remove return the previous path, which the database
  queues in `ops.media_deletions` (bucket `profile-covers`); account deletion
  queues it through a delete trigger. **Finding:** the post-media drain treats
  any bucket other than `post-videos` as `post-photos`
  (`supabase/functions/post-media/index.ts`), so post-media must be updated to
  know `profile-covers` (and refuse unknown buckets) **before** M2 is applied
  in each environment, or a queued cover would be marked deleted while the
  file stays. **Finding:** avatar files are left behind on account deletion
  today (`docs/AVATARS.md`, failure table); the same trigger pattern can fix
  that later.
* *Moderation:* covers are profile content under the Community Standards;
  reporting a profile already exists (`target_type 'profile'`). M2 adds a
  moderator removal (queues the file, writes a moderation action, sends a
  notice) and records the cover path of a reported profile in a hold table,
  through a trigger on `ops.content_reports` (no redefinition of the report
  function), so evidence isn't deleted while the report is kept.
* *Privacy and governance:* the notice lists "profile picture" but not a
  cover; a cover image line (profile list and retention row) is needed before
  the switch is turned on in Production (F2). Two Edge Function deploys per
  environment are founder steps.
* *Schedule:* the largest Phase 1 item. Built and accepted on staging for Dec
  17 to 19; on Production the switch follows F2.

**Interactive tour (UX-21).**
* A client-side engine and content; no new server logic beyond progress.
* State reuses `social.member_milestones` (completion and dismissal
  unchanged, so earlier completions are kept); M2 adds `tour_version` and
  `tour_step` with one own-data function, so a tour resumes on another device.
* Demo actions are sandboxed in the client (UX-21): no request leaves the
  browser, so nothing is published, no relationship is created and no points
  are awarded, enforced by a test that counts RPC calls.
* No privacy change (own-use timestamps, already covered).
* *Schedule:* L effort and touches every screen: the highest delivery risk
  (10.5).

**Boost your score (UX-22).**
* Exposed today: score, qualifying score, target, level and levels, progress,
  today, this month, the daily issuance limit and the Clique multiplier
  (`app_connection_progress`); general, Clique and daily cap for earning
  actions (`app_points_schedule`); history (`app_my_points_history`); award
  confirmation (`app_latest_award`).
* Missing: zero-point actions, the Clique minimum age, the per-creator cap,
  the video rules, the duplicate window, the meaningful-comment length, usage
  against each daily cap, Clique memberships past the minimum age.
* New: one read-only, own-data function, `app_boost_overview()` (10.4). No
  economic change, no new data collected, no privacy change.

**Discovery repost signal (UX-26).** As in UX-26 (approved December 1, built
in M2): a replacement of `app_discover_feed` (M's own, not held); distinct
legitimate reposters whose first repost is under 7 days old, each decaying
linearly over 7 days, `round(min(2, log2(1 + sum)))` places; at most 2 places
within a tier and round; integrity exclusions (good standing read from
moderation, visible, no block with the author, not the author, no integrity
flag in 30 days, account at least 7 days old); dedupe by the reposts primary
key and the first repost time. No held function is touched.

**Repost and Share split (UX-25).** Existing tables and award paths:
`social.reposts` and the `repost` award (trigger `rewards_reposts`);
`social.shares`, `sim.share_links`, `sim.share_opens` and the verified
`external_share` award (trigger `rewards_share_verification`). One active
repost and no duplicate points already hold server-side (primary key and
unique source key). The one gap is resurfacing after undo and redo, fixed in
M2. D11's reversal on undo stays with Rules 1.2.

**Individual viewer identification (D5, Phase 3).**
* *Privacy analysis:* showing who viewed a post discloses one member's reading
  behaviour to another. Members haven't been told this can happen (the
  notice's "Who can see what" doesn't mention it), it's outside reasonable
  expectations for a feed, and in a pilot of up to 25 it also defeats the
  aggregate threshold (an identity list plus a count reveals the unlisted
  viewers by difference). Risks: pressure and stalking between people who know
  each other, and inference of interests.
* *What it needs before any build:* a documented privacy review in the form
  of `docs/CONNECTION-SCORE-PRIVACY.md`; counsel review (the interim notice
  isn't reviewed); a notice version with member re-acceptance (the mechanism
  exists, 20261231200000); a per-member setting (recommended opt-in, so the
  default is private); exclusion of blocked and muted pairs; a minimum viewing
  time before a view is identifiable; a short retention window for the list;
  aggregate figures that can't be differenced against the list; founder
  approval. Not before the pilot ends.

**Attention instrumentation (Phase 2).**
* *Simplest reliable approach:* a client heartbeat. While a post card is at
  least 50% visible, the tab is visible (`document.visibilityState`), the
  window has focus, and there was input or scrolling in the last 30 seconds,
  the client accrues active milliseconds per post and sends them in batches
  every 15 seconds and when the page is hidden (the same queue pattern as
  `views.ts`). Videos report played intervals for every play (not only
  eligible first watches) to a separate, non-economic record;
  `sim.video_sessions` and the economy stay untouched.
* *Server:* one row per member, post and UTC day (`active_ms`, `sessions`,
  `first_at`, `last_at`; for video, merged intervals). Each report is capped by
  real elapsed time since the last one plus 2 seconds (as the video check
  does), at 30 minutes per post and day, and by a per-member hourly limit; own
  posts are ignored. Total views = member-days, so refreshes, duplicates and
  re-renders can't inflate it. A meaningful session = at least 10 seconds of
  active time (to confirm). Estimates are labelled as estimates. Never used for
  points.
* *Privacy:* this is a new kind of data (time on screen, how much of a video
  was watched, repeat viewing). The notice needs a line in "What you post and
  do", the use in "How we use it", and a retention row (recommended: raw rows
  aggregated and deleted after 90 days); the creator's view stays aggregate,
  with the threshold. That's a notice version with re-acceptance, best bundled
  with Rules 1.2 in January.

### 10.4 Migration `20261231500000_ux_refinement.sql` (built Dec 1, amended Dec 1 for F3 and F4, not applied; release in 10.7)

One migration after `20261231400000`, independent of the held migrations. It
creates new objects and replaces only `app_feed_resurfaced` and
`app_discover_feed`, which M created (and the drain claim, 10.7).
It needs its own behaviour test, staging check (`052_ux_refinement.sql`),
tested staging rollback (restoring M's `app_feed_resurfaced`), and the
founder's apply gates.

1. **Covers (UX-19):** bucket `profile-covers` (private, JPEG, 307200 bytes);
   `social.profile_covers`, `social.cover_uploads`, `social.cover_events`;
   `app_cover_begin`, `app_cover_remove`, `app_cover_set_focus(x, y)`,
   `app_covers(member ids)`; service-only `svc_cover_commit` and
   `svc_cover_orphan`; moderator `app_mod_cover_remove`; the
   `ops.media_deletions` bucket and path constraint extended with
   `profile-covers`; a delete trigger that queues the file on removal and
   account deletion; `ops.cover_report_holds`, filled by a trigger on profile
   reports; the `profile_covers` feature switch (off).
2. **Boost read model (UX-22):** `app_boost_overview()`: the rule version's
   connection rules (Clique multiplier and minimum age, daily and per-creator
   caps, target, video rules, duplicate window), the meaningful-comment length,
   every labelled point rule including zero-point ones with an `earns` flag,
   today's awarded count and remaining capacity per action, Clique memberships
   past and before the minimum age (counts only), and the last 5
   contributions. Own data, read-only.
3. **Insights additions (UX-24, Phase 1):** `app_post_insights_detail(post)`,
   under the same 5-viewer suppression: the existing figures plus engaged
   including likes; likes, comments, saves and active reposts; share-link taps,
   distinct sharers and verified external shares; share-link visitors who
   engaged; new versus returning viewers; follower and non-follower reach
   labelled as existing connection versus discovery; and, at 5 or more video
   sessions, first-watch average and total watch time, completion rate,
   average % watched and a 20-point retention curve, labelled estimates.
   `app_my_top_posts(days)`: the thresholded top posts for the hub.
   `app_post_insights` stays as it is (the fallback).
4. **Repost resurfacing once (UX-25):** `social.repost_firsts` (member, post,
   first time), append-only, filled by an insert trigger on `social.reposts`
   and backfilled from it; `app_feed_resurfaced` replaced to use the first-ever
   time.
5. **Tour progress (UX-21):** `tour_version` and `tour_step` columns on
   `social.member_milestones`; `app_mark_tour_step(version, step)`, own-data
   and idempotent; `app_my_tour_progress()` to read them (M's
   `app_my_milestones` stays unchanged).
6. **Viewer counts on posts (UX-23, decision F3, added December 1):**
   `app_post_viewer_counts(posts)`, at most 100 posts: unique viewers of each
   post the caller may see, only at 5 or more, through the server-only
   `social.post_viewer_counts` (the author's insights' own counting).
7. **Reposts as a bounded Discovery signal (UX-26, decision F4, added
   December 1):** `social.discover_repost_lift` (server only) and
   `app_discover_feed` replaced, same signature (the rule in UX-26).

Not in it: attention recording (Phase 2), viewer identities (Phase 3), and
any points, cap, settlement or ledger change. Every new member function is security definer with an empty search
path, granted to `authenticated` only (never `anon`), and behind the
policy-acceptance gate like M's functions.

### 10.5 Phased delivery

**Phase 1: December staging acceptance and the December 23 pilot (existing
data).** UX-19 (built; the Production switch per F2), UX-20, UX-21, UX-22,
UX-23 (with viewer counts for everyone, F3), UX-24 (A and D figures), UX-25,
UX-26 (approved December 1), UX-27, UX-28, UX-29, and migration M2.

| Package | Contents | Depends on | Target |
|---|---|---|---|
| L | Sheet drag handle and swipe-down | A | Dec 3 |
| H | Header icons; Insights and My Split without duplicates | A | Dec 4 |
| M2 | Migration `20261231500000`: built, behaviour test, staging check, rollback | M | Built Dec 9; staging Dec 11; member Production Dec 16 (founder gate) |
| I | Engagement order, Repost and Share split, the eye, Post Insights three views, Reposts tab | C, E, F; M2 locally (falls back) | Dec 11 |
| J | Boost your score; My Split simplification | F; M2 locally (falls back) | Dec 12 |
| N | Cover editor and profile; avatar and post-media function updates | F; M2 | Dec 12 (functions on staging Dec 11; on Production Dec 16, before M2) |
| K | Interactive tour (sandboxed), replacing Getting started | H, I, J; M2 for resume | Dec 15 |
| Q | Copy register applied | H to K | Dec 16 |
| G | States, desktop, accessibility and performance, now including H to N | All | Dec 16 |
| S, P | Acceptance Dec 17 to 19, fixes Dec 21, Production frontend Dec 22, pilot Dec 23 | M and M2 on Production | Unchanged |

**Release valves**, if a package isn't Tested by its date: K ships the
existing inline tour (package B) on Dec 22 and the interactive tour follows in
January; N ships with the switch off on Production. Neither changes the
database plan.

**Phase 2: after the pilot opens (January), with prerequisites.** Attention
instrumentation (O2, same-post U3, X1 to X4, V1 and V2 for all plays, V7, H8,
completed-share recording, the view surface for U4 and O11), with its own
migration and a privacy notice version with re-acceptance, bundled with Rules
1.2 (D11) in the January release (section 7). Prerequisites: the notice text approved, two weeks
of Phase 1 data reviewed, and a staging soak of the heartbeat for rate and
accuracy.

**Phase 3: privacy and policy approval.** Individual viewer identities (U6),
with every prerequisite in 10.3. Not scheduled.

### 10.6 Decisions that need the founder

* **F1. Migration `20261231500000`:** approve the build and the gates
  (staging Dec 11, member Production Dec 16 after a backup), with the avatar
  and post-media function deploys before it in each environment.
* **F2. Privacy notice timing.** Either a December notice v1.1 approved with
  M1 by Dec 12 (cover image, the Reposts tab visible to others, view counts on
  posts), re-accepted by the three Production members and accepted by the
  cohort at registration; or keep the January bundle, ship covers with the
  switch off on Production, the Reposts tab on your own profile only and the
  eye on your own posts only. **Recommended: v1.1 in December**, so the cohort
  accepts one notice, once, before the pilot.
* **F3. View counts on other members' posts: decided December 1.** Shown to
  every member who may see the post, at 5 or more unique viewers, labelled
  viewers (UX-23); Post Insights stays creator-only. Needs F2's notice line
  before member Production shows it.
* **F4. Discovery repost signal: approved December 1, brought into Phase 1**
  (UX-26, M2).
* **Decision 5 (December 1):** support intentions leave the Insights hub and
  show in My Split as "Potential monthly support" (UX-28).
* **Decision 6 (December 1):** For you's purpose line is "Discover content
  that matches your interests."; the empty Home line is "Your feed. Your
  connections."; the fairness guarantees are said once, positively, in Help
  ("How Home and Discover work") and the tour's Home and Discover stops.
* **Decision 2 (December 1):** cover wording approved ("Add cover", "Edit
  cover", "Reposition", "Remove your cover? The Splitpost cover will show
  instead."); the privacy notice addition is drafted in
  `docs/sp-ux-001/privacy-notice-covers-draft.md` for counsel (not
  published).

Routine choices made here, with the recommendation recorded: likes count as
engagement in insights (they still earn nothing); the profile tab is renamed
Reposts; members who completed or dismissed the current tour aren't
re-offered the new one automatically (replay from Help and Settings); covers
are 2.5:1 with a focal point; the repost resurfacing fix ships in M2.

### 10.7 Migration M2 release

Migration `20261231500000_ux_refinement.sql` (branch `claude/sp-ux-001-r2-db`)
holds all of M2 as specified in 10.4. It is independent of the migrations
held from member Production and is listed in
`supabase/members-independent-migrations.txt`: it creates new objects, adds
three columns to M's `social.member_milestones`, widens three check
constraints (`ops.media_deletions` buckets, `ops.moderation_actions` and
`ops.member_notices` kinds) and the switch list, and replaces only three
functions, none defined by a held migration: `app_feed_resurfaced` and
`app_discover_feed` (M's, same signatures; the second for UX-26, amended
December 1) and `svc_media_drain_claim` (20261213000000, so the drain holds
reported covers and never hands over a current one). Nothing economic
changes: `app_boost_overview` only reads `sim.point_rules`,
`sim.connection_rules` and `sim.connection_levels` of the version in force.
The `profile_covers` switch is created **off**.

**What differs from 10.4, as built.**
* Members also have `app_cover_status()` (switch, own cover, changes left).
  Removal is the member function `app_cover_remove()` (the database queues the
  file); the avatar function's `cover-remove` route calls the same function.
  The Edge Function never deletes a cover file: replaced, removed and
  deleted-account covers all go through `ops.media_deletions` and the
  post-media drain, so a report hold always applies.
* A report hold lasts while the report keeps its data (until its 90-day purge,
  or while on legal hold).
* Cover change records (`social.cover_events`, no image, used for the daily
  limits) are kept 30 days: the drain claim, already run every 15 minutes by
  the `post-media-drain` schedule, deletes older rows and rows whose account is
  gone. Account deletion removes them at once (trigger
  `cover_events_account_deleted` on `auth.users`, beside the deletion
  register's). Both wait while a kept profile report holds one of the
  member's cover files. Otherwise the rows can't be changed or deleted.
* Insights detail counts a member who only liked as a viewer and as engaged,
  so its unique viewers can exceed `app_post_insights` by those members.
  New viewers are those who had not viewed or opened another of the author's
  posts first. `app_my_top_posts` lists at most 5 posts, only those at 5 or
  more unique viewers, and counts the rest.
* The client no longer passes on `app_creator_insights.top_posts` entries
  below 5 views (`withThresholdedTopPosts` in `api.ts`); the function itself is
  unchanged.

**Prerequisites in each environment, in this order.**
1. **post-media** deployed from this branch's merged commit (it deletes
   `profile-covers` files and refuses unknown buckets). Without it, queued
   cover files would be recorded as failed and retried, never deleted.
2. **avatar** deployed from the same commit (the cover routes). Before M2 it
   only answers `unknown` for cover routes, which the app treats as "no
   covers".
3. Both with `scripts/functions/deploy.mjs` and the **Verify Edge Functions**
   workflow (`docs/FUNCTIONS-DEPLOYMENT.md`), founder steps.

**Staging** ([Deploy database to staging](../.github/workflows/deploy-db-staging.yml)):
1. Mode `plan`: the pending list is exactly `20261231500000`.
2. Mode `apply`: the staging checks run after it, including `052_ux_refinement.sql`
   (PASS, twice) and the member surface audit (12 more member functions than
   before, 226 on a database with every migration; none for visitors; one more
   private bucket, `profile-covers`, 300 KB JPEG).
3. Run the verify query below. Covers stay off until the founder turns
   `profile_covers` on (`app_founder_set_switch`, with a reason) for acceptance.

**Member Production** ([Deploy database to member Production](../.github/workflows/deploy-db-members-production.yml)),
at the founder's gate (decision F1), after a backup and after steps 1 to 3
above on member Production:
1. Mode `plan` with the reviewed commit: the pending list is exactly
   `20261231500000`. The log names the five held migrations (20261223000000 to
   20261227000000) as held, and they stay held.
2. Mode `apply` (`APPLY TO MEMBER PRODUCTION`): every member check runs after
   it, including `052_ux_refinement.sql` (listed in `supabase/members-checks.txt`).
3. Run the verify query below.
4. The `profile_covers` switch stays **off** on member Production until the
   privacy notice names cover images (decision F2).

**Verify (read only).** Run it in the SQL Editor; it changes nothing.

```sql
begin read only;
select
  (select count(*) from supabase_migrations.schema_migrations where version = '20261231500000') as recorded,       -- 1
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('app_cover_status', 'app_cover_begin', 'app_cover_set_focus', 'app_cover_remove', 'app_covers',
     'app_mod_cover_remove', 'app_boost_overview', 'app_post_insights_detail', 'app_my_top_posts', 'app_my_tour_progress', 'app_mark_tour_step',
     'app_post_viewer_counts')
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')) as member_functions,                                -- 12
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('svc_cover_commit', 'svc_cover_orphan')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and has_function_privilege('service_role', p.oid, 'EXECUTE')) as service_functions,                           -- 2
  (select enabled from ops.feature_switches where feature = 'profile_covers') as covers_on,                          -- false
  (select public = false and file_size_limit = 307200 and allowed_mime_types = array['image/jpeg']
   from storage.buckets where id = 'profile-covers') as bucket_private,                                             -- true
  (select count(*) from social.repost_firsts) >= (select count(*) from social.reposts) as firsts_backfilled,          -- true
  position('ops.cover_report_holds' in (select prosrc from pg_proc where oid = 'public.svc_media_drain_claim(integer)'::regprocedure)) > 0 as drain_holds, -- true
  position('social.discover_repost_lift' in (select prosrc from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure)) > 0
    and not has_function_privilege('authenticated', 'social.discover_repost_lift(uuid[])', 'EXECUTE')
    and not has_function_privilege('authenticated', 'social.post_viewer_counts(uuid[])', 'EXECUTE') as discovery_and_counts, -- true
  exists (select 1 from pg_trigger where tgname = 'cover_events_account_deleted' and tgrelid = 'auth.users'::regclass and tgenabled <> 'D')
    and position('ops.cover_event_expired' in (select prosrc from pg_proc where oid = 'public.svc_media_drain_claim(integer)'::regprocedure)) > 0 as cover_events_retention, -- true
  has_table_privilege('authenticated', 'social.profile_covers', 'SELECT') or has_table_privilege('anon', 'social.profile_covers', 'SELECT')
    or has_table_privilege('authenticated', 'social.repost_firsts', 'SELECT') as tables_open;                       -- false
rollback;
```

**Rollback (staging only, never Production).**
`scripts/db/staging-rollback-ux-refinement.sql` runs in mode `check` first,
then in mode `apply` with the phrase `REMOVE STAGING UX REFINEMENT`. It
refuses if a later migration is recorded, or if anything a member or
moderator did is recorded (a cover, an upload or cover event, a report hold,
a queued cover file, a file in the bucket, a cover removal action or notice,
a tour step, or the switch ever changed): records are kept. Otherwise it
restores `app_feed_resurfaced` and `app_discover_feed` exactly as
20261231400000 wrote them and `svc_media_drain_claim` exactly as
20261213000000 wrote it, removes the migration's own objects (viewer counts
and the repost lift included) (the derived `social.repost_firsts` included), the
tour columns, the switch and the empty bucket, restores the three
constraints and removes the record. It is tested by
`scripts/db/rollback-ux-refinement-test.sh`, first in `scripts/db/rollback-test.sh`.
The function deploys roll back with `scripts/functions/deploy.mjs rollback`
to the ledger's previous commit; the post-media change is safe to keep after
a database rollback.

**Tests run for the build (local only).** `scripts/db/test.sh` on an empty
database (behaviour test `450_ux_refinement.sql`: cover ownership, switch,
focal bounds, replacement, removal, expiry, failed steps, daily limit,
visibility, report hold and release, moderator removal, account deletion,
24-hour sweep; Boost against the rule tables, Like as 0, per caller; insights
detail threshold, author only, exact figures, nulls, video estimates; top
posts; repost undo and redo; tour resume) and `455_ux_refinement_amend.sql`
(December 1 amendments: cover change records kept 30 days, removed with the
account, kept while a report holds the cover; viewer counts' visibility, threshold and agreement
with Post Insights; the Discovery repost lift's bounds, dedupe, exclusions,
tiers, rounds and per-creator limit); checks 001 to 052 and the member
surface audit on a local Supabase; the rollback test and chain; the guard
tests; `node --test`, `tsc`, `vitest` (including the avatar cover routes and
image re-encoding with a GPS-tagged input, and the drain's buckets) and the
build.

### 10.8 Migration M3 release

Migration `20261231600000_viewer_counts_switch.sql` (branch
`claude/sp-ux-001-m3`) is the privacy gate recommended in
`docs/SP-UX-001-PRODUCTION-RELEASE.md`, section 4. It does two things:
* It adds `post_viewer_counts` to the `ops.feature_switches` list, the way M2
  added `profile_covers`, and creates it **off**.
* It replaces `app_post_viewer_counts` (M2's, same signature) with M2's body
  plus one condition: `and (s.author_id = v_uid or
  ops.feature_on('post_viewer_counts'))`. While the switch is off, a member
  gets counts for their own posts only. Everything else stays M2's: the post's
  visibility, the threshold of 5, at most 100 posts, never a member id.

It is independent of the held migrations and listed in
`supabase/members-independent-migrations.txt`. The five held migrations
(20261223000000 to 20261227000000) stay held. Nothing economic changes.
**Client:** no change. The app shows the eye with a number only where a count
comes back, so with the switch off other members' posts show none, and your
own posts keep theirs. Control Center already lists the switch by name.

**Staging** ([Deploy database to staging](../.github/workflows/deploy-db-staging.yml)),
after M2:
1. Mode `plan`: the pending list is exactly `20261231600000`.
2. Mode `apply`: the staging checks run after it, including
   `053_viewer_counts_switch.sql` (PASS, reporting the switch off). The member
   surface audit is unchanged: no new function.
3. Run the verify query below.

**Member Production** ([Deploy database to member Production](../.github/workflows/deploy-db-members-production.yml)),
at the founder's gate, after a backup, and after M (`20261231400000`) and M2
(`20261231500000`) are applied there:
1. Mode `plan` with the reviewed commit: the pending list is exactly
   `20261231600000` (or M, M2 and M3 together, in order, if they go in one
   run). The log names the five held migrations as held.
2. Mode `apply` (`APPLY TO MEMBER PRODUCTION`): every member check runs after
   it, including `053_viewer_counts_switch.sql` (listed in
   `supabase/members-checks.txt`).
3. Run the verify query below.

**The switch stays off** until privacy notice v1.1 (which names viewer
counts) is published and its acceptance is required. Then the founder turns
it on in Control Center (Operational switches: type a reason, then "Turn
post_viewer_counts on"). In the SQL Editor, signed in as the founder, the call
is:

```sql
select public.app_founder_set_switch('post_viewer_counts', true, 'Privacy notice v1.1 published and required');
```

Only the founder can call it, a reason of at least 3 characters is required,
and each change is recorded in `ops.feature_switch_events`. It takes effect at
once, and turning it off hides other members' counts at once.

**Verify (read only).** Run it in the SQL Editor; it changes nothing.

```sql
begin read only;
select
  (select count(*) from supabase_migrations.schema_migrations where version = '20261231600000') as recorded,      -- 1
  (select enabled from ops.feature_switches where feature = 'post_viewer_counts') as viewer_counts_on,             -- false
  (select count(*) from ops.feature_switch_events where feature = 'post_viewer_counts') as switch_changes,         -- 0
  position('(s.author_id = v_uid or ops.feature_on(''post_viewer_counts''))'
           in (select prosrc from pg_proc where oid = 'public.app_post_viewer_counts(uuid[])'::regprocedure)) > 0 as gated, -- true
  has_function_privilege('authenticated', 'public.app_post_viewer_counts(uuid[])', 'EXECUTE')
    and not has_function_privilege('anon', 'public.app_post_viewer_counts(uuid[])', 'EXECUTE') as members_only;  -- true
rollback;
```

**Rollback (staging only, never Production).**
`scripts/db/staging-rollback-viewer-counts-switch.sql` runs in mode `check`
first, then in mode `apply` with the phrase `REMOVE STAGING VIEWER COUNTS
SWITCH`. It refuses if a later migration is recorded, or if the switch is on
or was ever changed (its history is kept). Otherwise it restores
`app_post_viewer_counts` exactly as M2 wrote it, removes the switch, restores
M2's switch list and removes the record. It is tested by
`scripts/db/rollback-viewer-counts-switch-test.sh`, first in
`scripts/db/rollback-test.sh`, before M2's.

**Tests run for the build (local only).** `scripts/db/test.sh` on an empty
database (behaviour test `460_viewer_counts_switch.sql`: the switch is created
off; with it off, another member's posts return nothing and the author still
gets their own, matching Post insights; visitors get nothing; only the founder
changes it, with a recorded reason; with it on, M2's rules apply; off again,
counts disappear at once. `455_ux_refinement_amend.sql` runs M2's viewer
count tests with the switch on). Also: checks 001 to 053 on a local Supabase,
the rollback test chain, the approved-migration check, the guard tests,
`node --test`, `tsc` and `vitest`.
