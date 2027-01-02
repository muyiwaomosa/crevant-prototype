# Website redesign: final approved messaging, traceability and open items

Public website only (`src/public`, served by the `site` build). This
implements the founder's final website brief (approved Nov 29) on top of the
recovered UX-004-01 work (PR #152, whose files never reached `main`) and the
redesigned hero. No member app (`src/app/**`), database, migration, Edge
Function, waitlist architecture, form field, consent, age check,
verification mechanism, auth, economic rule or workflow change.

**Merging to `main` publishes the public site.** PR #162 was merged by the
founder on Nov 29 (`085bab3`); the release preparation that follows it is on
`claude/website-release-prep`, and merging that also updates the live site.
Website publication, waitlist activation and external member access are
separate release decisions. The claims register is
`docs/design/website/CLAIMS-REGISTER.md`.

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
| 9 INVITATION | Founder sign-off and photo (restored, earlier approved wording) | `invitation.signOff` | `sections/Invitation.tsx` | same |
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
They come from the current app build (checked against `main` at `280d63d`;
section 9).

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
  which is not made here. **Deferred** by the founder (Nov 29, decision 7).
* The Production readiness of the waitlist (email sending, origins, notice,
  external access) is in `docs/WAITLIST-PRODUCTION-READINESS.md`.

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

## 6. Founder decisions of Nov 29 (release preparation), as implemented

| # | Decision | Implemented |
|---|---|---|
| 1 | Retire the previous WHO cards, old HOW callouts and old waitlist introduction | Retired (none are on the page) |
| 2 | Retire the standalone WHAT section, with a traceability check | Retired; check in section 8 |
| 3 | Restore the founder sign-off and photo beneath the final invitation, with the existing approved wording | Restored: "Muyiwa Omosa, Founder of Splitpost" with `/media/landing/founder.jpg`, after the call to action and its disclosure, before the pilot list (tested) |
| 4 | Preserve all existing pilot disclosures | All kept: the hero small print, the vision disclosure under WHERE, the Earn disclosure, the invitation disclosure, the full "What you should know" list (homepage and /join), /join's disclosure, the form's own notes |
| 5 | Keep the current-build app screenshots if they show the latest accepted member experience and no private data | Checked; section 9 |
| 6 | Keep the status-aware waitlist button | Kept: "Waitlist Opens Soon" while the form is off, "Join the Waitlist" once it is on |
| 7 | Defer a separate already-verified state | Deferred; BL-009 unchanged (section 4) |
| 8 | Remove the preview images from the release changes, keep them for review | Removed from `main` by a normal commit on `claude/website-release-prep` (PR #162 had merged them); kept on the records branch `claude/website-design-records` (not to be merged) under `docs/design/website/previews/` |

Earlier decisions still open: final visual acceptance of the whole site and
the release authorization; approval of the three use-case photos. The
earlier approved copy that the brief no longer includes (old PILOT intro, old
invitation copy, the WHAT section, the /join "See how Splitpost works" draft
card) is retired with decisions 1 and 2.

## 7. Previews (design records)

Not part of the release changes. On the branch
[`claude/website-design-records`](https://github.com/muyiwaomosa/crevant-prototype/tree/claude/website-design-records/docs/design/website/previews)
(based on this PR's branch, previews only, never merged), in
`docs/design/website/previews/`: desktop 1440 px and mobile 390 x 844 at
device scale factor 2, from a local production site build; /join and the
confirmations from the test harness with the form switched on (test values,
nothing sent).

* `hero-desktop.png`, `hero-mobile.png` (first screen)
* `who-*`, `where-*`, `use-cases-*`, `how-*`, `account-*`, `invitation-*` (`.jpg`)
* `full-desktop.jpg`, `full-mobile.jpg`, and their `-partN.jpg` splits (at most 7,500 px tall each); `how-*-partN.jpg` likewise
* `join-desktop.png`, `join-mobile.png` (full page)
* `confirm-submitted-*.png` ("One more step."), `confirm-verified-*.png` ("You're on the list!")

## 8. WHAT traceability check (decision 2)

Each substantive commitment of the retired WHAT section (SP-BRAND-002), and
where the new approved copy or a retained disclosure still carries it. No
copy was added.

| Retired WHAT wording | Carried by (approved copy, verbatim) | Result |
|---|---|---|
| "A place where creators can spend less time chasing algorithms and more time creating something valuable." | WHO: "Your value shouldn't be determined by an algorithm."; WHERE: "…instead of depending on the hope that your next post goes viral." | Carried |
| "Where the people who choose to follow you can easily find your content." | HOW 02: "Following someone should mean something. Splitpost makes eligible posts available in followers' Home feeds…" | Carried |
| "Where building an audience can become the foundation for building a sustainable business." | WHERE: "Work towards building a sustainable business around what you love…"; HOW 03 title "Build something more than a following." | Carried |
| "Where supporting your favourite creators means more than giving them another view." | HOW 04: "Your support is worth more than a like." | Carried |
| "A place where your time, your talent and your contributions matter." | WHERE: "Make your time online more meaningful."; HOW 04: "…helping you see the difference you're making…" | Carried in substance |
| "That's the future we're building at Splitpost." / "A social network where success is something we can share." | WHERE: "That's the future we're building with Splitpost."; "Grow together. Benefit together."; "…the more value we create for one another, the more opportunities we have to grow together." | Carried |
| Commitment "Meaningful connections: People before algorithms." | WHO headline (algorithm); HOW 02; ONE ACCOUNT body | Carried in substance; the line "People before algorithms." is **not carried** |
| Commitment "Sustainable growth: Relationships before virality." | WHERE: "Build a community, not just a following." and "…instead of depending on the hope that your next post goes viral." | Carried in substance; the line "Relationships before virality." is **not carried** |
| Commitment "Shared success: Recognize those who contribute." | HOW 04: "Splitpost recognizes eligible contributions through Connection Points…"; WHERE: "Grow together. Benefit together." | Carried in substance; the line "Recognize those who contribute." is **not carried** |
| The heading "Our three commitments" (the three as a named set) | Nothing | **Not carried**: there is no named list of platform commitments on the page |
| Disclosure "This is our long-term vision, not a promise of income during the pilot." | Retained verbatim under WHERE | Carried |

**Result:** every substantive commitment is still on the page in the
approved WHO, WHERE and HOW copy, and the vision disclosure is kept
verbatim. What is gone is the named "three commitments" set and its three
short lines. The founder may decide whether that set should return.
Nothing was added.

## 9. App screenshot check (decision 5)

* **Build.** The five screens were captured from this branch's code. After
  rebasing on `main` at `280d63d` (which includes #159, #161 and #163), they
  were captured again with the same harness and compared pixel by pixel with
  the committed ones: **identical on all five**. So they show the current
  member app, including the latest goal wording. #163 changed only the
  under-review and welcome sentences, which none of the five screens show.
* **Official account.** None of the five screens shows the official
  `@splitpost` account or its welcome post. The Home screen shows a member's
  feed with the welcome post already dismissed, which the app allows. The
  badge, visual welcome and Follow-only actions (#159, #161) are therefore
  not pictured, and nothing pictured contradicts them.
* **Data.** Only fictional sample people (Clara Bennett, Amira Haddad, Daniel
  Mensah, Leah Park, George Adams; the viewer "Maya Chen") with the licensed
  stock photos of the asset register. Amounts are simulated and marked
  "Simulated" in the app, and each screen is captioned "illustrative sample
  people and data. Amounts are simulated." No member, pilot, staging or
  Production data, email address or account identifier appears.

## 10. Homepage rebuild (founder decisions of Dec 29)

This section supersedes sections 1 to 9 wherever they describe the homepage's
sections, copy or pictures. `/join`, the confirmation pages, the pilot
disclosures and the claims checker are unchanged. Draft reviewed by the
founder as a private artifact (not in this repository) and approved with
"Ready to build".

| # | Decision (founder, Dec 29) | How it is implemented |
|---|---|---|
| H1 | Framework Hook, Why, Who, Where, How | Sections `hero`, `why`, `who`, `where`, `how`, then `invitation`; each ends with a bridge line, and soft waves join them (`ui/Story.tsx`) |
| H2 | Hook: "Content creation feels like a job. It's time it paid like one." | `HOMEPAGE_COPY.hero`, repeated as the invitation headline |
| H3 | Problem: "You work like a professional. You're paid like it's a hobby." | `HOMEPAGE_COPY.why`, three beats: the algorithm (starting "You earned your followers. An algorithm decides if they see you."), the pyramid, reactions |
| H4 | Creators only: supporters and fans sharing in revenue left out | Not on the page; a test checks there is no fan or supporter revenue wording |
| H5 | Pyramid wording: "It works like a pyramid scheme" (the founder's choice, not "It's a pyramid scheme") | The pyramid beat's punch line; a test checks the stronger form never appears. Counsel review item (section 5) |
| H6 | Reactions: views plus coin pictures, no amounts | Illustrative 2.1K views versus 1.4M views, coins drawn, words "Earns nothing" and "Takes the earnings", labelled as illustrative |
| H7 | 50:50 replaces the provisional allocation as the public long-term vision | WHERE shows "50:50" and "Our long-term plan: when Splitpost earns from your content, we'll split it 50:50 with you." with the pilot disclosure under it. Public copy only: the points engine, reward economics and every switch are unchanged, and the engine still models the earlier allocation. Reconciling them is a separate founder decision |
| H8 | AI-generated photos of fictional, diverse people | Five photos (Who and the reaction comparison), balanced by gender, age and background; labelled on the page and in the footer; never presented as members |
| H9 | Pictures hosted in a public Supabase Storage bucket, not the repository | `landing/media.ts` (register with SHA-256), bucket `site-media/v1` in the Production and Staging projects, forwarded by `vercel.json`; see `SITE-MEDIA.md` |

Founder-locked exceptions to the claims checker (counsel review pending):
"A few creators get paid." (describes other platforms) and "Millions more
give their work away, told that if they just keep posting, they could be
next." (no statistic intended). Both are listed in `FOUNDER_LOCKED_EXCEPTIONS`
and the checker still flags them.

Hosting (H9) without loosening any safeguard: the site requests its pictures
from itself (`/media/site/v1/<file>.webp`), and `vercel.json` forwards exactly
that path to the public `site-media` bucket of one project per host:
`www.splitpost.ca` to the Production (waitlist) project, Previews to Staging,
`app.splitpost.ca` to neither. The security headers are unchanged
(`img-src 'self'`), and the public bundle still names no Supabase address
except the waitlist function (`scripts/check-site-bundle.mjs` unchanged).

## 11. Pictures for both sides of the brain (founder request and approval, Dec 29)

- **The frustration** under "You already do the work.": a creator at her desk late at night, camera and ring light off, tired and deflated (`frustrated`).
- **WHY is "Why Splitpost"**, no longer "The problem". Under its headline, a creator carefully setting up his studio, working like a professional (`hustle`).
- **WHO's first card is "Community builders"** (was "Teachers and leaders", which narrowed the audience).
- **WHERE**: two creators of different generations celebrating together (`together`), for credit and sharing the success.
- **Footer**: the logo's turquoise (`sp-secondary`, #a8d9cf) with dark text, replacing the royal blue. It appears on every public page.

All three are AI-generated photographs of fictional people under the same rules as section 10 (no text, logos or real people; the page notice says so). They are added to `site-media/v1` (6 new files, 20 in all); the 14 existing files are unchanged.

## 12. New homepage copy: a career people can plan for (founder, Jan 2, 2027)

The founder supplied the full homepage copy. It replaces the words of sections 10 and 11; their rules on photos, hosting and amounts still hold. The message: content creation can be a career people can plan for, and what Splitpost stands against is unpredictability.

| Part | On the page |
| --- | --- |
| Hook | "Tired of posting and hoping?" with "You shouldn't have to go viral to make a living. Splitpost is building a more predictable way to reach your followers, earn from your content and go full-time." under it: the founder asked for a short, strong, memorable hook after seeing the longer first version ("You want to create full-time. But can you afford to?"). The "Split 50:50, share what it earns" label came off the phone: revenue sharing is a long-term vision |
| Why | Four beats (reach, income, losing what you built, originality). The pyramid beat is gone, and with it H5 and its counsel item |
| Who | Six creators, named by what they struggle with |
| Where | Four promises, then how the income adds up (founder direction after seeing the page, Jan 2): recurring support from members and supporters is the foundation, and the 50/50 ad split is a smaller supplement on top, then the founder's goal ("Our goal is to help generate sustainable PAY for content creators who have something valuable to SAY."). Both are the long-term vision, with the disclosure right under them |
| How | Seven steps. Memberships do not exist yet, so that step always carries a visible "Planned" label; its drawing shows no amounts |
| Creator Protection (new) | Four commitments the app already keeps (notices with a reason, one appeal per notice, restoring what an overturned decision removed), with a link to the Community Standards in the app |
| Invitation | "What would you create if you could do it full-time?" |

Kept from before: the line that followers choose when they open the app, the app screen and photo notices, the pilot disclosures and the founder's sign-off.

Founder-locked exceptions are now five exact sentences, listed in `FOUNDER_LOCKED_EXCEPTIONS`: "You shouldn't have to go viral to make a living." (the hook), "You earn an income you can't plan around." (other platforms today), "50% for creators.", "50% for Splitpost." (the long-term vision) and "Your post doesn't need to go viral to earn its place there." (the Home feed). No check was loosened. Counsel review is still pending.

The public bundle check now allows a second exact member app address, `https://app.splitpost.ca/community-standards`. Any other path, query or host is still refused.

Not decided, so not on the page: the Full-Time Calculator, a new tagline (the footer keeps "Every Post. A Better Split.") and a separate Creator Protection Commitment document.

Colour (founder, Jan 2, 2027): the navy background of WHERE was too dark. WHERE is now soft blue with white cards, and the two other navy cards (the WHY closing statement and one WHO card) are royal blue and coral.
