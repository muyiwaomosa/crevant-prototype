# DRAFT: Member Privacy Notice, profile covers (proposed v1.1-interim)

**Status: draft for the founder and counsel. Not published. Nothing in
`docs/policies/interim-1.0/` changes until this text is approved and a new
version is issued through the re-acceptance mechanism (20261231200000).**

Prepared December 1, 2026 for founder decision 2 (SP-UX-001 UX-19, decision
F2). Base text: `docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md`,
Version 1.0-interim. The proposed text below keeps that notice's section
numbers, headings, tone and plain-language style, and only adds what custom
profile covers need. Everything stated is what the code does today (see
"Facts verified" at the end); where the code and a sensible promise differ,
the difference is listed under "Open points" rather than papered over.

The `profile_covers` switch stays **off** in member Production until this text
(or an approved variant) is published and accepted (docs/SP-UX-001.md, 10.7).

---

## 1. Proposed changes, in notice order

### Header

Replace the version line:

> Version: 1.1-interim | Effective date: [to be set on approval] | Operator: 1000859123 ONTARIO INC., 1890 Marconi Boulevard, London, Ontario N5V 4T5, Canada | Privacy contact: privacy@splitpost.ca

### Section 2, What we collect

**Your profile** (replace the line):

> **Your profile:** username, display name, and anything you add (profile picture, cover image and the point you choose to centre it on, bio, interests, one website link).

Add one sentence under **Technical information**, or as its own short
paragraph after **Your profile**:

> **Profile pictures and cover images:** we keep only a copy our server makes from the image you choose. For a cover, that is a 1500 × 600 pixel JPEG of at most 300 KB. Our server re-creates the image, so information stored inside the original file, such as location (GPS), camera details and colour profiles, is not kept. We also record when you add, change, reposition or remove a cover (not the image itself), to apply daily limits.

### Section 3, How we use it

No new purpose. The first bullet already covers it ("To run Splitpost: your
account, ... posts ..."). Optional clarifying edit:

> * To run Splitpost: your account and profile (including your profile picture and cover image), Home, Discover, Following, Clique, posts, comments, sharing and notices.

### Section 5, Who can see what

Replace the third bullet ("Photos and videos are stored privately ..."):

> * Photos, videos, profile pictures and cover images are stored privately and shown only through short-lived links.

Add a bullet after the first one:

> * Your cover image is shown on your profile to signed-in members who can see your profile: not to people you've blocked (or who blocked you), not while your account is suspended or your profile is hidden after a report, and never to people without an account.

### Section 7, How we protect it

Add one sentence after "Photos and videos are private.":

> Profile pictures and cover images are checked and re-created by our server before they're stored, and you can change a cover at most 10 times a day.

### Section 10, How long we keep it, and what deletion does

Paragraph before the table (replace the first sentence):

> When you delete your account, we remove your profile, posts, comments, follows and Clique, and queue your photos, videos and cover image for removal by the server.

Table, replace the row "Account, profile, follows, Clique, likes, saves, blocks" with:

> | Account, profile (including your cover image's focal point), follows, Clique, likes, saves, blocks | While your account exists |

Add rows:

> | Your cover image | Until you replace or remove it, or delete your account. The old file is removed by the server, usually within 15 minutes. If someone reported your profile, the cover shown at the time is kept with that report until the report's own period ends (see "Reports you send" below) |
> | A record of when you added, changed, repositioned or removed a cover (no image) | 30 days, then removed automatically. Removed with your account, unless someone reported your profile and the report still keeps the cover shown at the time: then until that report's period ends (see "Reports you send" below) |

The existing row "Database backups (photos and videos aren't backed up)"
becomes:

> | Database backups (photos, videos and cover images aren't backed up) | 7 days, then overwritten |

### Section 11, Changes (version note)

Add a change log line at the end of the section:

> **Version 1.1-interim ([date]):** adds cover images: what we keep (section 2), who can see them (section 5), how they are checked (section 7) and how long they are kept (section 10).

### Moderation (Community Standards cross-reference, no notice change needed)

The notice already says reports, notices, enforcement and appeals are kept
(sections 2 and 10). Covers are profile content under the Community
Standards; nothing new is collected for moderation. If counsel prefers it
explicit, add to section 5:

> * A moderator can hide your profile, including its cover, while a report is reviewed, or remove a cover that breaks the Community Standards. You get a notice with the reason.

---

## 2. Facts verified (file references)

| Fact stated above | Where it is in the code |
|---|---|
| Only a server-made copy is stored; EXIF, GPS, ICC and comments don't survive | `supabase/functions/avatar/image.ts` lines 12 to 13 (comment) and `reencode` (full decode, fresh JPEG encode); the browser also re-encodes in a canvas first (`src/app/covers.tsx`, a 1500 × 600 canvas and `canvas.toBlob`) |
| Exactly 1500 × 600 JPEG, at most 300 KB stored, input at most 1 MB | `image.ts`: `COVER_WIDTH = 1500`, `COVER_HEIGHT = 600`, `COVER_MAX_STORED_BYTES = 300 * 1024`, `MAX_INPUT_BYTES = 1_000_000`; `handler.ts` `cover-upload` (`checkHeader` before anything, `reencode` before storing); bucket limit 307200 bytes, `image/jpeg` only (`supabase/migrations/20261231500000_ux_refinement.sql`, 1.1) |
| Stored privately; no storage policy; served only through signed links valid 1 hour | Bucket `profile-covers` created with `public = false` (migration 1.1); check 052 refuses any storage policy naming it; `handler.ts` `cover-links` signs with `LINK_SECONDS = 3600` |
| Focal point stored (repositioning re-uploads nothing) | `social.profile_covers.focal_x`, `focal_y` (0 to 1); `app_cover_set_focus` (migration 1.4, 1.6) |
| A record of cover changes, no image | `social.cover_events` (`upload_started`, `committed`, `removed`, `focus_set`, `moderator_removed`, time); limits in `social.cover_rate_check`: 10 changes and 100 repositionings in 24 hours |
| Cover change records: 30 days, and removed with the account | Migration 1.4 and 1.5: trigger `cover_events_account_deleted` (after delete on `auth.users`, the same place the deletion register's `register_account_deletion` hooks in, `20261216000000_deletion_register.sql`) deletes the member's rows; `svc_media_drain_claim` (run every 15 minutes by the existing `post-media-drain` schedule) deletes every row older than 30 days or whose account is gone (`ops.cover_event_expired`). Both skip a member while `ops.cover_events_held`: a kept profile report (data not purged, or a legal hold) holds one of that member's cover files. Rows are otherwise never changed (`cover_events_no_update`, `cover_events_no_delete`, `cover_events_no_truncate`). Tested in `supabase/tests-local/455_ux_refinement_amend.sql`, section 3; checked by `supabase/tests/052_ux_refinement.sql` |
| Who can see a cover | `public.app_covers`: signed-in members only (`social.current_member()`, `authenticated` only, never `anon`), only while the switch is on, only for members in `social.visible_members` (complete profile, active membership, no block either way with the viewer, not suspended) and only when the profile is not hidden by moderation (`profile_details.hidden_at is null`). The avatar function's `cover-links` asks this function as the caller before signing anything |
| Never to people without an account | `app_covers` not granted to `anon`; the public post page (`src/public/PublicPostPage.tsx`) has no cover; the cover is drawn only on the members' profile page (`src/app/pages.tsx`, `MemberCover`) and the cover editor (`src/app/covers.tsx`) |
| Replacing or removing queues the old file; the server deletes it | Trigger `profile_cover_retired` on `social.profile_covers` queues the old path in `ops.media_deletions` (reasons "cover replaced", "cover removed by the member", "cover removed by a moderator"); the avatar function never deletes cover files (`handler.ts` header comment); the post-media drain deletes them (`supabase/functions/post-media/handler.ts`, `DrainBucket` includes `profile-covers`) |
| "Usually within 15 minutes" | The drain is scheduled every 15 minutes (`scripts/db/members-schedule-media-drain.sql`, `cron.schedule('post-media-drain', '*/15 * * * *', ...)`); a failed deletion is retried with back-off, up to 8 attempts (`svc_media_drain_claim`, `q.attempts < 8`) |
| Account deletion queues the cover | `social.profile_covers.user_id` references `public.profiles` on delete cascade, and `public.profiles.id` references `auth.users` on delete cascade (`20261107000000_profiles_and_ops.sql`); the delete trigger queues the file with the reason "cover of a deleted account"; behaviour test `supabase/tests-local/450_ux_refinement.sql`, 1.11 |
| Uploads never completed are cleaned up | `social.cover_uploads` committable for 15 minutes; never committed within 24 hours, the drain marks them failed and queues the file (`svc_media_drain_claim`); stray files in the bucket older than 24 hours with no cover referring to them are queued too |
| Kept with a report while the report keeps its data | Trigger `cover_report_hold` on `ops.content_reports` records the reported profile's current cover in `ops.cover_report_holds`; the drain never returns a held file while `data_purged_at is null or legal_hold` (`svc_media_drain_claim`); reports are purged 90 days after resolution unless on legal hold (`20261124000000_moderation.sql`, the purge function; notice section 10 "Reports you send") |
| Moderator hide and removal, with a notice | Hide of a profile sets `profile_details.hidden_at` and `app_covers` then returns nothing for it; `app_mod_cover_remove` deletes the cover (file queued), writes a `cover_removed` moderation action and sends a `cover_removed` member notice with the reason |
| Not in database backups as files | Cover files live in Storage, like photos and videos; the row (path, focal point, times) is in the database and so in the 7-day database backups |
| Where the file is stored | Supabase Storage, the same project and region as photos and videos (notice section 6: "Database and files: Canada (Central)"); the re-encoding runs in the avatar Edge Function (section 6: "Server functions: the Supabase region closest to you ...") |
| The switch | `ops.feature_switches` row `profile_covers`, created off; while off, no upload, commit or repositioning is accepted and no cover is shown; removal stays possible |

---

## 3. Open points for the founder and counsel

1. **Cover change records (resolved December 1 in M2).** They are kept 30
   days and removed with the account; the only exception is a member whose
   cover a kept profile report holds, whose records stay until that hold ends
   and are then removed at the next drain run (within 15 minutes). The
   section 10 row above states this.
2. **Report hold wording.** The cover is kept with a profile report even if
   the member replaces or removes it, until the report's data is purged (90
   days after resolution) or for as long as a legal hold lasts. The proposed
   section 10 row says this; counsel may prefer the explicit moderation bullet
   in section 5 as well.
3. **Re-acceptance.** A v1.1 adding a category of profile data probably
   counts as "a change [that] affects how we use information you've already
   given us" only weakly (covers are new and optional). The recommendation in
   docs/SP-UX-001.md 10.6 (F2) is still a December v1.1 with re-acceptance,
   bundled with the other pending lines below, so the cohort accepts one
   notice once.

### Other lines the same v1.1 needs (not covers, listed so they ship together)

* **Viewer counts on posts (decision F3, built in M2 as
  `app_post_viewer_counts`).** Section 5, new bullet: "Signed-in members who
  can see a post see how many different people viewed it, once at least 5
  have. Nobody sees who viewed a post." (Section 2 already lists "which posts
  you've seen".)
* **Reposts tab visible to others** (UX-25), if the founder turns it on for
  other members' profiles: section 5, "Your reposts are listed on your
  profile for signed-in members who can see it."
* **Discovery (decision F4)**: no notice change needed (reposts are already
  collected and shown; the order uses counts, never identities). Mention in
  "How we use it" is optional: "to suggest posts in Discover (by your
  interests, a fair turn for every creator, and a small boost from recent
  reposts)".
