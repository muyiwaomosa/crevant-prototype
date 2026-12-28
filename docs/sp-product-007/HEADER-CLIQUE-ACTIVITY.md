# SP-PRODUCT-007: Home header (Option A, then Cobalt), Fine Frame Clique and Activity

Founder amendment, December 23, 2026 (second review). Approved references: header Option A and the "Fine Frame" Clique
(column A of the Option A mockup), and the original Porcelain Activity screen. The mockups are kept outside the
repository.

Scope: the Porcelain shell (design_v2 on). With design_v2 off, the classic and ux13 layouts are unchanged (they are the
rollback path). No migration, switch, Edge Function or API change.

## Cobalt (final header refinement, December 23, 2026)

Founder approval: Option A, "Cobalt" (column A of the Cobalt / Blue Mist mockup; Blue Mist was not chosen). The mockup is
kept outside the repository. This supersedes the ivory Porcelain header in the table below. Presentational only: design
tokens and existing components, no switch, migration, backend or API change; the Connection Points figures, the bar's
goal and percentage, and every economic rule are unchanged.

| Area | Before (superseded) | Now (Cobalt) |
| --- | --- | --- |
| Header ground | Ivory, midnight icons and text, a fine bottom line | Splitpost brand blue (`--color-surface-header` #2448AB), white type and icons (7.9:1), no bottom line |
| Logo | The official badge, 34px, on ivory | The same badge, 38px, ringed by a fine 1.5px white circle |
| Connection Points | Balance at body size, "+N today" beside it, a 3px seafoam bar the width of the text | Balance in the larger white serif (26px, 20px under 360px); no "+N today" (today's points stay in My Split); a 5px rounded bar, mint progress on a translucent white track, 33% of a phone's width (9.5rem from 700px) |
| Header icons | Midnight outline icons, ivory hover, cobalt focus ring | White outline icons, a translucent white hover, a white focus ring; Activity, Insights, Settings unchanged in order and 44px |
| Bell count | Cobalt dot with white figures | White dot with cobalt figures (7.6:1), ringed in the band's cobalt (a cobalt dot would vanish on the band) |
| Content under the header, phones | Home only opened as a rounded sheet | Every member page opens as a white sheet with softly rounded (20px) upper corners over the blue; pages with their own band (Discover, Saved, Activity) keep their own band and sheet |
| Page bands (Discover, Saved, Activity) | Ivory, primary text, cobalt Mark all as read | Cobalt continuing the header, white title, Back and Mark all as read (disabled at white 80%, 5.3:1), white focus rings; the Discover search field is unchanged |
| Page title in the header row (Discover, Saved, phones) | Title beside the points | Unchanged layout; the title keeps its full width and the points yield (balance one step smaller, bar narrowed to the room left, never wider than on Home) |
| Clique tiles | Fine Frame 84 by 108, 2px cobalt frame, 2px ivory inset | Fine Frame 76 by 92, a finer 1.5px cobalt frame, a 3px white inset (the card surface) |
| Clique initials (no picture) | One of four warm tints (including beige) with ink initials | Soft blue tile (#E4EAFA) with a cobalt serif letter (9.4:1) |
| Manage Clique | Same frame, sliders icon | Unchanged, in the new frame |

**Dark mode decision.** The header and the page bands stay the same brand blue in dark (white 7.9:1), so the brand reads
the same in both themes; the sheet under it is the dark page surface, the Clique inset is the dark card, the frame is the
lifted cobalt (#8FA8EC), and initials are a deep blue tile (#24357A) with a soft blue letter (8.9:1). Mint progress, the
translucent track, the white badge and the white focus ring are the same in both themes.

## Option A and Fine Frame (December 23, second review)

| Area | Before (superseded) | Now |
| --- | --- | --- |
| Home header icons | Search, Insights, Activity bell (Dec 23 amendment, section 2, #400) | Activity bell, Insights, Settings, left to right, each a 44px target |
| Search | In the Home header | Not in the Home header; stays in Discover |
| Settings | Only in the owner's Profile menu | In the header (and still in the Profile menu) |
| Bell count | Midnight dot with cobalt figures (too faint) | Cobalt dot with white figures |
| Clique tiles | 88 by 120 portrait cards, name over a scrim, unseen dot | Fine Frame: 84 by 108 rectangular portraits, softly rounded, a thin cobalt frame with an ivory inset, the first name beneath, unseen dot |
| Last Clique tile | Add to Clique: dashed outline with a plus, opening Discover's Creators (`?tab=creators&from=clique`) | Manage Clique: same frame and size with a sliders icon, opening the existing Clique management (`/app/clique`) |
| Full Clique | "Full: swap someone" on the Add to Clique slot | Manage Clique as usual; replacing members happens in the Clique management, within the existing limit |
| Activity, phones | Back and the title moved into the app header's row, replacing the badge (title truncated next to the points and icons); Back and Mark all as read drawn white on the ivory band (invisible) | Row 1: the app header (badge, points and bar, bell). Row 2: Back, the full "Activity" title and Mark all as read in cobalt, all in the header's own text colours. Row 3: the filters |

Clique limits, the creator follow and Clique logic, Insights and Settings pages, and the Activity data, filters and read
rules are unchanged.

## Notes

- Discover's Creators still shows the Clique count and Manage Clique when opened with `?tab=creators&from=clique`, but no
  control links there any more since Add to Clique was replaced. The view is kept (harmless, tested) and can be removed in
  a later cleanup.
- Disabled Mark all as read uses the secondary text colour rather than reduced opacity, so it stays legible. Since Cobalt it
  is white at 80% on the band (5.3:1).
- Cobalt, deliberate differences from the mockup: the header is kept at its compact height (62px at 390px) rather than the
  mockup's taller band, as the founder asked; initials keep the app's existing rule (up to two letters, "PR"), where the
  mockup shows one ("E"); the bell shows its count when there is unread activity.

## Verification

- Cobalt: `src/app/designV2Dark.test.tsx` resolves the real tokens and checks AA in light and dark (white on the band,
  muted header text, badge, focus ring, hover, mint bar, initials, frame); `src/app/headerPoints.test.tsx` checks no
  "+N today" in the header or its name, and the bar's size, shape and tokens; hosted FA checks the header colour, white
  icons, the logo ring, no "+N today", the balance contrast and, on phones, a 4 to 5px bar 32 to 34% of the screen wide;
  hosted P7 checks the 76 by 92 tiles, the 1 to 2px cobalt frame, the white inset and soft blue initials.
- Unit: `src/app/app.test.tsx` (Signature header and Clique), `src/app/ux13Navigation.test.tsx` (Fine Frame strip, empty
  and full Clique, header Option A order with the bell), `src/app/activityFeed.test.tsx` (Activity row order, colours,
  untruncated title, bell badge).
- Hosted (`e2e/hosted/sp-ux-002-v13.hosted.cjs`): P7 checks the framed portraits (size, frame and inset, names beneath,
  order) and Manage Clique last; FA checks Activity, Insights, Settings in order with no Search, 44px targets, and the
  Activity screen (header kept, row order, whole title, Back at least 3:1 and enabled Mark all as read at least 4.5:1 on
  the band, no overlap, filters below, no sideways scroll), at 320, 360, 390 and 430 px.
