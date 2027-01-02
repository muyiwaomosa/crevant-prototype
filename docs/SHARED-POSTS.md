# Shared posts for people without an account, and pictures in notifications

Status: **built, off.** Migration 20270206000000. Nothing is shown to a visitor until the founder has done every step below.

## What people get

* **Opening a shared link without an account** (`app.splitpost.ca/p/<post>?r=<link>`): the whole photo or video, the caption, the topic, when it was posted and the creator's name, then "Join Splitpost" (with the sharer's invitation) and "Sign in". After joining they land on that post. Comments and likes stay members only. A signed-in member goes straight to the post in the app.
* **A preview beside the link** in chat apps: the post's picture, who shared it and the first words.
* **A picture in phone notifications:** the post's picture where Splitpost's second logo was. The small Splitpost mark stays.

## Who decides

The database, every time (`app_public_post`, `svc_public_post`). A post opens only if all of these hold:

1. the previews switch is on (`ops.set_public_previews`);
2. the creator accepted Member Privacy Notice 1.10 **and** Terms 1.2, or later. Terms 1.1 let Splitpost show a post to members only, so nobody's posts open before they agree;
3. the creator hasn't turned shared posts off (Settings, Privacy, sharing and ads);
4. the post is live: not deleted, hidden or reported, from an active, visible creator;
5. the limits hold: 600 opens a minute overall, 60 for one post.

An open adds one to that day's count for the post and the link. Nothing about the visitor is kept and no points are earned.

## How it works

* **The page:** `src/public/PublicPostPage.tsx` asks post-media's `public-post`, which needs no sign-in, reads at most 1,024 bytes and signs links that end by themselves (photos 60 minutes, videos 30). Until post-media is deployed it falls back to the text-only answer.
* **The preview:** `vercel.json` sends only known link readers to `api/link-preview.js`. It asks for the small picture, isn't counted as an open, and is kept for 60 seconds. Anything else gets Splitpost's own card. People always get the app.
* **The notification:** `push-notifications` adds a link to the small picture, only for a message that opens one post. With "Show names and words" off, and for grouped or daily messages, there is none. If it can't be had, the message goes out without it. `public/sw.js` accepts only Splitpost's own storage.

## Limits to know

* Apple shows the app's icon in web notifications, never a picture, so this part is for Android and computers.
* Videos opened by visitors use the same video data allowance as members'.
* `robots.txt` on the app keeps every crawler out, so readers that obey it (X and LinkedIn among them) may show the link without a picture.
* A chat app can keep the picture it copied.

## Turning it on (founder, member Production, in this order)

1. **Database:** the "Production database release" workflow. The plan must list exactly 20270206000000.
2. **post-media:** deploy and verify (docs/FUNCTIONS-DEPLOYMENT.md).
3. **The documents:** publish and require Privacy Notice 1.10-interim and Terms 1.2-interim together (docs/MEMBER-PRODUCTION.md; wording approved by the founder on January 2, 2027).
4. **The switch:** `select ops.set_public_previews('founder', true, 'Shared posts: notice 1.10 and Terms 1.2 are required');`
5. **push-notifications:** deploy and verify. Last, because notifications go only to members who accepted the required documents, so nobody gets a picture before agreeing to the notice that says so.

Shared posts start after step 4, creator by creator as each accepts. Notification pictures start after step 5.

## Turning it off

* `select ops.set_public_previews('founder', false, '<reason>');` closes every link for visitors at once.
* To remove the database part: `scripts/db/staging-rollback-shared-posts.sql`, with previews off.
