# SP-PRODUCT-005C: reaction permanence (Staging design)

Founder requirements of Dec 18, 2026. Status: **design for founder policy approval; built on Staging behind
`reaction_permanence` (off).** Migration `20270129580000_sp005_reaction_permanence.sql`, held from member Production.
Nothing here may be turned on for members until the founder approves the policy text in section 6 and the revised
Terms and Privacy Notice are published as new required versions. No attribution percentage, reward calculation,
email or Production setting changes.

## 1. Scope: prospective only

A reaction is **permanent** only if all of these held when it was published:

1. `reaction_permanence` was on;
2. the original's creator had turned on "Keep reactions if you delete a post" (a new setting next to the existing
   reaction permission, `social.reaction_settings` / `app_reaction_setting`; off by default, opt-in);
3. the reaction author accepted the permanence notice for that publication (`app_accept_reaction_permanence` with the
   same request id as the publish call; an acceptance unused after 24 hours is deleted);
4. the original had no override recorded (section 4).

Every other reaction, including every reaction made before the switch was turned on, keeps today's behaviour
exactly. Turning the creator's setting off applies to reactions published afterwards (pending founder decision D3).
With the switch off, every member function answers exactly as before (retained originals are not shown and no new
reaction becomes permanent); data already retained under accepted terms stays until section 5 removes it.

## 2. What a permanent reaction keeps

| Original's state | What the reaction shows | Original / reaction author share (unchanged, live engine) |
|---|---|---|
| `active` | the live original, as today | 50 / 50 |
| `deleted_by_creator` | the snapshot: caption as it was at the reaction's publication (500 characters, as cards show), the original's photo or video, its date; the creator's name while they are a visible member | 0 / 100 |
| `account_deleted` | the same snapshot with no name: "Original by a former member" | 0 / 100 |
| `removed_by_moderation` | nothing of the original | 50 withheld / 50 |
| `removed_on_request` (privacy request) | nothing of the original | 0 / 100 |
| `removal_reversed` | the live original, as today | 50 / 50 |

The reaction is the author's own post: its likes, comments, views, takes count and analytics are its own and never
change with the original. Playback of the retained photo or video goes through the existing `post-media` Edge Function:
`app_post_photos` and `app_post_videos` return the retained paths for the **original's** id to members who can see a
live permanent reaction to it (video only while `video_playback` is on). No Edge Function change.

## 3. One state source

`social.reaction_original_state(reaction post id)` decides the state for both the client and the live engine:
override, then a moderation hide recorded on the retained original, then account deleted, original erased or deleted
(hidden first: moderation), then `removal_reversed` (live again after a moderation hide), else `active`.
`app_post_reactions` returns it as **`reaction.original_state`** while `reaction_permanence` or `live_points` is on
(absent when both are off, so the payload is byte-for-byte as before), and `sim.loyalty_live_attribution` maps it to
its existing attributions (`active`/`removal_reversed` to `reaction_active`, `deleted_by_creator`/`removed_on_request`
to `original_deleted`, `account_deleted` to `original_account_deleted`, `removed_by_moderation` to
`original_removed_by_moderation`). For non-permanent reactions the mapping reproduces the engine's previous decision
exactly. Also returned while the switch is on: `reaction.permanent` and, per post, `permanence_offered`.

Client (`src/app/api.ts`, `toPostReactions`): `PostReaction.originalState` (`ReactionOriginalState`, absent when not
sent; an unknown value is left out), `PostReaction.permanent`, `ReactionOriginal.retained`,
`PostReactionInfo.permanenceOffered`, and `PostReaction.formerOriginal` (the authorless snapshot once the account is
deleted; `original` is then null and `state` is `removed`, so screens that do not know it show the original as gone).
The 50/50 explanation reads `originalState`: `deleted_by_creator` and `removed_on_request` mean the reaction author
receives 100%, `account_deleted` 100%, `removed_by_moderation` the original creator's 50% is withheld, `active` and
`removal_reversed` 50/50.

Fractional amounts (revised economy, Dec 18): permanence decides only the state and the ratio, never an amount.
`sim.loyalty_live_attribution` now also returns the allocation as exact numeric ratios of the creator side,
`reaction_share` / `original_share` / `withheld_share` (0.5/0.5/0 active or reversed, 1/0/0 deleted, erased, account
deleted or privacy request, 0.5/0/0.5 moderation or integrity withholding; they always sum to 1). Nothing here halves
or rounds an amount. The integer `creator_points` / `original_points` / `withheld_points` it still returns are the
20270129300000 arithmetic (`floor(points x creator_share)`, `/ 2`, the odd point to the reaction author), kept
unchanged because award amounts belong to the separate economy package. That package plugs in at
`sim.loyalty_live_attribution` (multiply its fixed-precision creator-side amount by these ratios) and at the ledger
writes in `sim.loyalty_award`, which today read the integer fields.

## 4. Overrides that always win

- **Moderation removal:** a moderator's hide of the original (existing `app_mod_hide`) removes it from reactions at
  once; a reversal (moderator restore or appeal) brings it back as `removal_reversed`. If the creator's account is
  deleted while the original is hidden, the removal becomes final.
- **Privacy request, copyright takedown, safety, moderation removal of a retained (already deleted) original:**
  `ops.reaction_original_override(actor, original, override, confirm)` or, for every original of one member (for
  example an under-18 closure, before the account is deleted), `ops.reaction_member_originals_override(...)`. Owner
  only (founder, SQL editor), phrase `REMOVE ORIGINAL FROM REACTIONS`. Final for that original: no later reaction to
  it becomes permanent.

An override deletes every caption snapshot of the original and releases its files at once (section 5).

## 5. Storage and data minimisation

- Retained per original (`social.retained_originals`): kind, Storage paths, width, height, duration, poster flag,
  alt text, original date, state and override. **No member id, name, username or avatar.** Per permanent reaction
  (`social.reaction_permanence`): the caption snapshot, the original's id, the creator's opt-in time, the author's
  acceptance time and the notice version.
- The media drain (`svc_media_drain_claim`) never deletes a file of a retained original. The files are already queued
  by today's triggers when the original or the account is deleted; the hold just keeps them.
- **Release** (snapshots deleted, paths cleared, files queued unless a live or moderator-hidden post still uses
  them) when an override applies or no permanent reaction to the original is live or moderator-hidden (restorable).
  Then the drain deletes the files on its next pass.

**Account deletion (what is retained and why).** Today (`app_founder_delete_member`, Privacy Notice section 10)
deleting an account removes the profile, posts, comments, follows and Clique, queues photos, videos and cover, and the
cascades remove the member's reactions rows (`social.reactions.original_creator_id ... on delete cascade`). Under
this change, for permanent reactions only, the original creator's link becomes null (as the ledger's link is removed
in section 10) instead of the reaction losing its original. Everything the rules remove is still removed: the
profile, the posts rows (the original post itself), comments, likes, follows, mention records, views, awards, and the
member link everywhere. Retained, because the creator opted in under the revised terms: the caption snapshot(s) and the
photo or video files with their display metadata. Note: Storage paths keep the former account id as a folder name;
it is never returned to members except inside the signed link, as for every post today, and identifies no account
after deletion.

## 6. Proposed copy (pending founder approval; not shown to members yet)

- **Creator setting (Settings, Reactions):** "Keep reactions if you delete a post. When this is on, reactions
  published from now on keep showing your post (its caption as it was when they reacted, and its photo or video) even
  if you later delete the post or your account. If you delete your account, your name is removed from it. Posts
  removed for privacy, copyright, safety or moderation reasons are removed from reactions too. Reactions published
  while this is off aren't affected."
- **Reaction author, at publication (only when offered):** "{Name} lets reactions keep their post. Your reaction will
  keep showing it as it is now, even if {Name} deletes it later. It can still be removed for privacy, copyright,
  safety or moderation reasons." Buttons: "Publish and keep the original" / "Publish without keeping it".
- **Card:** deleted: "{Name} deleted this post. It stays here because they allowed reactions to keep it." Account
  deleted: "Original by a former member." Removed: "The original post was removed."
- **Terms section 9 (licence):** add "If you turned on Keep reactions, the licence continues for the post as shown in
  reactions published while it was on, until those reactions are deleted or the post is removed for privacy,
  copyright, safety or moderation reasons."
- **Privacy Notice section 10:** add a row "Posts kept in reactions (only if you turned on Keep reactions): the
  caption as it was when each reaction was published, and the photo or video, until the last such reaction is
  deleted or a privacy, copyright, safety or moderation removal applies. On account deletion your name and account
  link are removed."

## 7. Founder decisions needed

- D1. Approve the copy and the policy changes in section 6 (required before the switch is turned on for members).
- D2. Whether `removed_by_moderation` may be shown to every viewer (needed for the 50/50 explanation) or only to the
  two creators; built: every viewer who can see the reaction.
- D3. Whether a creator turning the setting off should also release reactions published while it was on (built: no).
- D4. A privacy request is attributed like a deletion (0 / 100); copyright and safety like moderation (withheld).
- D5. Turning `reaction_permanence` off hides retained originals but keeps them until release (built), or releases
  them all.
- D6. The member's copy of their data (access request) and the deletion consequences screen do not yet list retained
  originals.

## 8. Rollback

`scripts/db/staging-rollback-sp005-reaction-permanence.sql` (phrase `REMOVE STAGING SP005 REACTION PERMANENCE`)
refuses while the switch is on, any setting, acceptance, permanent reaction or retained original exists, or a
reaction has no original creator; otherwise restores every replaced function verbatim, the foreign key and the
`not null`, and drops the new objects. Tested by `scripts/db/rollback-sp005-reaction-permanence-test.sh`.
