# Website redesign: copy decisions for the founder

Public website only (`src/public/landing`, served by the `site` build). This
recovers the UX-004-01 work from PR #152 (merged on GitHub, but its website
files never reached `main`) and finishes it: a redesigned hero illustration,
a messaging audit, and a clearer "How Splitpost works". No member app
(`src/app/**`), database, Edge Function, workflow or config changes.

**Merging publishes the public site.** It waits for the founder's visual and
copy approval.

Previews (1440 px and 390 x 844 px, device scale factor 2, from a local
`npm run build:site` served by `vite preview`) are in `previews/`:
`hero-desktop.png`, `hero-mobile.png`, `how-desktop.png`, `how-mobile.png`,
`full-desktop.jpg`, `full-mobile.jpg` (the full pages are JPEG because the
PNGs are 8 to 11 MB; the phone-only sticky waitlist bar is hidden in them).

## 1. Messaging audit

Sources: `src/public/landing/copy.ts` (every approved sentence, with its
status), `copy.test.ts` and `public-site.test.tsx` (which pin the approved
wording), `docs/design/brand/SP-BRAND-002.md` (with the positioning
amendment), SP-BRAND-003 (commits `7b566d3` to `93c0173`, PR #134),
`docs/design/brand/SP-BRAND-004.md` (BR-001 locked wording, value flow,
"billions" exception), `docs/design/ux-004/UX-004-01.md`, and the
founder-approved principles in the official account's welcome post
(`supabase/migrations/20261225000000_official_account.sql`).

| Section | Approved wording required | On the page | Status |
|---|---|---|---|
| HOOK | "Don't just post. Get your split." plus the two SP-BRAND-002 sentences and the small print | Verbatim | Present, unchanged |
| WHY (the central problem) | BR-001 locked text, including "They have built predictable businesses from your creativity, while you are left trying to build a business on unpredictable algorithms." and "We believe it's time to change that." | Verbatim, one paragraph each, emphasis line in display type | Present, unchanged |
| WHY illustration | "Everyone creates value." / "Platforms control the split." / "Not everyone benefits." | Verbatim | Present, unchanged |
| WHO | "Built for people like you." with the creator and supporter cards | Verbatim | Present; framing question open (G2); BR-003 to BR-005 lists empty (G4 to G6) |
| WHAT (the "where" of the influence framework) | "Imagine a better kind of social media." with the three commitments ("Meaningful connections", "Sustainable growth", "Shared success") and the vision disclosure | Verbatim | Present, unchanged |
| HOW | Five steps Discover, Connect, Create, Contribute, Earn: hook, approved problem line (SP-BRAND-003), approved body, callout, disclosures | Verbatim | Present, unchanged; now also an at-a-glance strip and problem/benefit labels (D9, D10) |
| ONE ACCOUNT | "You don't have to choose a side." … "One account. Every opportunity." | Verbatim | Present; guiding principle open (G3) |
| PILOT, INVITATION | Founder list plus the earlier approved disclosures; invitation copy and sign-off | Verbatim | Present, unchanged |
| /join intro | Founder-approved intro | Verbatim | Present; one-journey wording open (G7) |

**Approved changes not yet implemented: none.** Every approved sentence is
already on the page word for word, and the tests that pin them pass
unchanged. The central problem framing (platforms built predictable
businesses from creators' work while creators build on unpredictable
algorithms; Splitpost changes that) is the locked WHY text, already
published. The wider positioning line about sustainable income, predictable
distribution, meaningful connections and shared value, "not just another way
to make money online", has **no approved wording**, so it is not on the page
(D8).

The earlier "influence framework" order (HOOK, WHY, WHO, WHERE, HOW, CTA, on
the stale branch `claude/website-redesign`, PR #73 from Nov 19) was
superseded by SP-BRAND-002's eight sections on Nov 27; WHERE maps to WHAT.

## 2. Decisions table

"Implemented as proposed" means the preview build shows the proposal; it is
marked in code (`status: 'proposed'` or `'approved-in-principle'`, or a
comment naming this file) and will not be treated as approved until the
founder says so.

| # | Section | Current wording | Proposed wording | Rationale | Decision required | Recommendation |
|---|---|---|---|---|---|---|
| G1 | WHY, emphasis line | "Everyone contributes. Not everyone gets a split." (BR-001 locked) | Keep, or the SP-UX-004 brief's "Everyone contributes, but not everyone gets a split." | The locked form and the brief differ only in punctuation | Which form is final | **Keep the locked BR-001 form** (already approved, two short beats read stronger in display type) |
| G2 | WHO | "Built for people like you." with "For creators" and "For supporters" cards | No final copy proposed. Direction: one audience, "people held back by today's platforms", with creator and supporter examples inside one block | SP-UX-004 asks not to separate creators and supporters | Approve a direction and supply wording | Keep the current approved cards until founder wording exists; do not ship invented WHO copy |
| G3 | ONE ACCOUNT | "You don't have to choose a side." … "One account. Every opportunity." | Add the guiding principle "One account. One identity. One journey. Multiple ways to create value and earn a split." as the closing line | It is the SP-UX-004 principle; "earn a split" needs a claims review next to the pilot disclosures | Whether and where to show it | **Approve for ONE ACCOUNT, replacing "One account. Every opportunity."**, subject to counsel's view on "earn a split" |
| G4 | WHO, BR-003 pain points | Empty list (renders nothing) | Founder to supply | Layout is ready in `audience.ts` | Supply approved entries | Founder writes; can reuse the five approved HOW problem lines as a starting point |
| G5 | WHO, BR-004 use cases by launch category | Empty list | Founder to supply (Faith & Spirituality, Personal Development, Business & Entrepreneurship) | Layout is ready | Supply approved entries | Founder writes; one per category |
| G6 | WHO, BR-005 problem to solution | Empty list | Founder to supply | HOW now states each problem and benefit, which may cover this | Supply entries, or drop BR-005 | **Drop BR-005** if D10 is approved: HOW already pairs each problem with its answer |
| G7 | /join intro | "Be among the first to try Splitpost, where creators make the content, fans help it grow, and both deserve to benefit from its success." | No final copy proposed. Direction: one journey, one account | Frames creators and fans as two groups | Supply wording | Keep until founder wording exists |
| D8 | Positioning (WHY close or WHAT) | Not on the page | Candidate only: "Splitpost isn't just another way to make money online. It's a better way for creators and communities to grow together: predictable distribution, meaningful connections and shared value." | The founder's framing; "sustainable income" and "make money online" trip the money-claim safeguards, so the candidate leaves income out | Whether to add it, the wording, and where | **Do not add yet.** WHY already carries the problem; if wanted, founder approves wording and counsel checks it before it goes in WHAT |
| D9 | HOW, at a glance (new) | (none) | The five stages with the welcome post's principle lines, word for word: Discover "Find valuable content and people who share your interests." / Connect "Build meaningful relationships through following and your Clique." / Create "Share your knowledge, creativity and experiences." / Contribute "Help others grow through meaningful engagement, sharing and genuine referrals." / Earn "Understand how eligible contributions, qualification, review and rewards allocation work together." | Founder-approved for the app; shows all five stages before the detail, each linking to its step | Approve using the app's principles on the website | **Approve** (implemented). Optional: the Earn line reads procedural; keep it, since it promises nothing |
| D10 | HOW, each step (new) | Problem line, then body, no labels | Two small labels: "The problem" above the approved problem line, "How Splitpost helps" above the approved body | Makes each step read as problem solved and benefit delivered, not a feature list; no approved sentence changes | Approve the two labels | **Approve** (implemented as proposed) |
| D11 | Hero illustration, interface text | #152: "Home baker" role, two comments, Like/Save/Share/Follow labels, no counts | Handle "@clarabakes · 2h"; caption "Finally got the rise right, just in time for Saturday's market. Thank you all for the tips on my last post!"; counts 248 / 36 / 19 / 52 (likes, comments, shares, saves); Amira's comment "Told you the overnight proof would do it. That crust looks perfect." marked "Recognized contribution"; "Daniel shared" (recognized), "Leah saved" (not recognized); "Eligible for a split" on the creator side; "Shared value" where the two sides meet | Founder asked for an authentic post with counts, followers engaging, recognition on both sides and one neutral shared value marker, no amounts | Approve the illustrative text | **Approve** (implemented). Fallback: drop the "Shared value" text and keep only the avatars and logo mark |
| D12 | Hero illustration, figures | #152 rule: no figures at all in the drawing | Engagement counts and "2h" only; still no currency, amounts, coins, percentages or money words (tested) | Real posts show counts; the founder asked for them; none is money or a promise | Confirm counts are acceptable beside the "no numerical claims" decision of Nov 27 | **Keep**: they are interface detail on a labelled SAMPLE post, not claims |

## 3. Hero concept

Kept from #152: Clara Bennett, a fictional home baker, with the same
verified Unsplash photos (no new assets), and the logo's diagonal cut on the
logo's geometry (0.169 rise) with the apricot line in the gap. Changed to
meet the founder's brief:

* **Authentic post (creator side, ivory).** Avatar, name, handle and time, a
  first-person caption, the photo (2:1 on phones, 16:9 from 640 px so the
  hero fits the first screen) and the like, comment, share and save counts,
  as any social app shows them. "Eligible for a split" is the creator's quiet
  recognition, with no amount.
* **Followers engaging (supporter side, seafoam).** The tip the caption
  thanks, as a comment marked "Recognized contribution"; Daniel's share
  (recognized, a small check); Leah's save (not recognized, so not every
  interaction counts).
* **Shared value.** One white marker on the apricot line where the two sides
  meet: Clara with two of her supporters, the Splitpost mark and "Shared
  value". No currency, coins, earnings figures or outcomes.
* **Phone.** At 390 x 844 the headline, the value line, the whole post, the
  split and the supporter side all sit in the first screen.
* Unchanged: the hero copy, the "Created by one. Grown by many." caption, the
  illustrative-sample note and every disclosure. The drawing is decorative;
  screen readers get a description of it.
