-- Undoes 20270206000000 (shared posts people can open without an account, and pictures on phone notifications). Tested locally by
-- scripts/db/rollback-shared-posts-test.sh. Written for Staging; on member Production only by the founder's decision, after a
-- fresh backup.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-shared-posts.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE SHARED POSTS' -f ...
--
-- The everyday way back needs no database change: switch previews off project-wide
-- (select ops.set_public_previews('founder', false, '<reason>');). Shared links then open for members only.
--
-- public.app_public_post is exactly 20261222000000's again (words only, and without asking which notice the creator accepted),
-- and the two functions for the Edge Functions and the notice check go. Both Edge Functions carry on without them: a shared
-- link opens for members only, and notifications come without a picture. Members' choices, visits and limits are kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, previews are on project-wide
-- (switch them off first), or another function uses one of its objects.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE SHARED POSTS' then
    raise exception 'apply needs the confirmation phrase: REMOVE SHARED POSTS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270206000000')
     or to_regprocedure('public.svc_public_post(uuid, text, boolean)') is null
     or to_regprocedure('public.svc_push_pictures(uuid[])') is null
     or to_regprocedure('ops.preview_notice_accepted(uuid)') is null
     or position('ops.preview_notice_accepted' in (select prosrc from pg_proc where oid = 'public.app_public_post(uuid, text)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270206000000 shared posts), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270206000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select s.enabled from ops.public_preview_settings s where s.id), false) then
    raise exception 'refused, nothing changed: previews are on project-wide; switch them off first';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.svc_public_post(uuid, text, boolean)'::regprocedure, 'public.svc_push_pictures(uuid[])'::regprocedure,
                        'public.app_public_post(uuid, text)'::regprocedure, 'ops.preview_notice_accepted(uuid)'::regprocedure)
      and p.prosrc ~ '(ops\.preview_notice_accepted|svc_public_post|svc_push_pictures)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270206000000';
  end if;
end $$;

-- As it was (its grants are kept by create or replace).
create or replace function public.app_public_post(p_post uuid, p_ref text default null)
returns table (
  id uuid, body text, created_at timestamptz, edited boolean, has_photo boolean,
  topic_label text, author_username text, author_display_name text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_minute timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now());
  v_all constant uuid := '00000000-0000-0000-0000-000000000000';
  v_total integer;
  v_this integer;
  v_ref text := case when p_ref ~ '^[0-9a-f]{16}$' then p_ref else '' end;
begin
  -- Previews off: nothing at all, the same answer as a missing post.
  if not coalesce((select s.enabled from ops.public_preview_settings s where s.id), false) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_post is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Rate limits: 600 a minute overall, 60 a minute per post.
  delete from social.preview_rate r where r.minute < v_minute - interval '5 minutes';
  insert into social.preview_rate as r (minute, post_id, n) values (v_minute, v_all, 1)
  on conflict (minute, post_id) do update set n = r.n + 1 returning r.n into v_total;
  insert into social.preview_rate as r (minute, post_id, n) values (v_minute, p_post, 1)
  on conflict (minute, post_id) do update set n = r.n + 1 returning r.n into v_this;
  if v_total > 600 or v_this > 60 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if not exists (
    select 1
    from social.posts s
    join social.visible_members p on p.id = s.author_id
    where s.id = p_post
      and s.deleted_at is null
      and s.body <> ''
      and not exists (select 1 from social.preview_optouts o where o.member_id = s.author_id)
      and not exists (select 1 from ops.content_reports r where r.target_type = 'post' and r.target_id = s.id and r.status = 'open')
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into social.preview_visits as v (day, post_id, ref_code, views) values ((pg_catalog.now() at time zone 'utc')::date, p_post, v_ref, 1)
  on conflict (day, post_id, ref_code) do update set views = v.views + 1;
  return query
  select s.id, s.body, s.created_at, s.edited_at is not null, s.media_kind is not null,
         t.label, p.username, p.display_name
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  left join social.topics t on t.slug = s.topic
  where s.id = p_post;
end;
$$;

drop function public.svc_public_post(uuid, text, boolean);
drop function public.svc_push_pictures(uuid[]);
drop function ops.preview_notice_accepted(uuid);

delete from supabase_migrations.schema_migrations where version = '20270206000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: shared posts and notification pictures are removed; app_public_post is as before; every member, post, choice, visit, switch and ledger row was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
