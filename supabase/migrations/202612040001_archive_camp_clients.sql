alter table public.participants
  add column if not exists archived_by_camp_id uuid references public.camps (id) on delete set null;

create index if not exists participants_archived_by_camp_idx
  on public.participants (archived_by_camp_id)
  where archived_by_camp_id is not null;

create or replace function public.set_participant_archived(
  p_participant_id uuid,
  p_archived boolean
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  participant public.participants%rowtype;
  registration public.camp_registrations%rowtype;
  archived_time timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_archived is null then raise exception 'Choose whether to archive or restore the client'; end if;

  select * into participant from public.participants
   where id = p_participant_id and created_by = auth.uid()
   for update;
  if not found then raise exception 'Client not found or access denied'; end if;

  if p_archived then
    archived_time := now();
    update public.participants
       set archived_at = archived_time, archived_by_camp_id = null
     where id = p_participant_id;
    for registration in
      select * from public.camp_registrations
       where participant_id = p_participant_id
       for update
    loop
      update public.camp_registrations
         set membership_status = 'inactive', status = 'withdrawn', is_primary = false
       where id = registration.id;
      if registration.membership_status <> 'inactive' then
        insert into public.participant_membership_audit
          (participant_id, registration_id, created_by, actor_id, previous_status, new_status, reason)
        values
          (p_participant_id, registration.id, auth.uid(), auth.uid(),
           registration.membership_status, 'inactive', 'Client archived');
      end if;
    end loop;
    return archived_time;
  end if;

  update public.participants
     set archived_at = null, archived_by_camp_id = null
   where id = p_participant_id;
  return null;
end;
$$;

revoke all on function public.set_participant_archived(uuid, boolean) from public, anon;
grant execute on function public.set_participant_archived(uuid, boolean) to authenticated;

create or replace function public.set_camp_archived(
  p_camp_id uuid,
  p_archived boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  camp public.camps%rowtype;
  participant record;
  registration public.camp_registrations%rowtype;
  archived_time timestamptz;
  archived_count integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_archived is null then raise exception 'Choose whether to archive or restore the camp'; end if;

  select * into camp from public.camps
   where id = p_camp_id and created_by = auth.uid()
   for update;
  if not found then raise exception 'Camp not found or access denied'; end if;

  if not p_archived then
    update public.camps set archived_at = null where id = p_camp_id;
    return 0;
  end if;

  archived_time := coalesce(camp.archived_at, now());
  update public.camps set archived_at = archived_time where id = p_camp_id;

  for participant in
    select p.id
      from public.participants p
      join public.camp_registrations r on r.participant_id = p.id
     where p.created_by = auth.uid()
       and p.archived_at is null
       and r.camp_id = p_camp_id
       and r.is_primary
     for update of p
  loop
    update public.participants
       set archived_at = archived_time, archived_by_camp_id = p_camp_id
     where id = participant.id and created_by = auth.uid();

    for registration in
      select * from public.camp_registrations
       where participant_id = participant.id
       for update
    loop
      update public.camp_registrations
         set membership_status = 'inactive', status = 'withdrawn', is_primary = false
       where id = registration.id;
      if registration.membership_status <> 'inactive' then
        insert into public.participant_membership_audit
          (participant_id, registration_id, created_by, actor_id, previous_status, new_status, reason)
        values
          (participant.id, registration.id, auth.uid(), auth.uid(),
           registration.membership_status, 'inactive', 'Client archived with camp');
      end if;
    end loop;

    archived_count := archived_count + 1;
  end loop;

  return archived_count;
end;
$$;

revoke all on function public.set_camp_archived(uuid, boolean) from public, anon;
grant execute on function public.set_camp_archived(uuid, boolean) to authenticated;
