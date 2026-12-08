-- Manual integration snippet for a disposable Supabase database.
-- Requires psql variables owner_id and other_id: two different existing auth IDs.
-- Run with an admin connection; all data changes roll back. See README.md.
\set ON_ERROR_STOP on
begin;

select set_config('firmware_test.owner_id', :'owner_id', true);
select set_config('firmware_test.other_id', :'other_id', true);
select set_config('firmware_test.project_id', gen_random_uuid()::text, true);
select set_config('firmware_test.course_id', '__schema_test__:' || gen_random_uuid()::text, true);

do $$
begin
  assert current_setting('firmware_test.owner_id') <> current_setting('firmware_test.other_id'),
    'Use two different auth users';
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('firmware_test.owner_id'), true);

-- Simulate the owner JWT and exercise a Supabase-style upsert + read.
insert into public.learning_progress (user_id, course_id, payload, updated_at)
values (
  auth.uid(), current_setting('firmware_test.course_id'),
  '{"version":1,"lessonId":"first","stepId":"read","completedSteps":["first/read"],"drafts":{},"predictions":{},"circuits":{}}',
  '2000-01-01T00:00:00Z'
)
on conflict (user_id, course_id) do update
set payload = excluded.payload, updated_at = excluded.updated_at;

insert into public.learning_progress (user_id, course_id, payload, updated_at)
values (
  auth.uid(), current_setting('firmware_test.course_id'),
  '{"version":1,"lessonId":"newest","stepId":"exercise","completedSteps":["newest/exercise"],"drafts":{"newest/exercise":"new code"},"predictions":{}}',
  '2000-01-03T00:00:00Z'
)
on conflict (user_id, course_id) do update
set payload = excluded.payload, updated_at = excluded.updated_at;

-- Stale/tied uploads may add completions, but cannot replace the winning draft.
insert into public.learning_progress (user_id, course_id, payload, updated_at)
values (
  auth.uid(), current_setting('firmware_test.course_id'),
  '{"version":1,"lessonId":"stale","stepId":"read","completedSteps":["stale/read"],"drafts":{},"predictions":{}}',
  '2000-01-02T00:00:00Z'
)
on conflict (user_id, course_id) do update
set payload = excluded.payload, updated_at = excluded.updated_at;

insert into public.learning_progress (user_id, course_id, payload, updated_at)
values (
  auth.uid(), current_setting('firmware_test.course_id'),
  '{"version":1,"lessonId":"tied","stepId":"read","completedSteps":["tied/read","first/read"],"drafts":{},"predictions":{}}',
  '2000-01-03T00:00:00Z'
)
on conflict (user_id, course_id) do update
set payload = excluded.payload, updated_at = excluded.updated_at;

select payload, updated_at from public.learning_progress
where user_id = auth.uid() and course_id = current_setting('firmware_test.course_id');

do $$
declare
  saved public.learning_progress;
begin
  select * into strict saved from public.learning_progress
  where user_id = auth.uid() and course_id = current_setting('firmware_test.course_id');
  assert saved.payload ->> 'lessonId' = 'newest', 'Stale/tied payload replaced newer data';
  assert saved.payload -> 'drafts' ->> 'newest/exercise' = 'new code', 'Draft lost';
  assert saved.payload -> 'completedSteps' =
    '["first/read","newest/exercise","stale/read","tied/read"]'::jsonb, 'Completion union lost data';
  assert saved.updated_at = '2000-01-03T00:00:00Z'::timestamptz, 'Mutation timestamp changed';
  begin
    update public.learning_progress
      set payload = jsonb_set(payload, '{drafts}', '{"same-key":42}'::jsonb)
        || '{"predictions":{"same-key":"answer"}}'::jsonb,
        updated_at = null
      where user_id = auth.uid() and course_id = current_setting('firmware_test.course_id');
    raise exception 'Invalid draft shape unexpectedly accepted';
  exception when check_violation then
    null;
  end;
  begin
    update public.learning_progress
      set user_id = current_setting('firmware_test.other_id')::uuid, updated_at = null
      where user_id = auth.uid() and course_id = current_setting('firmware_test.course_id');
    raise exception 'Ownership transfer unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

insert into public.projects (id, user_id, name, profile_id, updated_at)
values (current_setting('firmware_test.project_id')::uuid, auth.uid(), 'Original', 'arduino', '2000-01-03T00:00:00Z');
insert into public.project_files (project_id, path, contents, updated_at)
values (current_setting('firmware_test.project_id')::uuid, 'src/main.cpp', 'new code', '2000-01-03T00:00:00Z');
-- No collision with an existing streak fixture. Save/delete it only inside this
-- rollback-only transaction, and only under the fixture owner's authenticated role.
delete from public.streaks where user_id = auth.uid();
insert into public.streaks (user_id, last_active_day, count, weekly, updated_at)
values (auth.uid(), '2000-01-03', 2, array['2000-01-02'::date, '2000-01-03'::date], '2000-01-03T00:00:00Z');

update public.projects set name = 'Stale', updated_at = '2000-01-02T00:00:00Z'
where id = current_setting('firmware_test.project_id')::uuid;
update public.project_files set contents = 'stale code', updated_at = '2000-01-02T00:00:00Z'
where project_id = current_setting('firmware_test.project_id')::uuid;
update public.streaks set count = 0, updated_at = '2000-01-02T00:00:00Z'
where user_id = auth.uid();

do $$
begin
  assert (select name = 'Original' from public.projects
    where id = current_setting('firmware_test.project_id')::uuid), 'Stale project accepted';
  assert (select contents = 'new code' from public.project_files
    where project_id = current_setting('firmware_test.project_id')::uuid and path = 'src/main.cpp'), 'Stale file accepted';
  assert (select count = 2 from public.streaks where user_id = auth.uid()), 'Stale streak accepted';
end;
$$;

-- Change JWT identity without changing the SQL's role to an RLS-bypass role.
select set_config('request.jwt.claim.sub', current_setting('firmware_test.other_id'), true);

-- Expected: zero rows, not a SQL error. Other users cannot even see these rows.
select * from public.learning_progress
where user_id = current_setting('firmware_test.owner_id')::uuid;

do $$
declare
  affected integer;
begin
  assert not exists (select 1 from public.learning_progress
    where user_id = current_setting('firmware_test.owner_id')::uuid), 'Progress leaked';
  assert not exists (select 1 from public.projects
    where id = current_setting('firmware_test.project_id')::uuid), 'Project leaked';
  assert not exists (select 1 from public.project_files
    where project_id = current_setting('firmware_test.project_id')::uuid), 'File leaked';
  assert not exists (select 1 from public.streaks
    where user_id = current_setting('firmware_test.owner_id')::uuid), 'Streak leaked';

  update public.learning_progress set updated_at = null
    where user_id = current_setting('firmware_test.owner_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user progress update succeeded';
  update public.projects set name = 'Stolen', updated_at = null
    where id = current_setting('firmware_test.project_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user project update succeeded';
  update public.project_files set contents = 'stolen', updated_at = null
    where project_id = current_setting('firmware_test.project_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user file update succeeded';
  update public.streaks set count = 0, updated_at = null
    where user_id = current_setting('firmware_test.owner_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user streak update succeeded';
  delete from public.learning_progress where user_id = current_setting('firmware_test.owner_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user progress delete succeeded';
  delete from public.project_files where project_id = current_setting('firmware_test.project_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user file delete succeeded';
  delete from public.streaks where user_id = current_setting('firmware_test.owner_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user streak delete succeeded';
  delete from public.projects where id = current_setting('firmware_test.project_id')::uuid;
  get diagnostics affected = row_count;
  assert affected = 0, 'Cross-user project delete succeeded';

  begin
    insert into public.project_files (project_id, path, contents)
    values (current_setting('firmware_test.project_id')::uuid, 'stolen.cpp', 'blocked');
    raise exception 'Cross-user file insert unexpectedly succeeded';
  exception when insufficient_privilege then
    null; -- Expected RLS WITH CHECK failure (SQLSTATE 42501).
  end;
  begin
    insert into public.streaks (user_id)
    values (current_setting('firmware_test.owner_id')::uuid);
    raise exception 'Cross-user streak insert unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

-- Return to owner; fresh online updates can request a server timestamp with NULL.
select set_config('request.jwt.claim.sub', current_setting('firmware_test.owner_id'), true);
update public.projects set name = 'Edited', updated_at = null
where id = current_setting('firmware_test.project_id')::uuid;

do $$
begin
  assert (select name = 'Edited' and updated_at > '2000-01-03T00:00:00Z'::timestamptz
    from public.projects where id = current_setting('firmware_test.project_id')::uuid), 'Online update timestamp missing';
end;
$$;

delete from public.projects where id = current_setting('firmware_test.project_id')::uuid;
do $$
begin
  assert not exists (select 1 from public.project_files
    where project_id = current_setting('firmware_test.project_id')::uuid), 'File cascade failed';
  assert not has_table_privilege('anon', 'public.learning_progress', 'SELECT'), 'Anon progress grant';
  assert not has_table_privilege('anon', 'public.projects', 'SELECT'), 'Anon projects grant';
  assert not has_table_privilege('anon', 'public.project_files', 'SELECT'), 'Anon files grant';
  assert not has_table_privilege('anon', 'public.streaks', 'SELECT'), 'Anon streaks grant';
end;
$$;

reset role;
rollback;
