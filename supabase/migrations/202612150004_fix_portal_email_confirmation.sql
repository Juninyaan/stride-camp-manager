-- Use the authoritative auth.users value for email confirmation. JWT claims
-- can remain stale after a user clicks the confirmation link.

create or replace function public.client_portal_email_confirmed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users
    where id = (select auth.uid())
      and email_confirmed_at is not null
  );
$$;

revoke all on function public.client_portal_email_confirmed() from public, anon;
grant execute on function public.client_portal_email_confirmed() to authenticated;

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
  if not public.client_portal_email_confirmed() then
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
  if not public.client_portal_email_confirmed() then raise exception 'Confirm your email before submitting your profile'; end if;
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

grant execute on function public.claim_client_portal() to authenticated;
grant execute on function public.submit_client_portal_request(text, text, text, date, text, text, text, text, text, text) to authenticated;
