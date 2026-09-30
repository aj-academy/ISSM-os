-- ISSM College OS
-- Admissions Phase 4 UAT: allow ACTIVE Admissions staff to SELECT institution
-- academic hierarchy rows required for offering/application embeds and handover mapping.
-- Additive only. Does not alter Academics write policies or business logic.

create policy programmes_select_admissions_staff
  on public.programmes
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

comment on policy programmes_select_admissions_staff on public.programmes is
  'Admissions ACTIVE staff may read programmes in their institution for offering/application embeds. Write remains academic-admin only.';

create policy batches_select_admissions_staff
  on public.batches
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

comment on policy batches_select_admissions_staff on public.batches is
  'Admissions ACTIVE staff may read batches for academic handover mapping. Write remains academic-admin only.';

create policy semesters_select_admissions_staff
  on public.semesters
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

comment on policy semesters_select_admissions_staff on public.semesters is
  'Admissions ACTIVE staff may read semesters for academic handover mapping. Write remains academic-admin only.';

create policy sections_select_admissions_staff
  on public.sections
  for select
  to authenticated
  using (
    public.current_app_user_is_active()
    and institution_id = public.current_app_user_institution_id()
    and public.is_admissions_active_staff()
  );

comment on policy sections_select_admissions_staff on public.sections is
  'Admissions ACTIVE staff may read sections for academic handover mapping. Write remains academic-admin only.';
