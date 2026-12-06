# Member Activation & Content Seeding: design previews

Static previews in Cobalt Signature for founder review. Proposal only, not app code. Open `previews.html` for the full gallery.

* `00-journey-current-vs-proposed.png`: the current registration journey as found in the code, against the proposed four steps. Red steps move to progressive onboarding.
* `01-register.png`: one register screen. Email, password with show toggle, display name, 18+ and policy acceptance as two honest checkboxes, automatic security check.
* `02-check-email.png`: the same screen for every address. Resend with a cooldown, use a different email, sign in, and an enumeration-safe hint.
* `03-expired-link.png`: recovery in place. A new link to the remembered address; the invite and details are kept.
* `04-sign-in-unconfirmed.png`: sign in before confirming explains what to do and offers a new link, instead of saying the password is wrong.
* `05-interests.png`: one optional screen with all 22 approved topics and Skip for now at the top and bottom.
* `06-discover.png`: Discover populated on arrival, with the Sample creator badge on every post.
* `07-sample-creator-profile.png`: sample creator profile with the disclosure; Follow and Join Clique work as normal.
* `08-first-follow.png`: one-time sheet explaining Following and Clique at the first follow, with the points disclosure.
* `09-first-points.png`: one-time toast for the first qualifying loyalty points, plain about having no monetary value.
* `10-return-home.png`: Home on return. Clique first, then Following, one quiet weekly progress line.

Built from the SP-UX-003 preview template (same CSS, fonts and icon sprite, plus mail, rotate, pencil, shield, badge and arrow icons). Names, posts and imagery are illustrative; sample creators are fictional by design. PNGs rendered with Playwright at deviceScaleFactor 2, phones 390 px wide; frames taller than 844 px are full captures.
