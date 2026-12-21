-- Add a first-class rescheduled state for session history and calendar filters.
alter table public.sessions
  drop constraint if exists sessions_status_check;

alter table public.sessions
  add constraint sessions_status_check
  check (status in ('scheduled', 'cancelled', 'completed', 'rescheduled'));
