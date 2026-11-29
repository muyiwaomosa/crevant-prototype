# Website claims register (L1 to L7)

Founder request of Nov 29 (website release preparation). One row per
flagged claim on the website (PR #162, merged Nov 29). The wording is the founder-approved
copy from `src/public/landing/copy.ts`, quoted exactly. **No copy was
changed.** Kinds: **Existing** (the pilot app does this today), **Future**
(designed, not live: real money is never paid during the pilot) and
**Aspiration** (a hoped-for outcome, not a feature).

The claims checker (`src/public/landing/claims.ts`) is unchanged. L1 to L3
are the only sentences on the page it flags. Each is an exact-match exception
in `FOUNDER_LOCKED_EXCEPTIONS`, marked "counsel review pending", and tested.

## L1. Advertising revenue of platforms (WHY, BR-001)

* **Wording:** "Together, you generate the attention that platforms turn into billions in advertising revenue."
* **Evidence:** the companies' own filings, listed with links and access dates in `docs/design/brand/SP-BRAND-004.md`. Meta's FY2024 Form 10-K reports advertising of $160,633 million. Alphabet's FY2024 Form 10-K reports YouTube ads of $36,147 million. Snap's FY2024 10-K reports total revenue of $5,361 million, substantially all advertising. **Not verified by a person:** the figures came from searches restricted to sec.gov and the companies' investor sites, and the filed pages could not be opened in this environment.
* **Kind:** a statement about other platforms today. It makes no Splitpost claim.
* **Disclosure:** none applies (it promises nothing). The page names no company.
* **Outstanding:** a person opens the Meta and Alphabet 10-K links and confirms the lines. Counsel confirms that citing them supports "billions in advertising revenue" without naming companies.

## L2. Revenue share in Create (HOW 03)

* **Wording:** "Understand how your content performs, how your community grows and how your efforts contribute towards qualifying for a share of eligible revenue."
* **Evidence:**
  * Insights exist: `src/app/insights.tsx` (Your Insights: reach kept apart from availability, content, audience, connection).
  * The creator goals and qualification exist: migrations `20261217000000_progression.sql` and `20261218000000_progression_rules.sql`; `src/app/progression.tsx`; My Split.
  * The share of eligible revenue is simulated only: `docs/REWARDS.md`; `docs/ADVERTISING.md`, Economics.
* **Kind:** the insights and goals are **Existing**. "a share of eligible revenue" is **Future**: the pilot computes simulated amounts only.
* **Disclosure:** under the Earn step (HOW 05), and in the pilot list: "During the pilot, all earnings are simulated. Connection Points are not money and have no cash value. Future financial rewards are subject to eligibility, qualification and applicable programme rules." The full list sits in the invitation and on /join, including "All pilot earnings and financial rewards are simulated." and "Earnings are not guaranteed."
* **Outstanding:** counsel: the sentence has no "future" or vision marker, and the nearest disclosure is two steps further down the page. Factual: none.

## L3. Advertising revenue sharing (HOW 05 Earn)

* **Wording:** "Splitpost is designed to share eligible content-associated advertising revenue with qualified creators and supporters."
* **Evidence:**
  * The design is built and enforced in the simulation. Simulated revenue from content-associated advertising is split between the creator share, the fan rewards pool and Splitpost; general feed ads stay with Splitpost (`docs/REWARDS.md`; `docs/ADVERTISING.md`; migrations `20261205000000_rewards.sql`, `20261208000000_advertising.sql`, `sim.split`).
  * Qualification is separate for creators and supporters (`20261217000000`, `20261218000000`).
  * The allocation percentages stay off member and public screens (the claims guard).
* **Kind:** **Future** for real money. The design and the simulation are **Existing**.
* **Disclosure:** directly under it, the Earn disclosure (quoted in L2). The pilot list also includes "Sponsored content is clearly labelled. Advertising and future revenue sharing are being tested during the pilot, and all pilot earnings are simulated."
* **Outstanding:** counsel: "is designed to share" without "future" (the earlier approved wording said "future eligible revenue"). Factual: the Rewards Rules' legal review (`docs/ACCEPTANCE-CHECKLIST.md` L1).

## L4. Earning a split (ONE ACCOUNT)

* **Wording:** "Multiple ways to create value and earn a split."
* **Evidence:** My Split shows a simulated split as a creator and as a supporter, kept apart and locked until that role's goals are met and an eligibility review approves them (`src/app/split.tsx`; `20261217000000`, `20261218000000`).
* **Kind:** the simulated split is **Existing**. A real split is **Future**.
* **Disclosure:** none in the ONE ACCOUNT section itself. The nearest are the Earn disclosure (HOW 05, the section just above) and the hero small print "Invitation-only pilot for adults 18+. All pilot earnings are simulated. Earnings are not guaranteed." The full list follows in the invitation.
* **Outstanding:** counsel: "earn a split" stands without an adjacent disclosure. Factual: none.

## L5. Sustainable business and profession (WHERE, HOW 03 problem)

* **Wording:** "Turn your passion into a profession." / "Work towards building a sustainable business around what you love, instead of depending on the hope that your next post goes viral." / HOW 03 problem: "More followers and more views don't necessarily translate into a sustainable business."
* **Evidence:** none needed for a stated aspiration. The HOW 03 line describes a problem, not a Splitpost outcome.
* **Kind:** **Aspiration** (WHERE). The HOW 03 problem line is a statement about today's platforms.
* **Disclosure:** under WHERE, "This is our long-term vision, not a promise of income during the pilot." The pilot list includes "Earnings are not guaranteed." and "No guaranteed reach, views or earnings."
* **Outstanding:** counsel: whether the aspiration needs anything more than the vision disclosure, such as consumer-protection or earnings-claim rules for creator income. Factual: none.

## L6. Opportunity to share in financial value (WHERE, INVITATION)

* **Wording:** WHERE: "Help others succeed and have an opportunity to share in the financial value you help create." INVITATION: "We're building a world where creativity is valued, connections matter and the people who contribute to the success of content have an opportunity to benefit from it."
* **Evidence:** as L3 (the supporter side of the simulated split and the separate supporter qualification).
* **Kind:** **Future** and **Aspiration** ("an opportunity", "we're building").
* **Disclosure:** WHERE's vision disclosure (L5). The invitation's own line under the call to action: "Invitation-only pilot for adults 18+. All earnings are simulated. No cash is paid during the pilot, and future earnings are not guaranteed." The full pilot list follows directly.
* **Outstanding:** counsel: the opportunity framing of financial benefit for supporters (fans). The counsel package already asks about supporter rewards. Factual: none.

## L7. Posts available in followers' Home feeds (HOW 02 Connect)

* **Wording:** "Following someone should mean something. Splitpost makes eligible posts available in followers' Home feeds and lets you prioritize the people who matter most by adding them to your Clique."
* **Evidence:**
  * Home shows posts from the people you follow, newest first, with no ranking (`docs/SOCIAL-CORE.md`, Feed; `app_feed` "unchanged: Home stays chronological").
  * The Clique row and Clique-first posts: `docs/RELATIONSHIPS.md`; `src/app/pages.tsx`, `CliqueRow`.
  * The app keeps availability and actual views apart: Your Insights says "Being available doesn't mean being seen" and shows "Available" and "Reached" separately (`src/app/insights.tsx`).
  * What makes a post "eligible" was not traced for this register (see Outstanding).
* **Kind:** **Existing**.
* **Disclosure:** the pilot list's "No guaranteed reach, views or earnings." (invitation and /join).
* **Outstanding:** counsel or the founder: confirm that "available in followers' Home feeds" reads as distribution coverage, not as a promise that followers see a post. This is the coverage-versus-consumption distinction the brief asks to keep. Factual: trace and record the exact eligibility exceptions (for example muted, hidden, removed or blocked) before anyone relies on the sentence publicly.
