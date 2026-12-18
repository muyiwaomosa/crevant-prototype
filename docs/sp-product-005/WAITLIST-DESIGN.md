# SP-PRODUCT-005A: pilot waitlist application and founder recruitment view

Founder decisions of Dec 18, 2026. Status: **built, not activated.** The waitlist stays closed at all three
layers (site form flag `VITE_WAITLIST_FORM_ENABLED`, function switch `WAITLIST_FUNCTION_ENABLED`, database
`admin_open`). Nothing in this change sends an email, adds a secret, adds infrastructure or a paid service, or
deploys to Production.

## 1. What the applicant sees

`/join` keeps its page heading ("Be part of the beginning.") and introduction. The form now opens with the
founder's heading **"Be among the first to experience Splitpost."** and subline **"Join a community where
meaningful participation is rewarded."** (open question 1 below: whether the founder's heading should replace the
page heading instead).

Mobile first, one column, with progressive disclosure:

| Question | Required | Stored as |
|---|---|---|
| Email address | yes | `email` (normalised, unique) |
| Country | yes | `country`: ISO 3166-1 alpha-2 code, chosen from a list of all 249 by name. **Self-declared only**: nothing on the site, function or database looks at the network address |
| How do you see yourself using Splitpost? | yes | `participation`: creating, supporting, both, exploring |
| Primary platform, audience size, publishing frequency | shown for creating, both and exploring; required for creating and both | `platform` (existing list), `audience_size` (Under 1,000 / 1,000 to 4,999 / 5,000 to 9,999 / 10,000 to 49,999 / 50,000 to 99,999 / 100,000 to 499,999 / 500,000+), `publishing_frequency` |
| Public profile link | optional, creators only | `creator_profile_url`: https only, a named host, no credentials, at most 200 characters; checked in the browser, the function and the database |
| What content interests you most? | at least one | `content_interests`: the member topic slugs, faith excluded (a special category the waitlist doesn't need) |
| Why would you like to join the pilot? | yes | `motivation`: plain text, whitespace folded, at most 280 characters, no `<` `>` or control characters; always rendered as text |
| Willing to share feedback during the pilot? | yes | `feedback_willing`: yes, maybe, no |
| How did you hear about Splitpost? | optional | `heard_via`: a fixed list (never a typed name) |
| 18+ | yes | unchanged |
| Consent to store and contact about the pilot, with the notice version | yes | unchanged; no marketing consent |

`?src=` (channel) and `?ref=` (creator link, resolved only by the server) are kept as before. Changing the
participation answer to supporting removes the creator answers before anything is sent.

**One membership.** The participation answer is recruitment research. It is never copied to an account, never a
role, and the form says "Everyone who joins gets the same Splitpost." Nobody is rejected automatically; no answer,
follower count included, decides anything.

## 2. Data flow

```
browser form ──JSON──▶ join-waitlist (waitlist project)
                        origin allowlist · 4 KB · function switch · honeypot · Turnstile (host + action)
                        shape checks (application.ts) · salted keys
                        ──▶ waitlist_api.submit_v3 (waitlist_writer)
                              database switch · approved notice · email/18+/consent · notice version
                              answers validated · then the same rate limits (60/min, 10/h per client, 3/day per email)
                              new addresses only · consent recorded with the notice version
                        ──▶ verification email (unchanged: 48 h, single use, only when email is configured)

Control Center (founder) ──▶ waitlist-bridge (member project)
   /import       unchanged: withdrawals, deletions, declines, outcomes, then handoff_export (13 keys, unchanged)
   /recruitment  NEW: svc_waitlist_details_needed ──▶ waitlist-handoff {details, ids} ──▶ handoff_application_details
                       (answers of entries already handed off and still eligible, by id, never the address)
                       ──▶ svc_waitlist_application_details (stored on the 30-day review copy)
                       waitlist-handoff {summary} ──▶ handoff_recruitment_summary (counts only)
                       ──▶ svc_waitlist_recruitment_summary (stored with the time read)
```

`handoff_export` is unchanged on purpose: the answers travel separately by id, so an older bridge or handoff
deployment keeps importing exactly as before, and a newer bridge facing an older handoff gets
`waitlist_unreachable` from `/recruitment` only.

## 3. Status model (least disruptive mapping; no new waitlist status)

| Founder status | Where it comes from |
|---|---|
| Pending verification | waitlist entry not verified |
| Verified | verified, not yet imported for review |
| Under review | review copy, decision `pending` |
| Shortlisted | review copy, decision `approved` into a cohort (creator, member or tester) |
| Deferred | review copy, decision `deferred` (new): not now; the copy expires after 30 days as before, and the applicant is offered again by a later import |
| Declined | review copy `declined` (recorded on the waitlist as not selected) |
| Invited | invitation created (verified email still required, unchanged) |
| Accepted | invitation accepted |

## 4. Founder dashboard: design choice

Inside Control Center's existing **Waitlist and invitations** panel (founder only, as before), not a new page or
service:

* **Cohort being assembled** (from the review copies and invitations): creators shortlisted against the aim of
  20 to 30, emerging (under 10,000) and established (10,000 or more), members shortlisted against about 50 per
  creator, invited, accepted and acceptance rate. Progress only; it never selects.
* **Whole waitlist** (counts read through the bridge, with the time read): applications, pending verification,
  verified, earlier-form entries, waiting to be imported, invited (and invitation rate), declined, creator links;
  breakdowns of verified applicants by participation, audience band, country, interests, frequency, platform,
  `?src`, how heard, feedback willingness. Bars carry their count and share as text.
* **Applicants under review**: each applicant's answers (motivation as text, profile link opening in a new tab
  with `noopener noreferrer nofollow`), filters (status, participation, creator size, country, interest,
  feedback, search) and manual multi-select to shortlist into a cohort, defer, decline or set back to review.

Why here: the founder already reviews and invites from this panel; the data stays in the two existing projects
behind the existing restricted logins; no new infrastructure, secret or service.

## 5. Privacy

* Collected only what the founder decided; the country is self-declared; faith is excluded; no names, no
  marketing consent, no IP address (rate limits use salted keys only, as before).
* The waitlist-wide counts hold no address, id, link or free text (checked by the database, the handoff function
  and the bridge's store). The answers by id never include the address.
* Motivation and profile link are read only by the founder, on the temporary review copy.
* The draft notice update is `docs/sp-product-005/PRIVACY-NOTICE-WAITLIST-V1.2-DRAFT.md` (**DRAFT**, pending
  founder and counsel approval). The form must not open with these questions until a notice that describes them
  is approved and published with a new version.

## 6. Retention

Unchanged periods: the waitlist entry with its answers follows the existing retention purge (proposed 12 months,
subject to legal review) and delete-on-request; review copies, answers included, last at most 30 days; the stored
waitlist counts are overwritten on each read and hold no personal data.

## 7. What activation needs (none of it done here)

1. Founder approval of this design and the notice (counsel review of V1.2), then publishing it with a new notice
   version (`approved-notice.json`, `VITE_PRIVACY_NOTICE_VERSION`, admin set-notice-version).
2. Migration `20270129100000`: on staging through the normal deploy; on the waitlist project only once the
   founder approves adding it to `supabase/production-migrations.txt` and `production-checks.txt` (not done
   here); on member Production it is held (`supabase/members-held-migrations.txt`) until a founder-approved release.
3. Function deploys by the founder, **after** the migration (join-waitlist calls `submit_v3`): join-waitlist and
   waitlist-handoff to the waitlist project, waitlist-bridge to the member project.
4. The three switches, opened only on the founder's instruction, as before.
5. No new secret is needed.

Staging rollback: `scripts/db/staging-rollback-sp005-waitlist-application.sql` (refuses while any application or
deferral would be lost).

## 8. Open questions for the founder

1. Should "Be among the first to experience Splitpost." replace the `/join` page heading ("Be part of the
   beginning.", approved Nov 29) rather than head the form?
2. The request limit stays 4 KB. A worst-case legitimate application (long Turnstile token, 280 multibyte
   characters, a 200-character link) fits, as tested; keep it?
3. Should a deferred applicant be offered again automatically after the 30-day copy expires (current behaviour),
   or stay out until the founder asks?
4. The waitlist admin workflow can expose the same counts (`admin_recruitment_summary` exists, no workflow action
   yet); wanted?
