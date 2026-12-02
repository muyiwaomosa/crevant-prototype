# UX-50: profile covers, why they are off in Production, and what activation needs

Status: founder acceptance correction, branch `claude/sp-ux-002-corrections`.
Nothing here changes Production: no migration, no switch, no function deploy.

## 1. Why cover upload is unavailable in Production

**Root cause: only the `profile_covers` switch.** Migration
`20261231500000_ux_refinement.sql` creates it **off**
(`insert into ops.feature_switches (feature, enabled) values ('profile_covers', false)`).
While it is off, `app_cover_status` answers `enabled: false`, so the app never
shows Add cover (`OwnCoverButton` in `src/app/covers.tsx` renders nothing), and
`app_cover_begin`, `app_cover_set_focus`, `svc_cover_commit` refuse and
`app_covers` returns nothing. It stays off by decision:
`docs/SP-UX-001-PRODUCTION-RELEASE.md` section 2 ("M1 and privacy notice v1.1
(F2): **Block** covers going on") and the switch plan ("`profile_covers` stays
off").

Everything else is already on member Production:

| Layer | State |
|---|---|
| Database | Every migration through 20261231920000 is applied, so all cover tables and functions exist |
| Storage | The private `profile-covers` bucket (JPEG, 307200 bytes) is created by the same migration |
| avatar Edge Function (cover-upload, cover-remove, cover-links) | v4 at `a49e48c` (`config/function-deployments.json`); its source is identical to `main` |
| post-media Edge Function (drain deletes retired cover files) | v4 at `a49e48c`, `DRAIN_BUCKETS` includes `profile-covers`; identical to `main` |
| Client | Complete flow: choose, crop (drag, arrow keys, zoom), progress ring, save, reposition by focal point (drag, tap, arrow keys, four buttons), replace, remove with confirmation, held state, daily limit |

**Gaps found and fixed on this branch** (each would have surfaced only once the
switch was on):

1. A moderator's `app_mod_cover_remove` sends a `cover_removed` notice that the
   Notices page did not know: `noticeText` returned nothing and the page broke.
   Now it reads "We removed your cover image", and any unknown kind gets a safe
   default.
2. Moderators had no way to call `app_mod_cover_remove`. A profile report now
   offers **Remove cover** while covers are on (recorded, the member is notified).
3. The Control Center listed the switch as the raw key `profile_covers`. It is
   now "Profile covers", with the privacy condition in its description.
4. The redesigned header made sure the picture overlapping the cover never
   covers the Add / Edit cover button (found by the signature harness).

Verified with the switch ON on a local stack (cover journey, post-media served
locally) and OFF (nothing about covers appears; the production-schema sweep).

## 2. Outstanding privacy requirements before turning covers on in Production

The published notice (`docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md`,
1.0-interim) says nothing about cover images. Its profile line reads "username,
display name, and anything you add (profile picture, bio, interests, one
website link)". Covers need **Member Privacy Notice 1.1** published and
required first. The draft is on `origin/claude/sp-ux-002-assessment`
(`docs/sp-ux-002/policy-drafts/MEMBER-PRIVACY-NOTICE-1.1-DRAFT.md`, "DRAFT for
founder review, December 1, 2026. Not published, not approved, not reviewed by
legal counsel"). The cover lines it must carry (CHANGES rows N3 to N23):

* What changed: "**Cover images:** you can add a cover image to your profile. We keep only a copy our server makes, without location or camera details (sections 2, 5, 7 and 10)."
* Section 2: "(profile picture, cover image and the point you choose to centre it on, bio, interests, one website link)."
* Section 2: "**Profile pictures and cover images:** we keep only a copy our server makes from the image you choose. For a cover, that is a 1500 × 600 pixel JPEG of at most 300 KB. Our server re-creates the image, so information stored inside the original file, such as location (GPS), camera details and colour profiles, is not kept. We also record when you add, change, reposition or remove a cover (not the image itself), to apply daily limits."
* Section 3: "To run Splitpost: your account and profile (including your profile picture and cover image), ..."
* Section 5: "Your cover image is shown on your profile to signed-in members who can see your profile: not to people you've blocked (or who blocked you), not while your account is suspended or your profile is hidden after a report, and never to people without an account."
* Section 5: "Photos, videos, profile pictures and cover images are stored privately and shown only through short-lived links."
* Section 5: "A moderator can hide your profile, including its cover, while a report is reviewed, or remove a cover that breaks the Community Standards. You get a notice with the reason."
* Section 7: "Profile pictures and cover images are checked and re-created by our server before they're stored, and you can change a cover at most 10 times a day."
* Section 8: "change or remove Support Intent, commercial preferences, interests and your cover image at any time."
* Section 10: "queue your photos, videos and cover image for removal by the server."
* Section 10 table: "Account, profile (including your cover image's focal point), ..."; "Your cover image | Until you replace or remove it, or delete your account. The old file is removed by the server, usually within 15 minutes. If someone reported your profile, the cover shown at the time is kept with that report until the report's own period ends"; "A record of when you added, changed, repositioned or removed a cover (no image) | 30 days, then removed automatically ..."; "Database backups (photos, videos and cover images aren't backed up)".
* Section 11: "**Version 1.1-interim ([Effective date]):** adds cover images (sections 2, 5, 7 and 10), ..."

Before activation, in order:

1. The founder approves the 1.1 text, resolving its open notes (effective
   date, pilot dates, every "[to be confirmed]"; the CHANGES file's counsel
   points). The cover lines themselves carry no open note.
2. A reviewed PR drops it in (archive 1.0, replace the notice, update the
   README), deploys, and `ops.set_policy_requirements` requires privacy
   `1.1-interim` (CHANGES section 4). It is a **required** version, so members
   re-accept before continuing.
3. The founder turns `profile_covers` on in the Control Center with a reason
   (recorded in `ops.feature_switch_events`), then runs the cover acceptance
   (upload, reposition, replace, remove on iOS Safari and Android Chrome;
   output at most 300 KB with no EXIF; a removed file gone within 15 minutes).
