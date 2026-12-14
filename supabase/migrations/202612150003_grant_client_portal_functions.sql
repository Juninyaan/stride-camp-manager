-- Re-apply client portal RPC permissions independently of the larger portal
-- migration. This is safe to run repeatedly if an earlier migration stopped
-- after creating functions but before reaching its GRANT statements.

grant usage on schema public to authenticated;

grant execute on function public.claim_client_portal() to authenticated;
grant execute on function public.submit_client_portal_request(text, text, text, date, text, text, text, text, text, text) to authenticated;
grant execute on function public.list_client_portal_requests() to authenticated;
grant execute on function public.approve_client_portal_request(uuid, uuid) to authenticated;
grant execute on function public.reject_client_portal_request(uuid) to authenticated;
grant execute on function public.client_can_read_camp(uuid) to authenticated;
grant execute on function public.client_can_read_session(uuid) to authenticated;
grant execute on function public.expire_overdue_registrations() to authenticated;
