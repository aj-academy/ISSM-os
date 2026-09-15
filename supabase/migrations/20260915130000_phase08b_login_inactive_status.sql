-- ISSM College OS
-- Phase 8B — allow login to distinguish inactive vs missing app users.
-- current_app_user_institution_id is SECURITY DEFINER and still returns an
-- institution for INACTIVE users, while users_select now requires ACTIVE.

grant execute on function public.current_app_user_institution_id() to authenticated;
grant execute on function public.current_app_user_is_active() to authenticated;
