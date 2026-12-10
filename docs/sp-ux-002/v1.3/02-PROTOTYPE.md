# D2 · Integrated interactive prototype

**Open it:** https://claude.ai/artifact/GAbhbLsnhGJKv7pCT5KPe4 (private to you until you share it). Press Play on "Mobile prototype" or "Desktop prototype". Everything in it is fictional: the people, posts, numbers and rankings are made up for the review.

**Visually accepted by the founder on December 9, 2026. This is the mandatory visual acceptance baseline.** The accepted version is preserved in the repository, independent of the link: [baseline/](baseline/README.md) (source, journey checks, screenshots at mobile and desktop widths, hashes; artifact version `1796848163-9374`). Any material deviation needs founder approval through change control.

## What's on the canvas

| Artboard | What it shows |
|---|---|
| Mobile prototype (390 × 844, interactive) | The whole member app in one flow: Home, Discover, See All, Search, topic and subcategory pages, creator, member and own profiles, post detail, the composer, My Interests, Settings, Help Shape Splitpost, My feedback, My Split, Community Champions. Back works like the real app should: it returns to where you came from. |
| Desktop prototype (1440 × 900, interactive) | The same app at desktop width: left navigation, 600 px column, right column with My Interests and Creators to Discover. |
| Post layout | The one post component in four formats (photo in your Clique, video repost, text only, suggested post from a new creator) and its preview size, with the seven layout points numbered. |
| Post component | The component on its own. |

Revised December 9, 2026 for the founder decisions. Two sticky notes on the canvas list the journeys and the decisions it shows. Tweaks (on each prototype): `member` switches between an **established** member (with follows and a Clique) and a **new** member with no relationships yet, to show the cold start; the mobile artboard's `device` switch shows the desktop layout. The header is Help Shape Splitpost + Create, as approved. On desktop, the right rail drops its Creators to Discover card on Discover and the creators See All page, where the page already shows creators. The topic picker includes the final taxonomy additions and Football (Soccer).

## Journeys to try

1. Discover → Sports → Football (Soccer) → Back → Back. You land on Discover, scrolled where you were.
2. Discover → search "foot" → open Kofi → Back. The query and results are still there.
3. Profile → open a post → Back to the profile.
4. Profile → Settings → My Interests → Back to Settings.
5. My Interests: remove Football (Soccer). The suggested Football post leaves Home. Turn off "Suggested posts on Home" and all suggestions go.
6. My Interests: pick anything under Health & wellness. You're asked once, in plain words, before it's used.
7. Create: write, add a photo (it appears above the caption), pick up to 3 topics (their categories are added for you), Publish. Your post appears at the top of Home without a view count until it reaches 5 views.
8. Feedback icon in the header → send an idea → Track it in My feedback. Try "dark mode" to see the duplicate handling.
9. My Split → Community Champions → switch Weekly, Monthly, All-time; turn off "Show me in Community Champions".
10. On your own post (Profile), tap the eye on the post to see what the public count means.
11. Tweaks › member = new. Home opens with a welcome line, an empty Clique hint and labelled "Picked for you" posts, each with Follow. Follow one: that creator's posts move above the suggestions and the line changes.
12. Established member: scroll Home. Unseen Clique posts first, then followed creators, then a repost from someone you follow, with at most one labelled suggestion in every five posts and never inside the Clique block.

## Requirement checklist

| Requirement | Where to see it |
|---|---|
| Clean top-right of media, no Share or Save on media | Every post; Post layout artboard |
| View count bottom-left of the media; text-post equivalent | Every post; text posts show it at the bottom-left of the text panel |
| Caption and tags under the media; tags clickable | Every post; tap a tag to open its subcategory page |
| Engagement bar unchanged | Like, Comment, Repost, Share, Save on every post |
| One component everywhere, reposts credit both people | Home, Discover, See All, topics, search, profiles; Maya's repost of Grace on Home |
| Unified Home in the approved order: unseen Clique, followed creators, reposts, then labelled suggestions (at most 1 in 5) | Home |
| Cold start for members without relationships | Tweaks › member = new |
| Clique strip: circles, slightly larger, rings, Edit Clique | Top of Home |
| Header: Help Shape Splitpost and Create; Insights and Settings in the owner area | Home header; Profile › Only you can see this |
| Discover: three horizontal sections with See All, unified search, new creators | Discover |
| My Interests: one screen, approved wording | Discover › Personalize your feed, or Profile › My Interests |
| Profile: bigger cover, embedded round picture, Posts and Reposts only | Any profile |
| Help Shape Splitpost, status tracking | Header feedback icon; My Split › My feedback |
| Community Champions via My Split, opt-in, counted categories explained | My Split › Community Champions › How rankings work |
| Recognition points shown apart from reward-eligible points | My Split points card |
| Empty, loading and error states | Comedy topic (empty), See All and topic pages (loading), feedback with too little text (error), search "zzzz" (no results), Ebere's profile (no posts) |

## Visual review in a browser

On December 9 the prototype was opened in the real viewer, in a Chromium browser, at a mobile width (about 390 px board in a 430 px window) and a desktop width (1440 px board in a 1500 px window), and screenshots were taken of Home (established and new member), the post component including a suggested post, a profile, the composer with the topic picker, and Discover. One defect was found and fixed: the Discover rows were squeezed, clipping the topic tile names and creator cards. The automated journey checks were run as well, but they are not a substitute for this visual review.

## Prototype limits

It is a design prototype: no real data, no uploads, no accounts. Pictures are drawn shapes rather than photos. Insights, Saved, Edit profile, Notifications and other unchanged screens show a short note instead of opening.
