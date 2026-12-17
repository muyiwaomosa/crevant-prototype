# SP-PRODUCT-004: founder product decisions (December 15, 2026)

Approved by the founder on December 15, 2026. They settle the open questions on the concepts page for the remaining
screens. The visual implementation of those screens is still subject to the founder's review of the concepts: nothing
below is built until that review, except where stated.

| # | Decision | What it means for the build |
| --- | --- | --- |
| 1 | Videos autoplay muted once they are sufficiently visible, and pause when scrolled away | Playback starts only when most of the video is on screen and stops as soon as it leaves. **Reward eligibility and fraud controls are unchanged.** Scrolling past a video never creates Connection Points: autoplay is not a view, a qualified completion or attention time on its own. Points still come only from the existing rules (attention time while the member is actually watching, session checks, daily limits, duplicate prevention and the integrity flags), and an autoplayed video that is scrolled past records nothing towards them. |
| 2 | Create opens straight into the simplified composer | No intermediate chooser. Today this already happens with `composer_v2` on; the redesigned Create screen keeps it. |
| 3 | Sign-in includes "Don't just post. Get your split." | Wording for the sign-in screen when it is built. |
| 4 | Clique membership duration is shown within member details | "In your Clique for N months" style detail inside the member's details, not on the card face. |
| 5 | Playback is muted by default, with a Settings preference | A member can choose to start videos with sound in Settings. Muted remains the default for everyone, including new members. |
| 6 | Desktop is three columns, with relevant creator suggestions | Left navigation, the feed, and a right column with creator suggestions drawn from the existing Home recommendations (no new ranking). |
| 7 | Camera and takes Help guides are drafted now and finalized after device testing | Drafts in [HELP-DRAFTS.md](HELP-DRAFTS.md). Not shown to members until the founder's device testing confirms the behaviour. |
| 8 | Dark mode follows the system by default, with a manual override | Settings offers System (default), Light and Dark. Dark tokens must meet AA contrast. |

## Guardrails that apply to all of the above

- No change to reward economics, earning rules, attribution (including the 50/50 take split), daily limits or any
  fraud, eligibility, duplicate or ledger safeguard.
- Every screen is built behind `design_v2` (or its own switch), through its own PR and Staging check, and only after
  its concept is approved.
- No Production change without separate founder approval.

## Technical decisions of the same day

- The sequenced take moderation fix: approved and built (see [TAKES-MODERATION.md](TAKES-MODERATION.md)).
- The `live_camera` rollback switch: approved and built, created on for Staging and treated as off where it is missing. SP-PRODUCT-004A split (Dec 15, 2026): the migration now creates it off, so applying it can never turn the camera on; Staging keeps its current setting.
- Real-device acceptance testing: the founder runs [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md); development continues in
  parallel.

## Final decisions on the refined concepts (December 15, 2026)

Approved by the founder after reviewing screenshots of the refined Home, Sign-in and Create concepts. All remaining
previously reviewed concepts are approved for implementation on Staging.

| Screen | Decision | Built as |
| --- | --- | --- |
| Home | **Hybrid.** Keep the existing My Clique and Connection Points components exactly as they are: the horizontal Clique pictures with first names, unseen counts, seafoam rings and Edit Clique; the original cobalt Connection Points card with the split icon, balance, Simulated label, session and today's earnings. My Clique stays above Connection Points. Both scroll with the feed: no collapsing, no sticky points strip. The 25% screen-height target is dropped where it conflicts. Everything else comes from the upgraded design (editorial text posts, immersive media, typography, navigation, Add Your Take) | With `design_v2` on, Home shows the original Clique strip (the same component as `ux13_layout`) and the original Connection Points card under it. The cobalt "My Clique" band of the earlier concept is removed |
| Sign-in | **Approved** as the refined concept: the real logo, "Don't just post. Get your split.", the supporting line, Sign in and an accurate pilot disclosure. Follow-up (same day): make the invitation requirement intuitive with "Have an invitation? Join Splitpost" and "Don't have an invitation? Join the waitlist"; no feature switch needed on Staging | Built on the sign-in page. "Join Splitpost" goes to registration, which still needs an invitation or referral link (one opened earlier on the device is used; otherwise the page explains that one is needed). "Join the waitlist" goes to the public waitlist (/join; from the member app address, the public website's /join). The disclosure: "Splitpost is a controlled pilot for adults. Joining needs an invitation or a member's referral link. Simulated earnings are a calculation, not money." The form, its checks and its messages are unchanged |
| Create | **Approved with corrections:** Add a topic directly beneath the text; keep the revised terminology and the live camera behaviour; keep the compact labels on small screens | "Create post", "What would you like to share?", Add a topic under the text, then Take a photo or record a video / Upload photo or video / Mention someone / Style text, each with a short line, and Share post. Under 375 px wide, or while the keyboard is up, the same four as Capture, Upload, Mention and Style. Each button's accessible name contains both wordings (WCAG 2.5.3). Add Your Take keeps "Your take" and "Publish take" |
| All | Correct the mismatched avatar initials (concept only: the app draws initials from the member's name); keep immersive image proportions (scrolling to captions and actions is fine); consistent brand colours | `design_v2` now uses the official brand cobalt (#2447A6) and seafoam (#A8D9CF), the logo's and the public site's, instead of its own brighter pair, so the whole application shows one cobalt and one seafoam |

Unchanged: reward economics, eligibility, fraud and ledger safeguards, and the autoplay engagement rules (only pressing
play, turning the sound on or moving the timeline starts a watch session). No Production change without the founder's
explicit authorization.

## Reaction terminology (December 15, 2026)

Approved by the founder: members "react to" a post instead of "adding their take". Copy only (SP-PRODUCT-004A): no
database, RPC, switch, route, analytics or test-id name changes, and the 50:50 reaction attribution and zero-earning
repost rules are unchanged. This supersedes "Add Your Take keeps 'Your take' and 'Publish take'" in the Create row above.

| Before | After |
| --- | --- |
| Add your take | React to this |
| Your take | Your reaction |
| Publish take | Share reaction |
| View your take | View your reaction |
| Record a take | Record a reaction |
| Takes | Reactions |
| Added their take | Reacted to your post |
| Reactions (Add your take) | Reactions (React to this) |

React to this is a full-width action of its own below Like, Comment, Repost and Share, on every post card where
reactions are on, the server allows one and the post is not your own (design_v2 on or off).

**December 17, 2026 (founder decision, from real-device acceptance):** React to this is no longer in the repost menu,
because it is now a standalone action. Repost is always one tap (Undo in its toast; removing a repost is still
confirmed). No switch, database or API change.

## Refined minimalist feed: the locked 004A visual baseline (December 16, 2026)

Approved by the founder after the side-by-side comparison of Production, Staging and the refined feed. It is the
locked visual baseline for SP-PRODUCT-004A and supersedes "editorial text posts, immersive media" in the Home row of
the December 15 decisions and the "Photo and video posts" section of [VISUAL-BASELINE.md](VISUAL-BASELINE.md).

| Area | Decision |
| --- | --- |
| Feed (lists) | Posts sit flat on the page ground with a 1px fine divider between them: no card or shadow around a list post, no inset panel on text posts, no oversized editorial type for unstyled posts (plain text at body size) |
| Photos and videos | Production's original presentation: the post's own column, rounded media, the view count on the media, the caption below. The immersive variant (edge-to-edge media on a dark ground) is removed from lists |
| Creator-styled posts | A post its creator styled (`creator_styling`) keeps its editorial treatment |
| React to this | A full-width, fully rounded pill, 44px tall, bold white label with a 20px plus, 8px directly beneath the action row, on text, photo and video posts where reactions are available (eligibility unchanged). Light: the official cobalt #2447A6 (edge the same), hover #3156B5. Dark: the approved lifted cobalt #4166C4 with the #5A7DCB edge, hover #4A6DC9 (white text 5.35:1; the pill 3.5:1 against the navy page, where the official cobalt is 2.25:1). Tokens `--color-accent-fill` and `--color-accent-fill-hover` per mode. Focus ring 2.5px at a 2px offset in the accent edge colour |
| Unchanged | Post pages, the Clique strip, the Connection Points card, the header and the navigation |

Defects on Staging fixed with it (regression tests in `src/app/app.test.tsx`): the topic chip on immersive video posts
read about 1.6:1 in light mode (the immersive variant is gone; list chips use the readable chip token), and media bled
past the column on phones, making the page 394px wide at 390px (no horizontal overflow now). Reward economics,
eligibility, safeguards, autoplay rules and every switch are unchanged.

## Reactions 004B (December 16, 2026)

The founder's answers to the open questions on the 004B reaction concepts (December 15). Each is one constant in
`src/app/reactionQuestions.ts`; details in [REACTIONS-004B.md](REACTIONS-004B.md).

| # | Question | Decision |
| --- | --- | --- |
| 1 | Recording paused while the original keeps playing | The published reaction replays what really happened (the original jumps at the join) |
| 2 | Undo on the paused screen | Include "Undo last segment": removes only the most recent segment, confirmed first, disabled when nothing is recorded, announced to screen readers |
| 3 | The original's sound while recording | Left to the member, with the one-time headphones tip |
| 4 | Upload alignment | One "where should the original start" control, default both start together |
| 5 | "Show at" for written reactions | On, optional |
| 6 | Reactions made with the earlier editor | Keep playing as one continuous video; no conversion |

Also decided: members can pause and resume the original at any time while their reaction keeps recording (its own
play and pause, never coupled to the record button), and the published reaction replays those pauses in sync;
recording stays immersive (full-screen camera; only Close, the record button and the original's play/pause by default;
secondary controls revealed progressively; nothing below the fold; 44 px targets).

December 16, later: the chooser sheet is removed. React to this opens the full-screen reaction camera directly, Record
selected; Record, Upload and Write are three compact options along the bottom (under the record button, until
recording starts); no explanatory paragraphs, cards or extra confirmation. Without recording switches it opens on
Upload (then Write); with the camera refused, the help screen keeps Upload and Write one tap away. One tap opens the
camera, one tap starts recording.

December 16, later still: the published reaction. Both videos are visible together, in Home before playback and
throughout it: the original is the main picture (about 80% of the frame, credited, showing its frame where the
reaction begins), the reaction a smaller picture-in-picture in a corner. One control (play and pause, one timeline)
drives both, in sync with the reactor's pauses and resumes. Viewers can swap the two, move the small window to another
corner (drag or a Move menu) and open it full screen. Posters and headers only until Play; no autoplay, no viewing
session, no Connection Points from showing or playing a reaction. Attribution and the 50/50 rule are unchanged;
written reactions keep the original as the picture. Details in [REACTIONS-004B.md](REACTIONS-004B.md).

## Create a post and uploads (December 17, 2026, founder decision from real-device acceptance)

Approved from the mockup (kept outside the repository):

* **Simpler composer (composer_v2).** Camera, Library, Mention, Style and Topic are one row of 44 px round buttons with
  short labels, kept above the keyboard; each button's name starts with its label. Post is a button at the top right of
  the composer's bar ("Post" for a post, "Share reaction" for a reaction). A chosen topic shows as a small chip under
  the text, and the "Your first post" tips card is not shown under the simplified composer. Publishing, checks, limits
  and reaction credit are unchanged; no switch, database or API change.
* **The Splitpost badge as the upload indicator.** The official logo badge (public/favicon.svg) fills its ring with the
  real progress, and the two halves of the post close at 100%; without a measured value its ring turns and the halves
  breathe (still with reduced motion). It is the same named progressbar the slim line was. Used for the post being
  published, a video getting ready, a reaction being shared, a cover and a profile picture
  (`src/app/uploadBadge.tsx`).
