# Website redesign: final approved messaging, traceability and open items

Public website only (`src/public`, served by the `site` build). This
implements the founder's final website brief (approved Nov 29) on top of the
recovered UX-004-01 work (PR #152, whose files never reached `main`) and the
redesigned hero. No member app (`src/app/**`), database, migration, Edge
Function, waitlist architecture, form field, consent, age check,
verification mechanism, auth, economic rule or workflow change.

**Merging publishes the public site.** PR #162 stays a draft until the founder
has reviewed the whole website and explicitly authorizes the release.

**Apostrophes.** The approved copy uses straight apostrophes (`'`), exactly as
written in the brief, everywhere on the site. Labels the brief writes in
capitals (for example `WHO WE'RE BUILDING FOR`) are stored in capitals.

## 1. Resolution of the earlier decisions (brief section 13)

| # | Decision | How it is implemented |
|---|---|---|
| G1 | Keep the locked BR-001 wording | "Everyone contributes. Not everyone gets a split." unchanged, in display type |
| G2 | Unified WHO section | Separate creator and supporter cards removed; `Who.tsx` is one audience |
| G3 | One account. One journey. | Approved copy plus the one-member visual (`OneAccount.tsx`) |
| G4 | Six pain points | `HOMEPAGE_COPY.who.painPoints`, numbered list in WHO |
| G5 | Three use cases | New section `UseCases.tsx`, with three newly licensed photos |
| G6 | BR-005 resolved by HOW | No separate problem-to-solution list (`audience.ts` and `Audience.tsx` retired); a test checks there is none |
| G7 | Waitlist intro and confirmations | `/join` intro, "What happens next?", disclosure; "One more step." after submit; "You're on the list!" only after server-confirmed verification |
| D8 | No unapproved positioning sentence | None added; WHO, WHERE and HOW carry the positioning |
| D9 | Keep the five-stage overview where it helps | Kept at the top of HOW (labels and the app welcome post's principle lines, each linking to its step) |
| D10 | "The problem" / "How Splitpost helps" | On every HOW step |
| D11 | Continue the authentic post concept | Hero unchanged from the previous round; final visual approval outstanding |
| D12 | Illustrative engagement counts acceptable | Kept on the SAMPLE post, with the "Illustrative sample" note under the picture |

## 2. Messaging traceability matrix

Every approved line lives once in `src/public/landing/copy.ts` (`HOMEPAGE_COPY`)
and is pinned word for word by `src/public/landing/copy.test.ts`; the rendered
page is checked by `src/public/public-site.test.tsx`.

| Brief section | Approved line group | Copy key (`copy.ts`) | Component | Rendered test |
|---|---|---|---|---|
| 2 HOOK | Headline "Don't just post. Get your split." | `hero.headline`, `hero.headlineLines` | `sections/Hero.tsx` | `HOOK` |
| 2 HOOK | Retained supporting messaging, CTAs, pilot small print | `hero.body`, `hero.primaryCta`, `hero.secondaryCta`, `hero.smallPrint` | `sections/Hero.tsx` | `HOOK` |
| 2 HOOK | Illustration (sample post, followers engaging, shared value, illustrative counts) | `HERO_POST` in `photos.ts`; `split.caption`, `split.note` | `ui/SplitThePost.tsx` | `HOOK` (no currency, amounts or money words) |
| 3 WHY | BR-001 headline, four paragraphs, emphasis, closing | `why.headline`, `why.body`, `why.emphasis`, `why.closing` | `sections/Why.tsx` | `WHY` |
| 3 WHY | Value flow: three statements | `why.flow` | `ui/ValueFlow.tsx` | `WHY` |
| 4 WHO | Label, headline, intro | `who.eyebrow`, `who.headline`, `who.intro` | `sections/Who.tsx` | `WHO` |
| 4 WHO | Six pain points (title and body) | `who.painPoints` | `sections/Who.tsx` | `WHO` |
| 4 WHO | Closing statement | `who.closing` | `sections/Who.tsx` | `WHO` |
| 5 WHERE | Label, headline, intro | `where.eyebrow`, `where.headline`, `where.intro` | `sections/Where.tsx` | `WHERE (A BETTER FUTURE)` |
| 5 WHERE | Four aspirations | `where.aspirations` | `sections/Where.tsx` | `WHERE (A BETTER FUTURE)` |
| 5 WHERE | Closing statement (three lines) | `where.closing` | `sections/Where.tsx` | `WHERE (A BETTER FUTURE)` |
| 6 USE CASES | Headline, intro | `useCases.headline`, `useCases.intro` | `sections/UseCases.tsx` | `USE CASES (BR-004)` |
| 6 USE CASES | Three categories | `useCases.cases` | `sections/UseCases.tsx` | `USE CASES (BR-004)` |
| 6 USE CASES | Closing statement | `useCases.closing` | `sections/UseCases.tsx` | `USE CASES (BR-004)` |
| 7 HOW | Label, headline, intro | `how.eyebrow`, `how.headline`, `how.intro` | `sections/How.tsx` | `HOW (the product demonstration)` |
| 7 HOW | Labels "The problem", "How Splitpost helps" | `how.problemLabel`, `how.answerLabel` | `sections/How.tsx` | `HOW` |
| 7 HOW | 01 to 05: number and label, title, problem, help, promise line | `how.steps[].number/label/title/problem/body/tagline` | `sections/How.tsx` | `HOW` |
| 7 HOW | Earn disclosure | `how.steps[4].note` | `sections/How.tsx` | `HOW` |
| 7 HOW (D9) | At a glance: welcome-post principle lines | `how.steps[].principle` | `sections/How.tsx` | `HOW` |
| 8 ONE ACCOUNT | Label, headline, two paragraphs, two closing lines | `account.eyebrow`, `account.headline`, `account.body`, `account.closing` | `sections/OneAccount.tsx` | `ONE ACCOUNT` |
| 8 ONE ACCOUNT | Visual: one member, five principles | `account.principles` | `sections/OneAccount.tsx` | `ONE ACCOUNT` (no creator, supporter or qualification words in the drawing) |
| 9 INVITATION | Label, headline, three paragraphs, CTA, line under the CTA | `invitation.eyebrow`, `invitation.headline`, `invitation.body`, `invitation.cta`, `invitation.tagline` | `sections/Invitation.tsx` | `THE INVITATION and the pilot disclosures` |
| 9 INVITATION | Pilot disclosures (retained, BRD-10) | `pilot.details`, `invitation.disclosure` | `sections/Invitation.tsx` (`#pilot`) | same |
| 10 /join | Headline, three paragraphs | `join.headline`, `join.body` | `src/public/JoinPage.tsx` | `the waitlist page` |
| 10 /join | CTA "Join the Waitlist" | `join.cta`; the form button | `waitlist/WaitlistForm.tsx` (unchanged) | `waitlist.test.tsx` |
| 10 /join | "What happens next?" and its text, disclosure | `join.nextTitle`, `join.next`, `join.disclosure` | `src/public/JoinPage.tsx` | `the waitlist page` |
| 11 Confirmation | After submit: "One more step." and three lines | `confirmation.submitted` | `waitlist/JoinSuccess.tsx` | `waitlist.test.tsx` |
| 11 Confirmation | After verification: "You're on the list!", two lines, signature | `confirmation.verified` | `waitlist/VerifyEmailPage.tsx` (state `verified` only) | `verify-email.test.tsx` |
| 11 Confirmation | Invalid, expired, unsuccessful states | unchanged wording | `waitlist/VerifyEmailPage.tsx` | `verify-email.test.tsx` |

Section order (tested, and in the browser checks): `hero`, `why`, `who`,
`where`, `use-cases`, `how`, `account`, `invitation`.

## 3. Asset register (updated)

The register is `src/public/landing/photos.ts` (stock photos and the hero
pictures) and the HOW screens below. Every photo is verified on its listing;
`PHOTOS_TO_VERIFY` is empty (tested).

| Slot | Files | Listing | Photographer | Licence | Read |
|---|---|---|---|---|---|
| Use case, Faith & Spirituality | `usecase-faith-480/800.webp` | [Unsplash KXtTWJZgw8g](https://unsplash.com/photos/a-group-of-people-sitting-on-the-ground-looking-at-a-book-KXtTWJZgw8g) | [Meredith Spencer](https://unsplash.com/@meredithspencer22) | Unsplash License | Nov 29 |
| Use case, Personal Development | `usecase-growth-480/800.webp` | [Unsplash XH8chLuj02g](https://unsplash.com/photos/a-woman-explaining-something-to-a-group-of-people-XH8chLuj02g) | [Centre for Ageing Better](https://unsplash.com/@ageing_better) | Dual License: Public Domain & Unsplash License | Nov 29 |
| Use case, Business & Entrepreneurship | `usecase-business-480/800.webp` | [Unsplash MyQuDbteFsg](https://unsplash.com/photos/woman-recording-herself-on-smartphone-in-office-MyQuDbteFsg) | [Afffect](https://unsplash.com/@afffect) | Unsplash License | Nov 29 |
| WHO (one audience) | `supporter-phone-600/960.webp` (unchanged) | Unsplash TRkyQgyb4c0 | Ninthgrid | Unsplash License | Nov 27 |
| WHERE | `community-table-640/1200.webp` (unchanged) | Unsplash UrzN-8K1PCE | Considerate Agency | Unsplash License | Nov 27 |
| WHY | `creator-editing-640/1200.webp` (unchanged) | Pexels 7014401 | George Milton | Pexels License | founder, Nov 24 |
| Retired | `teacher-recording-*` (the WHO creator card) | Pexels 9040544 | Alena Darmel | | files removed |

Each listing was opened on Nov 29 and showed the photographer and the licence
above, with no "Sponsored" line, no Unsplash+ mark and no AI-generated mark.
The files were cropped to 4:5, resized, converted to WebP and stripped of
metadata. The workshop photo is cropped to leave out a logo on the flip
chart. No attribution is required by either licence; the credits are kept
anyway. The people are models, not members, and the page says so.

**HOW screens** (`public/media/landing/screens/how-*.webp`, 780 x 1688):
captured from the current member app (the real `MemberArea` and pages:
Discover, Home, Your Insights, My Split) by the test-only harness
`e2e/harness/website` with fictional sample members and **simulated**
amounts; nothing from any member, pilot or staging database. Their profile
and post pictures are the licensed photos above. Re-capture: start
`vite --config e2e/harness/website.vite.config.ts`, run
`node e2e/harness/website/shoot.cjs <dir>`, then
`python3 -I scripts/design/website-screens.py <dir> public/media/landing/screens`.
They come from the current app build, not from the accepted staging build;
see open items.

## 4. Waitlist confirmations: dependencies (BL-009 unchanged)

* **"One more step." after a sign up.** The join-waitlist function answers
  `ok` to every accepted sign up, including a repeat one (so nobody can tell
  who has joined), and it sends a verification email only when
  `RESEND_API_KEY` and `WAITLIST_VERIFY_ORIGIN` are set. The response does not
  say whether an email went out. So if the form is switched on before email
  sending is configured, the page would ask people to check an inbox that
  gets nothing. Dependency: configure verification email sending on the
  function before `VITE_WAITLIST_FORM_ENABLED` is turned on. Nothing in BL-009
  was changed.
* **"You're on the list!"** shows only when `/waitlist/verify` gets
  `verified` from the server.
* **Already-verified state.** The verification contract has no separate
  "already verified" answer: once used, a token is deleted, and reusing it
  returns `invalid`, which shows the existing "This link doesn't work" page
  (its text already says the link may have been used). The invalid, expired,
  unsuccessful (`error`) and closed states keep their existing wording. A
  distinct already-verified message would need a BL-009 contract change,
  which is not made here.

## 5. Legal and claims review items

The claims checker (`claims.ts`) is unchanged. Approved sentences it flags are
kept word for word, listed in `FOUNDER_LOCKED_EXCEPTIONS` (exact match only,
"counsel review pending") and tested.

| # | Wording | Where | Why it needs review |
|---|---|---|---|
| L1 | "Together, you generate the attention that platforms turn into billions in advertising revenue." | WHY (BR-001) | Statistic-like claim; sources in `docs/design/brand/SP-BRAND-004.md`, but nobody here could open the SEC filings. Someone should confirm the Meta and Alphabet 10-K lines; counsel to confirm the citation is sufficient |
| L2 | "Understand how your content performs, how your community grows and how your efforts contribute towards qualifying for a share of eligible revenue." | HOW 03 Create | Describes revenue sharing without a future or vision marker (checker rule "revenue sharing described as existing today"); exception recorded |
| L3 | "Splitpost is designed to share eligible content-associated advertising revenue with qualified creators and supporters." | HOW 05 Earn | Same rule; the Earn disclosure sits directly under it |
| L4 | "Multiple ways to create value and earn a split." | ONE ACCOUNT | "Earn a split" next to an invitation-only, simulated pilot |
| L5 | "sustainable business" (WHERE: "Work towards building a sustainable business…"; HOW 03 problem), "Turn your passion into a profession." | WHERE, HOW | Aspirations, not outcomes; the vision disclosure "This is our long-term vision, not a promise of income during the pilot." is kept under WHERE |
| L6 | "…have an opportunity to share in the financial value you help create." / "…have an opportunity to benefit from it." | WHERE, INVITATION | Opportunity framing of financial benefit |
| L7 | "Splitpost makes eligible posts available in followers' Home feeds…" | HOW 02 Connect | Distribution coverage, not consumption: consistent with the app ("Being available doesn't mean being seen") and the "No guaranteed reach" disclosure, but worth a check |
| L8 | "One more step." asks to check the inbox | /join confirmation | See section 4: true only once verification email sending is configured |

## 6. Remaining founder decisions

1. **Final visual acceptance** of the whole website, including the hero (D11)
   and the new section designs. Then explicit authorization for the release.
2. **Earlier approved copy that the brief no longer includes, now off the
   page.** Confirm its retirement: the old WHO cards; WHAT ("Imagine a better
   kind of social media.", the three commitments); the old HOW titles,
   bodies and the five screen callouts; the PILOT band intro ("Help shape the
   future of Splitpost." and its three paragraphs); the old INVITATION
   ("Let's build a better kind of social media.", the three "Better for…"
   lines, "Everyone deserves a split.", "Be part of the beginning."); **the
   founder sign-off with photo** (recommend bringing it back under the
   invitation if you want a personal close); the /join "See how Splitpost
   works" draft card and the old /join intro.
3. **Earlier approved disclosures kept beside the new copy:** the vision
   disclosure under WHERE, the short disclosure under the invitation CTA and
   the full "What you should know" list (in the invitation and on /join).
   Recommend keeping all three.
4. **Call-to-action label while registration is closed.** Every waitlist
   button keeps reading "Waitlist Opens Soon" until the form is switched on
   (the existing safeguard), then "Join the Waitlist" as approved. On /join
   the approved headline now leads, and "The Waitlist Opens Soon" moves into
   the not-open notice.
5. **Use-case photography:** approve the three photos (or supply your own).
6. **HOW screens:** they come from the current app build with sample data.
   If you want them from the accepted staging build specifically, they need
   to be captured there (with test data only).

## 7. Previews

Desktop 1440 px and mobile 390 x 844, device scale factor 2, from a local
production site build (`npm run build:site`, `vite preview`); /join and the
confirmations from the test harness with the form switched on (test values,
nothing sent). In `previews/`:

* `hero-desktop.png`, `hero-mobile.png` (first screen)
* `who-*`, `where-*`, `use-cases-*`, `how-*`, `account-*`, `invitation-*` (`.jpg`)
* `full-desktop.jpg`, `full-mobile.jpg`, and their `-partN.jpg` splits (at most 7,500 px tall each); `how-*-partN.jpg` likewise
* `join-desktop.png`, `join-mobile.png` (full page)
* `confirm-submitted-*.png` ("One more step."), `confirm-verified-*.png` ("You're on the list!")
