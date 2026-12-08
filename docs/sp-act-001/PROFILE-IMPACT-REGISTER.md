# Profile refinement: identity impact register

Founder profile directive (profile hierarchy, Edit profile, photo discoverability, onboarding photo step, identity contexts). This change is frontend only. It adds no migrations, RPCs, data models, storage changes, privacy permissions or rewards, Clique or connection logic. `node scripts/check-rpc-compat.mjs` passes: no function is called that was not called before.

Identity contexts:
- **Public identity:** picture, cover, name, @username, bio, follow reason, website and public creator information. It is edited in Edit profile.
- **Private personalization:** interests, what matters to you, priorities and first-run answers. It is edited in Settings › Discover and interests and Make Splitpost yours, and is never shown on the profile.
- **Creator information:** only what the creator made public through the existing What you share switches.
- **Disclosures:** the Official badge and the sample creator label and notice. Both are unchanged and are shown under the name.

| Component | Correction | Verification | Deferred |
| --- | --- | --- | --- |
| Profile, owner and visitor (`src/app/pages.tsx` ProfileHeader) | New order: cover and picture; name and @username; disclosures; bio, follow reason and website; topic chips; Followers and Following; actions; More about me; Posts and Reposts underline tabs. Counts are reduced to Followers and Following. Support moves into the "···" menu with Report and Block. Visitor actions are Follow (cobalt), Join Clique (seafoam with cobalt text) and Share. The owner's actions are Edit profile and Share. | app.test, memberSetup.test, relationships-journey e2e, screenshots | In Cliques, Active supporters and Published content are no longer on the profile. They remain in Insights and My Split. |
| Topic chips (`src/app/profileIdentity.tsx`) | Shows public creator subjects, then posting topics. Personal interests are never shown. The first three are visible, with "+N more" / "Show fewer". | profileIdentity.test, memberSetup.test | Discover's post-derived topics are not included. There is no posting-topics editor: the existing `setCreatorTopics` has no UI. |
| More about me | Collapsed by default. It shows only public sections: What I create, What shapes my perspective, and What I hope to help you achieve. | memberSetup.test, screenshots | Background, description and outcomes are held private by the database (20270108000000, P16/P17), so they never appear today. "Who I create for" has no field. |
| Edit profile (`ProfileFace`) | Four sections: Appearance (cover and picture), Identity (name, bio, website, follow reason), Creator information (link to What you share and the background prompt), and Visibility (explains the existing "Show on my profile" switches). Interests are removed from Edit profile. | app.test, memberSetup.test, social/stakeholder e2e | Visibility adds no new controls: no new visibility mechanism. |
| Interests (`discoverSettings.tsx`, `makeYours.tsx`, `memberSetup.tsx`) | Interests are edited inline in Settings › Discover and interests. The copy now says they aren't shown on the profile. | discoverSettings.test, memberSetup.test | The legacy Discover/suggestion cards still say "Shares N of your interests". That behaviour is unchanged and existing. |
| Picture editing (`src/app/avatars.tsx`) | A cobalt camera button on the picture. A "Profile picture" sheet on mobile and dialog on desktop with Choose a photo, Take a photo (on camera devices, `capture="user"`), Remove profile picture and Cancel. An "Add profile picture" action when there is no picture. The messages are "Uploading your profile picture…" then "Profile picture updated." | app.test, avatar-journey e2e, screenshots | None |
| Cover (`src/app/covers.tsx`) | A cobalt camera button opens the existing cover editor. Edit profile › Appearance has a cover field. | insightsCovers.test, cover-journey e2e | None |
| First run (`src/app/firstRun.tsx`) | An optional last step, "Let's put a face to your name.", using the same avatar Edge Function. The ways out are "I'll do this later" and "Skip for now". It resumes on the photo step and is never shown to existing members. | app.test, memberSetup.test, avatar-journey e2e, screenshots | None |
| Propagation and cache busting | The existing per-tab AvatarProvider refresh and cover `refreshCover` are used. The ui Avatar's `<img key={src}>` remounts when the signed URL changes, so every mounted surface updates. | app.test, screenshots (post card, Clique strip) | Other members see the change on their next load. Signed links last about 50 minutes. There is no real-time sync. |
| Post cards, comments, Clique strip, catch-up, Clique page, Discover People cards, follow lists, composer, settings card, Official and sample creator surfaces, public post page, onboarding inviter, tiles byline | No change needed. They all read PictureAvatar or MemberAvatar from the same cache, so they update together. | Existing unit and e2e suites | None |

## First run order and completion (founder follow-up)

On member Production, `focus_areas`, `member_preferences` and `creator_profiles` are all on. The first run is:

1. welcome screens
2. Name
3. "What brings you to Splitpost?"
4. "What are you into?"
5. "What matters to you right now?" (optional)
6. What you share (only after "Create and share")
7. "Let's put a face to your name." (optional)
8. Discover, or the page the member joined from

With the switches off, steps 3, 5 and 6 are left out. This is a fallback only.

Completion is decided from existing server data, with no new tables, RPCs or migrations:

- **Welcome screens:** shown only while the member has no name yet (`app_own_profile`: username and display name). They come before the Name step, so a saved name means they were passed, on any device.
- **Steps after the name:** shown only while `app_my_profile_details` says the member is not yet onboarded. Saving or skipping interests sets `onboarded_at`.
- **What localStorage is for:** only resuming mid-sequence on the same device:
  - welcome progress before the name;
  - the optional steps after interests.
- **Resumed photo step:** skipped if the member already has a picture (`app_avatar_links`).

Verification:
- `memberSetup.test.tsx` covers:
  - the exact order with the switches on;
  - a new device for a completed member;
  - a member whose name is saved but who is not onboarded;
  - a resumed photo step after a picture was added elsewhere;
  - a picture and creator information appearing on the profile, post card and composer without a reload.
- `avatar-journey` covers the photo-step upload reaching the profile, post card and composer without a page load, on a real backend.
