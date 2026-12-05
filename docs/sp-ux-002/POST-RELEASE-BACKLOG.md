# Post-release backlog (Wave 2)

Recorded Dec 5, 2026, at the founder's staging acceptance. The release was
accepted for inactive Production deployment with these two observations. Neither
reopens the release scope.

## PRB-1. Discover showed no posts during acceptance (blocks Production activation of personalized Discover)

**Seen:** in the staging smoke test, B opened Discover, For you, and saw no posts.

**Founder decision (Dec 5):** accepted as a known pilot limitation. It does
not delay activation. It is monitored during the pilot (PILOT-LAUNCH-PACKAGE
section 4: weekly query and the onboarding mitigation) and investigated with
real member usage and feedback. The original gate, resolve before
`goal_discover` in Production, is replaced by this decision.

**Likely cause (from the code, not yet confirmed on staging):** For you has two
paths in `public.app_discover_for_you` (20270117000000):
* **Ranked**, for a member with declared preferences (`discover.rank`). This
  path accepts a post that has only a creator-chosen subject and no legacy
  topic.
* **Fallback**, for a member with no declarations. This path calls
  `public.app_discover_feed`, which 20270117000000 did not change. Both of its
  branches still require `s.topic is not null`, the legacy topic.

Posts published with the new subject chips have no legacy topic. So a member
without declarations (as B likely was) gets the fallback, and the fallback never
shows any of the new posts. On staging, where recent posts were made with the
chips, that is an empty feed. The integrated journey passed because its viewer
had declarations, which sent it down the ranked path.

Also by design: once B follows A, A's posts leave B's Discover (they show on
Home). After step 3 of the smoke test, A's new post would not appear in B's
Discover in any case.

**Confirm on staging (read only; the SQL editor; replace `<B username>`):**

```sql
-- Recent posts with only a subject versus a legacy topic.
select count(*) filter (where topic is null) as subject_only, count(*) filter (where topic is not null) as legacy_topic
from social.posts where deleted_at is null and created_at > now() - interval '30 days';

-- What B's For you returns, and by which path. Changes nothing.
begin;
select set_config('request.jwt.claims', json_build_object('sub',
  (select id from social.visible_members where username = '<B username>'), 'role', 'authenticated')::text, true);
set local role authenticated;
select r ->> 'mode' as mode, jsonb_array_length(r -> 'items') as items from public.app_discover_for_you(30) as r;
rollback;
```

If `mode` is `fallback` with 0 items, and most recent posts are `subject_only`,
the cause is confirmed.

**Fix direction (a later update, with its own migration and test):** let the
fallback accept a post with a creator-chosen subject, the same way the ranked
path does (`discover.creator_subjects`), and add a journey row for a viewer
with no declarations.

## PRB-2. Browse Discover by the expanded categories

**Ask:** the 22 subjects offered when publishing should also be offered on
Discover, so members can explore content by category.

**Timing:** deferred by the founder (Dec 5), a later update, not this release. Today Discover's topic filter uses
the legacy topics (`app_discover_feed(p_topic)`), so it would need to filter by
the subject, building on the PRB-1 fallback fix.
