-- SP-ACT-001 owner session, step 4b: the official Splitpost account (F9, R2.1), with the existing audited
-- procedure ops.setup_official_account (20261225000000, owner only, recorded in ops.official_actions).
-- Before running: replace <mailbox> and <domain> on the two lines marked EDIT (the same values as step 5).
-- The account must exist in Authentication, Users as <mailbox>+official@<domain>, confirmed (Auto confirm).
do $$
declare
  v_mailbox text := '<mailbox>';   -- EDIT: the mailbox name before the plus, for example ops
  v_domain  text := '<domain>';    -- EDIT: the Splitpost domain, for example splitpost.ca
  v_user uuid;
begin
  if v_mailbox like '<%' or v_domain like '<%' or v_mailbox !~ '^[a-z0-9._-]+$' or v_domain !~ '^[a-z0-9.-]+\.[a-z]+$' then
    raise exception 'STOP: replace <mailbox> and <domain> on the two EDIT lines first (lowercase, no @)';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(v_mailbox || '+official@' || v_domain);
  if v_user is null then
    raise exception 'STOP: no account %+official@% in Authentication, Users', v_mailbox, v_domain;
  end if;
  perform ops.setup_official_account(v_user, 'founder');
end $$;

-- Expected: one row, username splitpost, sign_in_disabled true, welcome_post true; actions account_set_up and published.
select p.username, p.display_name, u.banned_until > now() as sign_in_disabled,
       exists (select 1 from social.official_posts o where o.kind = 'welcome' and o.withdrawn_at is null) as welcome_post,
       (select pg_catalog.string_agg(a.action, ', ' order by a.id) from ops.official_actions a) as actions
from social.official_account o
join public.profiles p on p.id = o.user_id
join auth.users u on u.id = o.user_id;
