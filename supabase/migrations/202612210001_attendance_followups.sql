-- Shared staff follow-up tracking for absent clients.
-- Attendance remains the source of truth; this table stores the staff response workflow.

create table if not exists public.attendance_followups (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  contact_status text not null default 'not_contacted'
    check (contact_status in ('not_contacted', 'messaged', 'responded', 'unresponsive')),
  client_status text not null default 'unknown'
    check (client_status in ('unknown', 'sick', 'out_of_town', 'personal_issue', 'injured', 'work_or_family', 'other', 'resolved')),
  notes text not null default '',
  last_contacted_at timestamptz,
  client_updated_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, participant_id)
);

create index if not exists attendance_followups_status_idx
  on public.attendance_followups (contact_status, client_status, updated_at desc);
create index if not exists attendance_followups_participant_idx
  on public.attendance_followups (participant_id, updated_at desc);

alter table public.attendance_followups enable row level security;
grant select, insert, update on public.attendance_followups to authenticated;

drop policy if exists "Workspace members manage attendance followups" on public.attendance_followups;
create policy "Workspace members manage attendance followups"
  on public.attendance_followups for all to authenticated
  using (
    public.has_workspace_access()
    and exists (
      select 1 from public.sessions s
      join public.camps c on c.id = s.camp_id
      where s.id = attendance_followups.session_id
        and c.created_by = public.workspace_owner_id()
    )
  )
  with check (
    public.can_edit_workspace()
    and exists (
      select 1 from public.sessions s
      join public.camps c on c.id = s.camp_id
      where s.id = attendance_followups.session_id
        and c.created_by = public.workspace_owner_id()
    )
    and exists (
      select 1 from public.participants p
      where p.id = attendance_followups.participant_id
        and p.created_by = public.workspace_owner_id()
    )
  );

create or replace function public.set_attendance_followup_updated_at()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at = now();
  if new.contact_status = 'messaged' and (tg_op = 'INSERT' or old.contact_status <> 'messaged') then
    new.last_contacted_at = coalesce(new.last_contacted_at, now());
  end if;
  if new.client_status <> 'unknown' and (tg_op = 'INSERT' or old.client_status = 'unknown') then
    new.client_updated_at = coalesce(new.client_updated_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists attendance_followups_set_updated_at on public.attendance_followups;
create trigger attendance_followups_set_updated_at
before update on public.attendance_followups
for each row execute function public.set_attendance_followup_updated_at();

create or replace function public.create_absent_followup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'absent' then
    insert into public.attendance_followups (session_id, participant_id, created_by, updated_by)
    values (new.session_id, new.participant_id, auth.uid(), auth.uid())
    on conflict (session_id, participant_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists attendance_create_absent_followup on public.attendance;
create trigger attendance_create_absent_followup
after insert or update of status on public.attendance
for each row execute function public.create_absent_followup();

-- Backfill absences already recorded before this workflow existed.
insert into public.attendance_followups (session_id, participant_id)
select a.session_id, a.participant_id
from public.attendance a
where a.status = 'absent'
on conflict (session_id, participant_id) do nothing;
