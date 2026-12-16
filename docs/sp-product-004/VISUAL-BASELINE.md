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

## Home header and the Connection Points card

Founder decision (Dec 14): the Connection Points strip in the header, and its folding, are removed. Everything else
in this baseline stays.

1. The cobalt header: wordmark, then Notifications, Insights and Settings (all kept, same size). It never changes
   height and nothing in it folds.
2. My Clique: large pictures in seafoam rings, unseen counts and Edit. It scrolls with the page.
3. The original standalone Connection Points card, right below My Clique and above the feed: the same balance or
   score, the Simulated disclosure, progress to the next milestone, today's points, and the same detailed sheet.

The folding strip (and the jitter fix made for it) is retired with it.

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
and React to this (formerly Add your take) as a wide button wherever the repost menu would offer it. The post's own page keeps the full
caption. While a photo loads the frame stays dark so the white text still reads.

## Preserved

All existing functionality and navigation, notifications, feed filters, accessibility (names, focus, contrast,
reduced motion) and the approved reward rules. The remaining screens (Discover, Profile, My Split, My Clique,
conversations, tablet, desktop and dark mode) get visual concepts for approval before they are built.
