# Production waitlist readiness (BL-009 verification flow)

Founder request of Nov 29 (website release preparation): one checklist of
what the Production waitlist needs before the new website's sign up and
verification messages can work in Production. It records **what already
exists** and **what needs the founder**, with evidence. It doesn't repeat
configuration that is already done.

**Nothing here opens anything.** The Production waitlist stays closed, and
external member registration stays closed. No workflow was run to write
this. Website publication, waitlist activation and external member access
are three separate release decisions.

## Where things are

| | Production | Evidence |
|---|---|---|
| Waitlist project | `splitpost-production` (`hmrliwoychnqrbbydorg`), separate from member Production | `docs/INFRASTRUCTURE.md`; `docs/PRODUCTION-DATABASE.md` |
| Waitlist database | Migrations up to `20261118000000` applied. **`20261223000000` (email verification and the BL-009 handoff) is approved for Production (`supabase/production-migrations.txt`) but not applied:** the last Production database deploy ran on Nov 18 (runs 44207678529, 44208491040, 44212277622), before the migration existed | GitHub Actions history of `deploy-db-production.yml` (read only) |
| `join-waitlist` function | Deployed on the waitlist project and **closed** | Production health run 46186329668 (Nov 28, scheduled): "the function answers and its database login connects", "the site origin is allowed", "the function is closed, as expected" |
| Waitlist switches | Database switch OFF (run 46048561266) and function switch off, Nov 27 | `docs/ACCEPTANCE-CHECKLIST.md` O1 |
| Existing entries | 2 unverified entries from before Nov 20, none since | `docs/ACCEPTANCE-CHECKLIST.md` O1 |
| Which `join-waitlist` version is deployed | **Not known from here.** It answers `closed` to every POST while switched off, so a `verify_email` probe can't tell the BL-009 version (65c2220 or later) from the earlier one | Read-only check: Supabase dashboard, project `hmrliwoychnqrbbydorg`, Edge Functions, `join-waitlist`: the last deployment date (BL-009 was merged Nov 28) |
| `waitlist-bridge` (member Production) | Not approved (`waitlistBridgeFunctionApproved: false`) | `config/member-production.json` |
| Staging | The whole BL-009 flow is deployed on staging (`kpudeppgokpjhvaqrprn`); the staging acceptance (verification email, import, invitation) is in progress | `docs/WAITLIST-HANDOFF.md`, "Staging baseline"; `docs/FOUNDER-ACCEPTANCE-2026-11-28.md` section 6 (branch `claude/bl009-staging-acceptance`) |

## The checklist

Status: **Exists** (done, with evidence), **Founder** (needs the founder),
**Unknown** (can't be seen from here; the read-only check is given).

| # | Item | Status | What exists | What the founder needs to do |
|---|---|---|---|---|
| 1 | `RESEND_API_KEY` on the waitlist project | **Unknown**, probably not set | The Resend domain `mail.splitpost.ca` is verified (staging step B). Staging has its key. Member Production has its own Resend SMTP key (`supabase-members-production`, PB-1 B1). Without a key the function sends nothing and answers `ok` anyway (`index.ts`, `afterJoin`) | Check read-only: Supabase, `hmrliwoychnqrbbydorg`, Edge Functions, **Secrets**. The names are listed and the values hidden. If `RESEND_API_KEY` is absent: create a **separate sending-only** Resend key restricted to `mail.splitpost.ca` for the waitlist project, and set it there. Never reuse the member project's key (`docs/WAITLIST-HANDOFF.md`, Email) |
| 2 | `WAITLIST_VERIFY_ORIGIN` | **Unknown**, probably not set | On staging it is set and verified (the acceptance link opens). The function refuses any value that is not `https` and in `WAITLIST_ALLOWED_ORIGINS`, and logs a config problem (`verification.ts`, `verifyOriginFor`) | Same read-only check. If absent, set it to `https://www.splitpost.ca` (`docs/WAITLIST-HANDOFF.md`, step 4) |
| 3 | Approved sender identity | **Exists** | The sender is fixed in code: `Splitpost <noreply@mail.splitpost.ca>` (`supabase/functions/_shared/email.ts`). Subject: "Confirm your email for the Splitpost waitlist". The email says why it was received, that the link works once and expires in 48 hours, and links `/privacy`. The domain is verified in Resend. Click and open tracking must stay off for the domain (acceptance session, section 2, row 7), since tracking rewrites the link | Nothing, unless counsel's CASL answer (question 23) requires more, such as a mailing address in the footer |
| 4 | Allowed origins | **Exists** | The Production health check confirms the site origin `https://www.splitpost.ca` is allowed (run 46186329668). The repository variable `PRODUCTION_WAITLIST_SITE_ORIGIN` is that origin | Nothing. `WAITLIST_VERIFY_ORIGIN` must be that same origin (item 2). Turnstile's `WAITLIST_ALLOWED_HOSTNAMES` is set only if the function was ever opened. Check it under the same Secrets page before opening |
| 5 | Verification link routing | **Exists** | The link is `<origin>/waitlist/verify#<token>`. The token is after `#`, so it never reaches a server log. The public site serves `/waitlist/verify` (`src/public/PublicApp.tsx`; `vercel.json` sends every path to the app). The page posts the token once, removes it from the address bar, and shows "You're on the list!" only on the server's `verified` | The route is on `main` (the current site and PR #162 both have it), so it is live wherever the public site build is published. Nothing to configure |
| 6 | Privacy notice and consent | **Founder** | Notice 1.0 is approved and live (`src/public/privacy/approved-notice.json`). The build refuses a Production form without the approved version (`scripts/check-waitlist-launch.mjs`). Consent and 18+ are required fields, and the consent stores the notice version. The **notice 1.1 draft** covers the verification email and the BL-009 handoff, and says it must be published **before any verification email is sent** (`docs/PRIVACY-NOTICE-WAITLIST-V1.1-DRAFT.md`). It is in the counsel package and not yet reviewed (`docs/ACCEPTANCE-CHECKLIST.md` L1, 2.1) | Counsel's review and the founder's approval of notice 1.1. Then one reviewed PR (version 1.1 in `approved-notice.json`), the Vercel variable `VITE_PRIVACY_NOTICE_VERSION=1.1`, and the admin **set-notice-version** action on Production |
| 7 | End-to-end registration and verification | **Founder** (staging first) | Covered by tests: `supabase/functions/join-waitlist/handler.test.ts` and `verification.test.ts`, the waitlist Edge runtime checks (`scripts/e2e/waitlist-edge.sh`), the site's form and verification page tests. Staging acceptance step 1 ("the verification email arrives, the link confirms") is in the founder's acceptance session | 1. Finish the staging acceptance (`docs/WAITLIST-HANDOFF.md`, criteria 1 to 7). 2. For Production, approve and run the Production database deploy for `20261223000000` (plan, then apply, then check). 3. Deploy the BL-009 `join-waitlist` to `hmrliwoychnqrbbydorg` (`docs/WAITLIST.md`, step 4) if the dashboard shows an older deployment. 4. A Production smoke test happens only inside an approved opening window |
| 8 | Duplicate registration and expired links | **Exists** | A repeat sign up answers the same `ok` and changes nothing (Edge runtime checks), so nobody can learn who joined. At most 3 verification links per address per 24 hours, and only one open link per unverified entry (`waitlist_api.verification_issue`). A link expires after 48 hours (`expired`, with "Join the waitlist again with the same address to get a new link"). A used link is deleted, and reusing it answers `invalid` ("This link doesn't work… It may have been used already") | Nothing. A separate already-verified message is deferred (decision 7) |
| 9 | Withdrawal and deletion | **Exists** | **Delete on request:** the Production admin workflow's `delete` action, by ID, never typing an email into GitHub (`docs/WAITLIST-OPERATIONS.md`). The deletion address `privacy@splitpost.ca` is shown after sign up. **Retention purge:** the `purge` action, run monthly by hand (no scheduled deletion). With `20261223000000`, deleting an entry also removes its verification link, and a handed-off entry's id goes to `ops.waitlist_withdrawals`, so the member copy and any invitation are removed (`docs/WAITLIST-HANDOFF.md`). The member side doesn't exist in Production yet | Nothing new before opening. Keep the monthly purge reminder (`docs/WAITLIST.md` checklist) |
| 10 | Failure handling | **Exists** | The function answers `ok` even if the email fails, and logs only the fixed note `verification_email_failed`, never the address, link or key. Without a key or origin it skips sending. A wrong origin logs a config problem. Turnstile, rate limit, closed, notice-changed and invalid outcomes each have their own message on the form. The verification page has `invalid`, `expired`, `error` and `closed` states. A daily Production health check emails on failure (`waitlist-health-production.yml`). Emergency close: the admin **close** action, or `scripts/db/emergency-close.sql` | One gap to accept or close: the form says "One more step. … Check your inbox" for every `ok`, including when no email was sent. Items 1 and 2 must be done **before** the form is switched on (website `DECISIONS.md`, section 4). Optionally turn on the daily health run (`PRODUCTION_WAITLIST_HEALTH_ENABLED=true`). It ran on schedule on Nov 27 and 28, so it may already be on |
| 11 | External access controls | **Exists, all closed** | Layered switches: the site form (`VITE_WAITLIST_FORM_ENABLED`, off), the function (`WAITLIST_FUNCTION_ENABLED`, off, and "closed" confirmed by health), the database (`admin_open`, OFF since run 46048561266). Member Production: `invitationsApproved: false`, `waitlistBridgeFunctionApproved: false`, external access closed, sign-ups off (`config/member-production.json`; PB-1 D1). `join-waitlist` never runs on member Production (runtime guard; `docs/FUNCTIONS-DEPLOYMENT.md`) | Nothing now. Opening is its own decision: the Production waitlist (function switch, then `admin_open`, then the site variable) is separate from member registration and invitations (PB-4) |

## Founder actions, in order (none of them opens anything)

1. **Check two secrets, read only:** in the Supabase dashboard, project
   `hmrliwoychnqrbbydorg`, open Edge Functions, then Secrets. Note whether
   `RESEND_API_KEY` and `WAITLIST_VERIFY_ORIGIN` exist (names only). On the
   `join-waitlist` function page, note the last deployment date.
2. **If missing:** create the waitlist project's own sending-only Resend key
   for `mail.splitpost.ca`, and set `RESEND_API_KEY` and
   `WAITLIST_VERIFY_ORIGIN=https://www.splitpost.ca` on that project.
3. **Finish the BL-009 staging acceptance** (already in the acceptance
   session).
4. **Notice 1.1:** counsel's review, then your approval, then the version PR,
   the Vercel variable and set-notice-version.
5. **Approve Production verification emails in code:** since SP-PRODUCT-005A
   (A17), `join-waitlist` sends verification emails only on staging or a local
   stack. On the waitlist Production project it sends none, even with both
   secrets set, until `PRODUCTION_VERIFICATION_EMAILS_APPROVED` in
   `supabase/functions/join-waitlist/verification.ts` is set to `true` in a
   reviewed pull request you approve, and that version is deployed.
6. **Approve the Production database deploy of `20261223000000`** (plan,
   apply, check), and redeploy `join-waitlist` to the waitlist project if
   step 1 shows a pre-BL-009 deployment.
7. **Then, as a separate release decision:** open the Production waitlist
   (and switch the site form on), with the website already published.
