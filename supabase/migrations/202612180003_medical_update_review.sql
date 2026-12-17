-- Return any edited submitted medical intake, signature, or ID documents to review.

create or replace function public.reset_client_medical_review_on_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and auth.uid() is not null and auth.uid() = old.user_id and old.submitted_at is not null then
    new.submitted_at = now();
    new.medical_clearance_status = 'submitted';
    new.medically_fit_for_exercise = false;
    new.clearance_reviewed_by = null;
    new.clearance_reviewed_at = null;
    new.medical_clearance_notes = null;
  end if;
  return new;
end;
$$;

drop trigger if exists client_medical_update_review_guard on public.client_portal_medical_intakes;
create trigger client_medical_update_review_guard
before update on public.client_portal_medical_intakes
for each row execute function public.reset_client_medical_review_on_update();
