-- Firmware Academy cloud progress. Apply with an administrative Supabase role.
-- Re-runnable bootstrap migration; see README.md for the write/timestamp contract.
begin;

create table if not exists public.learning_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text not null check (length(btrim(course_id)) > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_id)
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  profile_id text not null check (length(btrim(profile_id)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_files (
  project_id uuid not null references public.projects(id) on delete cascade,
  path text not null check (length(btrim(path)) > 0),
  contents text not null,
  updated_at timestamptz not null default now(),
  primary key (project_id, path)
);

create table if not exists public.streaks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_active_day date,
  count integer not null default 0 check (count >= 0),
  weekly date[] not null default '{}'::date[],
  updated_at timestamptz not null default now(),
  check (array_position(weekly, null) is null)
);

-- Other per-user lookups are covered by the leading columns of their PKs.
-- project_files' PK also covers its FK and the ownership-policy lookup.
create index if not exists projects_user_updated_at_idx
  on public.projects (user_id, updated_at desc);

-- A full snapshot is required; circuit internals and course-specific IDs remain
-- client-validated. Unknown keys are retained for forward compatibility.
create or replace function public.valid_learning_progress(value jsonb)
returns boolean
language plpgsql immutable strict
set search_path = ''
as $$
begin
  if jsonb_typeof(value) is distinct from 'object'
     or value -> 'version' is distinct from '1'::jsonb
     or jsonb_typeof(value -> 'lessonId') is distinct from 'string'
     or jsonb_typeof(value -> 'stepId') is distinct from 'string'
     or jsonb_typeof(value -> 'completedSteps') is distinct from 'array'
     or jsonb_typeof(value -> 'drafts') is distinct from 'object'
     or jsonb_typeof(value -> 'predictions') is distinct from 'object'
     or (value ? 'circuits' and jsonb_typeof(value -> 'circuits') is distinct from 'object')
  then
    return false;
  end if;
  return not exists (
    select 1 from jsonb_array_elements(value -> 'completedSteps') as step(item)
    where jsonb_typeof(item) <> 'string'
  ) and not exists (
    select 1 from (
      select item from jsonb_each(value -> 'drafts') as draft(key, item)
      union all
      select item from jsonb_each(value -> 'predictions') as prediction(key, item)
    ) as entries
    where jsonb_typeof(item) <> 'string'
  );
end;
$$;

-- Shared timestamp contract: inserts default to server time; updates explicitly
-- carry the client mutation timestamp. NULL requests a fresh server timestamp.
-- Ties keep the existing row. This makes retries idempotent and rejects stale
-- metadata/file/streak snapshots rather than replacing newer values.
create or replace function public.keep_latest_sync_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := coalesce(new.updated_at, statement_timestamp());
  if tg_op = 'UPDATE' then
    if new.updated_at <= old.updated_at then
      return old;
    end if;
  end if;
  return new;
end;
$$;

-- Runs inside the row lock acquired by UPDATE / ON CONFLICT DO UPDATE, so the
-- union and timestamp comparison cannot race with another writer's upsert.
create or replace function public.merge_learning_progress()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  incoming_at timestamptz;
  completed jsonb;
begin
  if new.payload is null or not public.valid_learning_progress(new.payload) then
    raise exception 'Invalid LearningProgress v1 snapshot' using errcode = '23514';
  end if;
  new.updated_at := coalesce(new.updated_at, statement_timestamp());
  if tg_op = 'UPDATE' then
    incoming_at := new.updated_at;
    select coalesce(jsonb_agg(item order by item), '[]'::jsonb) into completed
    from (
      select distinct item
      from jsonb_array_elements(
        (old.payload -> 'completedSteps') || (new.payload -> 'completedSteps')
      ) as steps(item)
    ) as unique_steps;
    -- Existing snapshot wins ties. Only completions may flow from a stale write.
    if incoming_at <= old.updated_at then
      new.payload := old.payload;
    end if;
    new.payload := jsonb_set(new.payload, '{completedSteps}', completed);
    new.updated_at := greatest(old.updated_at, incoming_at);
  end if;
  return new;
end;
$$;

drop trigger if exists learning_progress_merge on public.learning_progress;
create trigger learning_progress_merge
  before insert or update on public.learning_progress
  for each row execute function public.merge_learning_progress();

drop trigger if exists projects_sync_timestamp on public.projects;
create trigger projects_sync_timestamp
  before insert or update on public.projects
  for each row execute function public.keep_latest_sync_row();

drop trigger if exists project_files_sync_timestamp on public.project_files;
create trigger project_files_sync_timestamp
  before insert or update on public.project_files
  for each row execute function public.keep_latest_sync_row();

drop trigger if exists streaks_sync_timestamp on public.streaks;
create trigger streaks_sync_timestamp
  before insert or update on public.streaks
  for each row execute function public.keep_latest_sync_row();

alter table public.learning_progress enable row level security;
alter table public.projects enable row level security;
alter table public.project_files enable row level security;
alter table public.streaks enable row level security;

-- FOR ALL covers SELECT, INSERT, UPDATE, DELETE. USING protects existing rows;
-- WITH CHECK protects inserts and prevents transferring rows to another owner.
drop policy if exists learning_progress_owner on public.learning_progress;
create policy learning_progress_owner on public.learning_progress
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists projects_owner on public.projects;
create policy projects_owner on public.projects
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists streaks_owner on public.streaks;
create policy streaks_owner on public.streaks
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Files deliberately have no duplicate user_id; ownership follows the parent.
-- The projects query is itself subject to projects_owner RLS.
drop policy if exists project_files_owner on public.project_files;
create policy project_files_owner on public.project_files
  for all to authenticated
  using (exists (
    select 1 from public.projects as project
    where project.id = project_id and project.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.projects as project
    where project.id = project_id and project.user_id = (select auth.uid())
  ));

-- Supabase projects may have permissive default grants. Explicitly remove
-- anonymous/public access; never ship a service-role key to a browser.
revoke all on table public.learning_progress, public.projects,
  public.project_files, public.streaks from public, anon, authenticated;
grant select, insert, update, delete on table public.learning_progress,
  public.projects, public.project_files, public.streaks to authenticated;
revoke all on function public.valid_learning_progress(jsonb) from public, anon;
grant execute on function public.valid_learning_progress(jsonb) to authenticated;
revoke all on function public.keep_latest_sync_row() from public, anon, authenticated;
revoke all on function public.merge_learning_progress() from public, anon, authenticated;

-- Daily challenges are an append-only completion ledger, not mutable XP counters.
create table if not exists public.daily_challenge_results (
  user_id uuid not null references auth.users(id) on delete cascade,
  date_key date not null,
  challenge_id text not null check (length(btrim(challenge_id)) > 0),
  completed_at timestamptz not null default now(),
  xp integer not null check (xp >= 0),
  primary key (user_id, date_key, challenge_id)
);

-- The primary key covers owner + date queries. This index supports completion history.
create index if not exists daily_challenge_results_user_completed_at_idx
  on public.daily_challenge_results (user_id, completed_at desc);

alter table public.daily_challenge_results enable row level security;
drop policy if exists daily_challenge_results_owner_read on public.daily_challenge_results;
create policy daily_challenge_results_owner_read on public.daily_challenge_results
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists daily_challenge_results_owner_insert on public.daily_challenge_results;
create policy daily_challenge_results_owner_insert on public.daily_challenge_results
  for insert to authenticated with check (user_id = (select auth.uid()));
revoke all on table public.daily_challenge_results from public, anon, authenticated;
grant select, insert on table public.daily_challenge_results to authenticated;

commit;
