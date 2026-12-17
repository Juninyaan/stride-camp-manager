-- Workspace foundation: explicit staff roles and a lightweight audit trail.
-- Safe to run after 202612170001_staff_access_approval.sql.

alter table public.profiles
  add column if not exists role text not null default 'staff'
  check (role in ('super_admin', 'staff'));

update public.profiles
set role = 'super_admin'
where lower(coalesce(email, '')) = 'juninyaan@gmail.com';

create index if not exists profiles_role_idx on public.profiles (role);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_created_at_idx
  on public.audit_logs (created_at desc);
create index if not exists audit_logs_entity_idx
  on public.audit_logs (entity_type, entity_id, created_at desc);

alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from anon, authenticated;

create or replace function public.record_audit_event(
  p_action text,
  p_entity_type text,
  p_entity_id uuid default null,
  p_details jsonb default '{}'::jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function public.record_audit_event(text, text, uuid, jsonb) from public, anon;
grant execute on function public.record_audit_event(text, text, uuid, jsonb) to authenticated;

create or replace function public.list_recent_audit_logs(p_limit integer default 30)
returns table (
  id uuid, action text, entity_type text, entity_id uuid,
  details jsonb, created_at timestamptz, actor_email text
)
language sql security definer set search_path = '' as $$
  select l.id, l.action, l.entity_type, l.entity_id, l.details, l.created_at,
    coalesce(u.email, 'System')
  from public.audit_logs l
  left join auth.users u on u.id = l.actor_id
  where lower(coalesce(auth.jwt() ->> 'email', '')) = 'juninyaan@gmail.com'
  order by l.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;
revoke all on function public.list_recent_audit_logs(integer) from public, anon;
grant execute on function public.list_recent_audit_logs(integer) to authenticated;

-- Record the two highest-value approval decisions in the audit trail.
create or replace function public.review_staff_access_request(p_request_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare target_email text; target_user_id uuid; decision text;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'juninyaan@gmail.com' then
    raise exception 'Only the primary super administrator can review staff access';
  end if;
  if p_action not in ('approve', 'reject') then raise exception 'Invalid staff access decision'; end if;
  select email, user_id into target_email, target_user_id
    from public.staff_access_requests where id = p_request_id and status = 'pending';
  if target_user_id is null then raise exception 'Staff request is no longer pending'; end if;
  decision := case when p_action = 'approve' then 'approved' else 'rejected' end;
  update public.staff_access_requests
     set status = decision, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
   where id = p_request_id and status = 'pending';
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'staff_access_' || decision, 'staff_access_request', p_request_id,
    jsonb_build_object('email', target_email, 'user_id', target_user_id));
end;
$$;
revoke all on function public.review_staff_access_request(uuid, text) from public, anon;
grant execute on function public.review_staff_access_request(uuid, text) to authenticated;

create or replace function public.review_client_portal_request(p_request_id uuid, p_action text, p_participant_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare target_email text; decision text;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'juninyaan@gmail.com' then
    raise exception 'Only the primary super administrator can review client access';
  end if;
  if p_action not in ('approve', 'reject') then raise exception 'Invalid client access decision'; end if;
  select email into target_email from public.client_portal_requests
    where id = p_request_id and status = 'pending';
  if target_email is null then raise exception 'Client request is no longer pending'; end if;
  decision := case when p_action = 'approve' then 'approved' else 'rejected' end;
  if p_action = 'approve' then
    if p_participant_id is null then raise exception 'A client record is required'; end if;
    update public.client_portal_requests
      set status = 'approved', matched_participant_id = p_participant_id, reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_request_id and status = 'pending';
  else
    update public.client_portal_requests
      set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_request_id and status = 'pending';
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'client_access_' || decision, 'client_portal_request', p_request_id,
    jsonb_build_object('email', target_email, 'participant_id', p_participant_id));
end;
$$;
revoke all on function public.review_client_portal_request(uuid, text, uuid) from public, anon;
grant execute on function public.review_client_portal_request(uuid, text, uuid) to authenticated;

create or replace function public.audit_client_portal_request_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> old.status and new.status in ('approved', 'rejected') then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (coalesce(new.reviewed_by, auth.uid()), 'client_access_' || new.status, 'client_portal_request', new.id,
      jsonb_build_object('email', new.email, 'participant_id', new.matched_participant_id));
  end if;
  return new;
end;
$$;

drop trigger if exists audit_client_portal_request_review on public.client_portal_requests;
create trigger audit_client_portal_request_review
after update on public.client_portal_requests
for each row execute function public.audit_client_portal_request_review();

-- Clients may read only their own recorded vitals. Staff/workspace policies remain
-- unchanged, and no client can read another participant's measurements.
drop policy if exists "Clients read their own vitals" on public.participant_vitals;
create policy "Clients read their own vitals"
  on public.participant_vitals for select to authenticated
  using (exists (
    select 1 from public.participants p
    where p.id = participant_vitals.participant_id
      and p.portal_user_id = (select auth.uid())
  ));
