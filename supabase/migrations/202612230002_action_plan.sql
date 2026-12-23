-- Shared action plan for bootcamp marketing, motivation, and operational ideas.
create table if not exists public.action_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 180),
  description text not null default '',
  category text not null default 'marketing'
    check (category in ('marketing', 'motivation', 'operations', 'client_experience', 'content', 'other')),
  status text not null default 'yet_to_start'
    check (status in ('yet_to_start', 'ongoing', 'on_hold', 'completed')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  due_date date,
  camp_id uuid references public.camps(id) on delete set null,
  assigned_trainer_id uuid references public.trainers(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.action_task_subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.action_tasks(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 180),
  is_completed boolean not null default false,
  assigned_trainer_id uuid references public.trainers(id) on delete set null,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.action_task_updates (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.action_tasks(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 4000),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists action_tasks_due_date_idx on public.action_tasks (due_date, status);
create index if not exists action_tasks_assignee_idx on public.action_tasks (assigned_trainer_id, status);
create index if not exists action_task_subtasks_task_idx on public.action_task_subtasks (task_id, sort_order);
create index if not exists action_task_updates_task_idx on public.action_task_updates (task_id, created_at desc);

alter table public.action_tasks enable row level security;
alter table public.action_task_subtasks enable row level security;
alter table public.action_task_updates enable row level security;

grant select, insert, update, delete on public.action_tasks to authenticated;
grant select, insert, update, delete on public.action_task_subtasks to authenticated;
grant select, insert, update, delete on public.action_task_updates to authenticated;

drop policy if exists "Workspace members view action tasks" on public.action_tasks;
create policy "Workspace members view action tasks" on public.action_tasks for select to authenticated using (public.has_workspace_access());
drop policy if exists "Workspace members manage action tasks" on public.action_tasks;
create policy "Workspace members manage action tasks" on public.action_tasks for all to authenticated
  using (public.can_edit_workspace()) with check (public.can_edit_workspace());

drop policy if exists "Workspace members view task subtasks" on public.action_task_subtasks;
create policy "Workspace members view task subtasks" on public.action_task_subtasks for select to authenticated using (public.has_workspace_access());
drop policy if exists "Workspace members manage task subtasks" on public.action_task_subtasks;
create policy "Workspace members manage task subtasks" on public.action_task_subtasks for all to authenticated
  using (public.can_edit_workspace()) with check (public.can_edit_workspace());

drop policy if exists "Workspace members view task updates" on public.action_task_updates;
create policy "Workspace members view task updates" on public.action_task_updates for select to authenticated using (public.has_workspace_access());
drop policy if exists "Workspace members manage task updates" on public.action_task_updates;
create policy "Workspace members manage task updates" on public.action_task_updates for all to authenticated
  using (public.can_edit_workspace()) with check (public.can_edit_workspace());

create or replace function public.set_action_plan_updated_at()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists action_tasks_set_updated_at on public.action_tasks;
create trigger action_tasks_set_updated_at before update on public.action_tasks for each row execute function public.set_action_plan_updated_at();
drop trigger if exists action_task_subtasks_set_updated_at on public.action_task_subtasks;
create trigger action_task_subtasks_set_updated_at before update on public.action_task_subtasks for each row execute function public.set_action_plan_updated_at();
