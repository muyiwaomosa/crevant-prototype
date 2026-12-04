## Summary

<!-- What changes, and why. -->

## Production compatibility (docs/RELEASE-GOVERNANCE.md)

Merging to main deploys the member frontend to member Production, whatever migrations it has.

- [ ] The frontend works on member Production as deployed (`config/member-production-schema.json`), or degrades when a newer migration is missing, with a test for that absence
- [ ] Every call ahead of member Production is in `config/rpc-ahead-of-production.json` with its migration, fallback and test (CI: static RPC guard)
- [ ] No link, tab or button leads to a page that says something isn't available, and no form field is dropped by the database (CI: Production compatibility)
- [ ] Migrations keep the deployed frontend working: nothing it calls is dropped, renamed or given a new required argument
- [ ] If this records a member Production apply: `appliedThrough` is updated and the stale allowlist entries are removed

## Integrated acceptance (definition of done, docs/RELEASE-GOVERNANCE.md)

- [ ] If this touches authentication, points, publishing, relationships, discovery, advertising or financial records: the journey has end to end evidence against a real backend (CI browser journey, database acceptance in CI, or a recorded hosted staging run), named here. Mocks and demo mode don't count.
