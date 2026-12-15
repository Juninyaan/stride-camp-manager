-- Private consent signature and identity documents for client medical intake.

alter table public.client_portal_medical_intakes
  add column if not exists signature_file_path text,
  add column if not exists signature_file_name text,
  add column if not exists signature_file_type text,
  add column if not exists signature_file_size_bytes integer,
  add column if not exists id_card_front_path text,
  add column if not exists id_card_front_name text,
  add column if not exists id_card_front_type text,
  add column if not exists id_card_front_size_bytes integer,
  add column if not exists id_card_back_path text,
  add column if not exists id_card_back_name text,
  add column if not exists id_card_back_type text,
  add column if not exists id_card_back_size_bytes integer,
  add column if not exists documents_submitted_at timestamptz;

insert into storage.buckets (id, name, public)
values ('client-medical-documents', 'client-medical-documents', false)
on conflict (id) do update set public = false;

drop policy if exists "Clients upload their own medical documents" on storage.objects;
create policy "Clients upload their own medical documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'client-medical-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Clients and workspace owners read medical documents" on storage.objects;
create policy "Clients and workspace owners read medical documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'client-medical-documents'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from public.client_portal_medical_intakes i
        join public.participants p on p.id = i.participant_id
        where p.created_by = (select auth.uid())
          and name in (i.signature_file_path, i.id_card_front_path, i.id_card_back_path)
      )
    )
  );

drop policy if exists "Clients delete their own medical documents" on storage.objects;
create policy "Clients delete their own medical documents"
  on storage.objects for delete to authenticated
  using (bucket_id = 'client-medical-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create or replace function public.submit_client_medical_documents(
  p_participant_id uuid,
  p_signature_path text,
  p_signature_name text,
  p_signature_type text,
  p_signature_size_bytes integer,
  p_id_card_front_path text,
  p_id_card_front_name text,
  p_id_card_front_type text,
  p_id_card_front_size_bytes integer,
  p_id_card_back_path text,
  p_id_card_back_name text,
  p_id_card_back_type text,
  p_id_card_back_size_bytes integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  intake_id uuid;
  owner_prefix text := (auth.uid())::text || '/';
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_signature_path is null or p_signature_path not like owner_prefix || '%' then raise exception 'Invalid signature file'; end if;
  if p_id_card_front_path is null or p_id_card_front_path not like owner_prefix || '%' then raise exception 'Invalid ID card front file'; end if;
  if p_id_card_back_path is null or p_id_card_back_path not like owner_prefix || '%' then raise exception 'Invalid ID card back file'; end if;
  if p_signature_size_bytes is null or p_signature_size_bytes < 1 or p_signature_size_bytes > 2097152 then raise exception 'The signature file must be smaller than 2 MB'; end if;
  if p_id_card_front_size_bytes is null or p_id_card_front_size_bytes < 1 or p_id_card_front_size_bytes > 10485760 then raise exception 'The ID card front must be smaller than 10 MB'; end if;
  if p_id_card_back_size_bytes is null or p_id_card_back_size_bytes < 1 or p_id_card_back_size_bytes > 10485760 then raise exception 'The ID card back must be smaller than 10 MB'; end if;

  select i.id into intake_id
    from public.client_portal_medical_intakes i
   where i.participant_id = p_participant_id and i.user_id = auth.uid();
  if intake_id is null then raise exception 'Client portal intake not found'; end if;

  update public.client_portal_medical_intakes
     set signature_file_path = p_signature_path, signature_file_name = nullif(trim(p_signature_name), ''), signature_file_type = nullif(trim(p_signature_type), ''), signature_file_size_bytes = p_signature_size_bytes,
         id_card_front_path = p_id_card_front_path, id_card_front_name = nullif(trim(p_id_card_front_name), ''), id_card_front_type = nullif(trim(p_id_card_front_type), ''), id_card_front_size_bytes = p_id_card_front_size_bytes,
         id_card_back_path = p_id_card_back_path, id_card_back_name = nullif(trim(p_id_card_back_name), ''), id_card_back_type = nullif(trim(p_id_card_back_type), ''), id_card_back_size_bytes = p_id_card_back_size_bytes,
         documents_submitted_at = now(), updated_at = now()
   where id = intake_id;
  return intake_id;
end;
$$;

revoke all on function public.submit_client_medical_documents(uuid, text, text, text, integer, text, text, text, integer, text, text, text, integer) from public, anon;
grant execute on function public.submit_client_medical_documents(uuid, text, text, text, integer, text, text, text, integer, text, text, text, integer) to authenticated;
