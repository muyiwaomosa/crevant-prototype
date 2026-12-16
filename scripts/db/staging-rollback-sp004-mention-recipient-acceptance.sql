-- Staging only: undoes 20270128900000 (SP-PRODUCT-004A: a member is recorded as @mentioned only once they have
-- accepted Member Privacy Notice 1.4 or later). Never run it against a Production project. Tested locally by
-- scripts/db/rollback-sp004-mention-recipient-acceptance-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 MENTION RECIPIENT ACCEPTANCE' -f ...
--
-- Puts back ops.record_mentions exactly as 20270127900000 wrote it (20270128800000 did not change it; same comment,
-- same grants), and removes the migration record. Rows the one-time cleanup removed stay removed; after this, members
-- are recorded whatever privacy version they accepted, and an edit or restore of an item records them again from its
-- text. Every member, post, comment, mention row still recorded, acceptance, report, ledger and switch is kept.
--
-- Refuses, changing nothing, if the record or the acceptance rule is missing, the mentions triggers are missing, or a
-- later migration is recorded.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP004 MENTION RECIPIENT ACCEPTANCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP004 MENTION RECIPIENT ACCEPTANCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270128900000')
     or to_regprocedure('ops.record_mentions(text, uuid, uuid, text)') is null
     or to_regprocedure('ops.mention_handles(text)') is null
     or to_regclass('social.mentions') is null
     or to_regclass('ops.policy_acceptances') is null
     or position('ops.policy_acceptances' in (select prosrc from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure)) = 0
     or (select count(*) from pg_trigger where tgname = 'mentions_record' and not tgisinternal
           and tgrelid in ('social.posts'::regclass, 'social.comments'::regclass)) <> 2 then
    raise exception 'refused: expected objects are missing (20270128900000 mention recipient acceptance), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270128900000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

lock table social.posts, social.comments, social.mentions in share row exclusive mode;

-- Recording, exactly as 20270127900000 wrote it.
create or replace function ops.record_mentions(p_kind text, p_item uuid, p_author uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select coalesce(pg_catalog.array_agg(r.id order by r.ord), '{}'::uuid[]) into v_ids
  from (
    select p.id, h.ord
    from unnest(ops.mention_handles(p_body)) with ordinality as h(handle, ord)
    join public.profiles p on p.username = h.handle
    where p.id <> p_author
      -- someone members can see: complete profile, active membership (or the official account or an active sample
      -- creator), not suspended ...
      and exists (select 1 from social.visible_members v where v.id = p.id)
      -- ... and no block either way with the author (checked by id, whoever is signed in).
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_author and b.blocked_id = p.id)
                         or (b.blocker_id = p.id and b.blocked_id = p_author))
    order by h.ord
    limit 10
  ) r;

  delete from social.mentions m
  where m.item_kind = p_kind and m.item_id = p_item and not (m.mentioned_id = any (v_ids));

  insert into social.mentions (item_kind, item_id, mentioned_id, author_id)
  select p_kind, p_item, x.id, p_author from unnest(v_ids) as x(id)
  on conflict (item_kind, item_id, mentioned_id) do nothing;
end;
$$;
comment on function ops.record_mentions(text, uuid, uuid, text) is 'SP-PRODUCT-004 B1 (20270127900000): records who a post or comment mentions (at most 10 members the author can see, never the author) and drops members an edit no longer names. Called only by the mentions triggers.';
revoke all on function ops.record_mentions(text, uuid, uuid, text) from public, anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '20270128900000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: ops.record_mentions is as 20270127900000 wrote it (members are recorded whatever privacy version they accepted); every member, post, comment, mention row still recorded, acceptance, report, ledger and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
