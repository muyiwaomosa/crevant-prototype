# SP-UX-002 acceptance corrections (UX-48 to UX-51)

Dec 2, 2026. Prepared under delegated implementation authority; nothing here is
a founder approval. One consolidated correction release, held for the founder's
merge. Merging to `main` deploys the member frontend to app.splitpost.ca.

## What this release changes

| Finding | Change | Production effect on merge |
|---|---|---|
| UX-48 Connection Points | No code change. Root cause: rewards are paused on member Production (D15). **Superseded by the revised loyalty strategy (founder decision, Dec 3):** gam2-v1 is not resumed; immediate, server-confirmed points recognition carries into the SP-MVP-EXT-001 loyalty model. `UX-48-POINTS-ACTIVATION.md` is kept for reference only | None |
| UX-49 Home filters | All / Following / My Clique strip removed; Home always shows the relationship feed (`app_home_feed_page`, default) with own posts excluded, reposts deduplicated and the Clique avatar strip and catch up kept. No replacement navigation | Visible |
| UX-50 Profile cover | Cobalt Signature profile header (cover, overlapping picture, identity, counts, actions, tabs). Four gaps fixed that only show with covers on: the cover removal notice, moderator Remove cover, the Control Center label, the picture covering the cover button. `UX-50-COVERS.md` | Header visible now with the default split line cover. Cover upload stays hidden: `profile_covers` stays off until Member Privacy Notice 1.1 is approved, published and required |
| UX-51 Profile duplicates | Insights, Help & Getting Started and Settings rows removed from Profile. Insights and Settings stay in the header for every member type; Help is the first entry in Settings; Sign out stays last | Visible |
| Governance | `appliedThrough` set to 20261231920000 after G3; the nine allowlist entries G3 resolved are removed; the eleven held-migration entries stay | None (CI only) |

No migration, Edge Function, switch, setting or policy changes in this release.

## Reconciliation with the approved requirements, and why acceptance missed them

| Finding | Approved requirement | Why earlier acceptance did not catch it |
|---|---|---|
| UX-48 | Live points with immediate +N CP feedback (UX-41); the 24 hour Clique wait gates only the ×5 multiplier | Every journey and staging check ran with rewards on. Production runs with rewards paused by decision D15, and no check asked whether the founder could experience the journey in the Production configuration. The feature was verified; the founder's access to it was not planned |
| UX-49 | Relationship feed with Clique access (M4, UX-43) | The strip was built and tested as part of M4. Tests confirmed the filters worked, not whether Home stayed simple. Acceptance criteria measured function, not navigation load |
| UX-50 | Profile cover with upload, reposition, replace and remove (SP-UX-001) | Covers shipped behind `profile_covers`, created off pending the privacy notice. Release records counted "built, switch off" as delivered. A deployed but inaccessible capability was treated as accepted; it is now reported as not accepted until activated |
| UX-51 | Insights and Settings in the header (UX-01 relocation) | When the header icons were added, the older Profile rows were kept as a fallback and no check looked for duplicated destinations |

Lesson recorded: acceptance evidence must be gathered in the Production
configuration (switches and pauses as they are), and a capability behind an off
switch is reported as "not yet accepted", with its activation dependency named.

## Verification

- tsc clean; vitest 1361 passed, 3 skipped, plus 21 new cover tests; node --test 324.
- Guards and the static RPC guard pass (208 functions, 11 ahead of Production, all held migrations).
- Production compatibility sweep at 20261231920000: 136 of 136.
- Journeys: social 116, cover 28, relationships 48, home-reposts 47, tour-boost 74, ux-baseline 56, registration 44, intelligence 24, moderation 35, governance 34, auth 54, stakeholder-creator 74.
- Signature harness 360 to 1440: all pass with axe clean and no sideways scroll.
- UX-48 demo on a local stack at Production's migrations through 20261231920000: 33 of 33.
