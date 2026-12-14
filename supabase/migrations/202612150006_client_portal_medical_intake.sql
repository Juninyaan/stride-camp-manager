-- Account-linked client medical intake. This is separate from the older
-- token-based intake flow and is protected by the client portal relationship.

create table if not exists public.client_portal_medical_intakes (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null unique references public.participants(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  full_legal_name text not null default '',
  preferred_name text,
  date_of_birth date,
  phone text,
  email text,
  bootcamp_or_cohort text,
  start_date date,
  blood_type text,
  occupation text,
  emergency_contact_1_name text not null default '',
  emergency_contact_1_phone text not null default '',
  emergency_contact_1_relationship text,
  emergency_contact_2_name text,
  emergency_contact_2_phone text,
  emergency_contact_2_relationship text,
  health_answers jsonb not null default '{}'::jsonb check (jsonb_typeof(health_answers) = 'object'),
  other_medical_conditions text,
  consent_accepted boolean not null default false,
  consent_version text not null default 'client-portal-intake-v1',
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists client_portal_medical_intakes_participant_idx
  on public.client_portal_medical_intakes (participant_id);

alter table public.client_portal_medical_intakes enable row level security;
revoke all on public.client_portal_medical_intakes from anon, authenticated;
grant select, insert, update on public.client_portal_medical_intakes to authenticated;

drop policy if exists "Clients manage their own medical intake" on public.client_portal_medical_intakes;
create policy "Clients manage their own medical intake"
  on public.client_portal_medical_intakes for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (select 1 from public.participants p where p.id = participant_id and p.portal_user_id = (select auth.uid()))
  )
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.participants p where p.id = participant_id and p.portal_user_id = (select auth.uid()))
  );

drop policy if exists "Workspace owners read client medical intake" on public.client_portal_medical_intakes;
create policy "Workspace owners read client medical intake"
  on public.client_portal_medical_intakes for select to authenticated
  using (exists (
    select 1 from public.participants p
    where p.id = participant_id and p.created_by = (select auth.uid())
  ));

create or replace function public.set_client_portal_medical_intake_updated_at()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists client_portal_medical_intakes_set_updated_at on public.client_portal_medical_intakes;
create trigger client_portal_medical_intakes_set_updated_at
before update on public.client_portal_medical_intakes
for each row execute function public.set_client_portal_medical_intake_updated_at();

create or replace function public.save_client_portal_medical_intake(
  p_participant_id uuid,
  p_intake jsonb,
  p_submit boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  intake_id uuid;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then raise exception 'Authentication is required'; end if;
  if not exists (select 1 from public.participants where id = p_participant_id and portal_user_id = current_user_id) then
    raise exception 'Client portal account is not linked';
  end if;
  if p_intake is null or jsonb_typeof(p_intake) <> 'object' then raise exception 'Invalid intake data'; end if;
  if p_submit and (
    nullif(trim(coalesce(p_intake ->> 'full_legal_name', '')), '') is null or
    nullif(trim(coalesce(p_intake ->> 'emergency_contact_1_name', '')), '') is null or
    nullif(trim(coalesce(p_intake ->> 'emergency_contact_1_phone', '')), '') is null or
    coalesce((p_intake ->> 'consent_accepted')::boolean, false) is not true
  ) then raise exception 'Complete the required fields and accept the consent statement'; end if;

  insert into public.client_portal_medical_intakes (
    participant_id, user_id, full_legal_name, preferred_name, date_of_birth, phone, email,
    bootcamp_or_cohort, start_date, blood_type, occupation,
    emergency_contact_1_name, emergency_contact_1_phone, emergency_contact_1_relationship,
    emergency_contact_2_name, emergency_contact_2_phone, emergency_contact_2_relationship,
    health_answers, other_medical_conditions, consent_accepted, submitted_at
  ) values (
    p_participant_id, current_user_id, trim(coalesce(p_intake ->> 'full_legal_name', '')),
    nullif(trim(coalesce(p_intake ->> 'preferred_name', '')), ''), nullif(p_intake ->> 'date_of_birth', '')::date,
    nullif(trim(coalesce(p_intake ->> 'phone', '')), ''), nullif(trim(coalesce(p_intake ->> 'email', '')), ''),
    nullif(trim(coalesce(p_intake ->> 'bootcamp_or_cohort', '')), ''), nullif(p_intake ->> 'start_date', '')::date,
    nullif(trim(coalesce(p_intake ->> 'blood_type', '')), ''), nullif(trim(coalesce(p_intake ->> 'occupation', '')), ''),
    trim(coalesce(p_intake ->> 'emergency_contact_1_name', '')), trim(coalesce(p_intake ->> 'emergency_contact_1_phone', '')),
    nullif(trim(coalesce(p_intake ->> 'emergency_contact_1_relationship', '')), ''),
    nullif(trim(coalesce(p_intake ->> 'emergency_contact_2_name', '')), ''), nullif(trim(coalesce(p_intake ->> 'emergency_contact_2_phone', '')), ''),
    nullif(trim(coalesce(p_intake ->> 'emergency_contact_2_relationship', '')), ''),
    coalesce(p_intake -> 'health_answers', '{}'::jsonb), nullif(trim(coalesce(p_intake ->> 'other_medical_conditions', '')), ''),
    coalesce((p_intake ->> 'consent_accepted')::boolean, false), case when p_submit then now() else null end
  )
  on conflict (participant_id) do update set
    user_id = current_user_id, full_legal_name = excluded.full_legal_name, preferred_name = excluded.preferred_name,
    date_of_birth = excluded.date_of_birth, phone = excluded.phone, email = excluded.email,
    bootcamp_or_cohort = excluded.bootcamp_or_cohort, start_date = excluded.start_date, blood_type = excluded.blood_type,
    occupation = excluded.occupation, emergency_contact_1_name = excluded.emergency_contact_1_name,
    emergency_contact_1_phone = excluded.emergency_contact_1_phone, emergency_contact_1_relationship = excluded.emergency_contact_1_relationship,
    emergency_contact_2_name = excluded.emergency_contact_2_name, emergency_contact_2_phone = excluded.emergency_contact_2_phone,
    emergency_contact_2_relationship = excluded.emergency_contact_2_relationship, health_answers = excluded.health_answers,
    other_medical_conditions = excluded.other_medical_conditions, consent_accepted = excluded.consent_accepted,
    submitted_at = case when p_submit then now() else public.client_portal_medical_intakes.submitted_at end,
    updated_at = now()
  returning id into intake_id;
  return intake_id;
end;
$$;

revoke all on function public.save_client_portal_medical_intake(uuid, jsonb, boolean) from public, anon;
grant execute on function public.save_client_portal_medical_intake(uuid, jsonb, boolean) to authenticated;
