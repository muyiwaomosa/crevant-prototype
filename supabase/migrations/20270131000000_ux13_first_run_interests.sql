-- SP-UX-002 v1.3 correction: first-run interests reach My Interests (20270131000000).
--
-- The defect: first run (and Settings' profile details) saves interests through public.app_set_profile_details, which
-- writes only social.member_topics. My Interests (public.app_my_interests) and Home suggestions (ops.home_suggest) read
-- social.member_interest_nodes, which is filled from social.member_topics only by social.member_interests_copy_legacy
-- when ux13_my_interests is switched on (20270126300000). So a member who completes first run after the switch went on
-- has an empty My Interests and gets no interest-matched Home suggestions.
--
-- The correction, and nothing else:
--   1. public.app_set_profile_details is unchanged except that, while ux13_my_interests is on, it also adds this
--      member's interests to social.member_interest_nodes with exactly the insert of social.member_interests_copy_legacy
--      (by legacy slug, active taxonomy version, never a deprecated interest, source 'legacy_copy', adding only), filtered
--      to the caller. With the switch off it writes exactly what it wrote before. Nothing is removed from My Interests:
--      a member edits My Interests itself to remove one (app_set_my_interests removes it from both tables).
--   2. The same additive insert runs once for everyone, which repairs members who joined after the switch went on. It
--      only adds missing rows; a pick a member removed in My Interests is not re-added, because that removal also
--      removed it from social.member_topics.
--   Both carry one guard social.member_interests_copy_legacy lacks: an interest is not added for a member who holds
--   some of its topics in My Interests (My Interests writes the interest's slug to social.member_topics for a topic
--   pick, so adding the whole interest would widen "Football" to "All of Sports").
-- No trigger on social.member_topics (check 008 forbids one), no table change, no client change, no switch change.
-- Forward only. Rollback: scripts/db/staging-rollback-ux13-first-run-interests.sql restores the function exactly as
-- 20270116000000 wrote it; rows already added to My Interests are kept (they are the member's own interests).

create or replace function public.app_set_profile_details(p_identity text, p_bio text, p_follow_reason text, p_topics text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_identity text := nullif(lower(pg_catalog.btrim(coalesce(p_identity, ''))), '');
  v_bio text := nullif(pg_catalog.regexp_replace(coalesce(p_bio, ''), '^\s+|\s+$', '', 'g'), '');
  v_reason text := nullif(pg_catalog.regexp_replace(coalesce(p_follow_reason, ''), '^\s+|\s+$', '', 'g'), '');
  v_topics text[];
  v_onboarded boolean;
  v_limit integer := taxonomy.selection_limit('interests');
begin
  if v_identity is not null and v_identity not in ('creator', 'fan', 'both') then
    raise exception 'invalid_identity' using errcode = 'P0001', detail = 'Choose creator, fan or both.';
  end if;
  if v_bio is not null and char_length(v_bio) > 160 then
    raise exception 'bio_too_long' using errcode = 'P0001', detail = 'Keep your bio to 160 characters.';
  end if;
  if v_reason is not null and char_length(v_reason) > 140 then
    raise exception 'follow_reason_too_long' using errcode = 'P0001', detail = 'Keep this to 140 characters.';
  end if;
  if (v_bio is not null and v_bio ~ '[\u0001-\u001F\u007F-\u009F]')
     or (v_reason is not null and v_reason ~ '[\u0001-\u001F\u007F-\u009F]') then
    raise exception 'invalid_text' using errcode = 'P0001', detail = 'Use a single paragraph without special characters.';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_topics
  from unnest(coalesce(p_topics, '{}')) x where x is not null;
  -- O2 (20270116000000): over the limit only when something is added; keeping or removing stored interests is always
  -- allowed (a member who chose more while member_preferences was on can still save after it goes off).
  if cardinality(v_topics) > v_limit
     and exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.member_topics m where m.user_id = v_uid and m.topic = x)) then
    raise exception 'too_many_topics' using errcode = 'P0001', detail = pg_catalog.format('Choose up to %s interests.', v_limit);
  end if;
  if exists (select 1 from unnest(v_topics) x where not exists (select 1 from social.topics t where t.slug = x and t.active)) then
    raise exception 'unknown_topic' using errcode = 'P0001', detail = 'Choose interests from the list.';
  end if;

  v_onboarded := exists (select 1 from social.profile_details d where d.user_id = v_uid and d.onboarded_at is not null);

  -- The details row first: its row lock serialises concurrent saves by the
  -- same member, so the interests can never exceed the limit.
  insert into social.profile_details as d (user_id, identity, bio, follow_reason, onboarded_at)
  values (v_uid, v_identity, v_bio, v_reason, pg_catalog.now())
  on conflict (user_id) do update
    set identity = excluded.identity, bio = excluded.bio, follow_reason = excluded.follow_reason,
        onboarded_at = coalesce(d.onboarded_at, excluded.onboarded_at), updated_at = pg_catalog.now();

  delete from social.member_topics m where m.user_id = v_uid and m.topic <> all (v_topics);
  insert into social.member_topics (user_id, topic)
  select v_uid, x from unnest(v_topics) x
  on conflict do nothing;

  -- 20270131000000: while My Interests is on, the same interests reach it (additive, as social.member_interests_copy_legacy).
  if ops.feature_on('ux13_my_interests') then
    insert into social.member_interest_nodes (member_id, node_id, source, created_at)
    select t.user_id, n.id, 'legacy_copy', t.added_at
    from social.member_topics t
    join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.kind = 'interest' and n.legacy_slug = t.topic
     and n.status <> 'deprecated'
    where t.user_id = v_uid
      -- A member who chose only some of an interest's topics in My Interests keeps that choice: their legacy topic is the
      -- interest's slug (the dual write), and adding the whole interest would widen it.
      and not exists (select 1 from social.member_interest_nodes x
                      join taxonomy.nodes c on c.version_id = n.version_id and c.id = x.node_id and c.parent_id = n.id
                      where x.member_id = t.user_id)
    on conflict (member_id, node_id) do nothing;
  end if;

  -- The first time setup is done (saved or skipped): follow the official
  -- account, as the setup screen says, and receive the welcome post (20261225000000).
  if not v_onboarded then
    perform social.official_onboarding_follow(v_uid);
  end if;
end;
$$;
comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5, or 200 while member_preferences is on; a longer list is refused only when it adds an interest, 20270116000000) and marks setup done. The identity preference is descriptive only and grants nothing. The first time, the member follows the official Splitpost account (disclosed on screen) and receives the welcome post. While ux13_my_interests is on, the interests are also added to My Interests (additive, as social.member_interests_copy_legacy, 20270131000000).';

-- Repair members who saved interests after My Interests was switched on: the same additive insert for everyone, with
-- the same guard (an interest is never added for a member who holds some of its topics). Idempotent.
insert into social.member_interest_nodes (member_id, node_id, source, created_at)
select t.user_id, n.id, 'legacy_copy', t.added_at
from social.member_topics t
join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.kind = 'interest' and n.legacy_slug = t.topic
 and n.status <> 'deprecated'
where not exists (select 1 from social.member_interest_nodes x
                  join taxonomy.nodes c on c.version_id = n.version_id and c.id = x.node_id and c.parent_id = n.id
                  where x.member_id = t.user_id)
on conflict (member_id, node_id) do nothing;
