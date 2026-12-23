-- Shared staff message center for announcements and client communication history.
create table if not exists public.client_messages (
  id uuid primary key default gen_random_uuid(),
  audience_type text not null default 'all'
    check (audience_type in ('all', 'camp', 'client')),
  camp_id uuid references public.camps(id) on delete set null,
  participant_id uuid references public.participants(id) on delete set null,
  channel text not null default 'portal'
    check (channel in ('portal', 'telegram', 'viber')),
  subject text not null default '',
  body text not null check (char_length(trim(body)) between 1 and 4000),
  delivery_status text not null default 'draft'
    check (delivery_status in ('draft', 'queued', 'sent', 'failed')),
  delivery_error text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((audience_type = 'all' and camp_id is null and participant_id is null)
    or (audience_type = 'camp' and camp_id is not null and participant_id is null)
    or (audience_type = 'client' and participant_id is not null))
);

create index if not exists client_messages_created_at_idx on public.client_messages (created_at desc);
create index if not exists client_messages_audience_idx on public.client_messages (audience_type, camp_id, participant_id);

alter table public.client_messages enable row level security;
grant select, insert, update on public.client_messages to authenticated;

drop policy if exists "Workspace members manage client messages" on public.client_messages;
create policy "Workspace members manage client messages"
  on public.client_messages for all to authenticated
  using (public.has_workspace_access())
  with check (
    public.can_edit_workspace()
    and (camp_id is null or exists (select 1 from public.camps c where c.id = client_messages.camp_id and c.created_by = public.workspace_owner_id()))
    and (participant_id is null or exists (select 1 from public.participants p where p.id = client_messages.participant_id and p.created_by = public.workspace_owner_id()))
  );

create or replace function public.set_client_message_updated_at()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists client_messages_set_updated_at on public.client_messages;
create trigger client_messages_set_updated_at
before update on public.client_messages
for each row execute function public.set_client_message_updated_at();
