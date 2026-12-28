# SP-UX-002 v1.3 on member Production: your one SQL step

**Authorized December 10, 2026** (exceptions E1 to E3; request in [13-PRODUCTION-AUTHORIZATION-REQUEST.md](../13-PRODUCTION-AUTHORIZATION-REQUEST.md)). Run it only after the database apply has finished and the read-only diagnostic has passed.

| File | What it does | Who runs it |
|---|---|---|
| `01-production-v13-activate-ab.sql` | Loads, copies and activates taxonomy tx-0.3; schedules the two Home jobs (measurement 05:23, daily protection check 05:47); turns on the seven Group A and B switches with the reason recorded; proves the result | You, once, in the member Production SQL editor |

One statement (a single do block, the Gate 4 lesson of December 9): it does everything or nothing, however the editor sends it. It refuses, changing nothing, unless it is member Production (identity marker), you are the connection owner, there is exactly one launch founder, the four released v1.3 migrations are recorded, pg_cron is present, Groups C and D are off, and tx-0.2 or tx-0.3 is active. Running it a second time changes nothing.

It never touches Groups C and D (`ux13_home_suggestions`, `feedback_recognition`, `community_champions`), any other switch, any point rule, reward setting, launch or media setting, or any member's data. The tx-0.3 statement inside it is the exact loader output, checked by `node scripts/db/staging-v13-founder-sql.mjs --check`. Rehearsed on a throwaway database shaped like member Production by `scripts/db/production-v13-founder-test.sh`, part of `scripts/db/test.sh`.

**To run:** Supabase dashboard, the member Production project, SQL Editor, New query. Open the file from the repository (branch `main`), copy all of it, paste, Run. The result is one row, `production_v13_ab_activation`. Send it to Claude.

**To undo:** turn the seven switches off in Control Center (members see today's experience at once). tx-0.3 back to tx-0.2 only if topic data itself is wrong: `scripts/db/taxonomy-rollback-to-tx02.sql`.
