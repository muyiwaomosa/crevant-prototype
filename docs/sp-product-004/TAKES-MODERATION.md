# SP-PRODUCT-004: sequenced takes in moderation, and a rollback switch for the live camera

Status: investigation complete, proposals awaiting founder approval (December 15, 2026). Nothing here is built.

## 1. Reports of a sequenced take leave out its pieces

### What happens today

When a member reports a post, `public.app_report` stores a snapshot with the report: the caption, the author, and the
paths of the post's photo or video (`media_full_path`, `media_feed_path`). Those paths do two jobs:

- **Moderators can open the media as reported.** `app_mod_report_media` hands the paths to the post-media function
  (`mod-photo`), which signs short-lived links, also after the post is hidden or deleted.
- **The evidence is kept.** The media drain never deletes a file that a kept report snapshot names, until the report's
  retention ends (90 days after it is resolved, unless a legal or safety hold keeps it longer).

A sequenced take (migration 20270128300000) keeps its pieces in `social.take_segments`: each is either a clip of the
member's own (an upload) or a line of text, with where it plays around the original. **The snapshot reads only
`social.post_media`, so it holds none of a take's pieces.**

### Why it matters (confirmed gap)

- A moderator reviewing a reported sequenced take sees its caption and the original, but not the clips or lines of
  text that may be the reason for the report.
- If the author deletes the take after it was reported, `ops.take_segments_on_delete` queues every clip for deletion,
  and the drain does not hold them because no snapshot names them. **The evidence is deleted.** A take a moderator
  hides keeps its clips (they are only queued at pilot close), so hiding is not affected.
- Text pieces are never copied into the snapshot either, so once the take is gone, so is their wording.

Severity: not critical today. `take_sequencing` is off everywhere and the migration is held from member Production.
On Staging only test accounts can use it once switched on. It must be fixed before Production, and it is worth fixing
before sequenced takes are used beyond testing on Staging.

### Proposed fix (one migration, its own Staging check and rollback)

1. **Snapshot the pieces.** `app_report`, for a take with pieces, adds `segments` to the snapshot: for each piece its
   position, placement, moment, length, its text or its clip's two paths. At most ten pieces, so the snapshot stays
   small. Nothing else in the report changes.
2. **Hold the clips as evidence.** The drain's eligibility check also skips any path named in a kept snapshot's
   `segments`, exactly as it does for a post's photo or video today. Retention and legal holds work unchanged: when a
   snapshot is erased at the end of retention, its clips become deletable again.
3. **Let moderators see them.** `app_mod_report_media` (or a sibling, `app_mod_report_segments`) returns the pieces
   from the snapshot; post-media's moderator action signs the clip links the same way it signs a reported video. The
   moderation screen shows the pieces in order, with the text lines, under the original.
4. **Pilot close and deletion stay as they are.** Clips are still queued when a take is deleted or at pilot close; the
   drain simply holds the ones a report names, as it already does for photos and videos.

Tests: the local behaviour test (960) gains a report, delete and drain case proving the clips are held and then released
after retention; check 117 gains the hold; a rollback script restores the previous `app_report` and drain function.
No member-callable function is added, so the member surface and pilot access lists are unchanged (a moderator function
would be registered in the moderator lists).

Nothing about points, ledgers, attribution or the 50/50 split is touched.

## 2. A rollback switch for the live camera

### Today

The live camera (PR 318) is client code only. On the take screen it already sits behind `take_capture`. On Create Post
it has no switch: Camera always opens the live viewfinder, so the only way back would be reverting the frontend.

### Proposal

- A new switch, **`live_camera`**, in its own small migration. It is named by `app_features` like every other switch
  and changed only by the founder in Operational switches, with a recorded reason.
- **On:** Camera opens the live viewfinder on Create Post and on the take screen, as now.
- **Off:** the Camera button is not shown on either screen; Library stays. Camera never turns into a file picker, per
  the founder decision of Dec 14.
- **Where the switch does not exist yet** (a database without the migration, such as member Production today): the app
  treats it as off, so Production would never show the live camera until the migration and switch are approved there.
  This is safer than the alternative, which would treat a missing switch as on.
- On Staging the switch would be created **on**, so nothing the founder is testing changes. Every other SP-PRODUCT-004
  switch was created off; this is the one exception, and it needs the founder's approval.
- `take_capture` keeps its meaning on the take screen. With both, recording a take needs `take_capture` and
  `live_camera` on.

Cost: one small migration (switch, `app_features`), a few lines in the composer and take screen, a Staging check, and
tests for both states and for the missing switch.

## Decisions (December 15) and what was built

Both approved by the founder on December 15, 2026, for Staging. Production still needs separate approval.

**1. Clip moderation fix: built** as migration `20270128400000_sp004_take_report_evidence.sql`.

- `app_report` adds `segments` to the snapshot of a take with pieces (position, placement, moment, length, text, the
  clip's two paths, in order). An ordinary report's snapshot is unchanged.
- `ops.snapshot_holds_path` is the one hold rule: a path is held if the snapshot names it as the post's media or as a
  piece. The drain (`svc_media_drain_claim`) and the moderators' storage panel (`app_mod_media_status`) both use it.
  The drain also never takes a clip of a take that is still live.
- `app_mod_report_segments` (moderators only) returns the pieces in order; post-media's new `mod-take` action signs
  the clips exactly as a reported video, and the moderation screen lists every piece with its text or player.
- Retention is unchanged: when the snapshot is erased, the clips become deletable and the drain removes them; a legal
  hold keeps them.
- Tests: local behaviour test 970 (snapshot, moderator access, delete then hold, live take never claimed, legal hold,
  release after retention, no ledger change), Staging check 118, rollback script with its own test, the edge function
  tests and an app test for the moderator view.

**2. `live_camera` switch: built** as migration `20270128500000_sp004_live_camera.sql`.

- Created **off** since the SP-PRODUCT-004A split (Dec 15, 2026), like every other SP-PRODUCT-004 switch (it was first created on, and Staging, which applied it then, keeps its setting), named by `app_features`,
  changed only in Operational switches with a reason.
- Off, or missing (member Production today): no Camera button on Create Post, no recording on the take screen or in
  the sequence editor (including Record again). Library is always there and never becomes a camera, and Camera never
  becomes a file picker.
- Recording a take needs both `take_capture` and `live_camera`.
- Tests: local test 980 (created off, founder only with a reason, recorded, members follow it, nothing else changes),
  Staging check 119, rollback script with its own test, and app tests for on, off and missing.
