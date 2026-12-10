-- SP-ACT-001 Gate 4, step G4-10b: guarded resume, as ONE statement (the checks and the resume in one do block,
-- so a STOP can never be followed by a resume, however the SQL Editor sends the file). Run after 07e.
do $$
begin
  if not coalesce((select s.paused from ops.sample_publishing s where s.id), false) then
    raise exception 'STOP: the queue is already running; nothing changed';
  end if;
  if exists (select 1 from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now()) then
    raise exception 'STOP, still paused: % posts are overdue; resuming would publish them at once. Run 07e first',
      (select count(*) from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now());
  end if;
  if exists (select 1 from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved' and q.format = 'photo' and q.media_approved_at is null) then
    raise exception 'STOP, still paused: an opening photo post has no approved image';
  end if;
  perform ops.sample_queue_resume('founder', 'SP-ACT-001 Gate 4: opening posts with their images, schedule from 07e');
end $$;
-- Read only: expected queue_paused false, overdue 0, the next opening post and the last one in Toronto time.
select (select s.paused from ops.sample_publishing s where s.id) as queue_paused,
       (select count(*) from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now()) as overdue,
       (select pg_catalog.min(q.scheduled_at) at time zone 'America/Toronto' from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved') as next_opening_toronto,
       (select pg_catalog.max(q.scheduled_at) at time zone 'America/Toronto' from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved') as last_opening_toronto,
       (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved') as openers_waiting;
