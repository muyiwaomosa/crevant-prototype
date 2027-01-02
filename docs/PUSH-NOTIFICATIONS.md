# Phone notifications

Status: **live on member Production since December 30, 2026.** The founder approved the screens and the privacy notice wording on December 29, 2026. Steps 2 to 7 below are done on member Production, in the order database, keys, worker, schedule, notice, switch; the founder reported a real notification arriving on their phone. The runs are in the evidence log of docs/MEMBER-PRODUCTION.md. Step 1 was skipped by founder decision (Production first), so nothing here is set up on Staging beyond its database change.

## What members get

| When | What | At first |
|---|---|---|
| Right away | Reactions, comments and replies, mentions | on |
| Once a day, together, from 6 pm | Likes and reposts, new followers | on |
| Once a day, together, from 6 pm | New posts from people you follow | off |

* Quiet hours, 10 pm to 8 am in the member's own time zone, are on. What happens then waits in Activity.
* "Show names and words" is on. Off, the lock screen only says "New on Splitpost".
* More than 3 in one minute, or 6 in an hour, become one quiet "5 new comments."
* A message about one post shows its picture (from 20270206000000, docs/SHARED-POSTS.md), never with names and words off, and not on iPhones, where Apple shows the app's icon.
* Nobody's Clique is ever mentioned, and neither are points. Blocked and muted people, hidden posts and things already read send nothing.
* Offered once a post is up. "Not now" waits 30 days, twice at most. Always in Settings, Notifications.
* An iPhone or iPad can only show them once Splitpost is on the home screen (iOS 16.4 or later): there the offer leads to the picture guide first.
* Signing out stops them on that device; signing out everywhere stops them on every device.

## How it works

1. `public/sw.js` shows a notification and opens its page. It has no fetch handler and keeps no copy of the app.
2. `src/push.ts` and `src/app/v8/pushV8.tsx` ask, register the browser (`app_push_device_add`) and save the choices (`app_push_save`).
3. pg_cron calls the Edge Function `push-notifications` every minute (`scripts/db/schedule-push-notifications.sql`). It returns at once while the switch is off.
4. The function calls `svc_push_claim`. The database decides who hears what and records it before anything is sent, so a failed run sends less, never twice.
5. The function encrypts each message to the member's browser (RFC 8291) and hands it to that browser's own push service: Google, Apple, Mozilla or Microsoft. They cannot read it. They charge nothing.

Kept in `ops`, readable only by these functions: the browser's address and two keys, the choices, the time zone, and how far each member has been told. No message is stored.

## Who can have them

`app_push_state` answers "not available" unless all three hold: the switch is on, the worker has run once with its public key, and the member has accepted privacy notice 1.7 or later. While it does, the app shows no offer, no row and no page. A database without the functions reads the same.

## Turning it on, in order

Each numbered step on member Production is a founder approval of its own.

1. **Staging first.** Staging is behind member Production (checked December 29, 2026: it lacks migrations 20270131600000 to 20270131980000 and the current app), so bring it up to date first. Then do steps 2, 4, 5, 6 and 7 there, and try a real iPhone and a real Android phone: turn on, get a reaction, tap it, quiet hours, block in the phone's settings, sign out.
2. **The database change.** Apply 20270131990000 with the normal reviewed release (docs/MEMBER-PRODUCTION.md). It creates the switch off.
3. **The privacy notice 1.7.** Publish the wording and require it, together (docs/policies/PUBLISHING.md; the approved wording is docs/privacy-notice-1.7-interim.md). In the same sitting add it to the Community Champions list, or members who accept 1.7 drop out of Champions: `ops.set_champions_privacy_versions('founder', array['1.5-interim','1.6-interim','1.7-interim'], ...)`. On staging the notice is the review copy, 1.7-review (docs/policies/interim-1.0/review), required there only.
4. **The keys.** On your own computer: `node scripts/push-keys.mjs`. Put the three values in the project's Edge Function secrets, and `PUSH_WORKER_KEY` in Vault as `push_worker_key`. Staging and member Production each get their own.
5. **The worker.** Set `pushNotificationsFunctionApproved` to true in a reviewed PR, then deploy and verify `push-notifications` (docs/FUNCTIONS-DEPLOYMENT.md).
6. **The schedule.** Run `scripts/db/schedule-push-notifications.sql` with `mode=check`, then `apply`.
7. **The switch.** Control Center, "Phone notifications". The first minute stores the public key; from then on members see it.

## Turning it off

* Switch off in Control Center: nothing more is sent or offered, within a minute. Every choice is kept.
* Remove the schedule: `mode=remove`. Remove the function: `scripts/functions/deploy.mjs delete`.
* Remove the database change: `scripts/db/staging-rollback-push-notifications.sql` (tested by `scripts/db/rollback-push-notifications-test.sh`). It deletes every device and choice.
* If a private key may have leaked, make new ones (step 4) and store them. Members' devices register again when they next open Splitpost.

## Not proven here

The automated tests do not reach Apple's or Google's services: the encryption is checked against the published example, the listener in Chromium, and everything else against a real database. Delivery to a real phone was confirmed by the founder on member Production on December 30, 2026; the report does not say whether it was an iPhone or an Android phone, so the other kind is still to be tried.
