-- Remove direct EXECUTE on SECURITY DEFINER trigger functions.
-- PostgreSQL gives EXECUTE to PUBLIC at creation. These functions have no
-- later privilege change, so anon and authenticated inherit that PUBLIC
-- privilege. Trigger firing does not use the session role's EXECUTE
-- privilege. Function bodies, trigger definitions, owners, and RLS are unchanged.

revoke execute on function public.admission_application_documents_emit_domain_events() from public;
revoke execute on function public.admission_application_documents_emit_domain_events() from anon;
revoke execute on function public.admission_application_documents_emit_domain_events() from authenticated;

revoke execute on function public.admission_applications_emit_domain_events() from public;
revoke execute on function public.admission_applications_emit_domain_events() from anon;
revoke execute on function public.admission_applications_emit_domain_events() from authenticated;

revoke execute on function public.admission_assessment_attempts_emit_domain_events() from public;
revoke execute on function public.admission_assessment_attempts_emit_domain_events() from anon;
revoke execute on function public.admission_assessment_attempts_emit_domain_events() from authenticated;

revoke execute on function public.admission_confirmations_emit_domain_events() from public;
revoke execute on function public.admission_confirmations_emit_domain_events() from anon;
revoke execute on function public.admission_confirmations_emit_domain_events() from authenticated;

revoke execute on function public.admission_eligibility_reviews_emit_domain_events() from public;
revoke execute on function public.admission_eligibility_reviews_emit_domain_events() from anon;
revoke execute on function public.admission_eligibility_reviews_emit_domain_events() from authenticated;

revoke execute on function public.admission_integration_programme_mappings_assert_institution() from public;
revoke execute on function public.admission_integration_programme_mappings_assert_institution() from anon;
revoke execute on function public.admission_integration_programme_mappings_assert_institution() from authenticated;

revoke execute on function public.admission_interviews_emit_domain_events() from public;
revoke execute on function public.admission_interviews_emit_domain_events() from anon;
revoke execute on function public.admission_interviews_emit_domain_events() from authenticated;

revoke execute on function public.admission_lead_followups_guard_lead() from public;
revoke execute on function public.admission_lead_followups_guard_lead() from anon;
revoke execute on function public.admission_lead_followups_guard_lead() from authenticated;

revoke execute on function public.admission_leads_emit_domain_events() from public;
revoke execute on function public.admission_leads_emit_domain_events() from anon;
revoke execute on function public.admission_leads_emit_domain_events() from authenticated;

revoke execute on function public.admission_offers_emit_domain_events() from public;
revoke execute on function public.admission_offers_emit_domain_events() from anon;
revoke execute on function public.admission_offers_emit_domain_events() from authenticated;

revoke execute on function public.admission_selection_decisions_emit_domain_events() from public;
revoke execute on function public.admission_selection_decisions_emit_domain_events() from anon;
revoke execute on function public.admission_selection_decisions_emit_domain_events() from authenticated;

revoke execute on function public.admission_student_handovers_emit_domain_events() from public;
revoke execute on function public.admission_student_handovers_emit_domain_events() from anon;
revoke execute on function public.admission_student_handovers_emit_domain_events() from authenticated;

revoke execute on function public.placement_journey_identity_guard() from public;
revoke execute on function public.placement_journey_identity_guard() from anon;
revoke execute on function public.placement_journey_identity_guard() from authenticated;

revoke execute on function public.placement_qualifications_assign_identity() from public;
revoke execute on function public.placement_qualifications_assign_identity() from anon;
revoke execute on function public.placement_qualifications_assign_identity() from authenticated;

revoke execute on function public.placement_student_identities_assert_institution() from public;
revoke execute on function public.placement_student_identities_assert_institution() from anon;
revoke execute on function public.placement_student_identities_assert_institution() from authenticated;
