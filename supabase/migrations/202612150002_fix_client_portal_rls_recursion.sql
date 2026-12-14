-- The client portal policies must not query tables whose staff policies query
-- back into them. The original camps policy queried registrations, while the
-- registrations policy queried camps, causing Postgres RLS recursion and 500s.

create or replace function public.client_can_read_camp(p_camp_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.camp_registrations r
    join public.participants p on p.id = r.participant_id
    where r.camp_id = p_camp_id
      and p.portal_user_id = (select auth.uid())
      and r.status in ('pending', 'registered', 'waitlisted')
  );
$$;

create or replace function public.client_can_read_session(p_camp_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.client_can_read_camp(p_camp_id);
$$;

revoke all on function public.client_can_read_camp(uuid) from public, anon;
revoke all on function public.client_can_read_session(uuid) from public, anon;
grant execute on function public.client_can_read_camp(uuid) to authenticated;
grant execute on function public.client_can_read_session(uuid) to authenticated;

drop policy if exists "Clients read their registered camps" on public.camps;
create policy "Clients read their registered camps"
  on public.camps for select to authenticated
  using (public.client_can_read_camp(id));

drop policy if exists "Clients read sessions for their camps" on public.sessions;
create policy "Clients read sessions for their camps"
  on public.sessions for select to authenticated
  using (public.client_can_read_session(camp_id));
