-- Staff accounts require approval by the primary super administrator.
-- Client accounts are identified by auth metadata and never enter this queue.

create table if not exists public.staff_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  email text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_access_requests_status_idx
  on public.staff_access_requests (status, created_at asc);

alter table public.staff_access_requests enable row level security;
revoke all on public.staff_access_requests from anon, authenticated;

create or replace function public.set_staff_access_request_updated_at()
returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;

drop trigger if exists staff_access_requests_set_updated_at on public.staff_access_requests;
create trigger staff_access_requests_set_updated_at
before update on public.staff_access_requests
for each row execute function public.set_staff_access_request_updated_at();

create or replace function public.create_staff_access_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if lower(coalesce(new.email, '')) <> 'juninyaan@gmail.com'
     and coalesce(new.raw_user_meta_data ->> 'account_type', '') <> 'client' then
    insert into public.staff_access_requests (user_id, email)
    values (new.id, lower(new.email))
    on conflict (user_id) do update set email = excluded.email;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_staff_access_request on auth.users;
create trigger on_auth_staff_access_request
after insert on auth.users
for each row execute function public.create_staff_access_request();

create or replace function public.get_staff_access_status()
returns text language plpgsql security definer set search_path = '' as $$
declare account_email text; account_type text; request_status text;
begin
  if auth.uid() is null then return 'signed_out'; end if;
  select lower(email), coalesce(raw_user_meta_data ->> 'account_type', '')
    into account_email, account_type from auth.users where id = auth.uid();
  if account_type = 'client' then return 'client'; end if;
  if account_email = 'juninyaan@gmail.com' then return 'super_admin'; end if;
  select status into request_status from public.staff_access_requests where user_id = auth.uid();
  return coalesce(request_status, 'approved');
end;
$$;
revoke all on function public.get_staff_access_status() from public, anon;
grant execute on function public.get_staff_access_status() to authenticated;

create or replace function public.list_staff_access_requests()
returns table (id uuid, user_id uuid, email text, status text, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'juninyaan@gmail.com' then
    raise exception 'Only the primary super administrator can review staff access';
  end if;
  return query select r.id, r.user_id, r.email, r.status, r.created_at
    from public.staff_access_requests r where r.status = 'pending' order by r.created_at asc;
end;
$$;
revoke all on function public.list_staff_access_requests() from public, anon;
grant execute on function public.list_staff_access_requests() to authenticated;

create or replace function public.review_staff_access_request(p_request_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'juninyaan@gmail.com' then
    raise exception 'Only the primary super administrator can review staff access';
  end if;
  if p_action not in ('approve', 'reject') then raise exception 'Invalid staff access decision'; end if;
  update public.staff_access_requests
     set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
         reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
   where id = p_request_id and status = 'pending';
end;
$$;
revoke all on function public.review_staff_access_request(uuid, text) from public, anon;
grant execute on function public.review_staff_access_request(uuid, text) to authenticated;

create or replace function public.list_submitted_client_medical_intakes()
returns table (
  id uuid, participant_id uuid, full_legal_name text, preferred_name text,
  submitted_at timestamptz, updated_at timestamptz, medical_clearance_status text,
  medically_fit_for_exercise boolean
)
language sql security definer set search_path = ''
as $$
  select i.id, i.participant_id, i.full_legal_name, i.preferred_name,
    i.submitted_at, i.updated_at, i.medical_clearance_status, i.medically_fit_for_exercise
  from public.client_portal_medical_intakes i
  join public.participants p on p.id = i.participant_id
  where (p.created_by = auth.uid() or lower(coalesce(auth.jwt() ->> 'email', '')) = 'juninyaan@gmail.com')
    and i.submitted_at is not null
  order by i.submitted_at asc;
$$;

revoke all on function public.list_submitted_client_medical_intakes() from public, anon;
grant execute on function public.list_submitted_client_medical_intakes() to authenticated;

-- If the document step completes, the intake must be considered submitted even
-- if an older client bundle sent the initial save request as a draft.
create or replace function public.ensure_client_medical_intake_submitted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.documents_submitted_at is not null and old.documents_submitted_at is null then
    new.submitted_at = coalesce(new.submitted_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists client_medical_intake_submission_guard on public.client_portal_medical_intakes;
create trigger client_medical_intake_submission_guard
before update on public.client_portal_medical_intakes
for each row execute function public.ensure_client_medical_intake_submitted();
