-- Merge the initial client registration details into the selected client record.
-- Existing non-empty values are preserved when the request did not provide a value.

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

  select * into request_row
    from public.client_portal_requests
   where id = p_request_id and status = 'pending'
   for update;
  if request_row.id is null then raise exception 'This portal request is no longer pending'; end if;

  select * into participant_row
    from public.participants
   where id = p_participant_id and created_by = auth.uid();
  if participant_row.id is null then raise exception 'That client record is not in your workspace'; end if;
  if participant_row.portal_user_id is not null then raise exception 'That client record is already linked'; end if;

  update public.participants
     set portal_user_id = request_row.user_id,
         first_name = coalesce(nullif(trim(request_row.first_name), ''), participant_row.first_name),
         last_name = coalesce(nullif(trim(request_row.last_name), ''), participant_row.last_name),
         email = coalesce(nullif(trim(request_row.email), ''), participant_row.email),
         phone = coalesce(nullif(trim(request_row.phone), ''), participant_row.phone),
         date_of_birth = coalesce(request_row.date_of_birth, participant_row.date_of_birth),
         blood_type = coalesce(nullif(trim(request_row.blood_type), ''), participant_row.blood_type),
         allergies = coalesce(nullif(trim(request_row.allergies), ''), participant_row.allergies),
         medical_conditions = coalesce(nullif(trim(request_row.medical_conditions), ''), participant_row.medical_conditions),
         medications = coalesce(nullif(trim(request_row.medications), ''), participant_row.medications),
         emergency_contact_name = coalesce(nullif(trim(request_row.emergency_contact_name), ''), participant_row.emergency_contact_name),
         emergency_contact_phone = coalesce(nullif(trim(request_row.emergency_contact_phone), ''), participant_row.emergency_contact_phone)
   where id = participant_row.id;

  insert into public.client_portal_profiles (
    participant_id, user_id, phone, date_of_birth, blood_type, allergies, medical_conditions,
    medications, emergency_contact_name, emergency_contact_phone
  ) values (
    participant_row.id, request_row.user_id, request_row.phone, request_row.date_of_birth, request_row.blood_type,
    request_row.allergies, request_row.medical_conditions, request_row.medications,
    request_row.emergency_contact_name, request_row.emergency_contact_phone
  )
  on conflict (participant_id) do update set
    user_id = excluded.user_id,
    phone = coalesce(nullif(excluded.phone, ''), public.client_portal_profiles.phone),
    date_of_birth = coalesce(excluded.date_of_birth, public.client_portal_profiles.date_of_birth),
    blood_type = coalesce(nullif(excluded.blood_type, ''), public.client_portal_profiles.blood_type),
    allergies = coalesce(nullif(excluded.allergies, ''), public.client_portal_profiles.allergies),
    medical_conditions = coalesce(nullif(excluded.medical_conditions, ''), public.client_portal_profiles.medical_conditions),
    medications = coalesce(nullif(excluded.medications, ''), public.client_portal_profiles.medications),
    emergency_contact_name = coalesce(nullif(excluded.emergency_contact_name, ''), public.client_portal_profiles.emergency_contact_name),
    emergency_contact_phone = coalesce(nullif(excluded.emergency_contact_phone, ''), public.client_portal_profiles.emergency_contact_phone),
    updated_at = now();

  update public.client_portal_requests
     set status = 'approved', matched_participant_id = participant_row.id,
         reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
   where id = request_row.id;
  return participant_row.id;
end;
$$;

revoke all on function public.approve_client_portal_request(uuid, uuid) from public, anon;
grant execute on function public.approve_client_portal_request(uuid, uuid) to authenticated;
