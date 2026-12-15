-- Staff-requested medical clearance documents for clients with health concerns.

alter table public.client_portal_medical_intakes
  add column if not exists medical_clearance_status text not null default 'not_required'
    check (medical_clearance_status in ('not_required', 'required', 'submitted', 'approved', 'rejected')),
  add column if not exists medical_clearance_notes text,
  add column if not exists clearance_file_path text,
  add column if not exists clearance_file_name text,
  add column if not exists clearance_file_type text,
  add column if not exists clearance_file_size_bytes integer,
  add column if not exists clearance_submitted_at timestamptz,
  add column if not exists clearance_reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists clearance_reviewed_at timestamptz,
  add column if not exists medically_fit_for_exercise boolean not null default false;

-- Clients use the security-definer functions below; they cannot directly alter
-- clearance status or the medically-fit flag.
revoke insert, update, delete on public.client_portal_medical_intakes from authenticated;
grant select on public.client_portal_medical_intakes to authenticated;

insert into storage.buckets (id, name, public)
values ('medical-clearance', 'medical-clearance', false)
on conflict (id) do update set public = false;

drop policy if exists "Clients upload their own clearance letter" on storage.objects;
create policy "Clients upload their own clearance letter"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'medical-clearance'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Clients and workspace owners read clearance letters" on storage.objects;
create policy "Clients and workspace owners read clearance letters"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'medical-clearance'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.client_portal_medical_intakes i
        join public.participants p on p.id = i.participant_id
        where i.clearance_file_path = name and p.created_by = (select auth.uid())
      )
    )
  );

drop policy if exists "Clients replace their own clearance letter" on storage.objects;
create policy "Clients replace their own clearance letter"
  on storage.objects for delete to authenticated
  using (bucket_id = 'medical-clearance' and (storage.foldername(name))[1] = (select auth.uid())::text);

create or replace function public.submit_client_medical_clearance(
  p_participant_id uuid,
  p_file_path text,
  p_file_name text,
  p_file_type text,
  p_file_size_bytes integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  intake_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_file_path is null or p_file_path not like (auth.uid())::text || '/%' then raise exception 'Invalid clearance file'; end if;
  if p_file_size_bytes is null or p_file_size_bytes < 1 or p_file_size_bytes > 10485760 then raise exception 'The clearance file must be smaller than 10 MB'; end if;
  select i.id into intake_id
    from public.client_portal_medical_intakes i
    join public.participants p on p.id = i.participant_id
   where i.participant_id = p_participant_id and i.user_id = auth.uid()
     and i.medical_clearance_status in ('required', 'rejected');
  if intake_id is null then raise exception 'A medical clearance request is not active'; end if;
  update public.client_portal_medical_intakes
     set clearance_file_path = p_file_path, clearance_file_name = nullif(trim(p_file_name), ''),
         clearance_file_type = nullif(trim(p_file_type), ''), clearance_file_size_bytes = p_file_size_bytes,
         clearance_submitted_at = now(), medical_clearance_status = 'submitted',
         medical_clearance_notes = null, clearance_reviewed_by = null, clearance_reviewed_at = null,
         medically_fit_for_exercise = false, updated_at = now()
   where id = intake_id;
  return intake_id;
end;
$$;

revoke all on function public.submit_client_medical_clearance(uuid, text, text, text, integer) from public, anon;
grant execute on function public.submit_client_medical_clearance(uuid, text, text, text, integer) to authenticated;

create or replace function public.review_client_medical_clearance(
  p_intake_id uuid,
  p_status text,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  intake_row public.client_portal_medical_intakes%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_status not in ('required', 'approved', 'rejected') then raise exception 'Invalid clearance review status'; end if;
  select i.* into intake_row
    from public.client_portal_medical_intakes i
    join public.participants p on p.id = i.participant_id
   where i.id = p_intake_id and p.created_by = auth.uid();
  if intake_row.id is null then raise exception 'Medical intake not found in your workspace'; end if;
  if p_status = 'approved' and intake_row.clearance_file_path is null then raise exception 'A doctor letter must be submitted before approval'; end if;
  update public.client_portal_medical_intakes
     set medical_clearance_status = p_status, medical_clearance_notes = nullif(trim(coalesce(p_notes, '')), ''),
         clearance_reviewed_by = auth.uid(), clearance_reviewed_at = now(),
         medically_fit_for_exercise = (p_status = 'approved'), updated_at = now()
   where id = p_intake_id;
end;
$$;

revoke all on function public.review_client_medical_clearance(uuid, text, text) from public, anon;
grant execute on function public.review_client_medical_clearance(uuid, text, text) to authenticated;
