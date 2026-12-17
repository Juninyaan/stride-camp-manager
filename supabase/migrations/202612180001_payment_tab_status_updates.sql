-- Allow staff to update one camp registration at a time from the Payments tab.
-- All writes stay behind ownership checks and are available only to authenticated users.

create table if not exists public.camp_registration_payment_audit (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.camp_registrations(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  previous_status text not null,
  new_status text not null,
  reason text,
  created_at timestamptz not null default now()
);

alter table public.camp_registration_payment_audit enable row level security;

drop policy if exists "Staff can read their payment audit" on public.camp_registration_payment_audit;
create policy "Staff can read their payment audit"
  on public.camp_registration_payment_audit for select to authenticated
  using (created_by = auth.uid());

create or replace function public.update_registration_payment_status(
  p_registration_id uuid,
  p_status text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  registration public.camp_registrations%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_status is null or p_status not in ('unpaid', 'paid', 'expired') then
    raise exception 'Choose Unpaid, Paid, or Expired';
  end if;

  select * into registration
    from public.camp_registrations r
   where r.id = p_registration_id
     and exists (
       select 1 from public.participants p
        where p.id = r.participant_id
          and p.created_by = auth.uid()
          and p.archived_at is null
     )
   for update;
  if not found then raise exception 'Registration not found or access denied'; end if;

  update public.camp_registrations
     set payment_status = p_status,
         paid_at = case when p_status = 'paid' then coalesce(registration.paid_at, now()) else null end,
         expires_on = case when p_status = 'paid' then registration.expires_on else null end,
         payment_method = case when p_status = 'paid' then registration.payment_method else null end,
         payment_reference = case when p_status = 'paid' then registration.payment_reference else null end
   where id = registration.id;

  if registration.payment_status is distinct from p_status then
    insert into public.camp_registration_payment_audit
      (registration_id, participant_id, created_by, previous_status, new_status, reason)
    values
      (registration.id, registration.participant_id, auth.uid(), registration.payment_status, p_status,
       coalesce(nullif(trim(p_reason), ''), 'Payment status updated'));
  end if;
end;
$$;

revoke all on function public.update_registration_payment_status(uuid, text, text) from public, anon;
grant execute on function public.update_registration_payment_status(uuid, text, text) to authenticated;

create or replace function public.update_registration_membership_status(
  p_registration_id uuid,
  p_status text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  registration public.camp_registrations%rowtype;
  next_registration_status text;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_status is null or p_status not in ('active', 'inactive') then
    raise exception 'Choose Active or Inactive';
  end if;

  select * into registration
    from public.camp_registrations r
   where r.id = p_registration_id
     and exists (
       select 1 from public.participants p
        where p.id = r.participant_id
          and p.created_by = auth.uid()
          and p.archived_at is null
     )
   for update;
  if not found then raise exception 'Registration not found or access denied'; end if;

  next_registration_status := case
    when p_status = 'inactive' then 'withdrawn'
    when registration.status = 'withdrawn' then 'registered'
    else registration.status
  end;

  update public.camp_registrations
     set membership_status = p_status,
         status = next_registration_status
   where id = registration.id;

  if registration.membership_status is distinct from p_status then
    insert into public.participant_membership_audit
      (participant_id, registration_id, created_by, actor_id, previous_status, new_status, reason)
    values
      (registration.participant_id, registration.id, auth.uid(), auth.uid(), registration.membership_status, p_status,
       coalesce(nullif(trim(p_reason), ''), 'Membership status updated'));
  end if;
end;
$$;

revoke all on function public.update_registration_membership_status(uuid, text, text) from public, anon;
grant execute on function public.update_registration_membership_status(uuid, text, text) to authenticated;
