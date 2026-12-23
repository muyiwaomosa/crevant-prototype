# SP-PRODUCT-007: Home header (Option A), Fine Frame Clique and Activity

Founder amendment, December 23, 2026 (second review). Approved references: header Option A and the "Fine Frame" Clique
(column A of the Option A mockup), and the original Porcelain Activity screen. The mockups are kept outside the
repository.

Scope: the Porcelain shell (design_v2 on). With design_v2 off, the classic and ux13 layouts are unchanged (they are the
rollback path). No migration, switch, Edge Function or API change.

## What changed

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
- Disabled Mark all as read uses the secondary text colour rather than reduced opacity, so it stays legible.

## Verification

- Unit: `src/app/app.test.tsx` (Signature header and Clique), `src/app/ux13Navigation.test.tsx` (Fine Frame strip, empty
  and full Clique, header Option A order with the bell), `src/app/activityFeed.test.tsx` (Activity row order, colours,
  untruncated title, bell badge).
- Hosted (`e2e/hosted/sp-ux-002-v13.hosted.cjs`): P7 checks the framed portraits (size, frame and inset, names beneath,
  order) and Manage Clique last; FA checks Activity, Insights, Settings in order with no Search, 44px targets, and the
  Activity screen (header kept, row order, whole title, Back at least 3:1 and enabled Mark all as read at least 4.5:1 on
  the band, no overlap, filters below, no sideways scroll), at 320, 360, 390 and 430 px.
