# SP-UX-002 delegated decision register

Decisions taken under the founder's delegated implementation authority (Dec 2,
2026). None of these is an explicit founder approval; each is listed with
whether ratification is needed. Founder-reserved decisions are in section 2.

## 1. Delegated decisions

| ID | Date | Area | Decision | Alternatives | Rationale and supporting founder decisions | Risk | Reversible | Evidence | Ratify? |
|---|---|---|---|---|---|---|---|---|---|
| DD-01 | Dec 2 | UX-37 default cover | Option A "Split line" (soft cobalt gradient, one fine split line at the logo's angle) | B Pinstripe, C Badge echo | Cleanest and most minimal; directive section 9 says choose the cleanest minimalist option to continue | Low | Yes (one component) | Preview shots ux37-* | Yes, at return |
| DD-02 | Dec 2 | UX-45 weights | Post score uses fixed weights (2/3/3/5/5) defined in the post-score function, not read from the active rule version | Read `sim.point_rules` | Founder: independent of caps, Clique, rewards configuration (Dec 2) | Low | Yes | post-connection-score.md | No (implements stated direction) |
| DD-03 | Dec 2 | UX-45 build | Built in its own migration M6b behind `post_connection_scores` (off); author-only Insights view built; public card indicator built but hidden by the switch | Fold into M4 | Keeps M4 / Dec 8 stable; public display needs notice v1.1 (reserved) | Low | Yes | Branch claude/sp-ux-002-m6b | Calculation itself awaits founder approval before activation |
| DD-04 | Dec 2 | UX-47 ads | Build A (preview, edit, resume/end, report additions) and B (delivery limit, live-edit lock, status transitions and log) on the existing engine; `adsApproved: false` added to Production config with a check | New ads architecture; A only | Founder: reuse engine, founder-managed only, Production ads off | Low | Yes | Branch claude/sp-ux-002-ads | No (activation reserved) |
| DD-05 | Dec 2 | UX-38 Discover | Affinity rules and member controls built as migration M6 behind `discover_affinity` (off) with Settings controls | Wait for approval before building | Directive section 9: implement within approved principles, isolate ranking changes | Medium (ranking) | Yes (switch) | Branch claude/sp-ux-002-m6 | Rules await founder approval before activation |
| DD-06 | Dec 2 | UX-41 paused wording | Proposed wording kept as the default constants | Other wording | Accurate, concise; changeable in one place | Low | Yes | points branch | Yes, at return |
| DD-07 | Dec 2 | Tour | The six-stop tour ships as the default tour content | Nine stops | Founder asked for short, practical; table provided Dec 1 | Low | Yes | tour branch | Yes, at return |
| DD-08 | Dec 2 | Staging database | M4/M5/M6/M6b/ads migrations verified on local stacks; hosted staging applies wait for the founder's environment approval (workflow gate), migration-only PRs prepared | Bypass the approval | Directive: do not bypass environment approval mechanisms | Low | Yes | — | Founder runs the staging workflow |
| DD-09 | Dec 2 | UX-44 lists | Own Followers/Following lists always available; other members' lists behind `follow_lists_public` (off) until a notice line covers them; server function added to M4 (none existed) | Show all lists now | Directive: no new privacy disclosures without approval; counts already public, lists of who follows whom are new | Low | Yes (switch) | M4 branch | Yes: approve the notice line and switch-on |
| DD-10 | Dec 2 | UX-46 toast | "Your post is live." with View post | Other wording | Concise, accurate | Low | Yes | ui branch | No |
| DD-11 | Dec 3 | UX-41 paused Boost | While points are paused, Boost hides pending rows in Recent contributions; they return with their status when points resume | Show historical pending with a note | Founder: never imply points accumulating while paused | Low | Yes | impl 81ca64c | No |
| DD-12 | Dec 3 | UX-37 cover | Every member gets the same default cover (option A); the per-member colour variation is retired | Keep per-member variants | Cleanest minimalist option | Low | Yes | cover 18c4b36 | With DD-01 |
| DD-13 | Dec 3 | UX-32/40/43 Home | A followed creator's post stays at its own time and is not relabelled or moved when someone you follow reposts it; repost attribution appears only for creators you don't follow | Label and lift on repost | Founder: reposts supplement, never displace or duplicate; one entry per post | Low | Yes | M4 6bca10e, home-reposts journey | No |
| DD-14 | Dec 3 | UX-44 | Profile shows a Following count beside Followers; lists at /app/u/:username/followers and /following | Followers only | Founder asked for both counts clickable | Low | Yes | M4 | No |
| DD-15 | Dec 3 | UX-47 | Control Center label 'Activate' renamed 'Publish'; creative upload from the Control Center not built (dashboard upload remains) | Build upload now | Smallest build; optional C | Low | Yes | ads d03d695 | No |
| DD-16 | Dec 3 | UX-47 safeguard | The new member Production check fails closed while `adsApproved` is false and the ads switch is on. Migration 20261212000000 created that switch **on**, and no release record printed Production's value, so every member workflow (check, plan, apply) stops until the founder switches advertising off in the Control Center. members-workflow-test proves the refusal, then models that founder step (101/0) | Make the switch a warning and fail only on a live campaign | Founder safeguard: keep Production advertising disabled; failing closed is safer than assuming the switch is off | Low (a stopped workflow, never a change) | Yes | impl 97c582e | Yes: first step on return is a check-mode run; switch ads off if it stops |
| DD-17 | Dec 3 | Integration | M4, M5, M6, M6b and ads integrated in timestamp order; ads check renumbered 054 to 057 (054 is Home reposts); one newest-first rollback chain; Home fallback drops own posts by author id; For you shows the server order in one grid when `discover_affinity` is on | Keep tier divider with affinity on | Founder: own posts never on own Home; exploration mixed (FR-01 recommendation) | Low | Yes | impl 3446867 | No |

## 2. Founder-reserved decisions (consolidated)

| ID | Decision | Why reserved | Recommendation | Affected work |
|---|---|---|---|---|
| FR-01 | Discover affinity rules (discover-rules-proposal.md) and exploration layout | Material ranking and privacy change | Approve as proposed; mix exploration posts | M6 (built, switch off) |
| FR-02 | Repost reversal details: settlement boundary; reversal while paused | Economic rule | Literal rule; follow the doc's paused recommendation | M5 (inert flag) |
| FR-03 | UX-45 calculation and public indicator | New public metric; notice line | Approve calculation; author-only at launch | M6b |
| FR-04 | Rules 1.2 / gam2-v2 and notice v1.1 wording, counsel review, publication | Policy publication | Review drafts in policy-drafts/ | Activation |
| FR-05 | Advertising policy texts and Production ads activation | Policy and activation | One founder-managed campaign around Jan 5 | Ads build |
| FR-06 | Production database applies (M4, M5, M6, M6b, ads), frontend release, economic activation, pilot launch | Reserved | Gates as in SP-UX-002 section 6c | All |
| FR-08 | Notice line for other members' Followers/Following lists, and switching `follow_lists_public` on | New disclosure | Add to notice v1.1 with view counts and Reposts | M4 (switch off) |
| FR-07 | UX-42 messaging MVP reconciliation and launch | Scope and privacy | Pilot week 3 or 4 | Messaging package |
