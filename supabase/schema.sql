-- Firmware Academy initial Supabase schema.
-- Run this in the Supabase SQL editor after creating the project.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  xp integer not null default 0 check (xp >= 0),
  level integer not null default 1 check (level >= 1),
  current_streak integer not null default 0 check (current_streak >= 0),
  longest_streak integer not null default 0 check (longest_streak >= 0),
  timezone text,
  last_activity_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id text not null,
  unit_id text not null,
  lesson_id text not null,
  step_id text not null,
  completed_at timestamptz not null default now(),
  attempts integer not null default 1 check (attempts >= 1),
  perfect boolean not null default false,
  unique (user_id, course_id, lesson_id, step_id)
);

create table if not exists public.user_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id text not null,
  lesson_id text not null,
  step_id text not null,
  source text,
  circuit jsonb,
  prediction text,
  updated_at timestamptz not null default now(),
  unique (user_id, course_id, lesson_id, step_id)
);

create table if not exists public.user_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  environment text not null,
  files jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint max_project_name_length check (char_length(name) <= 80)
);

create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null,
  course_id text,
  lesson_id text,
  step_id text,
  xp integer not null check (xp > 0),
  created_at timestamptz not null default now(),
  unique (user_id, reason, course_id, lesson_id, step_id)
);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists user_drafts_set_updated_at on public.user_drafts;
create trigger user_drafts_set_updated_at before update on public.user_drafts
for each row execute function public.set_updated_at();

drop trigger if exists user_projects_set_updated_at on public.user_projects;
create trigger user_projects_set_updated_at before update on public.user_projects
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'user_name', new.email),
    coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.user_progress enable row level security;
alter table public.user_drafts enable row level security;
alter table public.user_projects enable row level security;
alter table public.xp_events enable row level security;

create policy "profiles are readable by owner" on public.profiles for select using (auth.uid() = id);
create policy "profiles are updatable by owner" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "progress owner access" on public.user_progress for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "draft owner access" on public.user_drafts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "project owner access" on public.user_projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "xp owner access" on public.xp_events for select using (auth.uid() = user_id);
