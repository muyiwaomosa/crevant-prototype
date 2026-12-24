# SP-PRODUCT-004 visual baseline

Design v6, the founder's reference for Home, posts, reactions and the Clique (Dec 24). It replaces the Dec 13 baseline
(cobalt header, cool ground) and, for the points, the Dec 14 decision to keep the standalone card on Home. This note
describes the rules in words; the reference design stays outside the repository.

Everything here is behind the `design_v2` switch (off by default). Creator styling has its own switch on top of it.
Nothing in the baseline changes rewards, eligibility, ledgers, feed order or any Production safeguard.

## System

- Ivory (#FAF7F1) is the ground, the header included. White surfaces, one warm hairline (#E5DFD2), no lifted shadows.
- Navy (#101A36) is text and icons; #3E4766 and #545C77 are secondary.
- Cobalt (#2447A6) is for links and the bell's dot. Seafoam (#A8D9CF) is for the Clique count, new-post dots and
  selected pills. Apricot appears in the badge only.
- The two-tone split belongs to the Create button (and the small dot beside the points), nowhere else.
- Photos and videos bring the rest of the colour. 16px gutters, 28px card corners, thin 1.7 icons, Inter; the wordmark
  is Archivo.
- Every text colour pair meets WCAG AA (checked in `src/app/designV2.test.tsx`).

## Home

1. Header: badge and wordmark, then the points figure and the bell. The figure opens the same details sheet as the card
   it replaces. On phones Insights and Settings are in the header of every other screen; on desktop they stay.
2. The date and "Today".
3. Your Clique: one capsule with who has something new and how many posts. It opens in place into portraits, each to
   that member's catch-up, and Edit Clique. Still open when the member comes back.
4. The feed.

The bar is a floating glass pill with Create in the middle.

## Reactions

- Takes by two or more Clique members on the same post show as one rail, where the newest of them would have been.
  Only takes already in Home's first page are folded; nothing is added, and nothing newer is moved down.
- The original is a small picture in the heading. A tile opens the take, View opens every take on the post. A tile is a
  preview, so it doesn't count as a view.
- A take on its own: a photo take carries the original in its top right corner; a text take names it in one row.

## Text posts

A white card in ink, decided only from the post's length and line breaks:

| Kind | When | Look |
| --- | --- | --- |
| Statement | No headline and up to 60 characters | Large type (28px) |
| Statement, smaller | No headline, 61 to 140 characters | 22px |
| Headline | The first line is 3 to 72 characters, followed by a line break and more text | First line 26px, the rest in reading type |
| Reading | Anything longer | Reading type a step above body size |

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

The photo is the card: its own shape between 4:5 and 4:3, with the byline and caption (up to three lines in lists) on a
dark gradient, and Like, Comment and Add your take in a column at the right. Comments, takes, Repost, Share, Save and
the menu sit quietly below. The post's own page keeps the full caption. Video posts keep the standard card.

## Preserved

All existing functionality and navigation, notifications, feed filters, accessibility (names, focus, contrast,
reduced motion) and the approved reward rules. The remaining screens (Discover, Profile, My Split, My Clique,
conversations, tablet, desktop and dark mode) get visual concepts for approval before they are built.
