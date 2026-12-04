-- SP-MVP-EXT-001 stream A, EXT-WP1 (CR-03 to CR-06): the creator profile
-- store, declared intelligence only. FOUNDATIONS ONLY, BUILT INACTIVE behind
-- the creator_profiles switch, created OFF. No screen asks for any of this
-- yet; the question wording, the public display wording ("Self-described"),
-- the background types offered (P22), the faith and personal experience
-- consent (P15), the description length (P17) and the default visibility
-- (P16) are founder decisions still open (09-PRIVACY-GOVERNANCE-RISK.md
-- section 15). Nothing reads this store for ranking, suggestions, ads,
-- classification or insights yet (CR-09 is stream D's, behind its own switch).
--
-- Independent of the migrations held from member Production and of the
-- other SP-MVP-EXT-001 streams: new tables and functions; the switch list
-- and the content action names are widened from whatever they are when it
-- runs; no existing function changes.
--
-- social.creator_topics (at most 3 of the 17 interest slugs, 20261211000000)
-- is kept exactly as it is, with its readers (app_suggested_creators,
-- app_member_creator_topics, app_my_creator_setup): CR-04 extends it with
-- social.creator_subjects beside it, holding taxonomy interest (subject) and
-- topic (specific topic) ids. An interest node maps to its legacy slug
-- (taxonomy.nodes.legacy_slug), so the two lists compare by slug; no slug
-- row is copied or changed.
--
--   1. Switch creator_profiles, OFF. Only the founder changes it (recorded).
--   2. Tables in social (public-facing by nature, 09 section 15.2), keyed to
--      the member and deleted with the account; no grants:
--        creator_purposes    sharing purposes (taxonomy sharing intent or
--                            purpose ids, CR-03)
--        creator_subjects    subjects and specific topics (interest and
--                            topic ids, CR-04)
--        creator_outcomes    "how my content helps people" (outcome ids,
--                            CR-05). Stored whatever purposes are chosen:
--                            the screen offers them only for teaching or
--                            inspiration (the seed's asks_creator_outcomes)
--        creator_background  background type per subject (CR-06): one of the
--                            seed's seven types (taxonomy background_type
--                            ids), an optional subject, self_declared always
--                            true and verified_at reserved (always null: no
--                            function sets it, CR-12), shown publicly only by
--                            the creator's choice per item. A faith and
--                            values background, or personal experience in an
--                            elevated or high subject, is stored only with a
--                            consent wording version and time (09 15.3)
--        creator_profile_settings  the short background description (at most
--                            280 characters, one paragraph of plain text) and
--                            the visibility choices: purposes, subjects,
--                            outcomes and description each private until the
--                            creator makes them public (default private)
--   3. Owner functions: app_my_creator_profile(), app_set_creator_profile(jsonb)
--      (replaces the sections given), app_clear_creator_profile(). The setter
--      refuses while the switch is off; reading returns nothing then;
--      clearing always works.
--   4. Public read: app_creator_profile(member): only what that creator chose
--      to show, labelled self-declared, for a visible member whose profile is
--      not hidden under report; nothing at all while the switch is off.
--
-- No creator profile function reads the focus store (check 060), so a
-- creator's own private focus areas never pre-fill or leak into it.

-- ---------------------------------------------------------------------------
-- 1. The switch, off, and the rate-limit name, both widened from the lists in force.

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('creator_profiles' = any (v_list)) then
    v_list := v_list || 'creator_profiles'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('creator_profiles', false);

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'social.content_actions'::regclass and c.conname = 'content_actions_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('save' = any (v_list)) then
    raise exception 'the content action names could not be read';
  end if;
  if not ('creator_profile' = any (v_list)) then
    v_list := v_list || 'creator_profile'::text;
  end if;
  alter table social.content_actions drop constraint content_actions_action_check;
  execute pg_catalog.format('alter table social.content_actions add constraint content_actions_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- ---------------------------------------------------------------------------
-- 2. The tables.

create table social.creator_purposes (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  purpose_id  text not null check (purpose_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(purpose_id) <= 120),
  added_at    timestamptz not null default pg_catalog.now(),
  primary key (user_id, purpose_id)
);
comment on table social.creator_purposes is 'Why a creator shares (CR-03): taxonomy sharing intent or purpose ids. Declared by the creator only. Public only if creator_profile_settings.purposes_public. Written only through public.app_set_creator_profile.';

create table social.creator_subjects (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  node_id   text not null check (node_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(node_id) <= 120),
  kind      text not null check (kind in ('interest', 'topic')),
  added_at  timestamptz not null default pg_catalog.now(),
  primary key (user_id, node_id)
);
comment on table social.creator_subjects is 'What a creator shares about (CR-04): taxonomy subjects (interest ids) and specific topics (topic ids), beside the 17-slug social.creator_topics, which is unchanged. Declared by the creator only. Public only if creator_profile_settings.subjects_public. Written only through public.app_set_creator_profile.';

create table social.creator_outcomes (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  outcome_id  text not null check (outcome_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(outcome_id) <= 120),
  added_at    timestamptz not null default pg_catalog.now(),
  primary key (user_id, outcome_id)
);
comment on table social.creator_outcomes is 'How a creator hopes their content helps people (CR-05): taxonomy outcome ids. A description of intended content, never a claim of expertise or results. Public only if creator_profile_settings.outcomes_public. Written only through public.app_set_creator_profile.';

create table social.creator_background (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  background_type  text not null check (background_type in ('bkg.professional', 'bkg.personal_experience', 'bkg.education',
                                                             'bkg.research_learning', 'bkg.faith_values', 'bkg.hobbies_creative',
                                                             'bkg.everyday_life')),
  subject_id       text check (subject_id is null or (subject_id ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(subject_id) <= 120)),
  self_declared    boolean not null default true check (self_declared),
  verified_at      timestamptz check (verified_at is null),
  is_public        boolean not null default false,
  consent_text_id  text check (consent_text_id is null or consent_text_id ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  consented_at     timestamptz,
  added_at         timestamptz not null default pg_catalog.now(),
  constraint creator_background_consent check ((consent_text_id is null) = (consented_at is null))
);
create unique index creator_background_once on social.creator_background (user_id, background_type, coalesce(subject_id, ''));
comment on table social.creator_background is 'A creator''s self-declared background per subject (CR-06): one of the seven seed types, optionally for a subject. self_declared is always true and verified_at always null (reserved; Splitpost verifies nothing, CR-12). Private unless is_public. Faith and values, or personal experience in an elevated or high subject, carries the consent wording version and time. Written only through public.app_set_creator_profile.';

create table social.creator_profile_settings (
  user_id                 uuid primary key references public.profiles (id) on delete cascade,
  background_description  text check (background_description is null or (
                            char_length(background_description) between 1 and 280 and background_description ~ '\S'
                            and background_description !~ '[\u0001-\u001F\u007F-\u009F]')),
  description_public      boolean not null default false,
  purposes_public         boolean not null default false,
  subjects_public         boolean not null default false,
  outcomes_public         boolean not null default false,
  updated_at              timestamptz not null default pg_catalog.now()
);
comment on table social.creator_profile_settings is 'A creator''s short background description in their own words (at most 280 characters, one paragraph of plain text; display only, never used for matching) and what they chose to show: purposes, subjects, outcomes and the description are each private until made public. No row means all private. Written only through public.app_set_creator_profile.';

do $$
declare
  t text;
begin
  foreach t in array array['social.creator_purposes', 'social.creator_subjects', 'social.creator_outcomes', 'social.creator_background',
                           'social.creator_profile_settings'] loop
    execute pg_catalog.format('alter table %s enable row level security', t);
    execute pg_catalog.format('revoke all on table %s from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence social.creator_background_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The owner functions.

-- The creator's profile here; p_public_only gives what others may see.
create function taxonomy.creator_profile_view(p_member uuid, p_public_only boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with st as (
    select coalesce(s.purposes_public, false) as purposes_public, coalesce(s.subjects_public, false) as subjects_public,
           coalesce(s.outcomes_public, false) as outcomes_public, coalesce(s.description_public, false) as description_public,
           s.background_description
    from (select 1) one left join social.creator_profile_settings s on s.user_id = p_member
  )
  select pg_catalog.jsonb_build_object(
    'available', true,
    'purposes', case when p_public_only and not st.purposes_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.purpose_id, 'label', n.label) order by n.sort_order nulls last, c.purpose_id)
                from social.creator_purposes c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.purpose_id
                where c.user_id = p_member and (not p_public_only or coalesce(n.status, 'deprecated') <> 'deprecated')), '[]'::jsonb) end,
    'subjects', case when p_public_only and not st.subjects_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.node_id, 'kind', c.kind, 'label', n.label) order by c.kind, n.sort_order nulls last, c.node_id)
                from social.creator_subjects c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.node_id
                where c.user_id = p_member and (not p_public_only or coalesce(n.status, 'deprecated') <> 'deprecated')), '[]'::jsonb) end,
    'outcomes', case when p_public_only and not st.outcomes_public then '[]'::jsonb else
      coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.outcome_id,
                                                                          'label', coalesce(n.attributes ->> 'creator_label', n.label))
                                            order by n.sort_order nulls last, c.outcome_id)
                from social.creator_outcomes c
                left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = c.outcome_id
                where c.user_id = p_member and (not p_public_only or coalesce(n.status, 'deprecated') <> 'deprecated')), '[]'::jsonb) end,
    'background', coalesce((select pg_catalog.jsonb_agg(
                              case when p_public_only then
                                pg_catalog.jsonb_build_object('type', b.background_type, 'type_label', t.label, 'subject', b.subject_id,
                                                              'subject_label', sn.label, 'self_declared', b.self_declared)
                              else
                                pg_catalog.jsonb_build_object('type', b.background_type, 'type_label', t.label, 'subject', b.subject_id,
                                                              'subject_label', sn.label, 'self_declared', b.self_declared,
                                                              'verified', b.verified_at is not null, 'public', b.is_public,
                                                              'consent_text_id', b.consent_text_id, 'consented_at', b.consented_at,
                                                              'added_at', b.added_at)
                              end order by t.sort_order nulls last, b.background_type, b.subject_id nulls first)
                            from social.creator_background b
                            left join taxonomy.nodes t on t.version_id = taxonomy.active_version() and t.id = b.background_type
                            left join taxonomy.nodes sn on sn.version_id = taxonomy.active_version() and sn.id = b.subject_id
                            where b.user_id = p_member and (not p_public_only or b.is_public)), '[]'::jsonb),
    'description', case when p_public_only and not st.description_public then null else st.background_description end,
    'visibility', case when p_public_only then null else
      pg_catalog.jsonb_build_object('purposes', st.purposes_public, 'subjects', st.subjects_public, 'outcomes', st.outcomes_public,
                                    'description', st.description_public) end)
  from st;
$$;
comment on function taxonomy.creator_profile_view(uuid, boolean) is 'A creator''s declared profile (CR-03 to CR-06) with current wording; with p_public_only, only what the creator chose to show. Server use only, by the creator profile functions.';
revoke all on function taxonomy.creator_profile_view(uuid, boolean) from public, anon, authenticated, service_role;

create function public.app_my_creator_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('creator_profiles') then
    return pg_catalog.jsonb_build_object('available', false, 'purposes', '[]'::jsonb, 'subjects', '[]'::jsonb, 'outcomes', '[]'::jsonb,
                                         'background', '[]'::jsonb, 'description', null, 'visibility', null);
  end if;
  return taxonomy.creator_profile_view(v_uid, false);
end;
$$;
comment on function public.app_my_creator_profile() is 'The signed-in member''s own creator profile (SP-MVP-EXT-001 foundations, CR-03 to CR-06): purposes, subjects and topics, outcomes, background items (self-declared, never verified, each with its visibility and any consent record), the background description and the visibility choices. Empty with available false while the creator_profiles switch is off. Own data only.';

-- p_profile: any of
--   "purposes":   [id, ...]                       sharing intent or purpose ids
--   "subjects":   [id, ...]                       interest or topic ids
--   "outcomes":   [id, ...]                       outcome ids
--   "background": [{"type", "subject", "public", "consent_text_id"}, ...]
--   "description": text or null
--   "visibility": {"purposes", "subjects", "outcomes", "description": boolean}
-- Each section given replaces that section; sections not given are kept.
create function public.app_set_creator_profile(p_profile jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version bigint := taxonomy.active_version();
  v_key text;
  v_ids text[];
  v_desc text;
  v_vis jsonb;
  b jsonb;
  v_type text;
  v_subject text;
  v_consent text;
  v_needs boolean;
  v_old jsonb;
begin
  if not ops.feature_on('creator_profiles') or v_version is null then
    raise exception 'creator_profile_unavailable' using errcode = 'P0001';
  end if;
  if p_profile is null or pg_catalog.jsonb_typeof(p_profile) <> 'object' or p_profile = '{}'::jsonb then
    raise exception 'invalid_creator_profile' using errcode = 'P0001';
  end if;
  for v_key in select pg_catalog.jsonb_object_keys(p_profile) loop
    if v_key not in ('purposes', 'subjects', 'outcomes', 'background', 'description', 'visibility') then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Unknown section: ' || v_key;
    end if;
    if v_key in ('purposes', 'subjects', 'outcomes', 'background')
       and (pg_catalog.jsonb_typeof(p_profile -> v_key) <> 'array' or pg_catalog.jsonb_array_length(p_profile -> v_key) > 20) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'At most 20 in ' || v_key;
    end if;
  end loop;
  perform social.content_rate_check(v_uid, array['creator_profile'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'creator_profile');

  if p_profile ? 'purposes' then
    v_ids := array(select distinct x from pg_catalog.jsonb_array_elements_text(p_profile -> 'purposes') x);
    if exists (select 1 from unnest(v_ids) x where not exists (
                 select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = x and n.status = 'active'
                 and n.kind in ('sharing_intent', 'purpose'))) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed purposes.';
    end if;
    delete from social.creator_purposes where user_id = v_uid and not (purpose_id = any (v_ids));
    insert into social.creator_purposes (user_id, purpose_id) select v_uid, x from unnest(v_ids) x on conflict do nothing;
  end if;

  if p_profile ? 'subjects' then
    v_ids := array(select distinct x from pg_catalog.jsonb_array_elements_text(p_profile -> 'subjects') x);
    if exists (select 1 from unnest(v_ids) x where not exists (
                 select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = x and n.status = 'active'
                 and n.kind in ('interest', 'topic'))) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed subjects.';
    end if;
    delete from social.creator_subjects where user_id = v_uid and not (node_id = any (v_ids));
    insert into social.creator_subjects (user_id, node_id, kind)
    select v_uid, n.id, n.kind from taxonomy.nodes n where n.version_id = v_version and n.id = any (v_ids)
    on conflict do nothing;
  end if;

  if p_profile ? 'outcomes' then
    v_ids := array(select distinct x from pg_catalog.jsonb_array_elements_text(p_profile -> 'outcomes') x);
    -- Offered to creators only where the seed says so (creator_selectable); stored whatever purposes are chosen.
    if exists (select 1 from unnest(v_ids) x where not exists (
                 select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = x and n.status = 'active'
                 and n.kind = 'outcome' and coalesce(n.attributes -> 'creator_selectable', 'true'::jsonb) = 'true'::jsonb)) then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed outcomes.';
    end if;
    delete from social.creator_outcomes where user_id = v_uid and not (outcome_id = any (v_ids));
    insert into social.creator_outcomes (user_id, outcome_id) select v_uid, x from unnest(v_ids) x on conflict do nothing;
  end if;

  if p_profile ? 'background' then
    -- Items kept as they were keep their consent time and when they were added.
    v_old := coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(o)) from social.creator_background o where o.user_id = v_uid), '[]'::jsonb);
    delete from social.creator_background where user_id = v_uid;
    for b in select x from pg_catalog.jsonb_array_elements(p_profile -> 'background') x loop
      if pg_catalog.jsonb_typeof(b) <> 'object'
         or exists (select 1 from pg_catalog.jsonb_object_keys(b) k where k not in ('type', 'subject', 'public', 'consent_text_id'))
         or coalesce(pg_catalog.jsonb_typeof(b -> 'public'), 'boolean') not in ('boolean', 'null') then
        raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'A background is a type, an optional subject, whether it is shown, and any consent.';
      end if;
      v_type := b ->> 'type';
      v_subject := nullif(b ->> 'subject', '');
      v_consent := nullif(b ->> 'consent_text_id', '');
      if not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = v_type and n.status = 'active'
                     and n.kind = 'background_type')
         or (v_subject is not null and not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = v_subject
                                                   and n.status = 'active' and n.kind in ('interest', 'topic'))) then
        raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Choose from the listed backgrounds and subjects.';
      end if;
      -- Faith and values, or personal experience in an elevated or high subject: only with consent (09 section 15.3).
      v_needs := (select n.sensitivity = 'high' from taxonomy.nodes n where n.version_id = v_version and n.id = v_type)
                 or (v_type = 'bkg.personal_experience' and v_subject is not null
                     and (select n.sensitivity in ('elevated', 'high') from taxonomy.nodes n where n.version_id = v_version and n.id = v_subject));
      if v_needs and (v_consent is null or v_consent !~ '^[a-z0-9][a-z0-9._-]{2,63}$') then
        raise exception 'consent_required' using errcode = 'P0001', detail = v_type;
      end if;
      if not v_needs then
        v_consent := null;
      end if;
      begin
        insert into social.creator_background (user_id, background_type, subject_id, is_public, consent_text_id, consented_at, added_at)
        select v_uid, v_type, v_subject, coalesce((b ->> 'public')::boolean, false), v_consent,
               case when v_consent is not null
                    then coalesce((select (o ->> 'consented_at')::timestamptz from pg_catalog.jsonb_array_elements(v_old) o
                                   where o ->> 'background_type' = v_type and o ->> 'subject_id' is not distinct from v_subject
                                     and o ->> 'consent_text_id' = v_consent), pg_catalog.now()) end,
               coalesce((select (o ->> 'added_at')::timestamptz from pg_catalog.jsonb_array_elements(v_old) o
                         where o ->> 'background_type' = v_type and o ->> 'subject_id' is not distinct from v_subject), pg_catalog.now());
      exception when unique_violation or check_violation then
        raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Each background type and subject once, of the supported types.';
      end;
    end loop;
  end if;

  if p_profile ? 'description' or p_profile ? 'visibility' then
    insert into social.creator_profile_settings (user_id) values (v_uid) on conflict do nothing;
  end if;
  if p_profile ? 'description' then
    if pg_catalog.jsonb_typeof(p_profile -> 'description') not in ('string', 'null') then
      raise exception 'invalid_creator_profile' using errcode = 'P0001';
    end if;
    v_desc := nullif(pg_catalog.regexp_replace(coalesce(p_profile ->> 'description', ''), '^\s+|\s+$', '', 'g'), '');
    if v_desc is not null and (char_length(v_desc) > 280 or v_desc ~ '[\u0001-\u001F\u007F-\u009F]') then
      raise exception 'description_invalid' using errcode = 'P0001', detail = 'One paragraph of plain text, at most 280 characters.';
    end if;
    -- Nothing on Splitpost is verified (CR-12): the field can't claim it is.
    if v_desc ~* '\mverified\M|certified by splitpost' then
      raise exception 'description_claims_verification' using errcode = 'P0001', detail = 'Splitpost doesn''t verify anyone, so the description can''t say verified.';
    end if;
    update social.creator_profile_settings set background_description = v_desc, updated_at = pg_catalog.now() where user_id = v_uid;
  end if;
  if p_profile ? 'visibility' then
    v_vis := p_profile -> 'visibility';
    if pg_catalog.jsonb_typeof(v_vis) <> 'object'
       or exists (select 1 from pg_catalog.jsonb_each(v_vis) e
                  where e.key not in ('purposes', 'subjects', 'outcomes', 'description') or pg_catalog.jsonb_typeof(e.value) <> 'boolean') then
      raise exception 'invalid_creator_profile' using errcode = 'P0001', detail = 'Visibility is shown or not for purposes, subjects, outcomes and description.';
    end if;
    update social.creator_profile_settings
    set purposes_public = coalesce((v_vis ->> 'purposes')::boolean, purposes_public),
        subjects_public = coalesce((v_vis ->> 'subjects')::boolean, subjects_public),
        outcomes_public = coalesce((v_vis ->> 'outcomes')::boolean, outcomes_public),
        description_public = coalesce((v_vis ->> 'description')::boolean, description_public),
        updated_at = pg_catalog.now()
    where user_id = v_uid;
  end if;
  return taxonomy.creator_profile_view(v_uid, false);
end;
$$;
comment on function public.app_set_creator_profile(jsonb) is 'Replaces the sections given of the signed-in member''s creator profile (purposes, subjects, outcomes, background, description, visibility); sections not given are kept. Active taxonomy ids only; at most 20 per list; background is always self-declared and never verified; faith and values, or personal experience in an elevated or high subject, needs a consent wording id. Refused while the creator_profiles switch is off. 60 changes an hour. Own data only.';

create function public.app_clear_creator_profile()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  delete from social.creator_purposes where user_id = v_uid;
  delete from social.creator_subjects where user_id = v_uid;
  delete from social.creator_outcomes where user_id = v_uid;
  delete from social.creator_background where user_id = v_uid;
  delete from social.creator_profile_settings where user_id = v_uid;
  if not ops.feature_on('creator_profiles') then
    return pg_catalog.jsonb_build_object('available', false, 'purposes', '[]'::jsonb, 'subjects', '[]'::jsonb, 'outcomes', '[]'::jsonb,
                                         'background', '[]'::jsonb, 'description', null, 'visibility', null);
  end if;
  return taxonomy.creator_profile_view(v_uid, false);
end;
$$;
comment on function public.app_clear_creator_profile() is 'Deletes the signed-in member''s whole creator profile (purposes, subjects, outcomes, background, description, visibility choices). Works whatever the switch. Own data only. social.creator_topics is not touched.';

-- ---------------------------------------------------------------------------
-- 4. What others see.

create function public.app_creator_profile(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('creator_profiles') then
    return pg_catalog.jsonb_build_object('available', false, 'purposes', '[]'::jsonb, 'subjects', '[]'::jsonb, 'outcomes', '[]'::jsonb,
                                         'background', '[]'::jsonb, 'description', null);
  end if;
  if not exists (select 1 from social.visible_members p
                 left join social.profile_details d on d.user_id = p.id
                 where p.id = p_member and d.hidden_at is null) then
    return pg_catalog.jsonb_build_object('available', true, 'purposes', '[]'::jsonb, 'subjects', '[]'::jsonb, 'outcomes', '[]'::jsonb,
                                         'background', '[]'::jsonb, 'description', null);
  end if;
  return taxonomy.creator_profile_view(p_member, true) - 'visibility';
end;
$$;
comment on function public.app_creator_profile(uuid) is 'What a visible creator chose to show of their declared profile (CR-03 to CR-06): public purposes, subjects, outcomes, background items (always self-declared) and description; nothing they kept private. Empty for a member who isn''t visible or whose profile is hidden under report, and empty with available false while the creator_profiles switch is off. Signed-in members only.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_my_creator_profile()', 'public.app_set_creator_profile(jsonb)', 'public.app_clear_creator_profile()',
                           'public.app_creator_profile(uuid)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
