-- Discover corrections (SP-GAM-002 section 10, founder-reported). Review
-- guide: docs/DISCOVERY.md, "Discover corrections".
--
-- Newly registered members did not appear when someone searched for what
-- they are about. People search (public.app_discover_people with a query)
-- matched only the username and the display name (20261124000000), so a new
-- member with no posts could be found by name alone. This widens the search
-- to what a member has already made public, and nothing else:
--
--   * their bio and "why follow" (shown on their profile and Discover row),
--     a word or the start of one, three letters at least;
--   * what they post about (social.creator_topics, shown on their profile by
--     app_member_creator_topics), when the search names that topic;
--   * the topics of their own live posts, when the search names that topic.
--
-- Hidden profile details (social.profile_details.hidden_at, set by a
-- moderator) hide the bio, the follow reason and the posting topics from the
-- search too, as they do everywhere else.
--
-- Not matched: a member's interests (social.member_topics). They personalise
-- Discover, and members have no setting for whether others may find them by
-- interest, so a search never uses them (the founder decides; see the review
-- guide). Browsing People from a topic's "People into" link is unchanged.
--
-- "Names a topic" is the app's rule (src/app/discoverSearch.ts): the words
-- start a word of the label ("cook", "food and cooking"), are the slug, or one
-- meaningful word of three letters or more starts a word of the label or a
-- longer form of one ("travelling"). "and", "&" and punctuation are ignored.
--
-- Everything else is as before: the same columns, the same visible members
-- (complete profile, active membership, no block, not suspended), the same
-- order with people matched by name first while searching, the same limit.
-- Same signature and privileges: the app needs no change to use it.
--
-- HELD from member Production (supabase/members-held-migrations.txt) until
-- the founder approves it there; applied to staging as usual.

create or replace function public.app_discover_people(p_query text default null, p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, username text, display_name text, identity text, bio text, follow_reason text,
  topics text[], shared_topics integer, post_count bigint, follower_count bigint,
  followed_by_me boolean, in_my_clique boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_q text := nullif(lower(pg_catalog.btrim(coalesce(p_query, ''))), '');
  v_topic text := nullif(lower(pg_catalog.btrim(coalesce(p_topic, ''))), '');
  -- The search, lower case, without "&", "and" or punctuation.
  v_norm text := pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(coalesce(p_query, '')), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g'));
  v_topics text[];
begin
  -- The approved topics the search names (none under two letters).
  v_topics := case when pg_catalog.char_length(v_norm) < 2 then '{}'::text[] else
    (select coalesce(array_agg(t.slug), '{}')
     from social.topics t
     cross join lateral (select pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(t.label), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g')) as label) l
     where t.active
       and (pg_catalog.strpos(' ' || l.label, ' ' || v_norm) > 0
            or t.slug = v_norm
            or exists (select 1 from pg_catalog.regexp_split_to_table(v_norm, ' ') w
                       where pg_catalog.char_length(w) >= 3
                         and w <> all (array['and', 'the', 'for', 'with', 'about', 'from', 'into', 'post', 'posts', 'people', 'topic', 'topics'])
                         and (w = t.slug
                              or exists (select 1 from pg_catalog.regexp_split_to_table(l.label, ' ') lw
                                         where pg_catalog.starts_with(lw, w)
                                            or (pg_catalog.char_length(lw) >= 4 and pg_catalog.starts_with(w, lw)))))))
  end;
  return query
  select p.id, p.username, p.display_name,
         case when d.hidden_at is null then d.identity end,
         case when d.hidden_at is null then d.bio end,
         case when d.hidden_at is null then d.follow_reason end,
         case when d.hidden_at is null then
           coalesce((select array_agg(m.topic order by t.sort_order)
                     from social.member_topics m join social.topics t on t.slug = m.topic
                     where m.user_id = p.id and t.active), '{}')
         else '{}'::text[] end,
         case when d.hidden_at is null then
           (select count(*)::integer from social.member_topics m
            join social.member_topics mine on mine.topic = m.topic and mine.user_id = v_uid
            join social.topics t on t.slug = m.topic and t.active
            where m.user_id = p.id)
         else 0 end as shared,
         (select count(*) from social.posts s where s.author_id = p.id and s.deleted_at is null),
         (select count(*) from social.follows f where f.creator_id = p.id),
         exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = p.id),
         exists (select 1 from social.clique_members c where c.fan_id = v_uid and c.creator_id = p.id and c.removed_at is null)
  from social.visible_members p
  left join social.profile_details d on d.user_id = p.id
  where p.id <> v_uid
    and (v_q is null
         or pg_catalog.strpos(p.username, v_q) > 0
         or pg_catalog.strpos(lower(p.display_name), v_q) > 0
         -- What they have made public: a word of their bio or why follow (three letters at least).
         or (d.hidden_at is null and pg_catalog.char_length(v_norm) >= 3
             and (pg_catalog.strpos(' ' || pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(coalesce(d.bio, '')), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g'), ' ' || v_norm) > 0
                  or pg_catalog.strpos(' ' || pg_catalog.regexp_replace(pg_catalog.regexp_replace(lower(coalesce(d.follow_reason, '')), '&|\mand\M', ' ', 'g'), '[^[:alnum:]]+', ' ', 'g'), ' ' || v_norm) > 0))
         -- What they post about, when the search names it.
         or (d.hidden_at is null and exists (select 1 from social.creator_topics ct
                                             where ct.user_id = p.id and ct.topic = any (v_topics)))
         -- The topics of their own live posts.
         or exists (select 1 from social.posts s
                    where s.author_id = p.id and s.deleted_at is null and s.topic = any (v_topics)))
    and (v_topic is null or (d.hidden_at is null and exists (
         select 1 from social.member_topics m join social.topics t on t.slug = m.topic and t.active
         where m.user_id = p.id and m.topic = v_topic)))
  order by (v_q is not null and (pg_catalog.strpos(p.username, v_q) > 0 or pg_catalog.strpos(lower(p.display_name), v_q) > 0)) desc,
           shared desc,
           (select max(s.created_at) from social.posts s where s.author_id = p.id and s.deleted_at is null) desc nulls last,
           p.username
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_people(text, text, integer) is 'Other visible members to follow. A search matches the username or display name, a word of the public bio or why follow, what they post about, or the topics of their live posts; never their interests. Shared interests first (people matched by name first while searching). An interest (p_topic) narrows to members who chose it.';
