# SP-ACT-001 Gate 4: remaining founder actions and acceptance (G4-10B to G4-12)

One list, in order, from December 9, 2026 to the pilot start. Every file runs in the **member Production** SQL Editor (`brfdqkondnnzsguailcc`) from `main`. Each file that changes something refuses with `STOP:` and changes nothing when a condition fails; if you see a STOP, send it to Claude and do not work around it. Read-only files can be run as often as you like.

Times are Toronto. The openers publish from **December 10, 08:00** to **December 11, 08:03**; the later posts start on **December 12**.

## 1. The list

| # | When | Action | Expected | Done |
|---|---|---|---|---|
| **A. Today, December 9** | | | | |
| 1 | Before Dec 10, 08:00 | G4-10B, if not already run: `docs/sp-act-001/media/gate-4/10-guarded-resume.sql` | `queue_paused` false, `overdue` 0, `next_opening_toronto` 2026-12-10 08:00, `last_opening_toronto` 2026-12-11 08:03, `openers_waiting` 110 | ☐ |
| 2 | Today | Delete this environment's two network secrets (member Production, and the leftover staging host `kpudeppgokpjhvaqrprn.supabase.co`) | None left; the upload key is already revoked (401 twice) | ☐ |
| 3 | After 1 | **The diagnostic:** `docs/sp-act-001/media/gate-4/11-production-diagnostic.sql`, with your alternate account's username on its first line. Send Claude the whole result | Section 2 | ☐ |
| 4 | Today | **Profiles walk** (G4-11, possible today): the 22 profiles (`https://app.splitpost.ca/app/u/<username>`, list in `GATE-3-ACCEPTANCE-CHECKLIST.md` section D): picture and cover match, name and username right, "Sample creator, run by Splitpost" badge and bio disclosure | All 22 right | ☐ |
| 5 | Today | **The 8 in-place photos** (art, books, food, gaming, music, sports, style and travel `s01`): photo matches the post, alt text present, feed and full size open, likes and comments still there | All 8 right | ☐ |
| 6 | Today | **Auth settings** (owner session 9c, look only, change nothing): Authentication, sign-ups allowed, Confirm email on, Site URL `https://app.splitpost.ca`, SMTP through Resend | As listed | ☐ |
| 7 | Today | **Points preparation** with the alternate account: accept any updated documents the app asks for; follow and add to its Clique at least two sample creators whose openers come on Dec 10 (the diagnostic's `account.clique_creators_next_opening` shows each one's next time) | Diagnostic `account.policies_outstanding` false; at least one creator with a Dec 10 time | ☐ |
| **B. December 10, from 08:00 (openers publishing)** | | | | |
| 8 | After the first openers | **Connection Points acceptance test** (section 3) | +4 points for the first qualified view of each new opener from a Clique creator | ☐ |
| 9 | During the day | **Opening photos spot check** as they publish: image matches the post, alt text, full size opens, travel-s05 and family-s06 are text | Right | ☐ |
| 10 | Any time | The diagnostic again (optional): `opening_published` rising, `overdue` 0, `failures` 0, `published_photo_posts_without_photo` 0 | As stated | ☐ |
| **C. December 11, after 08:03** | | | | |
| 11 | After the last opener | `docs/sp-act-001/owner-session/07d-opening-posts-check.sql` | `opening_published` 132, every other value true (including `registration_still_paused`) | ☐ |
| 12 | After 11 | The diagnostic once more | `opening_published` 132, `opening_waiting` 0, `published_photo_posts_with_photo` 90, `..._without_photo` 0, `failures` 0, `later_dates_unchanged` true, registration still paused | ☐ |
| 13 | After 12 | **Production acceptance:** your decision that items 1 to 12 passed (send Claude the 07d and diagnostic results) | Accepted | ☐ |
| **D. G4-12, December 11, after acceptance, before December 12, 00:00** | | | | |
| 14 | After 13 | `docs/sp-act-001/owner-session/10-open-registration.sql` (one statement since Dec 9; **this opens registration**) | `external_access_approved` true, `registration_paused` false, capacity 103, 50, 25 | ☐ |
| 15 | Right after 14, before Dec 12, 00:00 | `docs/sp-act-001/owner-session/11-pilot-start.sql` | `pilot_starts_at` 2026-12-12 05:00:00+00 (00:00 Toronto), `events` 1 | ☐ |
| 16 | After 15 | A referral link in a private window: the form and the four current documents show; `referral_auto_confirm` stays off | Right | ☐ |
| 17 | After 16 | Send Claude the results of 14 to 16. Claude records the close of Gate 4 in one records PR | Gate 4 complete | ☐ |

Registration does not open before item 13. If anything in sections B or C fails, stop there and send Claude the result; registration stays closed.

## 2. What the diagnostic should read today (item 3)

* **publishing:** `queue_paused` false, `cron_sample_publishing_active` true, `opening_published` 22, `opening_waiting` 110, `overdue` 0, `next_opening_toronto` 2026-12-10 08:00, `last_opening_toronto` 2026-12-11 08:03, `failures` 0, `later_1980_approved` 1980, `later_first_toronto` on 2026-12-12, `later_dates_unchanged` true.
* **media:** `pictures` 22, `covers` 22, `opening_photos_ready` 90, `opening_photo_missing` 0, `opening_text` 42, `published_photo_posts_with_photo` 8, `published_photo_posts_without_photo` 0, `published_awaiting_image` 0, `later_photo_posts` 0, `video_posts_by_sample` 0.
* **registration:** `registration_paused` true, `capacity` [103, 50, 25], `external_access_approved` false (item 14 sets it), `pilot_starts_at_toronto` null (item 15 sets it), `policies_required_current` true, `registration_funnel_on` true, `referral_auto_confirm_off` true, `official_account_set_up` true, `sample_creators_visible` 22, `sample_sign_in_disabled` 22, `sample_not_members` true, `cron_retention_active` true.
* **connection_points:** `clique_loyalty_on` true, `reading_sessions_on` true, `rewards_paused` false, `emergency_earning_paused` false, `emergency_bonus_paused` false, `config_in_force` loyalty-eb2-a, `config_approved` true, `base_points` 4, `earning_creators_max` 25, `new_content_window_hours` 168, `post_must_follow_clique_join` true, `reading_rule_in_force` reading-v3, `legacy_like_comment_earning_stopped` true, `sample_award_guard_on` true, `points_to_sample_accounts` 0.
* **account:** `policies_outstanding` false, `clique_sample_creators` at least 1, `clique_creators_next_opening` lists Dec 10 or 11 times.

Anything different: send the result to Claude before item 8. `reading_sessions_on` false, `rewards_paused` true or an emergency pause would each stop all earning by themselves; they are settings, so report them, do not change them.

## 3. Connection Points acceptance test (item 8, December 10)

**What earns** (Rewards Rules 1.4-interim, `docs/policies/interim-1.0/REWARDS-RULES.md` sections 2, 4 and 5; checked in the code and on a stand-in): Connection Points are paid only for a **qualified view** of a **new post** by a creator in your **Clique**, 4 points, once per post. Likes, comments, saves, follows and Clique joins earn nothing since the December 5 handover. The post must be published after you added the creator to your Clique and within the last 168 hours, and the creator must hold one of your 25 earning places. Sample creators earn for genuine members like any creator; only awards **to** sample accounts are blocked. Your alternate account earned nothing earlier because every post it could see was published before it joined those Cliques (publishing has been paused since December 8). That is the rule working, not a defect.

**Steps:**

1. Before (item 7): the account follows the creator and has them in its Clique, and has accepted the current documents.
2. After the creator's opener publishes (`clique_creators_next_opening` time), open the app as the alternate account and find the post in your feed or on the creator's profile.
3. Let the post settle fully on screen (at least 60% visible, not scrolling), one post at a time. Keep it there for its reading time: a **photo** 5 seconds (or its caption's reading time if longer); a **text** post about 1 second per 5 words, at least 4 and at most 60 seconds.
4. The Connection Points balance rises by **4** (refresh the points screen if needed).
5. Repeat on a second creator's new post: another 4. The same post again: no more points (once per post).
6. Negative check: an opener published **before** the Clique join (any Dec 8 introduction) earns nothing (the diagnostic records it as `posted_before_clique`).
7. Run the diagnostic with the username: `account.qualified_views_of_sample_posts` at least 2, `account.awards` has `issued` at least 2 (and `posted_before_clique` from step 6), `account.loyalty_points` up by 8, `connection_points.points_to_sample_accounts` still 0.

**Pass:** steps 4 to 7 as stated. **If no points:** send the diagnostic result. The `account` section names the reason: `reading_rejections` and `reading_session_outcomes` (the view did not qualify), or `awards` keys such as `not_in_clique`, `posted_before_clique`, `not_new_content` or `beyond_clique_limit` (it qualified but the rule refused it). Nothing in the test changes any setting.

## 4. Stops and rollback (unchanged)

* Publishing: `select ops.sample_queue_pause('founder', 'incident: <why>');`
* Registration after item 14: `select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);` and the hard stop `select ops.set_external_access('founder', false);`
* Connection Points: the loyalty emergency earning pause (`sim.loyalty_emergency`), Claude prepares it if ever needed.
* App: Vercel instant rollback. post-media: version 5 (`GATE-4-PRODUCTION-PLAN.md` section 10).

## 5. Validation (Dec 9, local stand-in of member Production after G4-8 and G4-10)

The diagnostic, `07d`, the one-statement `10-open-registration.sql` and `11-pilot-start.sql` were run on a throwaway copy of the stand-in with the openers published, in three execution modes (psql; the whole file as one query; statement by statement on separate connections): 24 of 24. `07d` all true with 132; the diagnostic reads 132 published, 0 waiting, 90 photo posts with their photo, 0 without; `10` refuses unless the capacity is D2 (gate closed, registration paused), then opens with 103, 50, 25 and no pilot start, and a second run changes nothing; `11` sets 2026-12-12 00:00 Toronto once, a second run changes nothing. Points: a member who added a sample creator to their Clique, then had a qualified view of that creator's next opener, was issued 4 points; a view of the creator's earlier opener was refused as `posted_before_clique`; no sample account received points.

## Outcome (December 11, 2026)

Section D ran in a changed form under founder decisions of December 10: `owner-session/11b-pilot-start-now.sql` (pilot start at the moment of opening, replacing item 15's `11-pilot-start.sql` and its December 12, 00:00 time) and then item 14's `10-open-registration.sql`, unchanged. Pilot start **December 11, 2026, 11:32 Toronto**; registration open at 103, 50, 25. Founder-approved exceptions to this checklist: GX-1 (all 132 openers before registration), GX-2 (section 3's non-founder Connection Points check deferred to monitored pilot acceptance) and GX-3 (the pilot start time). Record: [../PILOT-LAUNCH-RECORD.md](../PILOT-LAUNCH-RECORD.md).
