# SP-UX-002: Discover recommendation rules (proposal for founder approval)

**Status: proposal, December 2, 2026. Not approved, not implemented.** No
ranking logic changes until the founder approves the exact rules below
(SP-UX-002 decision 6b.2). Nothing in this document changes code, a
migration or a database.

* **Base:** [discover-tour-media-assessment.md](discover-tour-media-assessment.md)
  sections A1 to A6, and the current `public.app_discover_feed(text, integer)`
  (`supabase/migrations/20261231400000_ux_baseline.sql:283`, replaced by
  `20261231500000_ux_refinement.sql:1284-1389`).
* **Founder direction (Dec 1):** declared interests are the starting point;
  observed *meaningful* engagement (saves, comments, reposts) improves
  relevance; never likes, views, opens, watch time, points, Connection Score,
  earnings or popularity; keep fair discovery, creator rotation, freshness,
  diversity and exploration of new topics; no sensitive-interest profiling;
  member controls to update interests, turn behavioural personalisation off
  and reset what was learned.

## 1. What stays exactly as it is

These parts of today's function are unchanged and are restated so the
approval covers the whole rule:

| Rule | Value today | Source |
|---|---|---|
| Eligibility | Live posts with a topic, under **30 days** old, not the viewer's own, creator not followed and not muted, creator visible (no block either way, not suspended) | `20261231500000:1311-1321`, joins on `social.visible_members` |
| Creator cap | At most **2 posts per creator** per page, the creator's newest first | `:1324-1341` |
| Rounds | Every creator's first post before anyone's second | `nth`, `:1384` |
| Daily rotation | `md5(author_id || UTC day)` inside each band, then recency | `:1349` |
| Repost lift | A post under 7 days old moves up **at most 2 places** inside its band, from distinct legitimate reposters (`social.discover_repost_lift`) | `:1238-1273`, `:1355-1361` |
| Page size | `p_limit` default 30, maximum 50; no cursor | `:1386` |
| Topic chosen (`p_topic`) | Only that topic; no tiers beyond 1 | `:1313`, `:1318` |
| Signature and columns | `(p_topic text, p_limit integer)` returning the same 16 columns | `:1285-1291` |

**Never read** (today and after this change): `social.likes` (except the
existing `liked_by_me` / `like_count` display columns), `social.post_views`,
`social.post_opens`, `social.shares`, `sim.*` (points, ledger, video
sessions, qualifications, earnings), follower counts, Connection Score,
levels. Checks 033 and 034 stay green; a new check (section 9) asserts it.

## 2. Sensitive topics

The topic list is fixed by `20261123000000_profile_details.sql:38-55` (17
topics; no other migration inserts topics):

| Topic (slug) | Sensitive? | Proposed for inferred affinity |
|---|---|---|
| Food & cooking (`food`), Money & business (`money`), Tech (`tech`), Learning (`learning`), Music (`music`), Film & TV (`film`), Comedy (`comedy`), Gaming (`gaming`), Art & design (`art`), Fashion & beauty (`style`), Books & writing (`books`), Sports (`sports`), Travel (`travel`) | No | Allowed |
| Fitness (`fitness`) | Borderline (can hint at health) | Allowed **[to be confirmed: counsel]** |
| **Health & wellness (`wellness`)** | **Yes: health** | **Excluded** |
| **Faith & Spirituality (`faith`)** | **Yes: religion** | **Excluded** |
| **Family & parenting (`family`)** | Yes in practice (can reveal pregnancy, children, family status) | **Excluded** (recommended) **[to be confirmed]** |

There are no politics, sexuality, ethnicity or trade-union topics today.

* Excluded topics are **never inferred** from behaviour. A member who
  *declares* one of them still gets it as a declared interest (their own
  choice), and its posts can still appear to anyone as exploration (tier 2),
  which is not personalised.
* **Fail-safe:** the function uses an **allowlist** of inferable topics, not
  a blocklist, so any topic added later is not inferable until a migration
  adds it on purpose. The list lives in one immutable helper,
  `social.discover_inferable_topics()` returning `text[]` (server only, no
  grants). No table change.

## 3. Parameters

| Name | Value | Meaning |
|---|---|---|
| `W` | 30 days | Signal window, ending now |
| Signals | Saves, meaningful comments, reposts | See section 4.2. Never likes, views, opens, shares outside, watch time |
| `MIN_POSTS` | 2 | Distinct posts (not the member's own) needed for a topic to count |
| `MAX_AFFINITY` | 3 | Affinity topics at most |
| Affinity share | ≤ one third of tier 1 on the page | Affinity never displaces declared interests |
| Exploration floor | `floor(L / 7)` slots: **4 of 30**, 7 of 50 | Tier 2 positions 7, 14, 21, 28 |
| Per-topic cap | `floor(0.4 × L)`: **12 of 30** | No topic fills more than 40% of a page |
| Engaged posts | Excluded | Posts the member saved, commented on or ever reposted |
| `L` | `least(greatest(coalesce(p_limit, 30), 1), 50)` | Page length, as today |

## 4. The ordering algorithm, step by step

Everything is computed on read inside `app_discover_feed`. No profile, score
or topic list is stored. Steps 4.2 and 4.3, the exploration floor and the
topic cap apply only to **For you** (`p_topic is null`); a chosen topic
(`p_topic`) keeps today's behaviour exactly.

### 4.1 Settings and switches

```sql
v_uid      := social.current_member();
L          := least(greatest(coalesce(p_limit, 30), 1), 50);
select coalesce(d.discover_personalised, true), d.discover_learning_reset_at
  into v_personal, v_reset
  from social.profile_details d where d.user_id = v_uid;      -- no row: true, null
v_learn    := p_topic is null
              and v_personal
              and ops.feature_on('discover_affinity');          -- existing switch table, created OFF
v_since    := greatest(now() - interval '30 days', coalesce(v_reset, '-infinity'));
D          := array(select mt.topic from social.member_topics mt
                    join social.topics t on t.slug = mt.topic and t.active
                    where mt.user_id = v_uid);                  -- declared, at most 5
```

(`ops.feature_on`, `20261212000000_privacy_and_switches.sql:49`, is the
existing switch read, as `post_viewer_counts` uses in `20261231600000:56`.)

### 4.2 Affinity topics (only if `v_learn`)

```sql
with signals as (
  select sv.post_id, sv.saved_at as at  from social.saves sv
   where sv.member_id = v_uid and sv.saved_at > v_since
  union all
  select c.post_id, c.created_at        from social.comments c
   where c.author_id = v_uid and c.deleted_at is null and c.created_at > v_since
     and social.meaningful_comment(c.body)                      -- the same 20-character rule as points use
  union all
  select r.post_id, r.created_at        from social.reposts r   -- current reposts only: an undone repost is withdrawn
   where r.reposter_id = v_uid and r.created_at > v_since
)
select p.topic
  from signals s join social.posts p on p.id = s.post_id
 where p.deleted_at is null and p.author_id <> v_uid and p.topic is not null
   and p.topic = any (social.discover_inferable_topics())       -- section 2 allowlist
   and not (p.topic = any (D))                                  -- declared topics are already tier 1
 group by p.topic
having count(distinct s.post_id) >= 2                           -- MIN_POSTS; one post counts once
 order by count(distinct s.post_id) desc, max(s.at) desc,
          (select t.sort_order from social.topics t where t.slug = p.topic)
 limit 3;                                                       -- MAX_AFFINITY
-- => A (text[]); empty when v_learn is false
```

Followed creators' posts count as signals (they show the member's own
interest); they are still never *shown* in Discover (eligibility).

### 4.3 Engaged posts (always, for For you)

```sql
E := set of post ids from
       social.saves        where member_id   = v_uid
     ∪ social.comments     where author_id   = v_uid and deleted_at is null
     ∪ social.repost_firsts where reposter_id = v_uid   -- ever reposted, even if undone
```

No window and no dependence on personalisation or reset: this is a
repetition rule, not a preference. Likes are **not** used, even to exclude.

### 4.4 Candidates and classes

Today's eligibility (section 1), plus `s.id <> all(E)` when `p_topic is null`.
A chosen topic (`p_topic`) is unchanged: no exclusion, no cap, no floor.

```sql
src  := case when p_topic is not null            then 'chosen'
             when s.topic = any (D)               then 'declared'
             when s.topic = any (A)               then 'affinity'
             when cardinality(D) = 0              then 'open'      -- new member with no interests
             else                                  'explore' end;
tier := case when src = 'explore' then 2 else 1 end;
src_rank := case src when 'affinity' then 1 else 0 end;            -- affinity after declared
```

### 4.5 Creator cap, rounds, bands, lift

```sql
nth      := row_number() over (partition by creator_id
                               order by tier, src_rank, posted_at desc, post_id desc);
keep only nth <= 2;                                               -- 2 per creator across the page
band_pos := row_number() over (partition by tier, nth
                               order by md5(author_id::text || v_day), created_at desc, id);
lift     := case when created_at > now() - interval '7 days'
                 then coalesce(discover_repost_lift.places, 0) else 0 end;   -- 0..2, unchanged
nudge    := case when src = 'affinity' and cardinality(D) = 0 then 1 else 0 end;
-- ordered tier-1 queue T1 and tier-2 queue T2:
T1 order by nth, src_rank * (cardinality(D) > 0)::int,
            band_pos - lift - nudge, lift desc, band_pos
T2 order by topic_round, nth, band_pos - lift, lift desc, band_pos
   -- topic_round = row_number() over (partition by topic order by nth, band_pos):
   -- each exploration topic's first post before any topic's second, so the
   -- 4 exploration slots show up to 4 different new topics
```

So with declared interests, round 1 is every declared creator's first post,
then every affinity creator's first post, then round 2. Without declared
interests, an affinity post moves at most 1 place (plus the unchanged repost
lift of at most 2) inside its round.

### 4.6 Page assembly (a short plpgsql loop; the candidate set is small)

```text
floor_E   := case when p_topic is null and cardinality(D) > 0 then floor(L / 7) else 0 end
topic_cap := case when p_topic is null then floor(0.4 * L) else L end
page := []; deferred := []
for pos in 1 .. L:
    explore_slot := (pos % 7 = 0) and explored < floor_E
    pick := next acceptable from T2 if explore_slot
            else next acceptable from T1
    if none: pick := next acceptable from T1, else from T2       -- fill from whichever has posts
    if none: exit
    append pick to page
acceptable(x):
    topic_count[x.topic] < topic_cap                 -- else move x to `deferred`, try the next
    and (x.src <> 'affinity' or cardinality(D) = 0
         or 3 * (affinity_on_page + 1) <= tier1_on_page + 1)   -- affinity ≤ a third of tier 1
         -- an affinity post that fails waits in its queue and is retried at the next position;
         -- one that never fits is dropped (never moved to tier 2)
if page shorter than L: append `deferred` in order until L    -- the topic cap defers, never empties a page
return page in order, with tier and reason (4.7)
```

Effects: tier 2 (outside declared and affinity topics) gets at least 4 of 30
places whenever it has posts, interleaved at positions 7, 14, 21 and 28, not
only when tier 1 is short. Affinity never reduces that floor. If tier 1 runs
out, tier 2 fills the rest (as today).

### 4.7 Reason line (`reason` column)

| Case | Text |
|---|---|
| `chosen` | "In {label}, the topic you chose" (unchanged) |
| `declared` | "Because you're interested in {label}" (unchanged) |
| `affinity` | "Because you saved, commented on or reposted posts about {label}" (new) |
| `open` | "New in {label}. Choose interests to tailor this" (unchanged) |
| `explore` | "New on Splitpost, outside your interests: {label}" (unchanged) |

The affinity line is returned only to the member themselves; nobody else
sees it. With personalisation off, the affinity line never appears.

## 5. How declared and observed interact

* **Declared first, always.** Declared posts lead every round; affinity posts
  follow them in the same round and are capped at a third of tier 1.
* **Observed adds, never removes.** Affinity can only add up to 3 topics the
  member hasn't declared. It never demotes or hides a declared topic, and
  engagement in a declared topic doesn't change its rank (declared topics are
  excluded from affinity).
* **Exploration is protected.** The 4-of-30 floor is computed before
  affinity, and affinity topics leave tier 2, so the remaining tier 2 is
  genuinely new topics, one per topic first.
* **Undo means undo.** An unsaved post, a deleted comment or an undone repost
  stops counting at once (current-state tables), so a member who withdraws
  engagement withdraws the signal. Exclusion (4.3) still uses
  `repost_firsts`, so an undone repost isn't shown again.

## 6. Special cases

| Member | Behaviour |
|---|---|
| **New, no interests, no engagement** | Everything is `open` (tier 1), today's order: rounds, rotation, repost lift, 2 per creator; plus the 40% topic cap. Reason: "New in {label}. Choose interests to tailor this". No floor (there is no tier 2). |
| **Interests, no engagement yet** | `A` is empty. Declared posts in tier 1, exploration floor of 4, topic cap, engaged-post exclusion. |
| **No interests, with engagement** | Affinity posts get a 1-place nudge in their round; the third-of-tier-1 cap doesn't apply (everything is tier 1). |
| **Personalisation off** | `v_learn` is false, `A` is empty: exactly the "interests, no engagement" behaviour. Declared interests, exploration floor, topic cap, rotation and exclusion still apply. No affinity reason line. |
| **After a reset** | Signals at or before `discover_learning_reset_at` are ignored; `A` rebuilds from later saves, comments and reposts (2 distinct posts per topic). Effective at the next load: nothing is stored. |
| **Turning personalisation back on** | Sets `discover_learning_reset_at = now()` too, so activity while it was off is never used. |
| **`discover_affinity` switch off** (until notice v1.1 is required) | As "personalisation off" for everyone. The non-behavioural rules (floor, topic cap, exclusion) apply from the migration's apply. |
| **Chosen topic (`p_topic`)** | Unchanged from today. |

## 7. Member controls and storage

### 7.1 Controls

| Control | Exists? | Where |
|---|---|---|
| Update declared interests | **Yes.** `DetailsEditor` ("Your interests", up to 5) on **Edit profile** (`/app/profile`, `ProfileFace`, `src/app/pages.tsx:1319-1321`; editor `src/app/profileDetails.tsx:359`), saved by `app_set_profile_details` (replace in full); also first-time setup step 2 (`profileDetails.tsx:214`). Settings has **no** Discover entry today. | Keep; link to it from the new Settings screen |
| Turn off behavioural personalisation (keep declared interests) | No | New |
| Reset what Discover has learned | No | New |
| See what Discover has learned | No (recommended for transparency) | New, read-only |

### 7.2 Storage: two columns, no new table

Verified table: **`social.profile_details`** (`20261123000000_profile_details.sql:60`),
one row per member (`user_id` primary key, `on delete cascade` from
`public.profiles`), private (RLS on, reached only through functions), and
already the home of the member's own profile settings (identity, bio, follow
reason, website). It sits next to `social.member_topics`.

```sql
alter table social.profile_details
  add column discover_personalised      boolean not null default true,
  add column discover_learning_reset_at timestamptz;
```

* No row means `true` / `null` (members who skipped setup may have none).
* Setters upsert only these columns (`insert ... on conflict (user_id) do
  update set ...`) and never touch `onboarded_at`, `hidden_at` or the other
  details. A moderator hiding profile details doesn't change them.
* Deleted with the account (cascade). Included in the member's data export
  **[to be confirmed: check the export reads `profile_details`]**.
* Rejected alternative: `social.member_milestones` (`20261231400000:88`),
  which records onboarding milestones, not settings.

### 7.3 Functions (all `security definer`, own data only, `authenticated` only)

| Function | Does |
|---|---|
| `app_discover_settings()` returns `jsonb` | `{personalised, learning_reset_at, learned_topics: [label...]}`: `learned_topics` is `A` computed exactly as in 4.2 for the caller, empty while personalisation or the switch is off |
| `app_set_discover_personalised(p_on boolean)` | Sets the column; when turning **on** from off, also sets `discover_learning_reset_at = now()` |
| `app_reset_discover_learning()` | Sets `discover_learning_reset_at = now()` |

Both setters use the existing `social.content_rate_check` pattern (e.g. 30
an hour). No analytics event beyond what exists **[to be confirmed]**.

### 7.4 UI (Frontend, Package A follow-on)

**Settings → Discover and interests** (`/app/settings/discover`), a new row in
`SettingsPage` (`src/app/pages.tsx:1270`) after "Privacy, sharing and ads":

1. **Your interests**: the declared chips and "Edit interests", linking to
   Edit profile's interests (or embedding `DetailsEditor`'s topic picker).
2. **Use my activity to improve Discover** (switch, on by default):
   "Discover also uses the topics of posts you saved, commented on or reposted
   in the last 30 days. Turn this off to use only the interests you choose."
3. **What Discover has learned**: "Travel, Music" (or "Nothing yet"). Health,
   faith and family topics are never learned **[to be confirmed]**.
4. **Reset what Discover has learned** (button with a confirm): "Discover
   will ignore your earlier saves, comments and reposts and start learning
   again. Your interests, saves and reposts themselves don't change."

The affinity reason line on a Discover tile links here ("Why am I seeing
this?"). Hidden entirely while `discover_affinity` is off, except item 1.

## 8. Privacy notice wording

Aligned with the v1.1 draft (`policy-drafts/MEMBER-PRIVACY-NOTICE-1.1-DRAFT.md`,
section 3, Discover bullet) and edited there in this branch:

> To suggest posts in Discover. Discover starts from the interests you
> choose. It also uses the topics of posts you saved, commented on or
> reposted in the last 30 days, and gives a small lift to posts that several
> members reposted (counted, never named). It never uses your likes, views,
> watch time, points or Connection Score, and it never works out an interest
> in health, faith or family from your activity [to be confirmed]. The topics
> are worked out each time you open Discover: we don't store them as a
> profile, and nobody else sees them. In Settings, Discover and interests,
> you can turn this off, so Discover uses only the interests you choose, and
> you can reset what Discover has learned, so it ignores your earlier saves,
> comments and reposts. We keep only your choice and when you last reset.

Section 8 ("Your choices") gains: "**Discover:** turn off the use of your
activity, or reset what Discover has learned, in Settings, Discover and
interests." Re-acceptance: v1.1 stays a required version (CHANGES file,
section 2).

## 9. Acceptance criteria (staging, accounts A to E)

1. **Declared first:** A (interest Food) sees Food posts first in round 1;
   with affinity Travel (A saved 2 Travel posts by different creators) Travel
   posts appear after Food in each round, with the affinity reason line.
2. **Bounded:** affinity posts ≤ `floor(tier-1 posts on the page / 3)` and
   never above 10 of 30; at most 3 affinity topics.
3. **Threshold:** one saved Travel post (or two actions on the same post)
   creates no affinity; a like, view, open, watch or outside share never does.
4. **Exploration:** with ample Food supply, A still sees at least 4 tier 2
   posts in 30, at positions 7, 14, 21 and 28, from different topics when
   available.
5. **Topic cap:** no topic exceeds 12 of 30 unless the page could not be
   filled otherwise (deferred posts at the end).
6. **Exclusion:** a post A saved, commented on or reposted (even undone)
   never appears in For you; a post A only liked still can.
7. **Sensitive:** saving 5 Health & wellness posts (or Faith, Family) creates
   no affinity and no reason line; declaring Health still works.
8. **Off:** with personalisation off, A's page equals the "no engagement"
   page; declared order, floor, cap and exclusion unchanged; no affinity line.
9. **Reset:** after reset, `learned_topics` is empty and stays empty until 2
   new posts in a topic are engaged with; turning personalisation off and on
   again also ignores activity from the off period.
10. **Unchanged parts:** creator cap 2, rotation per UTC day, repost lift ≤ 2
    places, 30-day eligibility, signature and columns; a member with no
    interests and no engagement gets today's order (except the topic cap).
11. **Switch:** with `discover_affinity` off, no member gets affinity; the
    settings screen hides items 2 to 4.
12. **Catalog checks:** a new check that `app_discover_feed`,
    `app_discover_settings` and `social.discover_inferable_topics` reference
    no `likes` (outside the display columns), `post_views`, `post_opens`,
    `shares`, `sim.` or follower counts; the allowlist contains no `wellness`,
    `faith` or `family`; 033 and 034 stay green; pgTAP 052's order assertions
    updated; `EXPLAIN` of the function at pilot scale.

## 10. Migration and sequence

* **M6 `20261231900000_discover_rules.sql`, after founder approval** (listed
  in `supabase/members-independent-migrations.txt`): the two columns,
  `social.discover_inferable_topics()`, the `discover_affinity` switch (off),
  `create or replace public.app_discover_feed(text, integer)` (same signature
  and columns), and the three member functions. It defines nothing a held
  migration (20261223000000 to 20261227000000) defines, and touches no
  points, ledger or award path.
* **Or folded into M4** (`20261231700000`) if approved before M4's staging
  apply, replacing M4's planned Discover part (SP-UX-002 section 7, Package B).
* The non-behavioural rules (floor, topic cap, exclusion) take effect when
  the migration is applied to Production at the founder's gate; affinity only
  when `discover_affinity` is switched on, after notice v1.1 is published and
  required (authorization level 5).

## 11. Decisions requested

1. Approve the parameters in section 3 and the algorithm in section 4.
2. Sensitive topics: exclude Health & wellness and Faith & Spirituality
   (recommended, required); Family & parenting (recommended); Fitness stays
   inferable **[to be confirmed: counsel]**.
3. Exploration interleaved at every 7th position with a per-tile label (the
   grid's tier divider is replaced by the tile label), or grouped after the
   divider at the end of the page. Recommended: interleaved.
4. Storage on `social.profile_details` and the Settings screen in 7.4.
5. M6 after approval, or folded into M4.
