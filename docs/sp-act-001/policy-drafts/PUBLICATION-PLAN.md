# SP-ACT-001 policy drafts: publication plan

**Status: plan only.** Publication is reserved to the founder (`docs/sp-act-001/DECISIONS.md`, delivery and authority). It follows `docs/policies/PUBLISHING.md` ("A later version") and `docs/RELEASE-GOVERNANCE.md` rule 6.

Versions to publish: Terms **1.1-interim**, Privacy Notice **1.3-interim**, Community Standards **1.0-interim** (unchanged), Rewards Rules **1.4-interim**.

## When

Publish **before** either of these is active on member Production, because the texts disclose them:

* registration funnel events (R1.8, Release 1), and
* the first sample creator post (the 132 initial posts, Release 2).

If Release 1 ships first, either publish the Privacy Notice change with it, or keep funnel event recording off in Production until publication (founder decision, below).

## 1. The publication PR (reviewed, before the sitting)

1. Founder approves the three drafts (with any edits).
2. Archive the current texts, unchanged:
   * `docs/policies/interim-1.0/archive/TERMS-OF-SERVICE-1.0-interim.md`
   * `docs/policies/interim-1.0/archive/MEMBER-PRIVACY-NOTICE-1.2-interim.md`
   * `docs/policies/interim-1.0/archive/REWARDS-RULES-1.3-interim.md`
3. Copy the approved drafts over `docs/policies/interim-1.0/TERMS-OF-SERVICE.md`, `MEMBER-PRIVACY-NOTICE.md` and `REWARDS-RULES.md`. The paths in `src/public/policies/registry.ts` and `approved.ts` stay the same.
4. Replace every `[to be set on publication]` (three headers and Privacy section 11) with the publication date. `grep -rn "to be set on publication" docs/policies/interim-1.0` must find nothing. **The app's placeholder check (`UNFILLED_PLACEHOLDERS`) does not catch this wording**, so this grep is the guard; adding the pattern to `registry.ts` in the same PR is a cheap extra.
5. Update the record: `docs/policies/interim-1.0/README.md` section 1; the `versions_match` literal in `docs/policies/PUBLISHING.md`; the version expectations in `src/public/policies/policies.test.tsx` and `src/public/auth/auth-pages.test.tsx`. If the "Serve the required policy version" safeguard (R1.9) is merged, add the new versions and the three archived texts to its map.
6. Merge only when the sitting below can follow the deploy the same day. If it can't, don't merge (rule 6).

## 2. The sitting (one session, minutes apart)

1. **Deploy** `main` to `app.splitpost.ca`.
2. **Verify live:** `/terms`, `/member-privacy` and `/rewards-rules` show 1.1-interim, 1.3-interim and 1.4-interim with the publication date; `/community-standards` still shows 1.0-interim.
3. **Check** (read-only, SQL Editor, `brfdqkondnnzsguailcc`):

   ```sql
   select ops.required_policies() as required_now,
          ops.required_policies() = '{"terms":"1.1-interim","privacy":"1.3-interim","standards":"1.0-interim","rewards":"1.4-interim"}'::jsonb as versions_match;
   ```

   `versions_match` is false here: this is the window. Go straight on.
4. **Require them** (arguments: Terms, Privacy, Standards, Rewards):

   ```sql
   select ops.set_policy_requirements('founder', '1.1-interim', '1.3-interim', '1.0-interim', '1.4-interim', 'SP-ACT-001: sample creators, registration steps, pilot disclosure');
   ```

5. **Check again:** the query in step 3 returns `versions_match = true`. The member `check` workflow's check 045 reports the new required versions.
6. **Confirm both paths:** a test member signing in sees **Updated Splitpost policies** listing the Terms, Privacy Notice and Rewards Rules with their "What changed" bullets, and can accept; `/register/<code>` in a private window shows the four links with the new versions.

**If step 4 can't run within minutes:** roll back the deploy to the previous build in the same sitting, so `versions_match` returns to true with the old versions. Never leave the mismatch to the next day (`docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md`, section 4).

## Who re-accepts

* **Every existing member** sees **Updated Splitpost policies** at their next visit and accepts the Terms, Privacy Notice and Rewards Rules (not the Community Standards, which don't change). Acceptance is recorded with source `in_app` and wording `reaccept-v1`. They can also sign out or delete their account.
* Until a member accepts, their activity earns no points and nothing is owed later (Rewards Rules section 8). Worth a short in-app or email heads-up.
* **New sign-ups** accept the new versions at registration.
* **Sample creator accounts** can't sign in and accept nothing. As built (R2.3, `docs/sp-act-001/SAMPLE-CREATORS.md` section 2), no row is written to `ops.policy_acceptances`, which records a person's own acceptance; the operator record in `ops.sample_actions` (actor, reason, time) serves instead. Sample posts never pass the member gate, as for the official account. No `operator` acceptance source is needed.

## With the safeguard ("Serve the required policy version", BACKLOG; R1.9)

Once R1.9 is live and verified on Production, the app offers whichever version the database requires, served from the archive. Deploy and requirement can then happen in either order with no window, which is why step 1.2 (archiving the current texts) matters: the safeguard serves them. Until R1.9 is verified live, follow rule 6 exactly as above. Even with it, keep doing step 4 in the same sitting: until it runs, members keep accepting the old texts.

## Founder decisions needed

**Resolved December 6** ([DECISIONS.md](../DECISIONS.md)):
1. Texts approved in principle; the final texts come back for one consolidated approval at the sitting.
2. The registration funnel switch turns on in the publication sitting (F6).
3. Already resolved.
4. Sample creators take part in creator qualification like anyone else (F10); Rewards section 9 says so.
5. Section 11 replaced with the no carry over rule (F1).
6. The same rule is added to Terms section 4.

The questions as first asked:

1. **Approve the texts**, including the exact D12 sentence in Rewards "Read this first".
2. **Timing against Release 1:** publish the Privacy Notice before funnel events record anything in Production, or hold funnel recording until publication.
3. **Funnel events and account deletion:** resolved, no decision needed. Funnel events hold no account id, email, device or IP, so a deletion has nothing to unlink; the random id is kept in per-tab session storage and cleared after sign-up (R1.8, tested in `src/public/auth/auth-pages.test.tsx`).
4. **Sample creators and creator qualification:** the drafts say sample creators may show simulated creator earnings (D5) and say nothing about creator qualification goals. The assessment excluded them from qualification; confirm that still holds.
5. **Rewards section 11** still says balances "don't carry over unless new terms that you accept say so". It isn't a promise, but if you want no room for reading it as one, replace it with "end too and don't carry over." (not in the draft, to keep changes minimal).
6. **Terms section 4:** optional, repeat the D12 sentence there too for consistency. Not in the draft.
