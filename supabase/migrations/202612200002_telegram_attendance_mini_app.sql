-- Telegram attendance mini-app support.
-- The server validates Telegram initData and writes through the service role;
-- this table prevents duplicate 30-minute reminders for the same session.

create table if not exists public.telegram_session_reminders (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  reminder_type text not null default 'attendance_30m',
  sent_at timestamptz not null default now(),
  telegram_message_id text,
  created_at timestamptz not null default now(),
  unique (session_id, reminder_type)
);

create index if not exists telegram_session_reminders_sent_at_idx
  on public.telegram_session_reminders (sent_at desc);

alter table public.telegram_session_reminders enable row level security;
revoke all on public.telegram_session_reminders from anon, authenticated;

alter table public.attendance
  add column if not exists marked_via text not null default 'portal'
    check (marked_via in ('portal', 'telegram_mini_app'));
alter table public.attendance
  add column if not exists telegram_user_id bigint;
alter table public.attendance
  add column if not exists telegram_username text;

create index if not exists attendance_telegram_user_id_idx
  on public.attendance (telegram_user_id)
  where telegram_user_id is not null;
