# tx-0.3 on Staging: load, activate, roll back

Founder steps for the approved content taxonomy tx-0.3 (03-TAXONOMY.md, Migration; 07-TRACEABILITY AC-5-1 to AC-5-4). Staging first, Production only after Staging acceptance. Before you start, tx-0.2 must be the active version on Staging. Every step below is rehearsed on a throwaway database by `scripts/db/taxonomy-v03-load-test.sh`, using the same files. The seed itself is checked by `scripts/taxonomy-tx03.test.mjs`.

## 1. Load tx-0.3 as a draft (SQL editor, as owner)

On your machine, from the repository root:

```
node scripts/taxonomy/load.mjs --sql --reason "SP-UX-002 v1.3: tx-0.3 approved (decision 7)" docs/sp-ux-002/v1.3/taxonomy > tx-0.3.sql
```

Paste the single statement in `tx-0.3.sql` into the Staging SQL editor and run it. It returns the new draft version id. Members can't see a draft. Check it:

```sql
select v.id, v.release, v.status,
       count(*) filter (where n.kind = 'interest') as interests,       -- 22
       count(*) filter (where n.kind = 'topic') as topics,             -- 257
       count(*) filter (where n.kind = 'topic' and n.status = 'deprecated') as deprecated  -- 3
from taxonomy.versions v join taxonomy.nodes n on n.version_id = v.id
where v.release = 'tx-0.3' group by v.id;
```

## 2. Make the activation copy (SQL editor, as owner)

The seed marks the 176 new topics as `proposed`, but the label check, My Interests and search only accept `active` topics. Paste and run the whole of `scripts/db/taxonomy-tx03-activation-copy.sql`. It changes only the tx-0.3 draft, makes those topics active and records each change with its reason. Expect the notice `176 proposed topics made active; 254 topics active, 3 deprecated`. Running it a second time changes nothing.

## 3. Activate (as the founder, as for tx-0.2)

```sql
select public.app_founder_taxonomy_activate(<tx-0.3 version id>, 'SP-UX-002 v1.3: tx-0.3 approved (decision 7)');
select * from public.app_founder_taxonomy_versions();   -- tx-0.3 active, tx-0.2 retired
```

Activation is refused if tx-0.3 is missing any tx-0.2 id, and it rewrites no posts, labels or interests. With `ux13_discover` on, searching "soccer" in Discover finds Football (Soccer), and "motivation" finds Mindset & resilience.

## Roll back to tx-0.2 (SQL editor, as owner)

Paste and run `scripts/db/taxonomy-rollback-to-tx02.sql`. It makes the stored tx-0.2 active again and retires tx-0.3, using the same lock and records as a normal activation. The script refuses to run unless tx-0.3 is active. It doesn't touch any post, label or interest. Labels and interests that use tx-0.3-only topics keep their ids. They are hidden while tx-0.2 is active and show again when tx-0.3 returns.

`app_founder_taxonomy_activate` can't do this step. It only activates a draft, the stored tx-0.2 is retired, and tx-0.2 can't be loaded a second time (`release_exists`).

To return to tx-0.3 after a rollback, paste and run `scripts/db/taxonomy-roll-forward-to-tx03.sql`. It makes the stored tx-0.3, with its activation copy, active again. Don't repeat steps 1 to 3: a release name can only be loaded once.

## Retired topics members already hold (founder decision, December 10)

Deprecated topics stay in members' stored interests and still read back, marked as retired with their replacements. My Interests shows each one selected and marked "No longer offered", with its replacement where tx-0.3 names one. Saving other changes keeps it. It's removed only when the member removes it (taps it) or picks its replacement. Choosing "All of" its category again also replaces it. A member can't choose a deprecated topic they don't already hold (`invalid_interest`), and a deprecated topic can't be used for a new post label.

While tx-0.2 is active again after a rollback, members can't see their tx-0.3-only interests, so a save keeps them. They show again after the roll forward.
