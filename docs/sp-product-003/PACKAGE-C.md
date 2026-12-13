# SP-PRODUCT-003 v3.1 Package C: reposts and reactions (Staging)

Migration `20270127100000_pkgc_reactions.sql`, held from member Production until a separate release approval.
Everything new sits behind one switch, `reactions`, created off.

## What it changes

* **Repost menu.** While `reactions` is on and a take is allowed on the post, the repost button opens a small menu:
  Repost (or Undo repost) and Add your take. Otherwise the button reposts at once, exactly as before. Reposting still
  earns nothing.
* **Add your take.** Opens Create with the original shown above the composer. The take is the member's own post (text,
  or a photo or video with an optional caption), published through the same function as every post
  (`app_create_post`: the same rules, limits and request ids), plus a reaction record, in one step
  (`app_create_reaction`).
* **The embedded original.** A take shows the original by reference, never a copy: its creator, time, up to three
  lines of text and a thumbnail of its media, opening the original's own page. If the original is deleted or hidden,
  the card says it is no longer available; if its creator is blocked or suspended, it says it isn't available and
  shows nothing of it. The original creator stays credited ("A take on a post by ...") while they are a visible
  member.
* **Reaction discovery.** Any post with takes shows "N takes", opening `/app/post/:id/takes` (newest first, 20 a page).
* **Creator permissions.** Settings, privacy: who may add their take on your posts (everyone, people who follow you,
  or nobody; everyone by default). Takes already made stay.

## Rules (enforced by the database)

* Never on one's own post, never on a take (one level only, so attribution is never divided twice), only as the
  creator's setting allows, never across a block, and only on a live post.
* One take per member per original: duplicate reward prevention for the simulation.
* Persistent attribution: `social.reactions` can't be changed or deleted directly. If the original post is ever erased,
  its id becomes null and the original creator stays recorded.
* Each take's attribution is copied once into `sim.shadow_reaction_links` (Package B) by a trigger. The shadow engine
  then splits the creator side of a qualified view of the take 50/50 between the original creator and the
  contributor, for the take's whole eligible lifetime. Referral points are never divided.

## What it does not change

* No earning rule, balance, award, ledger or payment. Reactions earn nothing in the live economy; the 50/50 split is
  in the pilot simulation only.
* No feed function is changed: the cards read takes in batches (`app_post_reactions`, at most 100 posts a call), only
  where the server names `reactions` in `app_features`. On member Production nothing is read.
* No media is copied: the original's thumbnail comes from the original post itself.

## Decision for the founder's review

A take on a take is refused (the repost menu shows only Repost there). This keeps attribution to one original creator
and one contributor, as the 50/50 table describes. If the founder prefers chains, the original creator would need a
rule for nested splits first.

## Tests

* `supabase/tests-local/870_pkgc_reactions.sql`: off by default; takes, idempotency, one per member per original, own
  post, take on a take, empty take, creator setting, blocks; cards for available, removed and unavailable originals;
  take counts and the Takes list; persistent attribution and the simulation link; nothing live changes.
* `supabase/tests/105_pkgc_reactions.sql`: staging-safe catalog check.
* `scripts/db/rollback-pkgc-reactions-test.sh`: the Staging rollback (`REMOVE STAGING PACKAGE C`).
* `src/app/api.pkgc.test.ts`, `src/app/packageC.test.tsx`: the calls, their fallbacks, the cards, the repost menu,
  publishing a take and the creator setting.

## Founder acceptance on Staging

1. Deploy the database (`Deploy database to staging`, branch `staging`, mode `apply`, then `check`).
2. With `reactions` off, the repost button reposts at once and no card changes.
3. Turn on `reactions`. On another member's post, the repost button offers Repost and Add your take. Add a take with
   text, then one with a photo, on two different posts: each shows the original embedded and its creator credited.
4. The original now shows "1 take", opening the Takes list.
5. Delete one original: the take says the original is no longer available and still credits its creator.
6. In Settings, privacy, choose Nobody: Add your take disappears from your posts for other members.
7. Turn `reactions` off again at any time from the Control Center; takes already made keep showing their original.
