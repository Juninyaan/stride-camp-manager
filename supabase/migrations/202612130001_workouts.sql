-- Persist workout designs and their assignments to calendar sessions.
-- Safe to run once through Supabase migrations.

create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 160),
  accent_color text not null default '#355b42'
    check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  circuits integer not null default 1 check (circuits between 1 and 100),
  circuit_rest_seconds integer not null default 60 check (circuit_rest_seconds between 0 and 86400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workouts_created_by_updated_at_idx
  on public.workouts (created_by, updated_at desc);

create table if not exists public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts (id) on delete cascade,
  position integer not null check (position >= 0),
  name text not null check (char_length(trim(name)) between 1 and 160),
  mode text not null default 'duration' check (mode in ('duration', 'interval')),
  duration_seconds integer not null default 30 check (duration_seconds between 1 and 86400),
  work_seconds integer not null default 30 check (work_seconds between 1 and 86400),
  rest_seconds integer not null default 15 check (rest_seconds between 0 and 86400),
  rounds integer not null default 1 check (rounds between 1 and 1000),
  rest_after_seconds integer not null default 30 check (rest_after_seconds between 0 and 86400),
  created_at timestamptz not null default now(),
  unique (workout_id, position)
);

create index if not exists workout_exercises_workout_position_idx
  on public.workout_exercises (workout_id, position);

create table if not exists public.session_workouts (
  session_id uuid primary key references public.sessions (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete cascade,
  assigned_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists session_workouts_workout_id_idx
  on public.session_workouts (workout_id);

alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.session_workouts enable row level security;

grant select, insert, update, delete on public.workouts to authenticated;
grant select, insert, update, delete on public.workout_exercises to authenticated;
grant select, insert, update, delete on public.session_workouts to authenticated;

drop policy if exists "Users manage their own workouts" on public.workouts;
create policy "Users manage their own workouts"
  on public.workouts for all to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

drop policy if exists "Users manage exercises in their workouts" on public.workout_exercises;
create policy "Users manage exercises in their workouts"
  on public.workout_exercises for all to authenticated
  using (exists (
    select 1 from public.workouts w
    where w.id = workout_exercises.workout_id
      and w.created_by = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.workouts w
    where w.id = workout_exercises.workout_id
      and w.created_by = (select auth.uid())
  ));

drop policy if exists "Users manage their session workout assignments" on public.session_workouts;
create policy "Users manage their session workout assignments"
  on public.session_workouts for all to authenticated
  using (
    exists (
      select 1
      from public.workouts w
      where w.id = session_workouts.workout_id
        and w.created_by = (select auth.uid())
    )
    and exists (
      select 1
      from public.sessions s
      join public.camps c on c.id = s.camp_id
      where s.id = session_workouts.session_id
        and c.created_by = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.workouts w
      where w.id = session_workouts.workout_id
        and w.created_by = (select auth.uid())
    )
    and exists (
      select 1
      from public.sessions s
      join public.camps c on c.id = s.camp_id
      where s.id = session_workouts.session_id
        and c.created_by = (select auth.uid())
    )
  );

create or replace function public.set_workout_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists workouts_set_updated_at on public.workouts;
create trigger workouts_set_updated_at
before update on public.workouts
for each row execute function public.set_workout_updated_at();

drop trigger if exists session_workouts_set_updated_at on public.session_workouts;
create trigger session_workouts_set_updated_at
before update on public.session_workouts
for each row execute function public.set_workout_updated_at();
