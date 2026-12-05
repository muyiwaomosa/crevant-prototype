# SP-UX-003 design previews (Splitpost refinement release)

Static previews in Cobalt Signature for founder approval. Not app code. Open `previews.html` for the full gallery.

- `01-create-post.png`: Create Post, content first (identity, composer, Add photo / Add video, photo preview), then the topic, up to two taxonomy topic tags (removable chips plus "+ Add tag", no free text) and "What are you sharing?" below, then Publish.
- `02-topic-sheet.png`: "Choose a topic" bottom sheet over the dimmed composer: search, Your topics, the 22 topics in a 3-column grid, Done.
- `03-discover-for-you.png`: Discover, For you: real post cards (author, topic, time, text, photo, actions, quiet views).
- `04-discover-people.png`: Discover, People: two-column creator cards with a slim cover, overlapping picture, topics, a value line of up to 4 lines, reason and Follow / Following.
- `05-discover-topics.png`: Discover, Topics: 2-column tiles for all 22 topics, same tile language as the sheet.
- `06-profile.png`: Profile header with full-bleed cover, Edit cover, overlapping picture, value line, tappable counts, Posts · Reposts.
- `06b-cover-edit.png`: Cover edit sheet: drag to reposition, computer and phone previews, Replace, Remove, Save.
- `07-photo-presentation.png`: Home feed photos: portrait at 4:5 full card width with "Tap to view full photo", landscape at natural ratio, inset "Before".
- `08-how-points-work.png`: How points work: four steps with +4, Bonus and +10, "No need to like or comment to earn.", small print and Rewards Rules link.
- `09-insights.png`: Insights, full screen: Overview · Audience · Content, four metric tiles (People reached, Followers, People engaged, Simulated earnings), weekly reach chart, page dots and a peek of Audience.
- `people-tablet.png`: People grid at 820 px, 3 columns, phone navigation.
- `people-desktop.png`: People grid at 1280 px, 4 columns beside the left rail.

Notes: `previews.html` is fully self-contained (inline CSS, inline lucide SVG symbols, Inter and Archivo latin variable fonts embedded as base64, about 270 KB), so it can be published as a single page; if the fonts are ever stripped, it falls back to system-ui. All names, posts and imagery are illustrative (generated SVG and gradients, no real people or brands). Topic labels and purposes come from `docs/sp-mvp-ext-001/taxonomy/content-taxonomy.v0.2.json`. PNGs were rendered with Playwright at deviceScaleFactor 2 (phones at 390 px wide; frames taller than 844 px are full-page captures).
