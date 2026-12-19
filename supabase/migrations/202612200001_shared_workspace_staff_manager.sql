-- Shared workspace access and staff manager.
-- The current application has one shared Stride workspace owned by the primary
-- administrator. This migration keeps existing created_by columns compatible
-- while allowing approved staff to work in that same workspace.

create table if not exists public.workspace_staff_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  email text not null,
  status text not null default 'active' check (status in ('active', 'restricted', 'removed')),
  access_level text not null default 'edit' check (access_level in ('view', 'edit')),
  granted_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workspace_staff_access_status_idx
  on public.workspace_staff_access (status, updated_at desc);

alter table public.workspace_staff_access enable row level security;
revoke all on public.workspace_staff_access from anon, authenticated;

create or replace function public.workspace_owner_id()
returns uuid language sql security definer set search_path = '' as $$
  select id from auth.users
  where lower(email) = 'juninyaan@gmail.com'
  order by created_at asc
  limit 1;
$$;

create or replace function public.is_stride_super_admin()
returns boolean language sql security definer set search_path = '' as $$
  select auth.uid() is not null
    and lower(coalesce(auth.jwt() ->> 'email', '')) = 'juninyaan@gmail.com';
$$;

create or replace function public.has_workspace_access()
returns boolean language sql security definer set search_path = '' as $$
  select public.is_stride_super_admin()
    or exists (
      select 1 from public.workspace_staff_access a
      where a.user_id = auth.uid()
        and a.status = 'active'
    );
$$;

create or replace function public.can_edit_workspace()
returns boolean language sql security definer set search_path = '' as $$
  select public.is_stride_super_admin()
    or exists (
      select 1 from public.workspace_staff_access a
      where a.user_id = auth.uid()
        and a.status = 'active'
        and a.access_level = 'edit'
    );
$$;

revoke all on function public.workspace_owner_id() from public, anon;
revoke all on function public.is_stride_super_admin() from public, anon;
revoke all on function public.has_workspace_access() from public, anon;
revoke all on function public.can_edit_workspace() from public, anon;
grant execute on function public.workspace_owner_id() to authenticated;
grant execute on function public.is_stride_super_admin() to authenticated;
grant execute on function public.has_workspace_access() to authenticated;
grant execute on function public.can_edit_workspace() to authenticated;

-- Existing approved requests become edit-enabled workspace members. New
-- approvals are added by review_staff_access_request below.
insert into public.workspace_staff_access (user_id, email, status, access_level, granted_by, updated_by)
select r.user_id, lower(r.email), 'active', 'edit', r.reviewed_by, r.reviewed_by
from public.staff_access_requests r
where r.status = 'approved'
on conflict (user_id) do update
  set email = excluded.email,
      status = case when public.workspace_staff_access.status = 'removed' then public.workspace_staff_access.status else 'active' end,
      access_level = coalesce(public.workspace_staff_access.access_level, 'edit'),
      updated_at = now();

create or replace function public.set_workspace_created_by()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.has_workspace_access() and public.workspace_owner_id() is not null then
    new.created_by := public.workspace_owner_id();
  end if;
  return new;
end;
$$;

-- Staff-created rows remain part of the shared workspace instead of creating
-- a private workspace under the staff member's auth id.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'camps', 'participants', 'participant_vitals', 'trainers',
    'participant_camp_transfers', 'participant_membership_audit',
    'monthly_payments', 'monthly_payment_audit', 'workouts',
    'medical_intake_campaigns', 'medical_intake_submissions',
    'medical_intake_phone_access', 'medical_intake_audit_log',
    'camp_registration_payment_audit'
  ] loop
    execute format('drop trigger if exists %I_workspace_owner on public.%I', table_name, table_name);
    execute format('create trigger %I_workspace_owner before insert on public.%I for each row execute function public.set_workspace_created_by()', table_name, table_name);
  end loop;
end $$;

-- Shared workspace policies. Client-specific policies remain in place and a
-- client cannot pass has_workspace_access().
drop policy if exists "Workspace members manage camps" on public.camps;
create policy "Workspace members manage camps" on public.camps for all to authenticated
  using (public.has_workspace_access() and created_by = public.workspace_owner_id())
  with check (public.can_edit_workspace() and created_by = public.workspace_owner_id());

drop policy if exists "Workspace members manage participants" on public.participants;
create policy "Workspace members manage participants" on public.participants for all to authenticated
  using (public.has_workspace_access() and created_by = public.workspace_owner_id())
  with check (public.can_edit_workspace() and created_by = public.workspace_owner_id());

drop policy if exists "Workspace members manage registrations" on public.camp_registrations;
create policy "Workspace members manage registrations" on public.camp_registrations for all to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.camps c where c.id = camp_registrations.camp_id and c.created_by = public.workspace_owner_id()))
  with check (public.can_edit_workspace() and exists (select 1 from public.camps c where c.id = camp_registrations.camp_id and c.created_by = public.workspace_owner_id()) and exists (select 1 from public.participants p where p.id = camp_registrations.participant_id and p.created_by = public.workspace_owner_id()));

drop policy if exists "Workspace members manage sessions" on public.sessions;
create policy "Workspace members manage sessions" on public.sessions for all to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.camps c where c.id = sessions.camp_id and c.created_by = public.workspace_owner_id()))
  with check (public.can_edit_workspace() and exists (select 1 from public.camps c where c.id = sessions.camp_id and c.created_by = public.workspace_owner_id()));

drop policy if exists "Workspace members manage attendance" on public.attendance;
create policy "Workspace members manage attendance" on public.attendance for all to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.sessions s join public.camps c on c.id = s.camp_id where s.id = attendance.session_id and c.created_by = public.workspace_owner_id()))
  with check (public.can_edit_workspace() and exists (select 1 from public.sessions s join public.camps c on c.id = s.camp_id where s.id = attendance.session_id and c.created_by = public.workspace_owner_id()) and exists (select 1 from public.participants p where p.id = attendance.participant_id and p.created_by = public.workspace_owner_id()));

drop policy if exists "Workspace members manage vitals" on public.participant_vitals;
create policy "Workspace members manage vitals" on public.participant_vitals for all to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.participants p where p.id = participant_vitals.participant_id and p.created_by = public.workspace_owner_id()))
  with check (public.can_edit_workspace() and exists (select 1 from public.participants p where p.id = participant_vitals.participant_id and p.created_by = public.workspace_owner_id()));

drop policy if exists "Workspace members manage trainers" on public.trainers;
create policy "Workspace members manage trainers" on public.trainers for all to authenticated
  using (public.has_workspace_access() and created_by = public.workspace_owner_id())
  with check (public.can_edit_workspace() and created_by = public.workspace_owner_id());

drop policy if exists "Workspace members manage session trainers" on public.session_trainers;
create policy "Workspace members manage session trainers" on public.session_trainers for all to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.trainers t where t.id = session_trainers.trainer_id and t.created_by = public.workspace_owner_id()) and exists (select 1 from public.sessions s join public.camps c on c.id = s.camp_id where s.id = session_trainers.session_id and c.created_by = public.workspace_owner_id()))
  with check (public.can_edit_workspace() and exists (select 1 from public.trainers t where t.id = session_trainers.trainer_id and t.created_by = public.workspace_owner_id()) and exists (select 1 from public.sessions s join public.camps c on c.id = s.camp_id where s.id = session_trainers.session_id and c.created_by = public.workspace_owner_id()));

drop policy if exists "Workspace members manage payments" on public.monthly_payments;
create policy "Workspace members manage payments" on public.monthly_payments for all to authenticated
  using (public.has_workspace_access() and created_by = public.workspace_owner_id())
  with check (public.can_edit_workspace() and created_by = public.workspace_owner_id());

drop policy if exists "Workspace members read payment audit" on public.monthly_payment_audit;
create policy "Workspace members read payment audit" on public.monthly_payment_audit for select to authenticated
  using (public.has_workspace_access() and created_by = public.workspace_owner_id());

drop policy if exists "Workspace members read registration payment audit" on public.camp_registration_payment_audit;
create policy "Workspace members read registration payment audit" on public.camp_registration_payment_audit for select to authenticated
  using (public.has_workspace_access() and created_by = public.workspace_owner_id());

drop policy if exists "Workspace members manage workouts" on public.workouts;
create policy "Workspace members manage workouts" on public.workouts for all to authenticated
  using (public.has_workspace_access() and created_by = public.workspace_owner_id())
  with check (public.can_edit_workspace() and created_by = public.workspace_owner_id());

drop policy if exists "Workspace members manage workout exercises" on public.workout_exercises;
create policy "Workspace members manage workout exercises" on public.workout_exercises for all to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.workouts w where w.id = workout_exercises.workout_id and w.created_by = public.workspace_owner_id()))
  with check (public.can_edit_workspace() and exists (select 1 from public.workouts w where w.id = workout_exercises.workout_id and w.created_by = public.workspace_owner_id()));

drop policy if exists "Workspace members manage session workouts" on public.session_workouts;
create policy "Workspace members manage session workouts" on public.session_workouts for all to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.workouts w where w.id = session_workouts.workout_id and w.created_by = public.workspace_owner_id()))
  with check (public.can_edit_workspace() and exists (select 1 from public.workouts w where w.id = session_workouts.workout_id and w.created_by = public.workspace_owner_id()));

drop policy if exists "Workspace members read client medical intake" on public.client_portal_medical_intakes;
create policy "Workspace members read client medical intake" on public.client_portal_medical_intakes for select to authenticated
  using (public.has_workspace_access() and exists (select 1 from public.participants p where p.id = participant_id and p.created_by = public.workspace_owner_id()));

-- Staff access status now reflects both the approval queue and the explicit
-- workspace grant/restriction managed by the super administrator.
create or replace function public.get_staff_access_status()
returns text language plpgsql security definer set search_path = '' as $$
declare account_email text; account_type text; request_status text; access_status text;
begin
  if auth.uid() is null then return 'signed_out'; end if;
  select lower(email), coalesce(raw_user_meta_data ->> 'account_type', '') into account_email, account_type
    from auth.users where id = auth.uid();
  if account_type = 'client' then return 'client'; end if;
  if account_email = 'juninyaan@gmail.com' then return 'super_admin'; end if;
  select status into access_status from public.workspace_staff_access where user_id = auth.uid();
  if access_status = 'active' then return 'approved'; end if;
  if access_status in ('restricted', 'removed') then return 'rejected'; end if;
  select status into request_status from public.staff_access_requests where user_id = auth.uid();
  return coalesce(request_status, 'pending');
end;
$$;
revoke all on function public.get_staff_access_status() from public, anon;
grant execute on function public.get_staff_access_status() to authenticated;

create or replace function public.review_staff_access_request(p_request_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare target_email text; target_user_id uuid; decision text;
begin
  if not public.is_stride_super_admin() then raise exception 'Only the primary super administrator can review staff access'; end if;
  if p_action not in ('approve', 'reject') then raise exception 'Invalid staff access decision'; end if;
  select email, user_id into target_email, target_user_id from public.staff_access_requests where id = p_request_id and status = 'pending';
  if target_user_id is null then raise exception 'Staff request is no longer pending'; end if;
  decision := case when p_action = 'approve' then 'approved' else 'rejected' end;
  update public.staff_access_requests set status = decision, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now() where id = p_request_id;
  insert into public.workspace_staff_access (user_id, email, status, access_level, granted_by, updated_by)
  values (target_user_id, lower(target_email), case when p_action = 'approve' then 'active' else 'removed' end, 'edit', auth.uid(), auth.uid())
  on conflict (user_id) do update set email = excluded.email, status = excluded.status, access_level = excluded.access_level, updated_by = auth.uid(), updated_at = now();
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'staff_access_' || decision, 'staff_access_request', p_request_id, jsonb_build_object('email', target_email, 'user_id', target_user_id, 'access_level', 'edit'));
end;
$$;
revoke all on function public.review_staff_access_request(uuid, text) from public, anon;
grant execute on function public.review_staff_access_request(uuid, text) to authenticated;

create or replace function public.list_staff_manager_accounts()
returns table (id uuid, user_id uuid, email text, request_status text, access_status text, access_level text, created_at timestamptz, updated_at timestamptz)
language sql security definer set search_path = '' as $$
  select r.id, r.user_id, r.email, r.status,
    coalesce(a.status, case when r.status = 'approved' then 'active' else 'removed' end),
    coalesce(a.access_level, 'edit'), r.created_at, coalesce(a.updated_at, r.updated_at)
  from public.staff_access_requests r
  left join public.workspace_staff_access a on a.user_id = r.user_id
  where public.is_stride_super_admin()
  order by case when r.status = 'pending' then 0 else 1 end, r.created_at asc;
$$;
revoke all on function public.list_staff_manager_accounts() from public, anon;
grant execute on function public.list_staff_manager_accounts() to authenticated;

create or replace function public.set_staff_workspace_access(p_user_id uuid, p_status text, p_access_level text)
returns void language plpgsql security definer set search_path = '' as $$
declare target_email text;
begin
  if not public.is_stride_super_admin() then raise exception 'Only the primary super administrator can manage staff access'; end if;
  if p_status not in ('active', 'restricted', 'removed') then raise exception 'Invalid staff status'; end if;
  if p_access_level not in ('view', 'edit') then raise exception 'Invalid staff access level'; end if;
  select email into target_email from public.staff_access_requests where user_id = p_user_id;
  if target_email is null then raise exception 'Staff account not found'; end if;
  insert into public.workspace_staff_access (user_id, email, status, access_level, granted_by, updated_by)
  values (p_user_id, lower(target_email), p_status, p_access_level, auth.uid(), auth.uid())
  on conflict (user_id) do update set status = excluded.status, access_level = excluded.access_level, updated_by = auth.uid(), updated_at = now();
  if p_status = 'active' then
    update public.staff_access_requests set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now() where user_id = p_user_id;
  elsif p_status in ('restricted', 'removed') then
    update public.staff_access_requests set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now() where user_id = p_user_id and status <> 'pending';
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, details)
  values (auth.uid(), 'staff_workspace_access_updated', 'staff_access', jsonb_build_object('user_id', p_user_id, 'email', target_email, 'status', p_status, 'access_level', p_access_level));
end;
$$;
revoke all on function public.set_staff_workspace_access(uuid, text, text) from public, anon;
grant execute on function public.set_staff_workspace_access(uuid, text, text) to authenticated;
