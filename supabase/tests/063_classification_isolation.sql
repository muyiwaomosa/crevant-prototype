-- Staging-safe, read-only: SP-MVP-EXT-001 stream B (20270105000000). Labels
-- stay where they are (DI-04, DI-05, PS-02): no function outside the
-- classification functions reads or writes the intel schema, so Home,
-- Discover, ads, creator insights and every other reader ignore labels; no
-- view reads it; and the classification functions read no member data
-- beyond what they need (never focus areas, interests, messages or comments).
-- Catalog reads only. Skipped until applied.

\set ON_ERROR_STOP on
select to_regnamespace('intel') is not null as classification_applied \gset
\if :classification_applied

do $$
declare
  allowed text[] := array[
    'public.svc_classify_gate', 'public.svc_classify_taxonomy', 'public.svc_classify_claim', 'public.svc_classify_release',
    'public.svc_classify_complete', 'public.svc_classify_run_done',
    'public.app_founder_classification_status', 'public.app_founder_classification_review', 'public.app_founder_classification_decide',
    'public.app_founder_classification_retry', 'public.app_founder_set_classification_settings',
    'public.app_my_post_labels', 'public.app_remove_post_label',
    -- SP-MVP-EXT-001 integration (20270106500000): the observed creator profile (self and founder only) and the founder's backfill.
    'public.app_observed_creator_profile', 'public.app_founder_classification_backfill',
    -- SP-MVP-EXT-001 B2 (20270109000000): creator correction proposals (author and founder only), the founder's
    -- direct versus derived comparison and rules. Checks 069 and 070 hold them to the same isolation.
    'public.app_propose_post_label', 'public.app_withdraw_label_proposal', 'public.app_my_label_proposals',
    'public.app_founder_label_proposals', 'public.app_founder_label_proposal_decide', 'public.app_founder_outcome_comparison',
    'public.app_founder_set_classifier_rules',
    -- SP-MVP-EXT-001 stream D (20270111000000): Discover's two guarded label readers (accepted or confirmed only,
    -- switch on, shadow mode off; observed creator topics only after the P18 opt-in; checked in 073). Server only.
    'discover.post_labels', 'discover.creator_observed_topics',
    -- SP-MVP-EXT-001 Wave 2 (20270117000000): creator post labels: the author sets and reads back their own post's
    -- labels, and Discover's guarded creator subject reader (goal_discover on, visible posts; checked in 083). None
    -- reads member data: the choices and suggestions (app_post_label_options) read no label at all.
    'public.app_set_post_labels', 'public.app_post_creator_labels', 'discover.creator_subjects',
    -- SP-ACT-001 (20270121000000): the sample publishing worker writes its own new post's creator labels exactly as
    -- app_set_post_labels does (creator_profiles on, an active taxonomy; checked in 089). It reads no member data.
    'ops.sample_publish_one',
    -- SP-ACT-001 visual content (20270125000000): when the owner's batch apply adds a photo and its alt text to an
    -- already-published sample post, these two helpers read the post's content hash and move that post's own
    -- creator labels to the new hash (no job, no provider call, no other label). They read no member data and
    -- write no post (the apply, which writes the post, never reads the intel schema itself; check 066).
    'ops.sample_label_hash', 'ops.sample_rehash_labels',
    -- SP-UX-002 v1.3 (20270126000000): public post topics, the topics a creator chose for their own post, shown on
    -- the post to members who may see it; source creator only, only while ux13_post_layout is on (pinned in 079).
    -- It reads no member data.
    'public.app_post_topics',
    -- SP-UX-002 v1.3 S4 (20270126300000): topic pages, the visible posts whose creator chose a topic (or, for an
    -- interest, its subject or one of its topics); source creator, topic and subject facets only, only while
    -- ux13_discover is on, in one read (pinned in 079). It reads no member data beyond the displayed counts.
    'public.app_topic_posts',
    -- SP-UX-002 v1.3 S5 (20270126600000): Home suggestions' one read of labels: the creator's own topic and subject
    -- labels of the given candidate posts, accepted or confirmed, only while ux13_home_suggestions is on (pinned in
    -- 079). It reads no member data; the matching with the member's interests happens in ops.home_suggest, which
    -- never reads the intel schema.
    'ops.home_topic_labels',
    -- SP-UX-002 v1.3 measures (20270126600000, AC-10-2): topics per post, how many topics the creator chose for each
    -- recent post of a genuine creator, counted (counts only, founder only, through ops.home_measures_report; pinned
    -- in 079). It reads no member data.
    'ops.post_topic_counts'];
  readers text[];
  views text[];
  nosy text[];
begin
  select coalesce(array_agg(distinct n.nspname || '.' || p.proname), '{}') into readers
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('intel', 'pg_catalog', 'information_schema')
    and p.prosrc ~ 'intel\.'
    and (n.nspname || '.' || p.proname) <> all (allowed);
  if cardinality(readers) > 0 then
    raise exception 'FAIL: classification isolation: functions outside the classification set read the intel schema: %', readers;
  end if;
  select coalesce(array_agg(c.oid::regclass::text), '{}') into views
  from pg_class c where c.relkind in ('v', 'm') and pg_get_viewdef(c.oid) ~ 'intel\.';
  if cardinality(views) > 0 then
    raise exception 'FAIL: classification isolation: views read the intel schema: %', views;
  end if;
  -- Named guarantees, in case a reader is ever added to the allow-list by mistake.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where (n.nspname = 'ads' or p.proname in ('app_discover_feed', 'app_discover', 'app_home_feed_page', 'app_feed',
                    'app_creator_insights', 'app_my_audience_summary', 'app_my_top_posts', 'app_post_insights_detail',
                    'app_suggested_creators', 'app_discover_people'))
               and p.prosrc ~ '(intel\.|post_labels|classification_jobs)') then
    raise exception 'FAIL: classification isolation: Home, Discover, ads or creator insights read labels';
  end if;
  -- The classification functions never read focus areas, interests, messages or comments.
  select coalesce(array_agg(distinct n.nspname || '.' || p.proname), '{}') into nosy
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname = 'intel' or (n.nspname || '.' || p.proname) = any (allowed))
    -- SP-UX-002 v1.3 S4 (20270126300000): a topic page shows each post's comment count, as every post list does;
    -- that one expression, exactly, is the only read of comments it may make.
    and (case when (n.nspname || '.' || p.proname) = 'public.app_topic_posts'
              then replace(p.prosrc, '(select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null)', '')
              else p.prosrc end) ~* '(member_topics|creator_topics|focus\.|messages|social\.comments|profile_details|ops\.connections)';
  if cardinality(nosy) > 0 then
    raise exception 'FAIL: classification isolation: classification functions read member data: %', nosy;
  end if;
  raise notice 'PASS: classification isolation: only the % classification functions touch labels; Home, Discover, ads and creator insights never do; no member data is read', cardinality(allowed);
end $$;

\else
\echo 'Skipped 063_classification_isolation.sql: 20270105000000 is not applied here.'
\endif
