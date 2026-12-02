# Member Privacy Notice 1.1 (DRAFT): clause-by-clause changes from 1.0

**Status: draft for founder review, December 1, 2026. Not published, not
approved, not reviewed by legal counsel.** Nothing in `docs/policies/**`
changes until the founder approves the text and it is issued through the
re-acceptance mechanism (`20261231200000`).

* **Base:** `docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md`, Version
  1.0-interim, effective November 29, 2026.
* **Proposed:** [MEMBER-PRIVACY-NOTICE-1.1-DRAFT.md](MEMBER-PRIVACY-NOTICE-1.1-DRAFT.md).
* **Sources:** `docs/sp-ux-001/privacy-notice-covers-draft.md` (cover lines,
  with "Facts verified" against the code; view-count line, F3);
  `docs/sp-ux-002/home-reposts-assessment.md` (UX-33 visitor Reposts line);
  `docs/sp-ux-002/discover-tour-media-assessment.md` A5 (Discover affinity
  line); `docs/sp-ux-002/pilot-caps-assessment.md` section 6 (pilot
  intelligence); `docs/sp-ux-002/discover-rules-proposal.md` sections 2, 7
  and 8 (Discover opt-out, reset, sensitive topics); `docs/SP-UX-001.md` F3,
  F4; founder decisions of December 1 (consolidation) and December 2 (no
  direct messages placeholder; Discover opt-out and reset).

Markers: **[NEW]** clause added; **[CHANGED]** wording changed; **[UNCHANGED]**
kept word for word; **[REMOVED]** taken out of an earlier draft. **[COUNSEL]** flags a point
for legal review. Line numbers refer to the 1.0 file. Sections 1, 4, 6, 9 and
12 are unchanged.

## 1. Clause-by-clause comparison

| # | Clause | Status | 1.0 text (old) | 1.1 text (new) | Reason |
|---|---|---|---|---|---|
| N1 | Label line (l.1) | **[CHANGED]** | Interim Early Access Policy v1.0. ... | Interim Early Access Policy v1.1. ... | New version. The DRAFT box above it is removed on drop-in. |
| N2 | Version line (l.5) | **[CHANGED]** | Version: 1.0-interim \| Effective date: November 29, 2026 \| ... | Version: 1.1-interim (DRAFT) \| Effective date: [Effective date] \| ... | New version. "(DRAFT)" and the placeholder keep the registry from treating the draft as publishable. |
| N3 | What changed in version 1.1 | **[NEW]** | (none; 1.0 has no such section) | Five bullets: cover images; view counts; your Reposts; Discover; rewards pilot. | The re-acceptance screen (`src/app/policyUpdate.tsx`, `whatChanged`) lists the bullets of a "What changed" section; without one, members would see no summary. Placed unnumbered so section numbers stay as in 1.0 (as Rules 1.1 did). The Discover bullet names the opt-out and reset. No messaging bullet (founder, Dec 2). |
| N4 | §2 Your profile (l.21) | **[CHANGED]** | ... (profile picture, bio, interests, one website link). | ... (profile picture, cover image and the point you choose to centre it on, bio, interests, one website link). | Covers draft, section 2. |
| N5 | §2 Profile pictures and cover images | **[NEW]** | (none) | We keep only a copy our server makes ... 1500 × 600 pixel JPEG of at most 300 KB ... location (GPS), camera details and colour profiles, is not kept. We also record when you add, change, reposition or remove a cover (not the image itself), to apply daily limits. | Covers draft (facts verified: `supabase/functions/avatar/image.ts`, `social.cover_events`). Placed after "Your profile". |
| N6 | §2 other paragraphs | **[UNCHANGED]** | | | "Which posts you've seen" already covers the data behind view counts; "saves, reposts" covers Discover and the Reposts list. |
| N7 | §3 first bullet (l.39) | **[CHANGED]** | To run Splitpost: your account, Home, Discover, ... | To run Splitpost: your account and profile (including your profile picture and cover image), Home, Discover, ... | Covers draft (optional clarifying edit, adopted). |
| N8 | §3 Discover | **[NEW]** | (none) | To suggest posts in Discover. Starts from the interests you choose; also the topics of posts you saved, commented on or reposted in the last 30 days; a small lift to posts that several members reposted (counted, never named); never likes, views, watch time, points or Connection Score; never an interest in health, faith or family worked out from activity [to be confirmed]; worked out each time, not stored as a profile, not seen by others; **can be turned off** (Discover then uses only declared interests) and **reset** (earlier saves, comments and reposts ignored) in Settings, Discover and interests; only the choice and the reset time are kept. | Founder decision (UX-38, Discover affinity, `discover_affinity` switch off until published) and founder direction of Dec 2 (opt-out and reset required). Exact rules: `discover-rules-proposal.md` (allowlist of inferable topics, section 2; controls and storage on `social.profile_details`, section 7). Discover assessment A5: a new inference from behaviour the 1.0 notice doesn't describe. The repost lift (F4, UX-26) is named for completeness and can be dropped. "Not stored as a profile" reflects the design (computed on read); re-verify once M6 (or M4) is built. **[COUNSEL]** whether "family" belongs in the sensitive list. |
| N9 | §3 Rewards pilot | **[NEW]** | (none) | To evaluate the 60-day pilot of the Rewards Rules (1.2, [dates]) from the existing ledger and activity records: points per day and week, kinds of contributions, what the paused limits would have held back, spread across members and creators, whether members come back; reported inside Splitpost in totals and trends; unusually high activity can be shown to a person for review under the Rewards Rules §8, never an automatic decision; nothing new collected. | Founder decision: observation-only intelligence, aggregate, internal. Pilot-caps section 6: all metrics derivable without new tracking; the exceedance and volume list names members (usernames) for founder review, so the text says so rather than "aggregate only". Sessions are estimated; points versus retention is correlation only (internal methods, not stated). **[COUNSEL]** |
| N10 | §3 other bullets | **[UNCHANGED]** | | | |
| N11 | §5 cover visibility | **[NEW]**, after the first bullet | (none) | Your cover image is shown on your profile to signed-in members who can see your profile: not to people you've blocked ..., not while your account is suspended or your profile is hidden after a report, and never to people without an account. | Covers draft (facts: `public.app_covers`). |
| N12 | §5 Reposts list | **[NEW]** | (none) | The posts you repost are listed on your profile, under Reposts, for signed-in members who can see your profile: not people you've blocked or who blocked you. Undoing a repost removes it from the list. | Home-reposts assessment, UX-33 (replaces the covers draft's shorter line). `profile_reposts` switch stays off until v1.1 is published and required. |
| N13 | §5 view counts | **[NEW]** | (none) | Signed-in members who can see a post see how many different people have viewed it, once at least 5 have. Nobody sees who viewed a post. | F3 (approved December 1), `app_post_viewer_counts` (M2). Covers draft, "Other lines". |
| N14 | §5 photos line (l.53) | **[CHANGED]** | Photos and videos are stored privately and shown only through short-lived links. | Photos, videos, profile pictures and cover images are stored privately ... | Covers draft. |
| N15 | §5 moderation of covers | **[NEW]** | (none) | A moderator can hide your profile, including its cover, while a report is reviewed, or remove a cover that breaks the Community Standards. You get a notice with the reason. | Covers draft lists it as optional "if counsel prefers it explicit"; included for transparency. Can be removed. |
| N16 | §5 other bullets | **[UNCHANGED]** | | | The last bullet ("points ... not to other members") stays true: view counts and the Reposts list show no points. |
| N17 | §7 (l.71) | **[CHANGED]**, one sentence added | ... Photos and videos are private. Administrative actions ... | ... Photos and videos are private. Profile pictures and cover images are checked and re-created by our server before they're stored, and you can change a cover at most 10 times a day. Administrative actions ... | Covers draft (`social.cover_rate_check`). |
| N18 | §8 Optional information (l.78) | **[CHANGED]**, plus **[NEW]** bullet | change or remove Support Intent, commercial preferences and interests at any time. | ... commercial preferences, interests and your cover image at any time. New bullet: **Discover:** turn off the use of your activity, or reset what Discover has learned, in Settings, Discover and interests. | Covers are optional and removable (removal stays possible even with the switch off). The Discover bullet lists the two new controls among the member's choices (founder, Dec 2). |
| N19 | §10 deletion paragraph (l.88) | **[CHANGED]** | ... and queue your photos and videos for removal by the server. | ... and queue your photos, videos and cover image for removal by the server. | Covers draft. |
| N20 | §10 table, account row (l.92) | **[CHANGED]** | Account, profile, follows, Clique, likes, saves, blocks | Account, profile (including your cover image's focal point), follows, Clique, likes, saves, blocks, your Discover settings | Covers draft; the Discover choice and reset time live on the account (`social.profile_details`) and are deleted with it. |
| N21 | §10 table, two cover rows | **[NEW]** | (none) | "Your cover image" and "A record of when you added, changed, repositioned or removed a cover (no image)", as in the covers draft. | Covers draft (30-day records resolved in M2). |
| N22 | §10 table, backups row (l.101) | **[CHANGED]** | Database backups (photos and videos aren't backed up) | Database backups (photos, videos and cover images aren't backed up) | Covers draft. |
| N23 | §11 version note | **[NEW]**, paragraph added | (none) | **Version 1.1-interim ([Effective date]):** adds cover images ..., view counts and your Reposts list ..., Discover's use of your own saves, comments and reposts (which you can turn off or reset), and the evaluation of the Rewards Rules pilot (section 3). | Covers draft (extended to all v1.1 lines). |
| N24 | §13 Direct messages | **[REMOVED]** | (none) | (none: the placeholder section of the earlier draft is removed) | Founder (Dec 2): don't publish a messaging placeholder as though messaging exists. Messaging-specific changes to the notice (and the Terms, Community Standards and Rules) come in a later version, before messaging launches. |

## 2. Re-acceptance

* Notice §11: "If a change affects how we use information you've already
  given us, we'll ask you to accept it first." Discover's use of existing
  saves, comments and reposts (N8) and the Reposts list shown to others (N12)
  both use information already given, so v1.1 should be a **required**
  version. Recommended: one round with Rules 1.2 (see the Rules CHANGES file,
  section 4), Terms and Community Standards staying at 1.0-interim.
* Switches that stay off until v1.1 is published and required:
  `profile_covers`, `profile_reposts`, `discover_affinity`; and viewer counts
  (F3) if not already live. Then switched on in Production, each with a reason.

## 3. Points for counsel and open questions

1. **[COUNSEL]** Pilot intelligence (N9): whether a member-level volume review
   needs more than this disclosure (purpose, no automated decision). Section 3
   says "nothing new collected"; confirm the M5 founder functions keep to that.
2. **[COUNSEL]** Discover affinity (N8): resolved by the opt-out and reset
   (founder, Dec 2). Remaining: confirm the sensitive-topic sentence (health,
   faith, family) and whether personalisation should start off rather than
   on [to be confirmed].
3. **Reposts retention:** the §10 table has no row for reposts (or likes as
   such beyond the account row). Not changed here; confirm what is kept after
   undo before stating it.
4. **View counts (N13):** confirm whether F3 is already live in Production; if
   so, the notice is behind the product and v1.1 should go out promptly.
5. **Pilot dates** (N9): FOUNDER TO CONFIRM, the same as in Rules 1.2.

## 4. Dropping it in (after approval only)

1. Copy the 1.0 notice to `docs/policies/interim-1.0/archive/MEMBER-PRIVACY-NOTICE-1.0-interim.md`
   (acceptances recorded before stay tied to it).
2. Replace `MEMBER-PRIVACY-NOTICE.md` with the draft: remove the DRAFT box and
   "(DRAFT)", fill `[Effective date]` (twice) and the pilot dates, and resolve
   every "[to be confirmed]" note. `grep -l "FOUNDER TO CONFIRM"` and
   `grep -il "to be confirmed"` must find nothing.
3. Update `docs/policies/interim-1.0/README.md`.
4. Deploy, then `ops.set_policy_requirements` with privacy `1.1-interim` and
   rewards `1.2-interim` in one call. `registry.ts` and `approved.ts` need no
   change (same path; the version is read from the header line).
