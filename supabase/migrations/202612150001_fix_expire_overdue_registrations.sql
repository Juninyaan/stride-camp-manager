-- Fix the expiry RPC used during staff data loading.
-- The previous invoker function attempted to update every workspace's rows,
-- which can fail under RLS. This version is security definer but explicitly
-- limits changes to camps owned by the signed-in workspace.

create or replace function public.expire_overdue_registrations()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  update public.camp_registrations as r
     set status = 'expired',
         payment_status = 'expired'
   where r.status = 'registered'
     and r.payment_status = 'paid'
     and r.expires_on is not null
     and r.expires_on < current_date
     and exists (
       select 1
       from public.camps as c
       where c.id = r.camp_id
         and c.created_by = auth.uid()
     );

  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.expire_overdue_registrations() from public, anon;
grant execute on function public.expire_overdue_registrations() to authenticated;
