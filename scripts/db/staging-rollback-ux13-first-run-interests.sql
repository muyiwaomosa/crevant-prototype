-- Staging only: undoes 20270131000000 (SP-UX-002 v1.3 correction: first-run interests reach My Interests). Never run
-- it against a Production project. Tested locally by scripts/db/rollback-ux13-first-run-interests-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux13-first-run-interests.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 FIRST RUN INTERESTS' -f ...
--
-- Puts back public.app_set_profile_details exactly as 20270116000000 wrote it (source and comment; its grants are
-- unchanged by 20270131000000) and removes the migration record. Interests already added to My Interests are kept: they
-- are the members' own interests. Every member, interest, post, ledger row and switch is kept as it is.
--
-- Refuses, changing nothing, if the record is missing, the function is not the one 20270131000000 wrote, or a later
-- migration is recorded.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX13 FIRST RUN INTERESTS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX13 FIRST RUN INTERESTS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131000000')
     or to_regprocedure('public.app_set_profile_details(text, text, text, text[])') is null
     or position('20270131000000' in pg_get_functiondef('public.app_set_profile_details(text, text, text, text[])'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270131000000 first-run interests), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- public.app_set_profile_details, exactly as 20270116000000 wrote it.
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

  -- The first time setup is done (saved or skipped): follow the official
  -- account, as the setup screen says, and receive the welcome post (20261225000000).
  if not v_onboarded then
    perform social.official_onboarding_follow(v_uid);
  end if;
end;
$$;

comment on function public.app_set_profile_details(text, text, text, text[]) is 'Saves the member''s own details and interests (at most 5, or 200 while member_preferences is on; a longer list is refused only when it adds an interest, 20270116000000) and marks setup done. The identity preference is descriptive only and grants nothing. The first time, the member follows the official Splitpost account (disclosed on screen) and receives the welcome post.';

delete from supabase_migrations.schema_migrations where version = '20270131000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_set_profile_details is as 20270116000000 wrote it; interests already in My Interests are kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
