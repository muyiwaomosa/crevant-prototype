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
- The `live_camera` rollback switch: approved and built, created on for Staging and treated as off where it is missing.
- Real-device acceptance testing: the founder runs [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md); development continues in
  parallel.
