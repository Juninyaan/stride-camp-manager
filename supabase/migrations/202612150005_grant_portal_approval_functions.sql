-- Ensure staff approval RPCs are callable after the portal functions exist.
-- Safe to run repeatedly in Supabase SQL Editor.

grant usage on schema public to authenticated;

grant execute on function public.list_client_portal_requests() to authenticated;
grant execute on function public.approve_client_portal_request(uuid, uuid) to authenticated;
grant execute on function public.reject_client_portal_request(uuid) to authenticated;
