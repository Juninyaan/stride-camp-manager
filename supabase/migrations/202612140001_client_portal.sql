-- Client portal identity, private profile fields, and admin-approved account linking.
-- A client account never auto-merges with a staff record. Staff must approve the link.

create extension if not exists pgcrypto;

alter table public.participants
  add column if not exists portal_user_id uuid unique references auth.users (id) on delete set null;

create index if not exists participants_portal_user_id_idx
  on public.participants (portal_user_id)
  where portal_user_id is not null;

create table if not exists public.client_portal_profiles (
  participant_id uuid primary key references public.participants (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  phone text,
  date_of_birth date,
  blood_type text check (blood_type is null or blood_type in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  allergies text,
  medical_conditions text,
  medications text,
  emergency_contact_name text,
  emergency_contact_phone text,
  medical_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.client_portal_profiles enable row level security;

grant select, update on public.client_portal_profiles to authenticated;

drop policy if exists "Clients read their own portal profile" on public.client_portal_profiles;
create policy "Clients read their own portal profile"
  on public.client_portal_profiles for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Clients update their own portal profile" on public.client_portal_profiles;
create policy "Clients update their own portal profile"
  on public.client_portal_profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Workspace owners read client portal profiles" on public.client_portal_profiles;
create policy "Workspace owners read client portal profiles"
  on public.client_portal_profiles for select to authenticated
  using (exists (
    select 1
    from public.participants p
    where p.id = client_portal_profiles.participant_id
      and p.created_by = (select auth.uid())
  ));

create or replace function public.set_client_portal_profile_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists client_portal_profiles_set_updated_at on public.client_portal_profiles;
create trigger client_portal_profiles_set_updated_at
before update on public.client_portal_profiles
for each row execute function public.set_client_portal_profile_updated_at();

create or replace function public.claim_client_portal()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_participant uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  if (auth.jwt() ->> 'email_confirmed_at') is null then
    raise exception 'Confirm your email before claiming the client portal';
  end if;

  select p.id into target_participant
  from public.participants p
  where p.portal_user_id = auth.uid();

  if target_participant is null then
    raise exception 'Your account is waiting for camp staff approval';
  end if;

  update public.participants
     set portal_user_id = auth.uid()
   where id = target_participant
     and (portal_user_id is null or portal_user_id = auth.uid());

  insert into public.client_portal_profiles (participant_id, user_id)
  values (target_participant, auth.uid())
  on conflict (participant_id) do update set user_id = excluded.user_id;

  return target_participant;
end;
$$;

revoke all on function public.claim_client_portal() from public, anon;
grant execute on function public.claim_client_portal() to authenticated;

-- New accounts submit their own details for staff review. These details remain
-- isolated from participant records until an administrator approves a match.
create table if not exists public.client_portal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null,
  first_name text not null,
  last_name text,
  phone text not null,
  date_of_birth date,
  blood_type text check (blood_type is null or blood_type in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  allergies text,
  medical_conditions text,
  medications text,
  emergency_contact_name text,
  emergency_contact_phone text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  matched_participant_id uuid references public.participants(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists client_portal_requests_status_idx
  on public.client_portal_requests (status, created_at desc);

alter table public.client_portal_requests enable row level security;
grant select on public.client_portal_requests to authenticated;

drop policy if exists "Clients read their own portal request" on public.client_portal_requests;
create policy "Clients read their own portal request"
  on public.client_portal_requests for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.set_client_portal_request_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists client_portal_requests_set_updated_at on public.client_portal_requests;
create trigger client_portal_requests_set_updated_at
before update on public.client_portal_requests
for each row execute function public.set_client_portal_request_updated_at();

create or replace function public.submit_client_portal_request(
  p_first_name text,
  p_last_name text,
  p_phone text,
  p_date_of_birth date default null,
  p_blood_type text default null,
  p_allergies text default null,
  p_medical_conditions text default null,
  p_medications text default null,
  p_emergency_contact_name text default null,
  p_emergency_contact_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if (auth.jwt() ->> 'email_confirmed_at') is null then raise exception 'Confirm your email before submitting your profile'; end if;
  if nullif(trim(coalesce(p_first_name, '')), '') is null then raise exception 'First name is required'; end if;
  if nullif(trim(coalesce(p_phone, '')), '') is null then raise exception 'Mobile number is required'; end if;

  insert into public.client_portal_requests (
    user_id, email, first_name, last_name, phone, date_of_birth, blood_type,
    allergies, medical_conditions, medications, emergency_contact_name, emergency_contact_phone,
    status, matched_participant_id, reviewed_by, reviewed_at
  ) values (
    auth.uid(), lower(trim(coalesce(auth.email(), ''))), trim(p_first_name), nullif(trim(coalesce(p_last_name, '')), ''), trim(p_phone),
    p_date_of_birth, nullif(trim(coalesce(p_blood_type, '')), ''), nullif(trim(coalesce(p_allergies, '')), ''),
    nullif(trim(coalesce(p_medical_conditions, '')), ''), nullif(trim(coalesce(p_medications, '')), ''),
    nullif(trim(coalesce(p_emergency_contact_name, '')), ''), nullif(trim(coalesce(p_emergency_contact_phone, '')), ''),
    'pending', null, null, null
  )
  on conflict (user_id) do update set
    email = excluded.email, first_name = excluded.first_name, last_name = excluded.last_name, phone = excluded.phone,
    date_of_birth = excluded.date_of_birth, blood_type = excluded.blood_type, allergies = excluded.allergies,
    medical_conditions = excluded.medical_conditions, medications = excluded.medications,
    emergency_contact_name = excluded.emergency_contact_name, emergency_contact_phone = excluded.emergency_contact_phone,
    status = case when public.client_portal_requests.status = 'approved' then public.client_portal_requests.status else 'pending' end,
    matched_participant_id = case when public.client_portal_requests.status = 'approved' then public.client_portal_requests.matched_participant_id else null end,
    reviewed_by = case when public.client_portal_requests.status = 'approved' then public.client_portal_requests.reviewed_by else null end,
    reviewed_at = case when public.client_portal_requests.status = 'approved' then public.client_portal_requests.reviewed_at else null end,
    updated_at = now()
  returning id into request_id;
  return request_id;
end;
$$;

revoke all on function public.submit_client_portal_request(text, text, text, date, text, text, text, text, text, text) from public, anon;
grant execute on function public.submit_client_portal_request(text, text, text, date, text, text, text, text, text, text) to authenticated;

-- Staff can see requests and phone-based suggestions only for participant rows
-- they own. The suggested match is informational; approval still requires a choice.
create or replace function public.list_client_portal_requests()
returns table (
  id uuid, user_id uuid, email text, first_name text, last_name text, phone text,
  date_of_birth date, blood_type text, allergies text, medical_conditions text, medications text,
  emergency_contact_name text, emergency_contact_phone text, status text, matched_participant_id uuid,
  created_at timestamptz, suggested_matches jsonb
)
language sql
security definer
set search_path = ''
as $$
  select r.id, r.user_id, r.email, r.first_name, r.last_name, r.phone, r.date_of_birth, r.blood_type,
    r.allergies, r.medical_conditions, r.medications, r.emergency_contact_name, r.emergency_contact_phone,
    r.status, r.matched_participant_id, r.created_at,
    coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'phone', p.phone
    ) order by p.created_at asc)
    from public.participants p
    where p.created_by = auth.uid()
      and p.archived_at is null
      and regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') = regexp_replace(r.phone, '[^0-9]', '', 'g')
      and regexp_replace(r.phone, '[^0-9]', '', 'g') <> ''), '[]'::jsonb) as suggested_matches
  from public.client_portal_requests r
  where r.status = 'pending'
  order by r.created_at asc;
$$;

revoke all on function public.list_client_portal_requests() from public, anon;
grant execute on function public.list_client_portal_requests() to authenticated;

create or replace function public.approve_client_portal_request(p_request_id uuid, p_participant_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.client_portal_requests%rowtype;
  participant_row public.participants%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  select * into request_row from public.client_portal_requests where id = p_request_id and status = 'pending' for update;
  if request_row.id is null then raise exception 'This portal request is no longer pending'; end if;
  select * into participant_row from public.participants where id = p_participant_id and created_by = auth.uid();
  if participant_row.id is null then raise exception 'That client record is not in your workspace'; end if;
  if participant_row.portal_user_id is not null then raise exception 'That client record is already linked'; end if;

  update public.participants set portal_user_id = request_row.user_id where id = participant_row.id;
  insert into public.client_portal_profiles (
    participant_id, user_id, phone, date_of_birth, blood_type, allergies, medical_conditions,
    medications, emergency_contact_name, emergency_contact_phone
  ) values (
    participant_row.id, request_row.user_id, request_row.phone, request_row.date_of_birth, request_row.blood_type,
    request_row.allergies, request_row.medical_conditions, request_row.medications,
    request_row.emergency_contact_name, request_row.emergency_contact_phone
  ) on conflict (participant_id) do update set user_id = excluded.user_id;
  update public.client_portal_requests set status = 'approved', matched_participant_id = participant_row.id,
    reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now() where id = request_row.id;
  return participant_row.id;
end;
$$;

revoke all on function public.approve_client_portal_request(uuid, uuid) from public, anon;
grant execute on function public.approve_client_portal_request(uuid, uuid) to authenticated;

create or replace function public.reject_client_portal_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  update public.client_portal_requests set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where id = p_request_id and status = 'pending';
end;
$$;

revoke all on function public.reject_client_portal_request(uuid) from public, anon;
grant execute on function public.reject_client_portal_request(uuid) to authenticated;

-- The client can read only their own participant row. Staff ownership policies remain intact.
drop policy if exists "Clients read their own participant record" on public.participants;
create policy "Clients read their own participant record"
  on public.participants for select to authenticated
  using (portal_user_id = (select auth.uid()));

-- Schedule visibility is derived through the linked participant's registrations.
drop policy if exists "Clients read their own registrations" on public.camp_registrations;
create policy "Clients read their own registrations"
  on public.camp_registrations for select to authenticated
  using (exists (
    select 1
    from public.participants p
    where p.id = camp_registrations.participant_id
      and p.portal_user_id = (select auth.uid())
  ));

drop policy if exists "Clients read their registered camps" on public.camps;
create policy "Clients read their registered camps"
  on public.camps for select to authenticated
  using (exists (
    select 1
    from public.camp_registrations r
    join public.participants p on p.id = r.participant_id
    where r.camp_id = camps.id
      and p.portal_user_id = (select auth.uid())
      and r.status in ('pending', 'registered', 'waitlisted')
  ));

drop policy if exists "Clients read sessions for their camps" on public.sessions;
create policy "Clients read sessions for their camps"
  on public.sessions for select to authenticated
  using (exists (
    select 1
    from public.camp_registrations r
    join public.participants p on p.id = r.participant_id
    where r.camp_id = sessions.camp_id
      and p.portal_user_id = (select auth.uid())
      and r.status in ('pending', 'registered', 'waitlisted')
  ));

drop policy if exists "Clients read their monthly payments" on public.monthly_payments;
create policy "Clients read their monthly payments"
  on public.monthly_payments for select to authenticated
  using (exists (
    select 1
    from public.participants p
    where p.id = monthly_payments.participant_id
      and p.portal_user_id = (select auth.uid())
  ));

-- Portal users may not access attendance, trainer, camp-registration writes, or staff medical tables.
