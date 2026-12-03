-- SP-MVP-EXT-001 round 3, stream T: taxonomy review, privacy protections and
-- the Discover settings in the member's access copy. FOUNDATIONS ONLY, BUILT
-- INACTIVE: the one new capability (delegated mapping review) sits behind the
-- switch taxonomy_delegated_review, created OFF. Founder direction of Dec 3
-- (consolidated), sections 5 and 7; docs/sp-mvp-ext-001/25-TAXONOMY-REVIEW-BATCHES.md
-- and 24-CONSENT-WORDING.md.
--
-- HELD from member Production (supabase/members-held-migrations.txt): it
-- builds on the held taxonomy (20270104000000), focus store (20270104100000),
-- creator profile store (20270104200000), member preferences and P18
-- (20270108000000) and Discover ranking (20270111000000). Integration 3
-- added sections 6 and 7, which replace two objects of older HELD migrations
-- (public.app_features of 20270110000000, discover.member_targets of
-- 20270111000000), so this migration also needs every migration whose switch
-- app_features names; every other change is a new table, a new function, a
-- new trigger or a value added to a shared list by reading and widening it
-- (the hold guard's rules R1 to R4).
--
--   1. Switch taxonomy_delegated_review, OFF.
--   2. Delegated mapping review. 20270108000000's
--      app_founder_taxonomy_review_mapping is founder-only and records any
--      reviewer as free text the founder types, so a delegate's decision
--      cannot be told apart from the founder's. Here:
--        taxonomy.review_delegates           who the founder appointed, with
--                                            the reason; standard scope only
--        taxonomy.mapping_review_records     append-only: each delegated
--                                            decision with the reviewer's
--                                            role (delegate), the delegate,
--                                            the batch and the reason
--        public.app_taxonomy_delegate_review_mapping
--                                            an appointed delegate decides
--                                            one STANDARD sensitivity mapping
--                                            (active, retired or escalated),
--                                            recorded through
--                                            taxonomy.review_mapping as
--                                            delegate:<id>. Elevated and high
--                                            are refused (escalate_to_founder);
--                                            an escalation takes a mapping
--                                            out of use until the founder
--                                            decides. Refused while the
--                                            switch is off.
--        public.app_founder_taxonomy_set_delegate, app_founder_taxonomy_delegates,
--        public.app_founder_taxonomy_review_records
--                                            the founder appoints and removes
--                                            delegates and reads every
--                                            mapping review (founder's and
--                                            delegates') with its role.
--      Nothing here approves a mapping: a pending mapping stays stored and
--      never served until a reviewer records a decision.
--   3. Consent for a high sensitivity focus area under a lower tier life
--      area. 20270104100000 asks for express consent per life area
--      (dimension) only when the dimension is high, so "Connect with my
--      cultural community" (high) under Community (standard) could be stored
--      without consent. A new trigger on focus.member_selections refuses any
--      high sensitivity selection without an active consent to its
--      dimension (consent_required); withdrawing that consent already removes
--      every selection under the dimension (app_withdraw_focus_consent).
--   4. Discover settings and the deletion register. Turning behavioural
--      personalisation off (P9's opt-in) or clearing it is written to the
--      register (kind discover_settings, event changed, the member id only),
--      so a backup restore cannot turn it back on: ops.reapply_discover_settings_withdrawals
--      turns it off again. Perspectives are choices, not consents: not
--      registered (doc 16, D-6, revisited here).
--   5. The member's access copy: public.app_my_personalisation_copy()
--      returns everything the SP-MVP-EXT-001 stores hold about the member in
--      one place, whatever the switches: focus areas, consents and the
--      introduction, the creator profile, the P18 decisions, and the Discover
--      ranking settings (behavioural opt-in and since when, perspectives).
--   6. (Integration 3) public.app_features() names taxonomy_delegated_review
--      beside every earlier switch: the last definition names every switch.
--   7. (Integration 3, defect found by stream T) Discover offered every
--      aspiration beneath a whole life area or domain the member chose, so a
--      member who chose Community would have been offered "Connect with my
--      cultural community" (high) without the consent that choice needs on
--      its own, once its mapping (batch T-B03) were approved.
--      discover.member_targets now reaches a high sensitivity aspiration (or
--      one under a high sensitivity domain) only while the member holds an
--      active express consent to its life area, whether it was chosen
--      directly or through a broader selection, read through a new guarded
--      reader discover.focus_consents. No mapping is approved here.

-- ---------------------------------------------------------------------------
-- 1. The switch, off (widened from the list in force).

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
  if not ('taxonomy_delegated_review' = any (v_list)) then
    v_list := v_list || 'taxonomy_delegated_review'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('taxonomy_delegated_review', false);

-- ---------------------------------------------------------------------------
-- 2. Delegated mapping review.

create table taxonomy.review_delegates (
  id              bigint generated always as identity primary key,
  member_id       uuid not null references public.profiles (id) on delete cascade,
  scope           text not null default 'standard' check (scope = 'standard'),
  appointed_by    text not null check (char_length(appointed_by) between 2 and 120),
  appointed_at    timestamptz not null default pg_catalog.now(),
  appoint_reason  text not null check (char_length(appoint_reason) between 10 and 500),
  ended_at        timestamptz,
  end_reason      text check (end_reason is null or char_length(end_reason) between 3 and 500),
  constraint review_delegates_ended check ((ended_at is null) = (end_reason is null))
);
create unique index review_delegates_one_current on taxonomy.review_delegates (member_id) where ended_at is null;
comment on table taxonomy.review_delegates is 'Members the founder appointed to review taxonomy mappings under delegated authority (founder direction Dec 3, section 5): standard sensitivity only (the scope cannot be wider), with the reason, and when the appointment ended. Decisions name the delegate by this id, never by name. Owner only.';
alter table taxonomy.review_delegates enable row level security;
revoke all on table taxonomy.review_delegates from public, anon, authenticated, service_role;
revoke all on sequence taxonomy.review_delegates_id_seq from public, anon, authenticated, service_role;

create table taxonomy.mapping_review_records (
  id             bigint generated always as identity primary key,
  version_id     bigint not null references taxonomy.versions (id),
  from_id        text not null,
  relation       text not null,
  to_id          text not null,
  reviewer_role  text not null check (reviewer_role = 'delegate'),
  delegate_id    bigint not null,
  decision       text not null check (decision in ('active', 'retired', 'escalated')),
  prior_status   text not null,
  new_status     text not null,
  batch          text check (batch is null or batch ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$'),
  reason         text not null check (char_length(reason) between 10 and 500),
  recorded_at    timestamptz not null default pg_catalog.now()
);
create index mapping_review_records_by_mapping on taxonomy.mapping_review_records (version_id, from_id, relation, to_id);
comment on table taxonomy.mapping_review_records is 'Append-only: every decision a delegate recorded on a taxonomy mapping, with the role (delegate), the delegate id (never a name), the decision (active, retired, or escalated to the founder), the status before and after, the review batch and the reason. The founder''s own decisions are in taxonomy.changes (action mapping_review, changed_by founder:<id>). Kept when an appointment ends. Owner only.';
alter table taxonomy.mapping_review_records enable row level security;
revoke all on table taxonomy.mapping_review_records from public, anon, authenticated, service_role;
revoke all on sequence taxonomy.mapping_review_records_id_seq from public, anon, authenticated, service_role;
create trigger mapping_review_records_append_only before update or delete on taxonomy.mapping_review_records
for each row execute function ops.history_append_only();
create trigger mapping_review_records_no_truncate before truncate on taxonomy.mapping_review_records
for each statement execute function ops.history_append_only();

-- Whether a mapping may be decided under delegated authority: standard by
-- every measure (not high, declared standard or undeclared, both ends
-- standard). Anything else is the founder's.
create function taxonomy.mapping_is_standard(p_version bigint, p_from text, p_relation text, p_to text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select not m.high_sensitivity
       and coalesce(m.attributes ->> 'sensitivity', 'standard') = 'standard'
       and not exists (select 1 from taxonomy.nodes n
                       where n.version_id = m.version_id and n.id in (m.from_id, m.to_id) and n.sensitivity <> 'standard')
    from taxonomy.mappings m
    where m.version_id = p_version and m.from_id = p_from and m.relation = p_relation and m.to_id = p_to), false);
$$;
comment on function taxonomy.mapping_is_standard(bigint, text, text, text) is 'True only when a mapping is standard sensitivity by every measure: not high, its declared tier standard (or none), and both ends standard. Delegated review is limited to these. Server use only.';
revoke all on function taxonomy.mapping_is_standard(bigint, text, text, text) from public, anon, authenticated, service_role;

create function public.app_taxonomy_delegate_review_mapping(p_version bigint, p_from text, p_relation text, p_to text,
                                                             p_decision text, p_reason text, p_batch text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_delegate bigint;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_old taxonomy.mappings;
  v_new text;
begin
  if not ops.feature_on('taxonomy_delegated_review') then
    raise exception 'delegated_review_unavailable' using errcode = 'P0001';
  end if;
  select d.id into v_delegate from taxonomy.review_delegates d where d.member_id = v_uid and d.ended_at is null;
  if v_delegate is null then
    raise exception 'not_a_delegate' using errcode = 'P0001', detail = 'Only a reviewer the founder appointed can do this.';
  end if;
  if p_decision is null or p_decision not in ('active', 'retired', 'escalated') then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'The decision is active, retired or escalated.';
  end if;
  if char_length(v_reason) < 10 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = 'P0001', detail = 'A reason of 10 to 500 characters is recorded with every decision.';
  end if;
  if p_batch is not null and p_batch !~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$' then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'A batch is a short id such as T-B08.';
  end if;
  select m.* into v_old from taxonomy.mappings m
  where m.version_id = p_version and m.from_id = p_from and m.relation = p_relation and m.to_id = p_to;
  if v_old.from_id is null then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'No such mapping in this version.';
  end if;
  -- Elevated and high sensitivity are always the founder's.
  if not taxonomy.mapping_is_standard(p_version, p_from, p_relation, p_to) then
    raise exception 'escalate_to_founder' using errcode = 'P0001', detail = 'Elevated and high sensitivity mappings are decided by the founder.';
  end if;
  -- A delegate never overturns a decision the founder recorded on this mapping (any decision, pending included).
  if exists (select 1 from taxonomy.changes c
             where c.version_id = p_version and c.action = 'mapping_review' and c.changed_by !~ '^delegate:'
               and c.after -> 'mapping' = pg_catalog.jsonb_build_array(p_from, p_relation, p_to)) then
    raise exception 'founder_decided' using errcode = 'P0001', detail = 'The founder already decided this mapping.';
  end if;
  v_new := case p_decision when 'escalated' then 'pending_human_review' else p_decision end;
  if v_new is distinct from v_old.review_status or p_decision <> 'escalated' then
    -- Recorded in taxonomy.changes too (action mapping_review), as delegate:<id>.
    perform taxonomy.review_mapping(p_version, p_from, p_relation, p_to, v_new,
                                    case when p_decision = 'escalated' then null else 'delegate:' || v_delegate::text end,
                                    'delegate:' || v_delegate::text,
                                    pg_catalog.left(case when p_decision = 'escalated' then 'escalated to the founder: ' else '' end || v_reason, 500));
  end if;
  insert into taxonomy.mapping_review_records (version_id, from_id, relation, to_id, reviewer_role, delegate_id, decision,
                                               prior_status, new_status, batch, reason)
  values (p_version, p_from, p_relation, p_to, 'delegate', v_delegate, p_decision, v_old.review_status, v_new, p_batch, v_reason);
  return pg_catalog.jsonb_build_object('mapping', pg_catalog.jsonb_build_array(p_from, p_relation, p_to), 'decision', p_decision,
                                       'review_status', v_new, 'reviewer', 'delegate:' || v_delegate::text);
end;
$$;
comment on function public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text) is 'Delegated review (founder direction Dec 3, section 5): a reviewer the founder appointed decides one standard sensitivity mapping of a draft or the active taxonomy version: active (in use), retired, or escalated (out of use until the founder decides), with a reason and optionally the review batch. Recorded as delegate:<id> in taxonomy.changes and taxonomy.mapping_review_records. Elevated and high sensitivity mappings are refused (escalate_to_founder), as is a mapping the founder already decided. Refused while the taxonomy_delegated_review switch is off.';
revoke all on function public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text) from public, anon;
grant execute on function public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text) to authenticated;

-- The founder appoints or ends a delegate (works whatever the switch, so the
-- process can be prepared before it is turned on).
create function public.app_founder_taxonomy_set_delegate(p_member uuid, p_appoint boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if p_member is null or p_appoint is null or not exists (select 1 from public.profiles p where p.id = p_member) then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Name a member and whether they are appointed.';
  end if;
  if char_length(v_reason) < 10 or char_length(v_reason) > 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_appoint then
    insert into taxonomy.review_delegates (member_id, appointed_by, appoint_reason)
    values (p_member, 'founder:' || v_uid::text, v_reason)
    on conflict (member_id) where ended_at is null do nothing;
  else
    update taxonomy.review_delegates set ended_at = pg_catalog.now(), end_reason = v_reason
    where member_id = p_member and ended_at is null;
  end if;
  return public.app_founder_taxonomy_delegates();
end;
$$;
comment on function public.app_founder_taxonomy_set_delegate(uuid, boolean, text) is 'Founder: appoints a member as a taxonomy mapping reviewer under delegated authority (standard sensitivity only), or ends the appointment, with a reason. Earlier appointments are kept.';

create function public.app_founder_taxonomy_delegates()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'id', d.id, 'reviewer', 'delegate:' || d.id::text, 'member_id', d.member_id, 'username', p.username,
                     'scope', d.scope, 'appointed_at', d.appointed_at, 'reason', d.appoint_reason,
                     'ended_at', d.ended_at, 'end_reason', d.end_reason) order by d.id)
                   from taxonomy.review_delegates d left join public.profiles p on p.id = d.member_id), '[]'::jsonb);
end;
$$;
comment on function public.app_founder_taxonomy_delegates() is 'Founder: every delegate appointment (current and ended) with its scope and reasons.';

-- Every mapping review of one version: the founder's (taxonomy.changes,
-- changed_by founder:<id>) and the delegates' (with role, batch and the
-- escalations), newest first.
create function public.app_founder_taxonomy_review_records(p_version bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  return coalesce((select pg_catalog.jsonb_agg(x.j order by x.at desc, x.k desc) from (
    select c.changed_at as at, c.id as k, pg_catalog.jsonb_build_object(
             'mapping', c.after -> 'mapping', 'review_status', c.after ->> 'review_status', 'prior_status', c.before ->> 'review_status',
             'reviewer_role', case when c.changed_by ~ '^founder:' then 'founder' when c.changed_by ~ '^delegate:' then 'delegate' else 'owner' end,
             'reviewer', coalesce(c.after ->> 'reviewed_by', c.changed_by), 'recorded_by', c.changed_by,
             'reason', c.reason, 'recorded_at', c.changed_at, 'batch', null) as j
    from taxonomy.changes c where c.version_id = p_version and c.action = 'mapping_review' and c.changed_by !~ '^delegate:'
    union all
    select r.recorded_at, r.id, pg_catalog.jsonb_build_object(
             'mapping', pg_catalog.jsonb_build_array(r.from_id, r.relation, r.to_id), 'review_status', r.new_status, 'prior_status', r.prior_status,
             'reviewer_role', r.reviewer_role, 'reviewer', 'delegate:' || r.delegate_id::text, 'recorded_by', 'delegate:' || r.delegate_id::text,
             'decision', r.decision, 'reason', r.reason, 'recorded_at', r.recorded_at, 'batch', r.batch)
    from taxonomy.mapping_review_records r where r.version_id = p_version) x), '[]'::jsonb);
end;
$$;
comment on function public.app_founder_taxonomy_review_records(bigint) is 'Founder: every review decision on the mappings of one taxonomy version, the founder''s and the delegates'', each with the reviewer''s role (founder, delegate or owner), the status before and after, the batch and the reason; newest first.';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_founder_taxonomy_set_delegate(uuid, boolean, text)', 'public.app_founder_taxonomy_delegates()',
                           'public.app_founder_taxonomy_review_records(bigint)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Express consent for a high sensitivity focus area whatever its life
-- area's tier (the cultural community aspiration under Community; Trust and
-- closeness sits under Relationships, which already asks).

create function focus.require_high_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from taxonomy.nodes n
             where n.version_id = taxonomy.active_version() and n.id = new.node_id and n.sensitivity = 'high')
     and not exists (select 1 from focus.member_consents c
                     where c.member_id = new.member_id and c.dimension_id = new.dimension_id and c.ended_at is null) then
    raise exception 'consent_required' using errcode = 'P0001', detail = new.dimension_id;
  end if;
  return new;
end;
$$;
comment on function focus.require_high_consent() is 'Refuses a focus area of high sensitivity (for example "Connect with my cultural community") without an active express consent to its life area, whatever that life area''s own tier (20270112000000). Withdrawing the consent removes every selection under it.';
revoke all on function focus.require_high_consent() from public, anon, authenticated, service_role;
create trigger member_selections_high_consent before insert or update of node_id, dimension_id on focus.member_selections
for each row execute function focus.require_high_consent();

-- ---------------------------------------------------------------------------
-- 4. Discover settings: turning behavioural personalisation off is on the
-- deletion register (widened from the lists in force).

do $$
declare
  v_kinds text[];
begin
  v_kinds := array(select m[1] from pg_catalog.regexp_matches(
                     (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                      where c.conrelid = 'ops.deletion_register'::regclass and c.conname = 'deletion_register_kind_check'),
                     '''([a-z_]+)''', 'g') m);
  if not ('account' = any (v_kinds)) or not ('creator_signals' = any (v_kinds)) then
    raise exception 'the deletion register kinds could not be read';
  end if;
  if not ('discover_settings' = any (v_kinds)) then
    v_kinds := v_kinds || 'discover_settings'::text;
  end if;
  alter table ops.deletion_register drop constraint deletion_register_kind_check;
  execute pg_catalog.format('alter table ops.deletion_register add constraint deletion_register_kind_check check (kind in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_kinds) with ordinality as l(x, o)));
end $$;

create function discover.register_behavioural_off()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.behavioural and (tg_op = 'DELETE' or not new.behavioural) then
    insert into ops.deletion_register (kind, target_id, event) values ('discover_settings', old.member_id, 'changed');
  end if;
  return null;
end;
$$;
comment on function discover.register_behavioural_off() is 'Writes the member id (only) to the deletion register when a member turns behavioural personalisation off or clears their Discover settings while it was on, so a backup restore cannot turn it back on (20270112000000).';
revoke all on function discover.register_behavioural_off() from public, anon, authenticated, service_role;
create trigger member_settings_behavioural_register after update of behavioural or delete on discover.member_settings
for each row execute function discover.register_behavioural_off();

-- Recovery only (docs/RECOVERY.md; founder, SQL editor, as postgres): for
-- every discover_settings event after the backup, turns behavioural
-- personalisation off again. Takes the same events file as the other
-- reapply functions, which skip these events.
create function ops.reapply_discover_settings_withdrawals(p_events jsonb, p_backup_at timestamptz)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_members uuid[];
  v_off integer := 0;
begin
  if p_backup_at is null or p_events is null or pg_catalog.jsonb_typeof(p_events) <> 'array' then
    raise exception 'reapply_discover_settings_withdrawals needs the events (a JSON array) and the backup time';
  end if;
  v_members := array(
    select distinct (x ->> 'target_id')::uuid
    from pg_catalog.jsonb_array_elements(p_events) x
    where x ->> 'kind' = 'discover_settings' and coalesce(x ->> 'change', x ->> 'event') = 'changed'
      and (x ->> 'occurred_at')::timestamptz > p_backup_at);
  update discover.member_settings set behavioural = false, behavioural_since = null, updated_at = pg_catalog.now()
  where member_id = any (v_members) and behavioural;
  get diagnostics v_off = row_count;
  return pg_catalog.jsonb_build_object('behavioural_turned_off', v_off);
end;
$$;
comment on function ops.reapply_discover_settings_withdrawals(jsonb, timestamptz) is 'Recovery only (founder, SQL editor): for each discover_settings register event after the backup, turns that member''s behavioural Discover personalisation off again (perspectives are left as restored).';
revoke all on function ops.reapply_discover_settings_withdrawals(jsonb, timestamptz) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The member's access copy of everything the SP-MVP-EXT-001 stores hold
-- about them, whatever the switches (a switch turned off hides a feature, not
-- the member's data).

create function public.app_my_personalisation_copy()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint := taxonomy.active_version();
  s discover.member_settings%rowtype;
begin
  select * into s from discover.member_settings m where m.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'generated_at', pg_catalog.now(),
    'focus', focus.member_view(v_uid, true) - 'available',
    'creator_profile', taxonomy.creator_profile_view(v_uid, false),
    'observed_summary_consent', signals.consent_view(v_uid, ops.feature_on('observed_summary_consent')) - 'available',
    'discover_settings', pg_catalog.jsonb_build_object(
      'stored', s.member_id is not null,
      'behavioural', coalesce(s.behavioural, false),
      'behavioural_since', s.behavioural_since,
      'perspectives', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'label', coalesce(n.member_label, n.label))
                                                    order by x.ord)
                                from unnest(s.perspectives) with ordinality as x(id, ord)
                                left join taxonomy.nodes n on n.version_id = v_ver and n.id = x.id), '[]'::jsonb),
      'updated_at', s.updated_at,
      'learned', case when ops.feature_on('goal_discover') and coalesce(s.behavioural, false) and discover.active_params() is not null then
                   coalesce((select pg_catalog.jsonb_agg(t.label order by x.ord)
                             from unnest(discover.learned_interests(v_uid, discover.active_params())) with ordinality as x(slug, ord)
                             join social.topics t on t.slug = x.slug), '[]'::jsonb)
                 else '[]'::jsonb end));
end;
$$;
comment on function public.app_my_personalisation_copy() is 'The signed-in member''s access copy of everything the SP-MVP-EXT-001 stores hold about them, whatever the switches: focus areas with priorities, consent records with wording versions, the pause and the introduction; the declared creator profile; every P18 opt-in and withdrawal; and the Discover ranking settings (behavioural opt-in and since when, perspectives, and the interests learned while it is on). The labels on each own post and own label proposals have their own access reads (app_my_post_labels, app_my_label_proposals). Own data only; nobody else, the founder included, can read it.';
revoke all on function public.app_my_personalisation_copy() from public, anon;
grant execute on function public.app_my_personalisation_copy() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. public.app_features(): 20270110000000's answer plus the round 3 switch
-- taxonomy_delegated_review (integration 3). This is the last definition, so
-- it names every SP-MVP-EXT-001 switch. The client reads a missing name as
-- off, and no member screen uses this one yet.

create or replace function public.app_features()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'member_preferences', ops.feature_on('member_preferences'),
    'observed_summary_consent', ops.feature_on('observed_summary_consent'),
    'label_proposals', ops.feature_on('label_proposals'),
    'classification_outcomes', ops.feature_on('classification_outcomes'),
    'classification_real_provider', ops.feature_on('classification_real_provider'),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'goal_discover', ops.feature_on('goal_discover'),
    'taxonomy_delegated_review', ops.feature_on('taxonomy_delegated_review'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;

-- ---------------------------------------------------------------------------
-- 7a. Discover's second (and last) reader of the focus store, beside
-- discover.focus_selections and behind the same guards: the life areas the
-- member holds an active express consent to, nothing while focus_areas is off
-- or personalisation is paused. Server use only.

create function discover.focus_consents(p_member uuid)
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(distinct c.dimension_id), '{}')
  from focus.member_consents c
  where c.member_id = p_member and c.ended_at is null
    and ops.feature_on('focus_areas')
    and not coalesce((select st.personalisation_paused from focus.member_settings st where st.member_id = p_member), false);
$$;
comment on function discover.focus_consents(uuid) is 'The life areas (dimensions) the member holds an active express consent to, empty while focus_areas is off or personalisation is paused. Discover''s second reader of the focus store, used only to gate consent-required aspirations (20270112000000, integration 3). Server use only.';
revoke all on function discover.focus_consents(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7b. discover.member_targets: 20270111000000's definition, with one change in
-- the goals step (integration 3, defect found by stream T): a consent
-- required aspiration is never reached through a broader life area or domain
-- selection without an active consent to that life area. Everything else is
-- unchanged.

create or replace function discover.member_targets(p_member uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  c jsonb := discover.active_params();
  v_ver bigint := taxonomy.active_version();
  v_prio numeric := (c ->> 'priority_multiplier')::numeric;
begin
  return coalesce((
    with
    declared as (
      select discover.interest_key(mt.topic, v_ver) as key, mt.topic as slug, t.label
      from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
      where mt.user_id = p_member
    ),
    sel as (
      select s.node_id, s.kind, s.dimension_id, s.is_priority,
             case when s.is_priority then v_prio else 1 end as m
      from discover.focus_selections(p_member) s
      where v_ver is not null
        and exists (select 1 from taxonomy.nodes d where d.version_id = v_ver and d.id = s.dimension_id and d.kind = 'dimension' and d.status = 'active')
    ),
    -- The focus areas (goals) each selection stands for.
    goals as (
      select sel.node_id as sel_id, sel.dimension_id as dim, sel.m, g.id as goal_id
      from sel
      join taxonomy.nodes g on g.version_id = v_ver and g.kind = 'focus_area' and g.status = 'active'
      left join taxonomy.nodes dom on dom.version_id = v_ver and dom.id = g.parent_id
      where (g.id = sel.node_id or g.parent_id = sel.node_id or dom.parent_id = sel.node_id)
        -- Integration 3: an aspiration that needs express consent (high itself, or under a high domain) only
        -- with an active consent to its life area, chosen directly or through a broader life area or domain.
        and ((g.sensitivity <> 'high' and coalesce(dom.sensitivity, 'standard') <> 'high')
             or sel.dimension_id = any (discover.focus_consents(p_member)))
    ),
    -- Integration 2: only mappings in use (20270108000000: proposed_active or human reviewed active); a mapping
    -- pending human review is stored but never served, here as in taxonomy.usable_mappings().
    explores as (
      select distinct sel.dimension_id as dim, max(sel.m) over (partition by sel.dimension_id) as m, mp.to_id as topic
      from sel join taxonomy.mappings mp on mp.version_id = v_ver and mp.from_id = sel.dimension_id and mp.relation = 'explores'
        and mp.review_status in ('proposed_active', 'active')
    ),
    ctx_interest as (
      select distinct e.dim, e.m, par.id as interest_id, par.id as key, coalesce(par.member_label, par.label) as label, par.sensitivity
      from explores e
      join taxonomy.nodes t on t.version_id = v_ver and t.id = e.topic and t.kind = 'topic'
      join taxonomy.nodes par on par.version_id = v_ver and par.id = t.parent_id and par.kind = 'interest' and par.status = 'active'
    ),
    ctx_topic as (
      select distinct ci.dim, t.id as topic
      from ctx_interest ci join taxonomy.nodes t on t.version_id = v_ver and t.parent_id = ci.interest_id and t.kind = 'topic' and t.status = 'active'
    ),
    cap_topic as (
      select g.dim, max(g.m) as m, m3.to_id as topic
      from goals g
      join taxonomy.mappings m1 on m1.version_id = v_ver and m1.from_id = g.goal_id and m1.relation = 'leads_to' and m1.review_status in ('proposed_active', 'active')
      join taxonomy.mappings m2 on m2.version_id = v_ver and m2.from_id = m1.to_id and m2.relation = 'needs' and m2.review_status in ('proposed_active', 'active')
      join taxonomy.mappings m3 on m3.version_id = v_ver and m3.from_id = m2.to_id and m3.relation = 'maps_to' and m3.review_status in ('proposed_active', 'active')
      join taxonomy.nodes t on t.version_id = v_ver and t.id = m3.to_id and t.kind = 'topic' and t.status = 'active'
      group by g.dim, m3.to_id
    ),
    learned as (
      select discover.interest_key(x.slug, v_ver) as key, t.label
      from unnest(discover.learned_interests(p_member, c)) x(slug) join social.topics t on t.slug = x.slug
    ),
    targets as (
      select d.key, 'interest' as kind, 'declared_interest' as route, (c ->> 'w_declared_interest')::numeric as w, null::text as dim,
             coalesce(n.sensitivity, 'standard') as sens, coalesce(n.member_label, d.label) as label
      from declared d left join taxonomy.nodes n on n.version_id = v_ver and n.id = d.key
      union all
      select ct.topic, 'topic', 'aspiration', (c ->> 'w_aspiration')::numeric * ct.m, ct.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from cap_topic ct join taxonomy.nodes n on n.version_id = v_ver and n.id = ct.topic
      where exists (select 1 from ctx_topic x where x.dim = ct.dim and x.topic = ct.topic)
      union all
      select ct.topic, 'topic', 'capability', (c ->> 'w_capability_anchored')::numeric * ct.m, ct.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from cap_topic ct join taxonomy.nodes n on n.version_id = v_ver and n.id = ct.topic
      where not exists (select 1 from ctx_topic x where x.dim = ct.dim and x.topic = ct.topic)
      union all
      select e.topic, 'topic', 'dimension', (c ->> 'w_dimension')::numeric * e.m, e.dim, n.sensitivity, coalesce(n.member_label, n.label)
      from explores e join taxonomy.nodes n on n.version_id = v_ver and n.id = e.topic and n.status = 'active'
      union all
      select ci.key, 'interest', 'dimension_interest', (c ->> 'w_dimension_interest')::numeric * ci.m, ci.dim, ci.sensitivity, ci.label
      from ctx_interest ci
      union all
      select l.key, 'interest', 'behavioural', (c ->> 'w_behavioural')::numeric, null, 'standard', l.label
      from learned l
      union all
      select x.topic, 'topic', 'context', 0, x.dim, null, null from ctx_topic x
      union all
      select ci.key, 'interest', 'context', 0, ci.dim, null, null from ctx_interest ci
    )
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', t.key, 'kind', t.kind, 'route', t.route, 'w', t.w, 'dim', t.dim,
                                                              'sens', t.sens, 'label', t.label)
                                order by t.route, t.key, t.dim)
    from targets t), '[]'::jsonb);
end;
$$;
comment on function discover.member_targets(uuid) is 'The member''s Discover targets (declared interests, aspirations through outcomes, capabilities and topics with the context rule, the dimension''s topics and interests, behavioural interests when turned on, and the context anchors), weighted by the active parameters; priorities multiply, never exclude. An aspiration that needs express consent (high, or under a high domain) is reached only with an active consent to its life area, also through a broader selection (20270112000000). Computed on read; nothing stored. Server use only.';
revoke all on function discover.member_targets(uuid) from public, anon, authenticated, service_role;
