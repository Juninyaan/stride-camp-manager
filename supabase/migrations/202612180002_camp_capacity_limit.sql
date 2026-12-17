-- Keep camp capacity consistent with the staff-facing camp form.
alter table public.camps
  drop constraint if exists camps_capacity_max_40;

alter table public.camps
  add constraint camps_capacity_max_40 check (capacity between 1 and 40) not valid;
