create table if not exists public.medical_intake_campaigns (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint medical_intake_campaigns_expiry_after_create check (expires_at > created_at)
);

create index if not exists medical_intake_campaigns_owner_expiry_idx
  on public.medical_intake_campaigns (created_by, expires_at desc);

create table if not exists public.medical_intake_submissions (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users (id) on delete cascade,
  campaign_id uuid not null references public.medical_intake_campaigns (id) on delete restrict,
  participant_id uuid references public.participants (id) on delete set null,
  participant_full_name text not null check (char_length(trim(participant_full_name)) between 1 and 200),
  phone_normalized text not null check (phone_normalized ~ '^\+[1-9][0-9]{7,14}$'),
  email text,
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  consents jsonb not null check (jsonb_typeof(consents) = 'object'),
  consent_snapshot jsonb not null check (jsonb_typeof(consent_snapshot) = 'object'),
  guardian_details jsonb not null default '{}'::jsonb check (jsonb_typeof(guardian_details) = 'object'),
  form_version text not null,
  consent_version text not null,
  signature_name text not null check (char_length(trim(signature_name)) between 1 and 200),
  signature_date date not null,
  submitted_at timestamptz not null default now(),
  status text not null default 'submitted'
    check (status in (
      'submitted',
      'needs_review',
      'awaiting_participant_follow_up',
      'awaiting_clinician_guidance',
      'approved_for_planned_activity',
      'participation_modified',
      'closed'
    )),
  completeness_reviewed boolean not null default false,
  follow_up text not null default 'not_assessed'
    check (follow_up in ('not_assessed', 'none', 'participant_discussion', 'clinician_guidance')),
  support_plan text,
  emergency_contact_checked boolean not null default false,
  review_notes text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  notification_status text not null default 'pending'
    check (notification_status in ('pending', 'sent', 'failed')),
  notification_attempts integer not null default 0 check (notification_attempts >= 0),
  notification_attempted_at timestamptz,
  notification_error_code text,
  notification_message_id text,
  updated_at timestamptz not null default now(),
  constraint medical_intake_submission_review_pair check (
    (reviewed_by is null and reviewed_at is null) or
    (reviewed_by is not null and reviewed_at is not null)
  )
);

create index if not exists medical_intake_submissions_owner_status_date_idx
  on public.medical_intake_submissions (created_by, status, submitted_at desc);
create index if not exists medical_intake_submissions_participant_date_idx
  on public.medical_intake_submissions (participant_id, submitted_at desc)
  where participant_id is not null;

create table if not exists public.medical_intake_phone_access (
  created_by uuid not null references auth.users (id) on delete cascade,
  phone_normalized text not null check (phone_normalized ~ '^\+[1-9][0-9]{7,14}$'),
  last_submission_id uuid references public.medical_intake_submissions (id) on delete set null,
  allow_next_submission boolean not null default false,
  allowed_by uuid references auth.users (id) on delete set null,
  allowed_at timestamptz,
  allow_reason text check (
    allow_reason is null or allow_reason in ('correction', 'duplicate_or_error', 'other')
  ),
  last_submitted_at timestamptz,
  primary key (created_by, phone_normalized)
);

create table if not exists public.medical_intake_audit_log (
  id bigint generated always as identity primary key,
  created_by uuid not null references auth.users (id) on delete cascade,
  submission_id uuid,
  actor_id uuid references auth.users (id) on delete set null,
  event_type text not null check (event_type in (
    'submission_created',
    'submission_viewed',
    'review_updated',
    'submission_linked',
    'notification_status_changed',
    'resubmission_allowed',
    'submission_deleted'
  )),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists medical_intake_audit_owner_date_idx
  on public.medical_intake_audit_log (created_by, created_at desc);

alter table public.medical_intake_campaigns enable row level security;
alter table public.medical_intake_submissions enable row level security;
alter table public.medical_intake_phone_access enable row level security;
alter table public.medical_intake_audit_log enable row level security;

revoke all on public.medical_intake_campaigns from anon, authenticated;
grant select, insert, update on public.medical_intake_campaigns to authenticated;

drop policy if exists "Owners manage their medical intake campaigns" on public.medical_intake_campaigns;
create policy "Owners manage their medical intake campaigns"
  on public.medical_intake_campaigns for all to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

revoke all on public.medical_intake_submissions from anon, authenticated;
grant select on public.medical_intake_submissions to authenticated;
grant update (
  participant_id,
  status,
  completeness_reviewed,
  follow_up,
  support_plan,
  emergency_contact_checked,
  review_notes,
  reviewed_by,
  reviewed_at,
  updated_at
) on public.medical_intake_submissions to authenticated;

drop policy if exists "Owners read their medical intake submissions" on public.medical_intake_submissions;
create policy "Owners read their medical intake submissions"
  on public.medical_intake_submissions for select to authenticated
  using (created_by = (select auth.uid()));
drop policy if exists "Owners review their medical intake submissions" on public.medical_intake_submissions;
create policy "Owners review their medical intake submissions"
  on public.medical_intake_submissions for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

revoke all on public.medical_intake_phone_access from public, anon, authenticated;
revoke all on public.medical_intake_audit_log from anon, authenticated;
grant select on public.medical_intake_audit_log to authenticated;

drop policy if exists "Owners read their medical intake audit events" on public.medical_intake_audit_log;
create policy "Owners read their medical intake audit events"
  on public.medical_intake_audit_log for select to authenticated
  using (created_by = (select auth.uid()));

create or replace function public.audit_medical_intake_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
  submission_id uuid;
  event_name text;
  event_details jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' then
    owner_id := old.created_by;
    submission_id := old.id;
    event_name := 'submission_deleted';
    event_details := jsonb_build_object('previous_status', old.status);
  elsif tg_op = 'INSERT' then
    owner_id := new.created_by;
    submission_id := new.id;
    event_name := 'submission_created';
  else
    owner_id := new.created_by;
    submission_id := new.id;
    if old.participant_id is distinct from new.participant_id then
      event_name := 'submission_linked';
      event_details := jsonb_build_object('linked', new.participant_id is not null);
    elsif old.notification_status is distinct from new.notification_status then
      event_name := 'notification_status_changed';
      event_details := jsonb_build_object('status', new.notification_status);
    else
      event_name := 'review_updated';
      event_details := jsonb_build_object(
        'status', new.status,
        'completeness_reviewed', new.completeness_reviewed,
        'follow_up', new.follow_up
      );
    end if;
  end if;

  insert into public.medical_intake_audit_log
    (created_by, submission_id, actor_id, event_type, details)
  values
    (owner_id, submission_id, auth.uid(), event_name, event_details);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger medical_intake_submissions_audit
after insert or update or delete on public.medical_intake_submissions
for each row execute function public.audit_medical_intake_submission();

create or replace function public.log_medical_intake_access(p_submission_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  submission_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  select created_by into submission_owner
    from public.medical_intake_submissions
   where id = p_submission_id;
  if not found or submission_owner <> auth.uid() then
    raise exception 'Submission not found or access denied';
  end if;

  insert into public.medical_intake_audit_log
    (created_by, submission_id, actor_id, event_type)
  values
    (submission_owner, p_submission_id, auth.uid(), 'submission_viewed');
end;
$$;

revoke all on function public.log_medical_intake_access(uuid) from public, anon;
grant execute on function public.log_medical_intake_access(uuid) to authenticated;

create or replace function public.allow_medical_intake_resubmission(
  p_phone_normalized text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  last_submission uuid;
begin
  if owner_id is null then
    raise exception 'Authentication is required';
  end if;
  if p_phone_normalized !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a valid phone number in international format';
  end if;
  if p_reason not in ('correction', 'duplicate_or_error', 'other') then
    raise exception 'Choose a valid reason';
  end if;

  insert into public.medical_intake_phone_access (created_by, phone_normalized)
  values (owner_id, p_phone_normalized)
  on conflict (created_by, phone_normalized) do nothing;

  select last_submission_id into last_submission
    from public.medical_intake_phone_access
   where created_by = owner_id and phone_normalized = p_phone_normalized
   for update;

  update public.medical_intake_phone_access
     set allow_next_submission = true,
         allowed_by = owner_id,
         allowed_at = now(),
         allow_reason = p_reason
   where created_by = owner_id and phone_normalized = p_phone_normalized;

  insert into public.medical_intake_audit_log
    (created_by, submission_id, actor_id, event_type, details)
  values
    (owner_id, last_submission, owner_id, 'resubmission_allowed',
     jsonb_build_object('reason', p_reason));
end;
$$;

revoke all on function public.allow_medical_intake_resubmission(text, text) from public, anon;
grant execute on function public.allow_medical_intake_resubmission(text, text) to authenticated;

create or replace function public.submit_medical_intake(
  p_token_hash text,
  p_phone_normalized text,
  p_answers jsonb,
  p_consents jsonb,
  p_consent_snapshot jsonb,
  p_form_version text,
  p_consent_version text,
  p_guardian_age integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  campaign public.medical_intake_campaigns%rowtype;
  phone_access public.medical_intake_phone_access%rowtype;
  submission_id uuid;
  birth_date date;
  signature_date date;
  question_id text;
  answer text;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'invalid_or_expired_link';
  end if;
  if p_phone_normalized !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object'
     or pg_column_size(p_answers) > 65536
     or jsonb_typeof(p_consents) <> 'object'
     or jsonb_typeof(p_consent_snapshot) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;

  select * into campaign
    from public.medical_intake_campaigns
   where token_hash = p_token_hash
     and revoked_at is null
     and expires_at > now()
   for update;
  if not found then
    raise exception using errcode = '22023', message = 'invalid_or_expired_link';
  end if;

  if p_guardian_age is null or p_guardian_age < 1 or p_guardian_age > 120 then
    raise exception using errcode = '22023', message = 'intake_not_configured';
  end if;
  if coalesce(char_length(trim(p_answers ->> 'fullLegalName')), 0) not between 1 and 200
     or coalesce(char_length(trim(p_answers ->> 'preferredName')), 0) > 200
     or p_answers ->> 'phone' <> p_phone_normalized
     or coalesce(char_length(trim(p_answers ->> 'emergencyContactName')), 0) not between 1 and 200
     or coalesce(char_length(trim(p_answers ->> 'emergencyContactPhone')), 0) not between 1 and 32
     or coalesce(char_length(trim(p_answers ->> 'signatureName')), 0) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;

  if coalesce(p_answers ->> 'dateOfBirth', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or coalesce(p_answers ->> 'signatureDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;
  birth_date := (p_answers ->> 'dateOfBirth')::date;
  signature_date := (p_answers ->> 'signatureDate')::date;
  if birth_date > current_date or signature_date > current_date then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;

  if jsonb_typeof(p_answers -> 'healthAnswers') <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;
  foreach question_id in array array[
    'chestPain',
    'fainting',
    'breathlessness',
    'heartbeat',
    'heartCondition',
    'bpDiabetesKidney',
    'asthma',
    'recentIllness',
    'jointBoneMuscle',
    'medicalRestriction',
    'otherCondition'
  ] loop
    answer := p_answers -> 'healthAnswers' ->> question_id;
    if answer not in ('yes', 'no') then
      raise exception using errcode = '22023', message = 'invalid_submission';
    end if;
  end loop;
  answer := p_answers -> 'healthAnswers' ->> 'pregnancyActivity';
  if answer is not null and answer not in ('yes', 'no', 'prefer_not_to_say') then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;

  if coalesce(p_consents ->> 'accuracy', 'false') <> 'true'
     or coalesce(p_consents ->> 'activityRisks', 'false') <> 'true'
     or coalesce(p_consents ->> 'stopIfUnwell', 'false') <> 'true'
     or coalesce(p_consents ->> 'staffRole', 'false') <> 'true'
     or coalesce(p_consents ->> 'mayDecline', 'false') <> 'true'
     or coalesce(p_consents ->> 'emergencySharing', 'false') <> 'true'
     or coalesce(p_consents ->> 'healthUse', 'false') not in ('true', 'false') then
    raise exception using errcode = '22023', message = 'invalid_submission';
  end if;

  if extract(year from age(current_date, birth_date)) < p_guardian_age then
    if coalesce(char_length(trim(p_answers ->> 'guardianName')), 0) not between 1 and 200
       or coalesce(char_length(trim(p_answers ->> 'guardianRelationship')), 0) not between 1 and 100
       or coalesce(char_length(trim(p_answers ->> 'guardianSignatureName')), 0) not between 1 and 200
       or coalesce(p_answers ->> 'guardianConsent', 'false') <> 'true'
       or coalesce(p_answers ->> 'guardianSignatureDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception using errcode = '22023', message = 'invalid_submission';
    end if;
  end if;

  insert into public.medical_intake_phone_access (created_by, phone_normalized)
  values (campaign.created_by, p_phone_normalized)
  on conflict (created_by, phone_normalized) do nothing;

  select * into phone_access
    from public.medical_intake_phone_access
   where created_by = campaign.created_by and phone_normalized = p_phone_normalized
   for update;
  if phone_access.last_submission_id is not null and not phone_access.allow_next_submission then
    raise exception using errcode = '23505', message = 'phone_already_submitted';
  end if;

  insert into public.medical_intake_submissions (
    created_by,
    campaign_id,
    participant_full_name,
    phone_normalized,
    email,
    answers,
    consents,
    consent_snapshot,
    guardian_details,
    form_version,
    consent_version,
    signature_name,
    signature_date
  ) values (
    campaign.created_by,
    campaign.id,
    trim(p_answers ->> 'fullLegalName'),
    p_phone_normalized,
    nullif(trim(p_answers ->> 'email'), ''),
    p_answers,
    p_consents,
    p_consent_snapshot,
    jsonb_build_object(
      'name', nullif(trim(p_answers ->> 'guardianName'), ''),
      'relationship', nullif(trim(p_answers ->> 'guardianRelationship'), ''),
      'signatureName', nullif(trim(p_answers ->> 'guardianSignatureName'), ''),
      'signatureDate', nullif(trim(p_answers ->> 'guardianSignatureDate'), ''),
      'consent', p_answers -> 'guardianConsent'
    ),
    p_form_version,
    p_consent_version,
    trim(p_answers ->> 'signatureName'),
    signature_date
  )
  returning id into submission_id;

  update public.medical_intake_phone_access
     set last_submission_id = submission_id,
         allow_next_submission = false,
         last_submitted_at = now()
   where created_by = campaign.created_by
     and phone_normalized = p_phone_normalized;

  return submission_id;
end;
$$;

revoke all on function public.submit_medical_intake(text, text, jsonb, jsonb, jsonb, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.submit_medical_intake(text, text, jsonb, jsonb, jsonb, text, text, integer)
  to service_role;
