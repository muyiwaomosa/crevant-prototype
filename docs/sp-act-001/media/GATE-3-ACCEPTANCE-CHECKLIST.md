# Gate 3: founder acceptance of the opening experience on staging

**Result (Dec 8, 2026): all 26 checks passed at staging `f10e3f3`; safeguards `true, 0, 0, 2`. Accepted by the founder; Gate 3 closed.**

After the staging synchronization (PR #271) is merged and the `splitpost-app` staging deployment is Ready. Staging only (`kpudeppgokpjhvaqrprn`, app https://splitpost-app-git-staging-crevant.vercel.app). Member Production untouched; registration and sample publishing paused; Gate 4 not authorized.

Use a phone (about 390 px wide) and a laptop. Each row passes or fails; a failure is reported with the row number and a screenshot, and nothing else changes.

## What staging can and cannot show

* Shown: the new member first run, profiles (your own, the 22 sample creators with picture and cover), the sample creator disclosures, following and Clique, and the safeguards.
* Not shown: sample creator posts in feeds. Sample publishing is paused, so no sample post is published on staging; the 90 opening photos sit on their queued posts, verified from the stored files and the database (G3 register entries). Seeing them in a feed needs publishing, which is a Gate 4 decision.

## A. Before starting

| # | Check | Pass when |
|---|---|---|
| A1 | Vercel, project `splitpost-app`, latest `staging` deployment | Ready, built from the PR #271 merge commit |
| A2 | Open the staging app in a private window, reload once | The sign-in page loads with no error |

## B. First run of a new member (new tester account on staging)

Register a fresh tester through a staging invitation or referral link, as in the earlier staging acceptance. Registration on member Production stays paused.

| # | Check | Pass when |
|---|---|---|
| B1 | After confirming the email | Four welcome screens, in cobalt, ivory, seafoam and apricot, with dots; Next, Back, swipe and arrow keys all move between them; they fit the phone screen without scrolling |
| B2 | Name | Display name and username, the username suggested |
| B3 | "What brings you to Splitpost?" | Learn and explore, Connect with people, Create and share |
| B4 | "What are you into?" | Interests; the choice is kept |
| B5 | "What matters to you right now?" | Optional; Skip works |
| B6 | Creator information | Shown only after choosing Create and share |
| B7 | "Let's put a face to your name." | Optional: Add profile picture, I'll do this later, and Skip for now; skipping does not block anything |
| B8 | End of the first run | Lands on Discover (or the page the link pointed to) |
| B9 | Sign in as the same tester in another browser | No welcome screens and no onboarding steps again |
| B10 | Help | Replays the welcome screens |

## C. Your own profile

| # | Check | Pass when |
|---|---|---|
| C1 | Profile order | Cover and round picture with an ivory ring; name and @username; bio; topic chips; Followers and Following on one row; Edit profile and Share; "More about me" collapsed; Posts and Reposts tabs |
| C2 | Camera buttons | Cobalt buttons on your picture (bottom right) and cover (top right); a visitor never sees them |
| C3 | Profile picture sheet | Choose a photo, Take a photo where supported, Remove, Cancel; "Profile picture updated." only after the upload succeeds; on cancel the old picture stays |
| C4 | New picture | Appears at once on the profile, post cards, comments and the composer, without reloading |
| C5 | Edit profile | Four sections: Appearance, Identity, Creator information, Visibility |
| C6 | Private interests | Never shown as creator topics on the profile |

## D. The 22 sample creators

Open each from Discover (People) or search. The 22 usernames: aikowanders, arjunatwork, ayoplays, bennyjokes, camillewears, danielreflects, diegoplays, elenareads, gracewell, hannahlearns, imanitalks, julesplays, kofihelps, kwamemoney, linfixes, marcusmoves, noorsketches, rosacooks, ruthremembers, samwatches, sofiagrows, tomathome.

| # | Check | Pass when |
|---|---|---|
| D1 | Picture and cover | All 22 show their own picture and wide cover; the face or subject sits inside the visible area on phone and laptop; no grey or empty placeholder |
| D2 | Disclosure | "Sample creator" badge and "run by Splitpost" on every one; the link opens the About sample creators page |
| D3 | Identity | Name, @username, bio and topics as in `content/PERSONAS.md` |
| D4 | Posts tab | An empty state, no broken image or empty media frame (nothing is published on staging) |
| D5 | Same picture everywhere | The picture on Discover People, the profile and any follow list is the same image |

## E. Relationships with a sample creator (as the tester)

| # | Check | Pass when |
|---|---|---|
| E1 | Follow, then Join Clique | Both work; Followers count changes |
| E2 | Counts | The sample creator is not counted as a member (`select count(*) from ops.member_access` unchanged) |

## F. Safeguards (staging SQL Editor, read only)

```sql
select (select paused from ops.sample_publishing) as publishing_paused,
       (select count(*) from ops.sample_post_queue where status = 'published') as published,
       (select count(*) from ops.sample_actions where action = 'queue_resumed') as queue_resumed,
       (select count(*) from ops.sample_post_queue where content_key in ('travel-s05','family-s06') and format = 'text' and upload_id is null) as text_only_pair;
```

Pass: `true, 0, 0, 2`.

## Result

All rows pass: the founder accepts Gate 3, and Claude records it and closes the gate. Gate 4 (member Production, including the decision on the 1,386 later photo posts and on publishing) stays a separate founder decision.
