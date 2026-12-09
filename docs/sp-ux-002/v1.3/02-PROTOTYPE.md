# D2 · Integrated interactive prototype

**Open it:** https://claude.ai/artifact/GAbhbLsnhGJKv7pCT5KPe4 (private to you until you share it). Press Play on "Mobile prototype" or "Desktop prototype". Everything in it is fictional: the people, posts, numbers and rankings are made up for the review.

## What's on the canvas

| Artboard | What it shows |
|---|---|
| Mobile prototype (390 × 844, interactive) | The whole member app in one flow: Home, Discover, See All, Search, topic and subcategory pages, creator, member and own profiles, post detail, the composer, My Interests, Settings, Help Shape Splitpost, My feedback, My Split, Community Champions. Back works like the real app should: it returns to where you came from. |
| Desktop prototype (1440 × 900, interactive) | The same app at desktop width: left navigation, 600 px column, right column with My Interests and Creators to Discover. |
| Post layout | The one post component in four formats (photo in your Clique, video repost, text only, suggested post from a new creator) and its preview size, with the seven layout points numbered. |
| Post component | The component on its own. |

Two sticky notes on the canvas list the journeys and the decisions it shows. Tweaks (on each prototype): `headerVariant` switches the Home header between Feedback + Create (as specified) and Feedback + Settings; the mobile artboard's `device` switch shows the desktop layout.

## Journeys to try

1. Discover → Sports → Football → Back → Back. You land on Discover, scrolled where you were.
2. Discover → search "foot" → open Kofi → Back. The query and results are still there.
3. Profile → open a post → Back to the profile.
4. Profile → Settings → My Interests → Back to Settings.
5. My Interests: remove Football. The suggested Football post leaves Home. Turn off "Suggested posts on Home" and all suggestions go.
6. My Interests: pick anything under Health & wellness. You're asked once, in plain words, before it's used.
7. Create: write, add a photo (it appears above the caption), pick up to 3 topics (their categories are added for you), Publish. Your post appears at the top of Home without a view count until it reaches 5 views.
8. Feedback icon in the header → send an idea → Track it in My feedback. Try "dark mode" to see the duplicate handling.
9. My Split → Community Champions → switch Weekly, Monthly, All-time; turn off "Show me in Community Champions".
10. On your own post (Profile), tap the eye on the post to see what the public count means.

## Requirement checklist

| Requirement | Where to see it |
|---|---|
| Clean top-right of media, no Share or Save on media | Every post; Post layout artboard |
| View count bottom-left of the media; text-post equivalent | Every post; text posts show it at the bottom-left of the text panel |
| Caption and tags under the media; tags clickable | Every post; tap a tag to open its subcategory page |
| Engagement bar unchanged | Like, Comment, Repost, Share, Save on every post |
| One component everywhere, reposts credit both people | Home, Discover, See All, topics, search, profiles; Maya's repost of Grace on Home |
| Unified Home, posts and reposts only | Home |
| Clique strip: circles, slightly larger, rings, Edit Clique | Top of Home |
| Header: Feedback and Create | Home header |
| Discover: three horizontal sections with See All, unified search, new creators | Discover |
| My Interests: one screen, approved wording | Discover › Personalize your feed, or Profile › My Interests |
| Profile: bigger cover, embedded round picture, Posts and Reposts only | Any profile |
| Help Shape Splitpost, status tracking | Header feedback icon; My Split › My feedback |
| Community Champions via My Split | My Split |
| Empty, loading and error states | Comedy topic (empty), See All and topic pages (loading), feedback with too little text (error), search "zzzz" (no results), Ebere's profile (no posts) |

## Prototype limits

It is a design prototype: no real data, no uploads, no accounts. Pictures are drawn shapes rather than photos. Insights, Saved, Edit profile, Notifications and other unchanged screens show a short note instead of opening.
