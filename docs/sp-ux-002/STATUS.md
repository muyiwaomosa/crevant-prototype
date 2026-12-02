# SP-UX-002 implementation status

Updated: Dec 3, 2026 (delegated authority, founder away). Production unchanged:
`main` e302159, rewards paused, unified economy off, ads off, registration closed.

## Branches

| Package | Branch | State |
|---|---|---|
| Package A (UX-34, 35, 38 grid, 39, repost copy) + UX-46 | `claude/sp-ux-002-ui` | Done, in impl |
| Six-stop tour (UX-30/31) | `claude/sp-ux-002-tour` | Done, in impl |
| UX-41 live Connection Points | `claude/sp-ux-002-points` | Done, in impl |
| Default cover option A (UX-37) | `claude/sp-ux-002-cover` | Done, in impl |
| M5 pilot economy configuration (20261231800000) | `claude/sp-ux-002-m5` | Done, in impl |
| Test and tooling fixes (CI port flake, verify version check, screenshots) | `claude/sp-ux-002-maint` | Done, in impl |
| M4 Home feed, UX-43, UX-44 (20261231700000) | `claude/sp-ux-002-m4` | Done; integrating |
| M6b Post Connection Score (20261231910000, switch off) | `claude/sp-ux-002-m6b` | Done; integrating |
| UX-47 ads lifecycle A+B (20261231920000, ads off) | `claude/sp-ux-002-ads` | Done; integrating |
| M6 Discover affinity and controls (20261231900000, switch off) | `claude/sp-ux-002-m6` | In progress |
| Integration | `claude/sp-ux-002-impl` | In progress (full suite on a fresh local stack) |

## Next

1. Finish M6; integrate; full suite including restore drill and recovery exercise.
2. Prepare migration-only PRs to `main` (database changes do not change the live app) and the frontend PR; both wait for the founder.
3. Staging: frontend can move to the integrated build; hosted staging database applies need the founder's environment approval (DD-08).

## Schedule

Dec 8 integrated verification on local stacks: on track. Hosted staging database
verification depends on the founder's return (environment approval). Dec 17 to 19
acceptance and Dec 23 launch: no new risk from implementation; policy and counsel
items remain the critical path.

See DELEGATED-DECISIONS.md for decisions taken and those reserved.
