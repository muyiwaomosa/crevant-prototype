# SP-UX-002 release closure

**Closed Dec 3, 2026 by founder authorization.** Main is reopened for approved
development under `docs/RELEASE-GOVERNANCE.md` (every merge to main deploys the
member frontend to app.splitpost.ca; the static RPC guard and the Production
compatibility sweep stay mandatory).

## Founder acceptance (recorded)

> "I confirm that all ten SP-UX-002 Production founder acceptance checks have
> passed. I authorize the closure of the SP-UX-002 correction release and the
> reopening of main for approved development, subject to our existing release
> governance." Founder, Dec 3, 2026.

## Evidence

| Item | Evidence |
|---|---|
| Database release | G1 staging apply run 46875013657; G2 member check runs 46883436311 and 46884840221 at ba98b99; G3 member Production apply run 46888973655 at ba98b99 (all five migrations through 20261231920000 applied, checks passed, 0 skipped, 5 held) |
| Integrated frontend | PR #193 (merged), compatibility fix PR #194 (merged as dddcfc9), compatibility guard PR #195 (merged as ba98b99) |
| Correction release | PR #196 (UX-48 to UX-51, Production marker 20261231920000, allowlist reconciled), merged Dec 3 14:22 UTC as 271fdf5 |
| PR #196 checks | Before merge: all six jobs success (head a23d7bd, then docs-only 8f9de31). After merge on main 271fdf5: App, Database, Integration, Browser, Production compatibility and Public site all success |
| Production deployment | Vercel splitpost-app deployment for 271fdf5: success at 14:23 UTC (vercel.com/crevant/splitpost-app/9VzJncmaDaXXi3Qk2H77Hj9BwE4A) |
| Founder Production acceptance | All ten checks passed (Dec 3): Home without filter strip with relationship feed, own posts excluded, reposts once, Clique strip; Profile Cobalt Signature header with default cover, no duplicated rows; Insights and Settings in the header; Help first and Sign out last in Settings; own follow lists; points paused, no cover upload, no advertising |

## Finding outcomes

| Finding | Outcome |
|---|---|
| UX-49 Home filter strip removed | **Accepted** (Production, Dec 3) |
| UX-51 Profile duplicated navigation removed | **Accepted** (Production, Dec 3) |
| UX-50 Profile cover and premium profile | **Implemented**: Cobalt Signature header live; cover upload, reposition, replace and remove built and verified locally behind `profile_covers` (off). **Activation and functional acceptance pending** approval, publication and enforcement of Member Privacy Notice 1.1 (`UX-50-COVERS.md`) |
| UX-48 Connection Points | **Superseded** by the revised loyalty strategy under SP-MVP-EXT-001 (founder decision, Dec 3). gam2-v1 not activated. Immediate, server-confirmed points recognition remains a **mandatory** requirement of the revised MVP (loyalty checklist item E3) |

## Production state at closure

Frontend 271fdf5; database through 20261231920000; rewards paused; unified
economy off; advertising off (not approved); registration closed; profile
covers, follow lists for others, profile reposts, Discover affinity, Post
Connection Score and direct messages all off; no new policy published.

## Carried forward

Every outstanding activation requirement from this release is carried into the
revised MVP plan (`docs/sp-mvp-ext-001/07-MVP-IMPLEMENTATION-PLAN.md` section
10) so none is lost through closure.
