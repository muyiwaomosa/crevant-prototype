# SP-UX-002 v1.3 · Approved visual acceptance baseline

**Visually accepted by the founder on December 9, 2026.** This folder is the **mandatory visual acceptance baseline** for SP-UX-002 implementation. Every release is compared against it at mobile and desktop widths, and any material deviation needs founder approval through change control.

It is versioned in the repository so the baseline doesn't depend on the external prototype link, which can change.

| | |
|---|---|
| Live prototype (convenience only) | https://claude.ai/artifact/GAbhbLsnhGJKv7pCT5KPe4 |
| Accepted artifact version | `1796848163-9374` (published 2026-12-09 20:29 UTC) |
| Source of truth | The files below, at the commit that added this folder |
| Design specifications | [02-PROTOTYPE.md](../02-PROTOTYPE.md) (artboards, journeys, requirement checklist), [04-TECHNICAL-IMPACT.md](../04-TECHNICAL-IMPACT.md), [03-TAXONOMY.md](../03-TAXONOMY.md) |
| Navigation journeys | [02-PROTOTYPE.md, "Journeys to try"](../02-PROTOTYPE.md#journeys-to-try) and the automated journeys in [prototype-checks/main.cjs](prototype-checks/main.cjs) |

## Prototype source

The exact files of the accepted version. They are design-canvas components (`.dc.html`): the Main board is the whole member app, Desktop wraps it at 1440 px, Post is the one reusable post component, and PostAnatomy is the layout reference. Everything in them is fictional.

| File | SHA-256 |
|---|---|
| [prototype/Desktop.dc.html](prototype/Desktop.dc.html) | `727adec8490858f9be752420d29cce246ffd3100fd931e3143061a21055f8139` |
| [prototype/Main.dc.html](prototype/Main.dc.html) | `3c1f1224e5bf78de3fda580794d6c708a6c662d35fc22007c187d2b48f477e3a` |
| [prototype/Post.dc.html](prototype/Post.dc.html) | `8aeefc0a5d7fbfe84cf5994fc0f39ad52ce6d7be6e400a570bd38175a501969e` |
| [prototype/PostAnatomy.dc.html](prototype/PostAnatomy.dc.html) | `9b1673ad7492cd7fc18546a322eadd0df21418e805c7fbbb72ce6ca712f80a83` |
| [prototype/canvas.json](prototype/canvas.json) | `09f44251e7ccc9e55c24e69350985265952494cf1470c85179ca41e2962c6c7c` |

## Screenshots

Taken on December 9, 2026 from the accepted version, in the real artifact viewer in Chromium: mobile is the 390 × 844 board in a 430 px window, desktop is the 1440 × 900 board in a 1500 px window. The viewer's toolbar has been cropped off. Every person, post and number in them is fictional. These are renders of the prototype, not member media.

| Screenshot | What it shows | SHA-256 (prefix) |
|---|---|---|
| [d01-home.png](screenshots/d01-home.png) | Desktop Home: left nav, 600 px column, right rail with My Interests and Creators to Discover | `93963f77ad1a00b9…` |
| [d02-home-suggested-post.png](screenshots/d02-home-suggested-post.png) | Desktop suggested post with label and Follow | `5af5730c83dbf25b…` |
| [d03-discover.png](screenshots/d03-discover.png) | Desktop Discover: right rail without the duplicate Creators to Discover card | `eb3a13caf8de16bf…` |
| [d04-profile.png](screenshots/d04-profile.png) | Desktop own profile and owner area | `5f377d9decb38630…` |
| [d05-composer-topics.png](screenshots/d05-composer-topics.png) | Desktop composer with topic picker | `eaca4f98ac0f5436…` |
| [d06-champions.png](screenshots/d06-champions.png) | Desktop Community Champions with How rankings work | `66ec519a22b8c67f…` |
| [d07-cold-start-home.png](screenshots/d07-cold-start-home.png) | Desktop cold start | `13ec20f1e4fb279b…` |
| [m01-home.png](screenshots/m01-home.png) | Home, established member: header (Help Shape Splitpost, Create), Clique strip, first post with view count bottom left on media | `2c7c19b07c3f07e4…` |
| [m02-home-suggested-post.png](screenshots/m02-home-suggested-post.png) | A labelled suggestion with Follow, among followed posts; engagement bar unchanged | `ab7efccd386870ff…` |
| [m03-discover.png](screenshots/m03-discover.png) | Discover: search, Personalize your feed, Explore Topics, Popular Posts, Creators to Discover | `63082c80ff61036a…` |
| [m04-profile.png](screenshots/m04-profile.png) | Own profile: larger cover, embedded round picture, stats, owner area (Saved, Insights, My Interests, Settings), Posts and Reposts | `2232f226996d988e…` |
| [m05-composer-topics.png](screenshots/m05-composer-topics.png) | Universal composer: text first, Add photo and Add video, topic picker (up to 3), Football (Soccer) | `960f3ad6daa2a23b…` |
| [m06-my-split.png](screenshots/m06-my-split.png) | My Split: Recognized and Reward-eligible (existing categories), recognition note, Champions and My feedback entries | `21ff77ddb4fa631e…` |
| [m07-champions.png](screenshots/m07-champions.png) | Community Champions: periods, ranking, opt-in switch, How rankings work | `2cce76cb758b7a7d…` |
| [m08-help-shape-splitpost.png](screenshots/m08-help-shape-splitpost.png) | Help Shape Splitpost: four types, message, recognition note | `f707fd486b8618a2…` |
| [m09-cold-start-home.png](screenshots/m09-cold-start-home.png) | Cold start (new member): empty Clique hint, welcome line, Picked for you, Follow on suggestions | `0adbe349a510a11b…` |
| [m10-cold-start-after-follow.png](screenshots/m10-cold-start-after-follow.png) | Cold start after following: the followed creator moves above suggestions | `734d9847068cfa6b…` |

Full hashes: [SHA256SUMS](SHA256SUMS).

## Automated journey checks

[prototype-checks/](prototype-checks/) holds the checks that walk every journey on mobile and desktop, for both an established and a new member, and verify every value the screens display. Run them from that folder:

```bash
node main.cjs && node post.cjs && node anat.cjs
```

All report clean at this baseline. They prove the journeys work. They don't prove the screens look right: visual acceptance is the side-by-side comparison with the screenshots above.

## Founder acceptance amendments, December 10, 2026

The screenshots above stay as captured. Where the founder's acceptance findings ([decision register](../00-DECISION-REGISTER.md#founder-acceptance-findings-december-10-2026)) differ from them, the findings are the baseline:

* **FA-01** (`m04`, `d04`): the owner area is gone; Saved posts is in an owner-only three-dot menu beside Edit profile; no "Add profile picture" button (the camera icons stay).
* **FA-02** (`m03`, `d03`): every Popular Posts preview has the same size and the same layout, whatever it holds.
* **FA-03** (`m03`, `d03`): no visible horizontal scrollbars on Discover rows.
* **FA-04** (`m01`, `d01` and every screen with the header): Insights, Help Shape Splitpost and Settings icons on the right; no Create in the header.

## How implementation is compared

For each release, the same screens are captured from the built app at the same two widths and placed beside the baseline screenshots in the release's acceptance record. These must match:

* layout order and hierarchy;
* component placement (for example the view count bottom left on media, and no Share or Save on media);
* labels and wording;
* the navigation journeys.

Pixel-level differences from real fonts, photos and data are expected and not deviations.
