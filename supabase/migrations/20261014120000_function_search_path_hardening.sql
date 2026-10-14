-- Pin search_path on the remaining public functions that were created
-- without one. All are SECURITY INVOKER. Bodies, owners, grants,
-- volatility, and RLS stay as they are. Each body already uses
-- schema-qualified public objects or built-in functions only.

alter function public.academic_attendance_entries_enforce_lock()
  set search_path = public;

alter function public.academic_attendance_sessions_protect_submitted()
  set search_path = public;

alter function public.academic_documents_storage_institution_id(text)
  set search_path = public;

alter function public.academic_documents_storage_owner_profile_id(text)
  set search_path = public;

alter function public.academic_documents_storage_owner_type(text)
  set search_path = public;

alter function public.academics_admission_handover_workspace_status(text, boolean, text, text)
  set search_path = public;

alter function public.academics_confirmed_intake_workspace_status(text, boolean, text, text, text, boolean)
  set search_path = public;

alter function public.admissions_canonical_mobile(text)
  set search_path = public;

alter function public.admissions_storage_object_institution_id(text)
  set search_path = public;

alter function public.assert_subject_syllabus_same_institution()
  set search_path = public;

alter function public.placement_documents_storage_institution_id(text)
  set search_path = public;

alter function public.placement_documents_storage_path_is_jd(text)
  set search_path = public;

alter function public.placement_documents_storage_path_is_offer_letter(text)
  set search_path = public;
