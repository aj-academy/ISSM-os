-- E4: restore EXECUTE grants on compliance helpers for authenticated clients.

grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;

grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated;

notify pgrst, 'reload schema';