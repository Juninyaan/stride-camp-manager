create table if not exists public.trainers (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  email text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists trainers_created_by_active_name_idx
  on public.trainers (created_by, active, name);

create table if not exists public.session_trainers (
  session_id uuid not null references public.sessions (id) on delete cascade,
  trainer_id uuid not null references public.trainers (id) on delete cascade,
  role text not null check (role in ('leader', 'helper')),
  created_at timestamptz not null default now(),
  primary key (session_id, trainer_id)
);

create unique index if not exists session_trainers_one_leader_per_session_idx
  on public.session_trainers (session_id)
  where role = 'leader';

create index if not exists session_trainers_trainer_id_idx
  on public.session_trainers (trainer_id, session_id);

alter table public.trainers enable row level security;
alter table public.session_trainers enable row level security;

grant select, insert, update, delete on public.trainers to authenticated;
grant select, insert, update, delete on public.session_trainers to authenticated;

drop policy if exists "Users can manage their own trainers" on public.trainers;
create policy "Users can manage their own trainers"
  on public.trainers for all to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

drop policy if exists "Users can manage session trainers in their workspace" on public.session_trainers;
create policy "Users can manage session trainers in their workspace"
  on public.session_trainers for all to authenticated
  using (
    exists (
      select 1
      from public.trainers t
      where t.id = session_trainers.trainer_id
        and t.created_by = (select auth.uid())
    )
    and exists (
      select 1
      from public.sessions s
      join public.camps c on c.id = s.camp_id
      where s.id = session_trainers.session_id
        and c.created_by = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.trainers t
      where t.id = session_trainers.trainer_id
        and t.created_by = (select auth.uid())
    )
    and exists (
      select 1
      from public.sessions s
      join public.camps c on c.id = s.camp_id
      where s.id = session_trainers.session_id
        and c.created_by = (select auth.uid())
    )
  );

create or replace function public.save_session_staffing(
  p_session_ids uuid[],
  p_assignments jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  if p_session_ids is null or cardinality(p_session_ids) = 0 then
    raise exception 'At least one session is required';
  end if;

  if jsonb_typeof(p_assignments) <> 'array' then
    raise exception 'Assignments must be an array';
  end if;

  if exists (
    select 1
    from unnest(p_session_ids) as requested(session_id)
    where not exists (
      select 1
      from public.sessions s
      join public.camps c on c.id = s.camp_id
      where s.id = requested.session_id
        and c.created_by = auth.uid()
    )
  ) then
    raise exception 'One or more sessions are unavailable';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_assignments) as assignment(session_id uuid, trainer_id uuid, role text)
    where not (assignment.session_id = any (p_session_ids))
      or assignment.trainer_id is null
      or assignment.role not in ('leader', 'helper')
  ) then
    raise exception 'An assignment is invalid';
  end if;

  if exists (
    select 1
    from unnest(p_session_ids) as requested(session_id)
    where (
      select count(*)
      from jsonb_to_recordset(p_assignments) as assignment(session_id uuid, trainer_id uuid, role text)
      where assignment.session_id = requested.session_id
        and assignment.role = 'leader'
    ) <> 1
  ) then
    raise exception 'Each session must have exactly one leader';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_assignments) as assignment(session_id uuid, trainer_id uuid, role text)
    join public.trainers t on t.id = assignment.trainer_id
    where not t.active
  ) then
    raise exception 'Inactive trainers cannot be assigned';
  end if;

  delete from public.session_trainers
  where session_id = any (p_session_ids);

  insert into public.session_trainers (session_id, trainer_id, role)
  select assignment.session_id, assignment.trainer_id, assignment.role
  from jsonb_to_recordset(p_assignments) as assignment(session_id uuid, trainer_id uuid, role text);
end;
$$;

revoke all on function public.save_session_staffing(uuid[], jsonb) from public;
grant execute on function public.save_session_staffing(uuid[], jsonb) to authenticated;
