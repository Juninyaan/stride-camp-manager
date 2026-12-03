-- Add primary client membership, camp settings, archives, and monthly billing.

alter table public.sessions
  drop constraint if exists sessions_status_check,
  add constraint sessions_status_check
    check (status in ('scheduled', 'cancelled', 'completed'));

alter table public.camps
  add column if not exists archived_at timestamptz,
  add column if not exists regular_days smallint[] not null default '{}',
  add column if not exists regular_start_time time,
  add column if not exists regular_end_time time;

alter table public.camps
  drop constraint if exists camps_regular_days_check,
  add constraint camps_regular_days_check
    check (regular_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  drop constraint if exists camps_regular_time_range_check,
  add constraint camps_regular_time_range_check
    check (
      (regular_start_time is null and regular_end_time is null)
      or (regular_start_time is not null and regular_end_time is not null and regular_end_time > regular_start_time)
    );

alter table public.participants
  add column if not exists archived_at timestamptz,
  add column if not exists monthly_fee_override numeric(10, 2)
    check (monthly_fee_override is null or monthly_fee_override >= 0),
  add column if not exists monthly_fee_reason text;

alter table public.participants
  drop constraint if exists participants_monthly_fee_reason_check,
  add constraint participants_monthly_fee_reason_check
    check (monthly_fee_override is null or nullif(trim(monthly_fee_reason), '') is not null);

  drop policy if exists "Users can manage their own participants" on public.participants;
  create policy "Users can read their own participants" on public.participants
    for select to authenticated using (created_by = (select auth.uid()));
  create policy "Users can create their own participants" on public.participants
    for insert to authenticated with check (created_by = (select auth.uid()));
  create policy "Users can update their own participants" on public.participants
    for update to authenticated
    using (created_by = (select auth.uid()))
    with check (created_by = (select auth.uid()));
  revoke delete on public.participants from authenticated;

alter table public.camp_registrations
  add column if not exists membership_status text not null default 'active'
    check (membership_status in ('active', 'paused', 'inactive')),
  add column if not exists is_primary boolean not null default false;

update public.camp_registrations
   set membership_status = 'inactive'
 where status = 'withdrawn' and membership_status = 'active';

with ranked as (
  select r.id,
         row_number() over (
           partition by r.participant_id
           order by
             (r.status not in ('withdrawn', 'waitlisted')) desc,
             (c.end_date >= (now() at time zone 'Indian/Maldives')::date) desc,
             c.start_date desc,
             r.registered_at desc,
             r.id
         ) as position
    from public.camp_registrations r
    join public.camps c on c.id = r.camp_id
)
update public.camp_registrations r
   set is_primary = true
  from ranked
 where ranked.id = r.id and ranked.position = 1;

create unique index if not exists camp_registrations_one_primary_per_participant_idx
  on public.camp_registrations (participant_id)
  where is_primary;

create or replace function public.default_primary_registration()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not new.is_primary and not exists (
    select 1 from public.camp_registrations r
    where r.participant_id = new.participant_id and r.is_primary
  ) then
    new.is_primary := true;
  end if;
  return new;
end;
$$;

drop trigger if exists default_primary_registration on public.camp_registrations;
create trigger default_primary_registration
  before insert on public.camp_registrations
  for each row execute function public.default_primary_registration();

create table if not exists public.participant_camp_transfers (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete restrict,
  from_camp_id uuid references public.camps (id) on delete restrict,
  to_camp_id uuid not null references public.camps (id) on delete restrict,
  effective_on date not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'applied', 'blocked', 'cancelled')),
  reason text,
  result_message text,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  constraint participant_camp_transfers_different_camps check (from_camp_id is distinct from to_camp_id)
);

create index if not exists participant_camp_transfers_due_idx
  on public.participant_camp_transfers (effective_on, status);
create index if not exists participant_camp_transfers_participant_idx
  on public.participant_camp_transfers (participant_id, created_at desc);
create unique index if not exists participant_camp_transfers_one_pending_per_client_idx
  on public.participant_camp_transfers (participant_id)
  where status = 'scheduled';

create table if not exists public.participant_membership_audit (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants (id) on delete restrict,
  registration_id uuid not null references public.camp_registrations (id) on delete restrict,
  created_by uuid not null references auth.users (id) on delete cascade,
  actor_id uuid not null default auth.uid() references auth.users (id),
  previous_status text not null check (previous_status in ('active', 'paused', 'inactive')),
  new_status text not null check (new_status in ('active', 'paused', 'inactive')),
  reason text not null,
  created_at timestamptz not null default now()
);

create index if not exists participant_membership_audit_participant_date_idx
  on public.participant_membership_audit (participant_id, created_at desc);
alter table public.participant_membership_audit enable row level security;
grant select on public.participant_membership_audit to authenticated;

drop policy if exists "Users can read membership history for their clients" on public.participant_membership_audit;
create policy "Users can read membership history for their clients"
  on public.participant_membership_audit for select to authenticated
  using (created_by = (select auth.uid()));

alter table public.participant_camp_transfers enable row level security;
grant select, insert, update on public.participant_camp_transfers to authenticated;

drop policy if exists "Users can manage transfers for their participants" on public.participant_camp_transfers;
create policy "Users can manage transfers for their participants"
  on public.participant_camp_transfers for all to authenticated
  using (
    created_by = (select auth.uid())
    and exists (
      select 1 from public.participants p
      where p.id = participant_camp_transfers.participant_id
        and p.created_by = (select auth.uid())
    )
  )
  with check (
    created_by = (select auth.uid())
    and exists (
      select 1 from public.participants p
      where p.id = participant_camp_transfers.participant_id
        and p.created_by = (select auth.uid())
    )
    and exists (
      select 1 from public.camps c
      where c.id = participant_camp_transfers.to_camp_id
        and c.created_by = (select auth.uid())
    )
    and (
      participant_camp_transfers.from_camp_id is null
      or exists (
        select 1 from public.camps c
        where c.id = participant_camp_transfers.from_camp_id
          and c.created_by = (select auth.uid())
      )
    )
  );

create or replace function public.transfer_participants(
  p_participant_ids uuid[],
  p_to_camp_id uuid,
  p_effective_on date,
  p_reason text default null
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_participant_id uuid;
  source_registration public.camp_registrations%rowtype;
  target_registration public.camp_registrations%rowtype;
  target_camp public.camps%rowtype;
  occupied integer;
  local_today date := (now() at time zone 'Indian/Maldives')::date;
  processed integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_participant_ids is null or cardinality(p_participant_ids) = 0 or cardinality(p_participant_ids) > 100 then
    raise exception 'Select between 1 and 100 clients';
  end if;
  if cardinality(p_participant_ids) <> (select count(distinct selected_id) from unnest(p_participant_ids) as selected(selected_id)) then
    raise exception 'The client selection contains duplicates';
  end if;
  if p_effective_on < local_today then raise exception 'Transfer date cannot be in the past'; end if;

  select * into target_camp from public.camps
   where id = p_to_camp_id and created_by = auth.uid() and archived_at is null
   for update;
  if not found then raise exception 'Choose an active camp belonging to your account'; end if;

  foreach v_participant_id in array p_participant_ids loop
    if not exists (
      select 1 from public.participants p
      where p.id = v_participant_id and p.created_by = auth.uid() and p.archived_at is null
    ) then
      raise exception 'One or more selected clients are unavailable';
    end if;

    select * into source_registration from public.camp_registrations r
     where r.participant_id = v_participant_id and r.is_primary
     for update;
    if found and source_registration.camp_id = p_to_camp_id then
      raise exception 'A selected client is already assigned to this camp';
    end if;

    if p_effective_on > local_today then
      insert into public.participant_camp_transfers
        (created_by, participant_id, from_camp_id, to_camp_id, effective_on, status, reason)
      values
        (auth.uid(), v_participant_id, source_registration.camp_id, p_to_camp_id, p_effective_on, 'scheduled', nullif(trim(p_reason), ''));
      processed := processed + 1;
      continue;
    end if;

    select * into target_registration from public.camp_registrations r
     where r.participant_id = v_participant_id and r.camp_id = p_to_camp_id
     for update;
    if not found or target_registration.status <> 'registered' then
      select count(*) into occupied from public.camp_registrations r
       where r.camp_id = p_to_camp_id and r.status = 'registered';
      if occupied >= target_camp.capacity then
        raise exception 'Camp % is full. Increase capacity or choose another camp before transferring clients', target_camp.name;
      end if;
    end if;

    if source_registration.id is not null then
      update public.camp_registrations
         set is_primary = false, membership_status = 'inactive', status = 'withdrawn'
       where id = source_registration.id;
    end if;

    insert into public.camp_registrations
      (camp_id, participant_id, status, payment_status, amount, membership_status, is_primary)
    values
      (p_to_camp_id, v_participant_id, 'registered',
       case when target_camp.price = 0 then 'paid' else 'unpaid' end,
       target_camp.price, 'active', true)
    on conflict (camp_id, participant_id) do update
      set status = 'registered', membership_status = 'active', is_primary = true;

    insert into public.participant_camp_transfers
      (created_by, participant_id, from_camp_id, to_camp_id, effective_on, status, reason, applied_at)
    values
      (auth.uid(), v_participant_id, source_registration.camp_id, p_to_camp_id, local_today, 'applied', nullif(trim(p_reason), ''), now());
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

create or replace function public.process_due_camp_transfers()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  transfer public.participant_camp_transfers%rowtype;
  source_registration public.camp_registrations%rowtype;
  target_registration public.camp_registrations%rowtype;
  target_camp public.camps%rowtype;
  occupied integer;
  local_today date := (now() at time zone 'Indian/Maldives')::date;
  processed integer := 0;
begin
  for transfer in
    select * from public.participant_camp_transfers
     where status = 'scheduled' and effective_on <= local_today
     order by effective_on, created_at, id
     for update skip locked
  loop
    begin
      if not exists (
        select 1 from public.participants p
        where p.id = transfer.participant_id and p.created_by = transfer.created_by and p.archived_at is null
      ) then
        raise exception 'Client is no longer available';
      end if;
      select * into target_camp from public.camps
       where id = transfer.to_camp_id and created_by = transfer.created_by and archived_at is null
       for update;
      if not found then raise exception 'Destination camp is archived or unavailable'; end if;

      select * into source_registration from public.camp_registrations r
       where r.participant_id = transfer.participant_id and r.is_primary
       for update;
      if source_registration.camp_id is distinct from transfer.from_camp_id then
        raise exception 'Client primary camp changed after this transfer was scheduled';
      end if;
      select * into target_registration from public.camp_registrations r
       where r.participant_id = transfer.participant_id and r.camp_id = transfer.to_camp_id
       for update;
      if not found or target_registration.status <> 'registered' then
        select count(*) into occupied from public.camp_registrations r
         where r.camp_id = transfer.to_camp_id and r.status = 'registered';
        if occupied >= target_camp.capacity then raise exception 'Destination camp is full'; end if;
      end if;

      if source_registration.id is not null then
        update public.camp_registrations
           set is_primary = false, membership_status = 'inactive', status = 'withdrawn'
         where id = source_registration.id;
      end if;
      insert into public.camp_registrations
        (camp_id, participant_id, status, payment_status, amount, membership_status, is_primary)
      values
        (transfer.to_camp_id, transfer.participant_id, 'registered',
         case when target_camp.price = 0 then 'paid' else 'unpaid' end,
         target_camp.price, 'active', true)
      on conflict (camp_id, participant_id) do update
        set status = 'registered', membership_status = 'active', is_primary = true;

      update public.participant_camp_transfers
         set status = 'applied', result_message = null, applied_at = now()
       where id = transfer.id;
      processed := processed + 1;
    exception when others then
      update public.participant_camp_transfers
         set status = 'blocked', result_message = sqlerrm
       where id = transfer.id;
    end;
  end loop;
  return processed;
end;
$$;

revoke all on function public.transfer_participants(uuid[], uuid, date, text) from public, anon;
revoke all on function public.process_due_camp_transfers() from public, anon, authenticated;
grant execute on function public.transfer_participants(uuid[], uuid, date, text) to authenticated;

create or replace function public.update_membership_status(
  p_participant_ids uuid[],
  p_status text,
  p_reason text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant_id uuid;
  registration public.camp_registrations%rowtype;
  next_registration_status text;
  processed integer := 0;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_status is null or p_status not in ('active', 'paused', 'inactive') then raise exception 'Choose Active, Paused, or Inactive'; end if;
  if p_participant_ids is null or cardinality(p_participant_ids) = 0 or cardinality(p_participant_ids) > 100 then
    raise exception 'Select between 1 and 100 clients';
  end if;

  if cardinality(p_participant_ids) <> (select count(distinct selected_id) from unnest(p_participant_ids) as selected(selected_id)) then
    raise exception 'The client selection contains duplicates';
  end if;

  foreach v_participant_id in array p_participant_ids loop
    select * into registration from public.camp_registrations r
     where r.participant_id = v_participant_id and r.is_primary
       and exists (
         select 1 from public.participants p
         where p.id = r.participant_id and p.created_by = auth.uid() and p.archived_at is null
       )
     for update;
    if not found then raise exception 'A selected client has no primary camp assignment'; end if;
    next_registration_status := case
      when p_status = 'inactive' then 'withdrawn'
      when registration.status = 'withdrawn' then 'registered'
      else registration.status
    end;

    update public.camp_registrations
       set membership_status = p_status, status = next_registration_status
     where id = registration.id;

    insert into public.participant_membership_audit
      (participant_id, registration_id, created_by, actor_id, previous_status, new_status, reason)
    values
      (v_participant_id, registration.id, auth.uid(), auth.uid(),
       registration.membership_status, p_status, coalesce(nullif(trim(p_reason), ''), 'Membership status updated'));
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.update_membership_status(uuid[], text, text) from public, anon;
grant execute on function public.update_membership_status(uuid[], text, text) to authenticated;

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
    update public.participants set archived_at = archived_time where id = p_participant_id;
    for registration in
      select * from public.camp_registrations
       where participant_id = p_participant_id
       for update
    loop
      update public.camp_registrations
         set membership_status = 'inactive', status = 'withdrawn'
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

  update public.participants set archived_at = null where id = p_participant_id;
  return null;
end;
$$;

revoke all on function public.set_participant_archived(uuid, boolean) from public, anon;
grant execute on function public.set_participant_archived(uuid, boolean) to authenticated;

drop policy if exists "Users can delete their own camps" on public.camps;
create policy "Users cannot delete camps" on public.camps
  for delete to authenticated using (false);
revoke delete on public.camps from authenticated;

create table if not exists public.monthly_payments (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete restrict,
  camp_id uuid not null references public.camps (id) on delete restrict,
  billing_month date not null check (extract(day from billing_month) = 1),
  due_date date not null check (extract(day from due_date) = 1),
  base_amount numeric(10, 2) not null check (base_amount >= 0),
  discount_amount numeric(10, 2) not null default 0 check (discount_amount >= 0),
  amount numeric(10, 2) not null check (amount >= 0),
  pricing_note text,
  status text not null check (status in ('unpaid', 'paid', 'expired', 'waived')),
  paid_at timestamptz,
  payment_method text,
  payment_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (participant_id, billing_month),
  constraint monthly_payments_paid_at_check check (
    (status = 'paid' and paid_at is not null)
    or (status <> 'paid' and paid_at is null)
  ),
  constraint monthly_payments_waived_amount_check check (
    (status = 'waived' and amount = 0)
    or (status <> 'waived' and amount > 0)
  )
);

create index if not exists monthly_payments_owner_month_status_idx
  on public.monthly_payments (created_by, billing_month, status);
create index if not exists monthly_payments_participant_month_idx
  on public.monthly_payments (participant_id, billing_month desc);

create table if not exists public.monthly_payment_audit (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.monthly_payments (id) on delete restrict,
  created_by uuid not null references auth.users (id) on delete cascade,
  actor_id uuid default auth.uid() references auth.users (id),
  action text not null check (action in ('generated', 'paid', 'adjusted', 'deferred')),
  reason text not null,
  previous_values jsonb,
  new_values jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists monthly_payment_audit_payment_date_idx
  on public.monthly_payment_audit (payment_id, created_at desc);

alter table public.monthly_payments enable row level security;
alter table public.monthly_payment_audit enable row level security;
grant select on public.monthly_payments to authenticated;
grant select on public.monthly_payment_audit to authenticated;

drop policy if exists "Users can read monthly payments for their account" on public.monthly_payments;
create policy "Users can read monthly payments for their account"
  on public.monthly_payments for select to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists "Users can read payment audit for their account" on public.monthly_payment_audit;
create policy "Users can read payment audit for their account"
  on public.monthly_payment_audit for select to authenticated
  using (created_by = (select auth.uid()));

create or replace function public.record_monthly_payment(
  p_payment_id uuid,
  p_paid_on date,
  p_payment_method text,
  p_payment_reference text
)
returns public.monthly_payments
language plpgsql
security definer
set search_path = ''
as $$
declare payment public.monthly_payments%rowtype; previous jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  select * into payment from public.monthly_payments
   where id = p_payment_id and created_by = auth.uid() for update;
  if not found then raise exception 'Monthly payment not found or access denied'; end if;
  if payment.status = 'waived' then raise exception 'A waived payment cannot be recorded as paid'; end if;
  previous := to_jsonb(payment);

  update public.monthly_payments
     set status = 'paid',
         paid_at = p_paid_on::timestamp at time zone 'Indian/Maldives',
         payment_method = nullif(trim(p_payment_method), ''),
         payment_reference = nullif(trim(p_payment_reference), ''),
         updated_at = now()
   where id = p_payment_id
   returning * into payment;

  insert into public.monthly_payment_audit
    (payment_id, created_by, actor_id, action, reason, previous_values, new_values)
  values
    (payment.id, payment.created_by, auth.uid(), 'paid', 'Payment recorded', previous, to_jsonb(payment));
  return payment;
end;
$$;

create or replace function public.adjust_monthly_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_reason text
)
returns public.monthly_payments
language plpgsql
security definer
set search_path = ''
as $$
declare payment public.monthly_payments%rowtype; previous jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Amount must be zero or greater'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'A correction reason is required'; end if;
  select * into payment from public.monthly_payments
   where id = p_payment_id and created_by = auth.uid() for update;
  if not found then raise exception 'Monthly payment not found or access denied'; end if;
  previous := to_jsonb(payment);

  update public.monthly_payments
     set amount = p_amount,
         discount_amount = greatest(base_amount - p_amount, 0),
         status = case
           when p_amount = 0 then 'waived'
           when status = 'waived' then 'unpaid'
           else status
         end,
         paid_at = case when p_amount = 0 then null else paid_at end,
         payment_method = case when p_amount = 0 then null else payment_method end,
         payment_reference = case when p_amount = 0 then null else payment_reference end,
         updated_at = now()
   where id = p_payment_id
   returning * into payment;

  insert into public.monthly_payment_audit
    (payment_id, created_by, actor_id, action, reason, previous_values, new_values)
  values
    (payment.id, payment.created_by, auth.uid(), 'adjusted', trim(p_reason), previous, to_jsonb(payment));
  return payment;
end;
$$;

create or replace function public.defer_monthly_payment(
  p_payment_id uuid,
  p_due_month date,
  p_reason text
)
returns public.monthly_payments
language plpgsql
security definer
set search_path = ''
as $$
declare payment public.monthly_payments%rowtype; previous jsonb; new_due date;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if p_due_month is null or extract(day from p_due_month) <> 1 then
    raise exception 'Choose a future month';
  end if;
  if nullif(trim(p_reason), '') is null then raise exception 'A deferral reason is required'; end if;
  select * into payment from public.monthly_payments
   where id = p_payment_id and created_by = auth.uid() for update;
  if not found then raise exception 'Monthly payment not found or access denied'; end if;
  if payment.status not in ('unpaid', 'expired') then
    raise exception 'Only unpaid or expired payments can be deferred';
  end if;
  if p_due_month <= payment.due_date then raise exception 'The new due month must be later than the current due month'; end if;
  if p_due_month <= (now() at time zone 'Indian/Maldives')::date then
    raise exception 'Choose a future month';
  end if;
  previous := to_jsonb(payment);
  new_due := p_due_month;

  update public.monthly_payments
     set due_date = new_due, status = 'unpaid', updated_at = now()
   where id = p_payment_id
   returning * into payment;

  insert into public.monthly_payment_audit
    (payment_id, created_by, actor_id, action, reason, previous_values, new_values)
  values
    (payment.id, payment.created_by, auth.uid(), 'deferred', trim(p_reason), previous, to_jsonb(payment));
  return payment;
end;
$$;

revoke all on function public.record_monthly_payment(uuid, date, text, text) from public, anon;
revoke all on function public.adjust_monthly_payment(uuid, numeric, text) from public, anon;
revoke all on function public.defer_monthly_payment(uuid, date, text) from public, anon;
grant execute on function public.record_monthly_payment(uuid, date, text, text) to authenticated;
grant execute on function public.adjust_monthly_payment(uuid, numeric, text) to authenticated;
grant execute on function public.defer_monthly_payment(uuid, date, text) to authenticated;

create or replace function public.process_monthly_payments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  local_today date := (now() at time zone 'Indian/Maldives')::date;
  inserted_count integer := 0;
  changed_count integer := 0;
begin
  perform public.process_due_camp_transfers();

  if extract(day from local_today) = 1 then
    with inserted as (
      insert into public.monthly_payments
        (created_by, participant_id, camp_id, billing_month, due_date, base_amount,
         discount_amount, amount, pricing_note, status)
      select
        camp.created_by,
        participant.id,
        camp.id,
        date_trunc('month', local_today)::date,
        date_trunc('month', local_today)::date,
        camp.price,
        greatest(camp.price - coalesce(participant.monthly_fee_override, camp.price), 0),
        coalesce(participant.monthly_fee_override, camp.price),
        participant.monthly_fee_reason,
        case when coalesce(participant.monthly_fee_override, camp.price) = 0 then 'waived' else 'unpaid' end
      from public.camp_registrations registration
      join public.participants participant on participant.id = registration.participant_id
      join public.camps camp on camp.id = registration.camp_id
      where registration.is_primary
        and registration.membership_status = 'active'
        and registration.status in ('registered', 'pending')
        and participant.archived_at is null
        and camp.archived_at is null
      on conflict (participant_id, billing_month) do nothing
      returning id, created_by
    )
    insert into public.monthly_payment_audit
      (payment_id, created_by, action, reason, new_values)
    select inserted.id, inserted.created_by, 'generated', 'Monthly charge generated', to_jsonb(payment)
      from inserted
      join public.monthly_payments payment using (id);
    get diagnostics inserted_count = row_count;
  end if;

  update public.monthly_payments
     set status = 'expired', updated_at = now()
   where status = 'unpaid' and due_date < local_today;
  get diagnostics changed_count = row_count;
  return inserted_count + changed_count;
end;
$$;

revoke all on function public.process_monthly_payments() from public, anon, authenticated;

do $$
declare job record;
begin
  if to_regnamespace('cron') is not null then
    for job in execute 'select jobid from cron.job where jobname = ''stride-monthly-payment-automation''' loop
      execute format('select cron.unschedule(%s)', job.jobid);
    end loop;
    perform cron.schedule(
      'stride-monthly-payment-automation',
      '5 19 * * *',
      'select public.process_monthly_payments()'
    );
  else
    raise notice 'Monthly payments and scheduled transfers need a daily scheduler. Enable pg_cron and rerun this migration, or schedule public.process_monthly_payments() daily at 19:05 UTC (00:05 Maldives time).';
  end if;
end;
$$;
