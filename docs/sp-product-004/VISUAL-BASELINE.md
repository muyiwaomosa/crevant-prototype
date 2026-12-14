# SP-PRODUCT-004 visual baseline

Approved by the founder on Dec 13 as the reference for every Phase 2 screen. The aim: a Splitpost post is
recognisable even without the logo. This note describes the rules in words; the reference pictures stay outside the
repository.

Everything here is behind the `design_v2` switch (off by default). Creator styling has its own switch on top of it.
Nothing in the baseline changes rewards, eligibility, ledgers or any Production safeguard.

## System

- Cobalt (#1A3FD9) carries identity: the header, the Clique band, primary actions, chosen emphasis.
- Seafoam (#4FD8B4) marks relationships and accents: Clique rings, the points disc, accent bars.
- White and a cool ground (#F5F7FC) are for reading. Ink #0F172A, muted #475569.
- Inter 800 for display type; body text stays in the reading face at comfortable sizes.
- Every text colour pair meets WCAG AA (checked in `src/app/designV2.test.tsx`).

## Home header (three rows)

1. Wordmark, then Notifications, Insights and Settings (all kept, same size).
2. The Connection Points strip: the points disc, "Connection Points", the Simulated label, the balance and a chevron.
   One tappable row that opens the same points sheet as before. Where the server still names it Connection Score,
   the strip says so and shows no "pts".
3. My Clique: large pictures in seafoam rings, unseen counts and Edit.

When the member scrolls down, the strip folds away and the Clique band scrolls off with the page, so content gets
the room; scrolling up brings the strip back. The strip never folds while it has keyboard focus, and folding is
instant with reduced motion.

Stability rules (Staging jitter fix, Dec 14): folding never changes the layout. The wordmark row never moves; the
strip slides up behind it with a transform while a fixed space keeps its room at the top of Home, so the feed never
shifts. The strip changes only after a deliberate scroll (32px from where the member turned), never while it is
still animating, and never from bounce past either end of the page. A still feed never toggles it.

## Text posts

Automatic formatting (no creator input), decided only from the post's length and line breaks:

| Kind | When | Look |
| --- | --- | --- |
| Statement | No headline and up to 60 characters | Large display type (Inter 800) on white, a seafoam accent |
| Statement, smaller | No headline, 61 to 140 characters | One step smaller display type on white |
| Headline | The first line is 3 to 72 characters, followed by a line break and more text | First line in large cobalt display type, the rest in reading type, on soft seafoam |
| Reading | Anything longer | Reading type a step above body size, on soft seafoam |

Guardrails (founder approved):

1. Words are never picked for emphasis automatically. Only the creator can emphasise a word.
2. The headline comes only from a short, separated first line; nothing is invented or rewritten.
3. Big display type is for short posts only, by the thresholds above, so the feed never shouts.

## Creator styling (separate switch)

A single **Aa** button in the composer opens the options; the composer stays simple otherwise.

- Emphasis on selected words: bold, cobalt highlight, seafoam underline.
- Background: white, soft seafoam, pale cobalt, midnight blue (each pair contrast checked).
- Alignment: left or centre.
- Headline: automatic, as above.
- A live preview of the post as it will appear.

Styling is stored with the post as a small, validated description (never raw markup), so a post written without
styling, or read by an app version without it, shows exactly as plain text does today.

## Photo and video posts

Edge to edge, with the byline, caption (up to three lines in lists) and menu on a dark gradient; white actions below
and Add your take as a wide button wherever the repost menu would offer it. The post's own page keeps the full
caption. While a photo loads the frame stays dark so the white text still reads.

## Preserved

All existing functionality and navigation, notifications, feed filters, accessibility (names, focus, contrast,
reduced motion) and the approved reward rules. The remaining screens (Discover, Profile, My Split, My Clique,
conversations, tablet, desktop and dark mode) get visual concepts for approval before they are built.
