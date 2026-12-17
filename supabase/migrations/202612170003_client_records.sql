-- Client-only attendance history. Run after 202612170002_workspace_foundation.sql.

create or replace function public.list_my_client_attendance()
returns table (
  session_id uuid, title text, starts_at timestamptz, ends_at timestamptz,
  location text, session_status text, attendance_status text, marked_at timestamptz
)
language sql security definer set search_path = '' as $$
  select s.id, s.title, s.starts_at, s.ends_at, s.location, s.status,
    a.status, a.marked_at
  from public.attendance a
  join public.sessions s on s.id = a.session_id
  join public.participants p on p.id = a.participant_id
  where p.portal_user_id = auth.uid()
  order by s.starts_at desc;
$$;

revoke all on function public.list_my_client_attendance() from public, anon;
grant execute on function public.list_my_client_attendance() to authenticated;
