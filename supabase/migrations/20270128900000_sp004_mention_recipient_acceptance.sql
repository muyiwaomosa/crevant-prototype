-- SP-PRODUCT-004A (Staging): a member is recorded as @mentioned only once they have accepted a Member Privacy Notice
-- that discloses mentions (version 1.4 or later). Reviewer finding on PR #340, December 16, 2026: recipient acceptance
-- must be checked separately from the author's. The author already must have accepted every required version
-- (social.current_member refuses otherwise), but the member they name may not have accepted Privacy Notice 1.4-interim
-- yet, so before this a row about them was stored before they had been told about mentions. Design in
-- docs/sp-product-004/MENTIONS.md ("Recipient acceptance"). Held from member Production
-- (supabase/members-held-migrations.txt) until the founder approves the member Production release.
--
--   1. ops.record_mentions: as 20270127900000 wrote it (same signature, owner-run, no grants to members, visible
--      members only, no block either way, never the author, at most 10 in the order they are named, and an edit
--      removes members no longer named), with one more condition: the member has accepted a privacy version of 1.4 or
--      later (ops.policy_acceptances, document 'privacy'; the version's major.minor is read from text such as
--      '1.4-interim', so 1.5-interim and 2.0 count and 1.3-interim does not; a version that does not read as
--      major.minor never counts). This does not depend on what is currently required (ops.policy_requirements), so it
--      holds whichever is done first on a database: requiring 1.4-interim or applying these migrations.
--      Every caller keeps working unchanged: the mentions triggers (insert and an edit of the text) and the restore in
--      ops.mentions_follow_deletion (20270128800000).
--      A member who accepts later is recorded the next time an item naming them is edited or restored (each re-reads
--      the text). An item written before they accepted and never edited is not recorded for them: there is no backfill.
--   2. One-time cleanup: rows already recorded for a member who has not accepted privacy 1.4 or later are deleted (the
--      count is raised as a notice), except rows of an item a kept report snapshot holds as moderation evidence
--      (ops.mention_item_held, 20270128800000), which stay as they are.
--
-- No new switch, and no public function added, removed or changed. Nothing here reads or writes points, rewards,
-- ledgers, awards, balances, eligibility, switches or app_features. Mentions earn nothing. With the mentions switch off,
-- Notifications reads mentions from the text as before (20270127900000), which this does not change.
--
-- Rollback: scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql puts ops.record_mentions back exactly as
-- 20270127900000 wrote it (unchanged by 20270128800000). Rows the cleanup removed stay removed; an edit then records
-- the member again from the text.

-- ---------------------------------------------------------------------------
-- 1. Recording: only members who accepted privacy 1.4 or later.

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
      -- 20270128900000: and who accepted a Member Privacy Notice that discloses mentions (1.4 or later), whatever is
      -- required now.
      and exists (select 1 from ops.policy_acceptances a
                  cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
                  where a.user_id = p.id and a.document = 'privacy'
                    and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 4)))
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
comment on function ops.record_mentions(text, uuid, uuid, text) is 'SP-PRODUCT-004 B1 (20270127900000), SP-PRODUCT-004A (20270128900000): records who a post or comment mentions (at most 10 members the author can see, never the author, only members who accepted Member Privacy Notice 1.4 or later) and drops members an edit no longer names. Called only by the mentions triggers and the restore of a deleted item.';
revoke all on function ops.record_mentions(text, uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. One-time cleanup of rows recorded before the member accepted.

do $$
declare
  n integer;
begin
  delete from social.mentions m
  where not exists (select 1 from ops.policy_acceptances a
                    cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
                    where a.user_id = m.mentioned_id and a.document = 'privacy'
                      and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 4)))
    and not ops.mention_item_held(m.item_kind, m.item_id);
  get diagnostics n = row_count;
  raise notice 'SP-PRODUCT-004A mention recipient acceptance: % recorded mention(s) of members who have not accepted Member Privacy Notice 1.4 or later removed; rows held as moderation evidence kept', n;
end $$;
