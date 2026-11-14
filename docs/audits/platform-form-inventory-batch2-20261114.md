# Platform editable form inventory — Batch 2

**Worktree:** `D:\ISSM ADMISSION\ISSM-os-platform-resilience-batch2`  
**Generated:** 2026-11-14  
**Scope:** `src/app` routes × editable workflows in `src/components`  
**Legend — Class:** A = autosave; B = manual + server DRAFT; C = unsaved-change risk; D = explicit high-risk; E = read-only / non-form  
**Legend — Batch-2 action:** `wire_useFormDraft` | `dirty_guard_only` | `keep_explicit_submit` | `exclude_irreversible` | `already_ok`

---

## Totals

| Metric | Count |
|--------|------:|
| **Form rows** | 269 |
| App routes scanned (`page.tsx`) | 216 |
| Class A | 1 |
| Class B | 29 |
| Class C | 177 |
| Class D | 48 |
| Class E | 14 |

### By recommended Batch-2 action

| Action | Count |
|--------|------:|
| wire_useFormDraft | 21 |
| dirty_guard_only | 185 |
| keep_explicit_submit | 27 |
| exclude_irreversible | 22 |
| already_ok | 14 |

---

## Inventory

| Module | Route | Component | Class | Current save method | Dirty guard? | Batch-2 action | FormDraft domain / EXCLUDED |
|--------|-------|-----------|-------|---------------------|--------------|----------------|------------------------------|
| Academics | `/academics/admin/* (modals)` | `src/components/academic/master-forms.tsx` (Programmes, batches, sections, subjects CRUD modals) | C | Modal explicit submit per entity | partial | dirty_guard_only | — |
| Academics | `/academics/admin/academic` | `src/components/academic/academic-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/academic` | `src/components/academic/houses-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/academic` | `src/components/academic/master-forms.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/academic` | `src/components/academic/mentors-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/academic` | `src/components/academic/section-class-teacher-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/academic` | `src/components/academic/subject-create-wizard.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/academic` | `src/components/academic/subject-syllabus-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/announcements` | `src/components/academic-announcements/announcements-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.announcement.draft |
| Academics | `/academics/admin/assessments` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Academics | `/academics/admin/assessments` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Academics | `/academics/admin/assessments/:id` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Academics | `/academics/admin/assessments/:id` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Academics | `/academics/admin/assessments/new` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Academics | `/academics/admin/assessments/new` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Academics | `/academics/admin/attendance` | `src/components/attendance/attendance-reports-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/delivery` | `src/components/notifications/delivery-monitor.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/documents` | `src/components/academic-document-compliance/requirements-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/documents` | `src/components/academic-document-compliance/review-submission-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/documents` | `src/components/academic-document-compliance/tracker-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/documents` | `src/components/academic-documents/documents-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/email` | `src/components/notifications/email-policy-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/faculty` | `src/components/people/people-forms.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/faculty` | `src/components/people/people-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/faculty/import` | `src/components/people/import-workspace.tsx` | D | Batch import submit | no | exclude_irreversible | EXCLUDED: bulk import |
| Academics | `/academics/admin/marks/:assessmentId` | `src/components/academic-marks/marks-workspace-view.tsx` | B | Server DRAFT persistence | yes | wire_useFormDraft | academics.marks.grid |
| Academics | `/academics/admin/marks/reports` | `src/components/academic-marks/marks-reports-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/pending-mappings` | `src/components/academic-mapping/apply-pending-button.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/people` | `src/components/people/people-forms.tsx` (Student/faculty create-edit) | C | Modal explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/companies` | `src/components/placement/company-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/companies` | `src/components/placement/company-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/companies` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/drives` | `src/components/placement/drive-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | placements.drive.draft |
| Academics | `/academics/admin/placement/drives` | `src/components/placement/drive-workspace.tsx` | B | Server DRAFT persistence | no | wire_useFormDraft | placements.drive.draft |
| Academics | `/academics/admin/placement/drives` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/drives/:driveId/attendance` | `src/components/placement/attendance-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/drives/:driveId/attendance` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/drives/:driveId/eligibility` | `src/components/placement/eligibility-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/drives/:driveId/eligibility` | `src/components/placement/eligibility-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/drives/:driveId/eligibility` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/placement/drives/:driveId/registrations` | `src/components/placement/registration-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/scopes` | `src/components/academic/academics-staff-invite-wizard.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/scopes` | `src/components/academic/academics-staff-invite-wizard.tsx` (Wizard) | D | Staff invite explicit send | no | keep_explicit_submit | — |
| Academics | `/academics/admin/scopes` | `src/components/academic/academics-team-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/students` | `src/components/people/people-forms.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/students` | `src/components/people/people-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/students/:id` | `src/components/academic/transfer-campus-modal.tsx` | D | Explicit high-risk action | no | exclude_irreversible | EXCLUDED: irreversible |
| Academics | `/academics/admin/students/:id/academic` | `src/components/academic-mapping/placement-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/students/handover` | `src/components/academic/academics-admissions-handover-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Academics | `/academics/admin/students/import` | `src/components/people/import-workspace.tsx` | D | Batch import submit | no | exclude_irreversible | EXCLUDED: bulk import |
| Academics | `/academics/admin/students/transfers` | `src/components/academic/campus-transfer-setup-modal.tsx` | D | Explicit high-risk action | no | exclude_irreversible | EXCLUDED: irreversible |
| Academics | `/academics/admin/timetable` | `src/components/timetable/manager-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.timetable.weekly |
| Academics | `/academics/admin/timetable` | `src/components/timetable/timetable-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.timetable.weekly |
| Academics | `/academics/admin/timetable` | `src/components/timetable/weekly-draft-editor.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.timetable.weekly |
| Academics | `/academics/admin/timetable` | `src/components/timetable/weekly-draft-editor.tsx` (Inside TimetableManagerWorkspace) | B | Weekly draft batch persistence | no | wire_useFormDraft | academics.timetable.weekly |
| Academics | `/academics/login` | `src/components/auth/login-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Admissions | `/admissions/applicants/:applicantId` | `src/components/admissions/applicant-assessment-monitoring-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/applicants/:applicantId` | `src/components/admissions/assessment-monitoring-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/applications` | `src/components/admissions/applications-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/admission-cancellation-form.tsx` | D | Explicit high-risk action | no | exclude_irreversible | EXCLUDED: irreversible |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-admission-panel.tsx` (Admission confirmation) | D | Explicit confirm / issue | no | exclude_irreversible | EXCLUDED: admission confirmation |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-assessment-panel.tsx` (Assessment assignment) | D | Explicit server transitions | no | keep_explicit_submit | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-counsellor-panel.tsx` (Counsellor discussion) | B | Manual save discussion notes | no | wire_useFormDraft | admissions.counsellor.discussion |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-detail.tsx` (Application profile edit) | C | Manual save applicant fields | no | wire_useFormDraft | admissions.application.draft |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-documents-panel.tsx` (Documents checklist) | D | Per-upload explicit submit | no | exclude_irreversible | EXCLUDED: document upload irreversible |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-eligibility-panel.tsx` (Eligibility review) | B | Server action DRAFT on Save | no | wire_useFormDraft | admissions.application.draft |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-fee-panel.tsx` (Fee discussion) | B | Manual fee discussion save | no | wire_useFormDraft | admissions.fee.discussion |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-interview-panel.tsx` (Interview scheduling) | B | Manual save + evaluation DRAFT server | no | wire_useFormDraft | admissions.interview.evaluation |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-met-panel.tsx` (MET assignment) | D | Explicit publish/assign | no | keep_explicit_submit | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-offer-panel.tsx` (Offer draft) | B | updateDraftOffer server DRAFT | no | wire_useFormDraft | admissions.offer.draft |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-r1-progression-panel.tsx` (R1 progression decision) | D | Explicit decision submit | no | keep_explicit_submit | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-selection-panel.tsx` (Programme selection) | D | Explicit selection confirm | no | keep_explicit_submit | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-stage-administration-panel.tsx` (Stage administration) | D | Explicit stage transitions | no | keep_explicit_submit | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/application-student-handover-panel.tsx` (Academic handover) | D | Explicit handover submit | no | keep_explicit_submit | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/assessment-monitoring-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/source-attribution-panel.tsx` (Inside application detail) | C | Source attribution edit | no | dirty_guard_only | — |
| Admissions | `/admissions/applications/:applicationId` | `src/components/admissions/student-email-composer.tsx` (Stage email composer) | D | Explicit send | no | exclude_irreversible | EXCLUDED: outbound email |
| Admissions | `/admissions/applications/forms` | `src/components/admissions/application-forms-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/applications/forms/:formId` | `src/components/admissions/application-form-editor.tsx` | B | updateFormDraftAction + manual publish | yes | wire_useFormDraft | admissions.communication.template |
| Admissions | `/admissions/applications/import` | `src/components/admissions/application-import-workspace.tsx` | D | Batch import submit | no | exclude_irreversible | EXCLUDED: bulk import |
| Admissions | `/admissions/applications/intake-inbox` | `src/components/admissions/application-intake-inbox.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/applications/met-tests` | `src/components/admissions/met-tests-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/applications/met-tests/:testId` | `src/components/admissions/met-test-editor.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | — |
| Admissions | `/admissions/assessments` | `src/components/admissions/assessment-center-workspace.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | — |
| Admissions | `/admissions/assessments` | `src/components/admissions/assessment-monitoring-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/assessments/attempts/:attemptId` | `src/components/admissions/assessment-evaluation-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/assessments/attempts/:attemptId` | `src/components/admissions/assessment-monitoring-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/automation/channels` | `src/components/admissions/automation/channels-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/automation/diagnostics` | `src/components/admissions/automation/email-diagnostics-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/automation/operations` | `src/components/admissions/automation/operations-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/automation/rules` | `src/components/admissions/automation/rules-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/automation/templates` | `src/components/admissions/automation/templates-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/calls` | `src/components/admissions/calls-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/confirmed` | `src/components/admissions/confirmed-admissions-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/confirmed/:confirmationId` | `src/components/academic/transfer-campus-modal.tsx` | D | Explicit high-risk action | no | exclude_irreversible | EXCLUDED: irreversible |
| Admissions | `/admissions/confirmed/:confirmationId` | `src/components/admissions/admission-cancellation-form.tsx` | D | Explicit high-risk action | no | exclude_irreversible | EXCLUDED: irreversible |
| Admissions | `/admissions/confirmed/:confirmationId` | `src/components/admissions/admission-transfer-panel.tsx` | D | Transfer explicit | no | exclude_irreversible | EXCLUDED: irreversible |
| Admissions | `/admissions/confirmed/:confirmationId` | `src/components/admissions/application-student-handover-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/counselling` | `src/components/admissions/counselling-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/dashboard` | `src/components/admissions/command-center-filters-panel.tsx` (Not persisted workflow) | E | Filter state (session only) | no | already_ok | — |
| Admissions | `/admissions/dashboard` | `src/components/admissions/command-center.tsx` | E | Read-only KPI drilldowns | no | already_ok | — |
| Admissions | `/admissions/deletion-requests` | `src/components/admissions/deletion-requests-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/duplicates` | `src/components/admissions/duplicate-inbox-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/fees` | `src/components/admissions/fee-discussion-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/imports` | `src/components/admissions/lead-imports-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/imports/:batchId` | `src/components/admissions/lead-import-batch-detail.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/integrations/:provider` | `src/components/admissions/integration-connection-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/integrations/:provider` | `src/components/admissions/integration-detail-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/integrations/history` | `src/components/admissions/intake-history-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/integrations/vendors` | `src/components/admissions/vendors-admin-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/interviews/:interviewId` | `src/components/admissions/interview-detail-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/leads` | `src/components/admissions/lead-assign-dialog.tsx` (Modal) | D | Bulk assign explicit | no | keep_explicit_submit | — |
| Admissions | `/admissions/leads` | `src/components/admissions/lead-workspace-drawer.tsx` (Drawer on leads list) | C | Quick desk edits | no | dirty_guard_only | — |
| Admissions | `/admissions/leads` | `src/components/admissions/leads-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/leads` | `src/components/admissions/new-lead-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | EXCLUDED: lead.create |
| Admissions | `/admissions/leads` | `src/components/admissions/student-email-composer.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/leads/:leadId` | `src/components/admissions/lead-crm-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/leads/:leadId` | `src/components/admissions/lead-detail.tsx` | C | Lead profile field saves | no | dirty_guard_only | EXCLUDED: lead.create |
| Admissions | `/admissions/leads/:leadId` | `src/components/admissions/student-email-composer.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/login` | `src/components/auth/login-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Admissions | `/admissions/offers` | `src/components/admissions/offers-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | placements.offer.draft |
| Admissions | `/admissions/queues/assessments` | `src/components/admissions/operational-queue-workspace.tsx` (queue=assessments) | E | Queue navigation | no | already_ok | — |
| Admissions | `/admissions/queues/documents` | `src/components/admissions/operational-queue-workspace.tsx` (queue=documents) | E | Queue navigation | no | already_ok | — |
| Admissions | `/admissions/queues/eligibility` | `src/components/admissions/operational-queue-workspace.tsx` (queue=eligibility) | E | Queue navigation — no field editor | no | already_ok | — |
| Admissions | `/admissions/reports` | `src/components/admissions/reports-workspace.tsx` | E | Report filters + export | no | already_ok | — |
| Admissions | `/admissions/reports/vendors` | `src/components/admissions/vendor-performance-export.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/reports/vendors` | `src/components/vendor-portal/date-filter.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/selected` | `src/components/admissions/selected-students-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/academic-handover-mapping-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/awarding-universities-setup-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/documents-setup-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/eligibility-assessment-setup-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/interview-setup-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/lead-assignment-setup-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/lead-sources-setup-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/offering-universities-setup-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings` | `src/components/admissions/setup-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/settings/communication-permissions` | `src/components/admissions/staff-communication-permissions.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/team` | `src/components/admissions/team-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Admissions | `/admissions/work` | `src/components/admissions/crm-work-queue-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Auth | `/academics/login` | `src/components/auth/module-login-page.tsx` | D | Smart login form submit | no | keep_explicit_submit | — |
| Auth | `/admissions/login` | `src/components/auth/module-login-page.tsx` | D | Smart login form submit | no | keep_explicit_submit | — |
| Auth | `/forgot-password` | `src/components/auth/forgot-password-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Auth | `/login` | `src/components/auth/login-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Auth | `/login` | `src/components/auth/module-login-page.tsx` (Also used at module login routes) | D | Smart login form submit | no | keep_explicit_submit | — |
| Auth | `/placements/login` | `src/components/auth/module-login-page.tsx` | D | Smart login form submit | no | keep_explicit_submit | — |
| Auth | `/reset-password` | `src/components/auth/reset-password-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Auth | `/super-admin/login` | `src/components/auth/module-login-page.tsx` | D | Smart login form submit | no | keep_explicit_submit | — |
| Coordinator | `/coordinator/announcements` | `src/components/academic-announcements/announcements-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.announcement.draft |
| Coordinator | `/coordinator/assessments` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Coordinator | `/coordinator/assessments` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Coordinator | `/coordinator/assessments/:id` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Coordinator | `/coordinator/assessments/:id` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Coordinator | `/coordinator/assessments/new` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Coordinator | `/coordinator/assessments/new` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Coordinator | `/coordinator/attendance` | `src/components/attendance/attendance-reports-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/attendance` | `src/components/attendance/coordinator-attendance-corrections-queue.tsx` | D | Approve/reject corrections | no | exclude_irreversible | EXCLUDED: attendance.approve |
| Coordinator | `/coordinator/attendance` | `src/components/attendance/coordinator-attendance-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/documents` | `src/components/academic-document-compliance/requirements-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/documents` | `src/components/academic-document-compliance/review-submission-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/documents` | `src/components/academic-document-compliance/tracker-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/documents` | `src/components/academic-documents/documents-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/marks/:assessmentId` | `src/components/academic-marks/marks-workspace-view.tsx` | B | Server DRAFT persistence | yes | wire_useFormDraft | academics.marks.grid |
| Coordinator | `/coordinator/marks/reports` | `src/components/academic-marks/marks-reports-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/students/:id` | `src/components/academic-mapping/placement-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Coordinator | `/coordinator/timetable` | `src/components/timetable/manager-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.timetable.weekly |
| Coordinator | `/coordinator/timetable` | `src/components/timetable/timetable-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.timetable.weekly |
| Coordinator | `/coordinator/timetable` | `src/components/timetable/weekly-draft-editor.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.timetable.weekly |
| Faculty | `/faculty/announcements` | `src/components/academic-announcements/announcements-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.announcement.draft |
| Faculty | `/faculty/assessments` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Faculty | `/faculty/assessments` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Faculty | `/faculty/assessments/:id` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Faculty | `/faculty/assessments/:id` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Faculty | `/faculty/assessments/new` | `src/components/academic-assessments/academic-assessment-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.assessment.questions |
| Faculty | `/faculty/assessments/new` | `src/components/academic-assessments/academic-question-builder.tsx` | B | Manual save + dirty guard | yes | dirty_guard_only | academics.assessment.questions |
| Faculty | `/faculty/attendance` | `src/components/attendance/faculty-attendance-landing.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Faculty | `/faculty/attendance/session/:sessionId` | `src/components/attendance/faculty-attendance-correction-dialog.tsx` (Modal) | D | Correction request submit | no | exclude_irreversible | EXCLUDED: attendance.approve |
| Faculty | `/faculty/attendance/session/:sessionId` | `src/components/attendance/faculty-attendance-marking-workspace.tsx` | B | Server DRAFT persistence | yes | wire_useFormDraft | academics.attendance.roster |
| Faculty | `/faculty/attendance/session/:sessionId` | `src/components/attendance/faculty-attendance-marking-workspace.tsx` (Pilot dirty guard) | B | saveAttendanceDraftAction; submitAttendanceAction | yes | wire_useFormDraft | academics.attendance.roster |
| Faculty | `/faculty/attendance/session/:sessionId` | `src/components/attendance/faculty-class-not-conducted-dialog.tsx` (Modal) | D | Mark not conducted | no | keep_explicit_submit | — |
| Faculty | `/faculty/documents` | `src/components/academic-documents/documents-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Faculty | `/faculty/marks/:assessmentId` | `src/components/academic-marks/marks-workspace-view.tsx` | B | Server DRAFT persistence | yes | wire_useFormDraft | academics.marks.grid |
| Faculty | `/faculty/marks/reports` | `src/components/academic-marks/marks-reports-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/companies` | `src/components/placement/company-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/companies` | `src/components/placement/company-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/companies` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/companies/:companyId` | `src/components/placement/company-form.tsx` (May render via profile view) | C | Company profile edit | no | dirty_guard_only | — |
| Placements | `/placements/coordinator` | `src/components/placement/placement-role-summaries.tsx` | E | Navigation hub | no | already_ok | — |
| Placements | `/placements/drives` | `src/components/placement/drive-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | placements.drive.draft |
| Placements | `/placements/drives` | `src/components/placement/drive-workspace.tsx` | B | Server DRAFT persistence | no | wire_useFormDraft | placements.drive.draft |
| Placements | `/placements/drives` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId` | `src/components/placement/drive-form.tsx` (Overview edit) | B | updateDraftPlacementDrive | no | wire_useFormDraft | placements.drive.draft |
| Placements | `/placements/drives/:driveId/assessments` | `src/components/placement/assessment-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/assessments` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/attendance` | `src/components/placement/attendance-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/attendance` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/eligibility` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/eligibility` | `src/components/placement/qualification-candidate-pool.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/final-selection` | `src/components/placement/final-selection-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/final-selection` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/interviews` | `src/components/placement/interview-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/interviews` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/joining` | `src/components/placement/joinings-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/joining` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/offers` | `src/components/placement/offers-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | placements.offer.draft |
| Placements | `/placements/drives/:driveId/offers` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/registrations` | `src/components/placement/drive-students-panel.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/registrations` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/selection-stages` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/drives/:driveId/selection-stages` | `src/components/placement/selection-stage-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/hiring-journey` | `src/components/placement/hiring-journey-board.tsx` | C | Kanban status updates | no | dirty_guard_only | — |
| Placements | `/placements/login` | `src/components/auth/login-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Placements | `/placements/my-drives/:driveId` | `src/components/placement/student-opportunity-detail-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/my-drives/:driveId` | `src/components/placement/student-opportunity-detail-workspace.tsx` (Student journey) | D | Student register / opt-in | no | keep_explicit_submit | EXCLUDED: placement.publish |
| Placements | `/placements/my-offers` | `src/components/placement/student-my-offers-workspace.tsx` (Student) | D | Offer accept/decline | no | exclude_irreversible | EXCLUDED: placement.publish |
| Placements | `/placements/offers` | `src/components/placement/offers-joining-simplified-workspace.tsx` | B | Server DRAFT persistence | yes | wire_useFormDraft | placements.offer.draft |
| Placements | `/placements/offers` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/reports` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/reports` | `src/components/placement/reports-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/student-data` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/student-data` | `src/components/placement/placement-student-data-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/team` | `src/components/placement/placement-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Placements | `/placements/team` | `src/components/placement/placement-team-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Public token | `/apply/:token` | `src/components/admissions/student-apply-workspace.tsx` | B | Application answers DRAFT + explicit submit | no | wire_useFormDraft | admissions.application.draft |
| Public token | `/documents/:token` | `src/components/admissions/document-upload-portal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Public token | `/forms/:slug` | `src/components/admissions/public-admission-form.tsx` | B | Application answers DRAFT + explicit submit | no | wire_useFormDraft | admissions.application.draft |
| Public token | `/met/:token` | `src/components/admissions/met-runner.tsx` | A | Per-question debounced autosave | yes | already_ok | EXCLUDED: exam.submission |
| Settings | `/*` | `src/components/layout/campus-selector.tsx` (Shell chrome — all protected modules) | D | Campus context switch | no | keep_explicit_submit | — |
| Student | `/student/announcements` | `src/components/academic-announcements/announcements-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | academics.announcement.draft |
| Student | `/student/assessments` | `src/components/academic-assessments/student-assessment-views.tsx` (List) | E | Assessment list read-only | no | already_ok | — |
| Student | `/student/assessments/:id` | `src/components/academic-assessments/student-assessment-views.tsx` (Student take flow) | D | Start attempt / finalize | no | exclude_irreversible | EXCLUDED: exam.submission |
| Student | `/student/documents` | `src/components/academic-document-compliance/student-compliance-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Student | `/student/documents` | `src/components/academic-document-compliance/upload-submission-modal.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Student | `/student/documents` | `src/components/academic-documents/documents-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Student | `/student/profile` | `src/components/people/student-self-profile-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Student | `/student/results` | `src/components/academic-marks/student-results-views.tsx` | E | Published results read-only | no | already_ok | EXCLUDED: marks.finalize |
| Super Admin | `/super-admin/admins` | `src/components/super-admin/module-admins-workspace.tsx` | C | Module admin grants | no | dirty_guard_only | — |
| Super Admin | `/super-admin/audit` | `src/components/super-admin/audit-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Super Admin | `/super-admin/data-protection/disaster-recovery` | `src/components/super-admin/data-protection-dr-center-workspace.tsx` | E | Runbook display + drill actions | no | keep_explicit_submit | — |
| Super Admin | `/super-admin/data-protection/documents` | `src/components/super-admin/data-protection-documents-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Super Admin | `/super-admin/data-protection/requests` | `src/components/super-admin/data-protection-requests-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Super Admin | `/super-admin/data-protection/retention` | `src/components/super-admin/data-protection-retention-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Super Admin | `/super-admin/data-protection/trash` | `src/components/super-admin/data-protection-trash-workspace.tsx` | D | Explicit high-risk action | no | exclude_irreversible | EXCLUDED: irreversible |
| Super Admin | `/super-admin/data/academics` | `src/components/super-admin/platform-data-workspace.tsx` (Academics scope) | D | Scoped data export/delete | no | exclude_irreversible | EXCLUDED: irreversible |
| Super Admin | `/super-admin/data/admissions` | `src/components/super-admin/platform-data-workspace.tsx` (Admissions scope) | D | Scoped data export/delete | no | exclude_irreversible | EXCLUDED: irreversible |
| Super Admin | `/super-admin/data/placements` | `src/components/super-admin/platform-data-workspace.tsx` (Placements scope) | D | Scoped data export/delete | no | exclude_irreversible | EXCLUDED: irreversible |
| Super Admin | `/super-admin/deleted-leads` | `src/app/(protected)/super-admin/deleted-leads/page.tsx` (No form surface) | E | Redirect only → data-protection/trash | no | already_ok | — |
| Super Admin | `/super-admin/hr` | `src/components/super-admin/hr-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Super Admin | `/super-admin/hr` | `src/components/super-admin/hr-workspace.tsx` (Partial module) | E | HR stub — no payroll forms | no | already_ok | EXCLUDED: payroll.run |
| Super Admin | `/super-admin/login` | `src/components/auth/login-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Super Admin | `/super-admin/module-access` | `src/components/super-admin/module-access-workspace.tsx` | C | Module access toggles | no | dirty_guard_only | — |
| Super Admin | `/super-admin/organization` | `src/components/super-admin/campuses-workspace.tsx` (Tab) | C | Campus configuration | no | wire_useFormDraft | super_admin.campus.settings |
| Super Admin | `/super-admin/organization` | `src/components/super-admin/organization-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Super Admin | `/super-admin/roles` | `src/components/super-admin/modules-workspace.tsx` | C | Module enable flags | no | dirty_guard_only | — |
| Super Admin | `/super-admin/roles` | `src/components/super-admin/permissions-workspace.tsx` | E | Read-only permissions matrix | no | already_ok | — |
| Super Admin | `/super-admin/roles` | `src/components/super-admin/roles-workspace.tsx` | E | Read-only role catalogue | no | already_ok | — |
| Super Admin | `/super-admin/storage` | `src/components/super-admin/platform-storage-workspace.tsx` | D | Storage purge / lifecycle | no | exclude_irreversible | EXCLUDED: irreversible |
| Super Admin | `/super-admin/users` | `src/components/super-admin/invite-user-wizard.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Super Admin | `/super-admin/users` | `src/components/super-admin/invite-user-wizard.tsx` (Modal wizard) | D | Invite user send | no | keep_explicit_submit | — |
| Super Admin | `/super-admin/users` | `src/components/super-admin/users-workspace.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Vendor | `/vendor/dashboard` | `src/components/vendor-portal/date-filter.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Vendor | `/vendor/duplicates` | `src/components/vendor-portal/date-filter.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Vendor | `/vendor/forgot-password` | `src/components/vendor-portal/vendor-forgot-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Vendor | `/vendor/import` | `src/components/vendor-portal/import-form.tsx` | D | Batch import submit | no | exclude_irreversible | EXCLUDED: bulk import |
| Vendor | `/vendor/leads` | `src/components/vendor-portal/date-filter.tsx` | C | Manual explicit submit | no | dirty_guard_only | — |
| Vendor | `/vendor/leads/:receiptId` | `src/components/vendor-portal/submit-lead-form.tsx` (Receipt detail) | C | Lead amend (if permitted) | no | dirty_guard_only | EXCLUDED: lead.create |
| Vendor | `/vendor/leads/new` | `src/components/vendor-portal/submit-lead-form.tsx` | C | Manual explicit submit | no | dirty_guard_only | EXCLUDED: lead.create |
| Vendor | `/vendor/login` | `src/components/vendor-portal/vendor-login-form.tsx` | D | Auth submit (Supabase) | no | keep_explicit_submit | — |
| Vendor | `/vendor/profile` | `src/components/vendor/vendor-profile-form.tsx` | C | Profile explicit save | no | wire_useFormDraft | vendor.profile |

---

## FormDraftDomain catalogue (authoritative)

From `src/lib/drafts/types.ts`:

export const FORM_DRAFT_DOMAINS = [
  "admissions.application.draft",
  "admissions.counsellor.discussion",
  "admissions.fee.discussion",
  "admissions.offer.draft",
  "admissions.interview.evaluation",
  "admissions.communication.template",
  "academics.marks.grid",
  "academics.attendance.roster",
  "academics.timetable.weekly",
  "academics.announcement.draft",
  "academics.assessment.questions",
  "placements.drive.draft",
  "placements.offer.draft",
  "super_admin.campus.settings",
  "vendor.profile",
] as const;

### Irreversible exclusions

export const FORM_DRAFT_EXCLUSIONS = [
  {
    domain: "exam.submission",
    reason: "Irreversible assessment attempt finalize; MET already has dedicated answer autosave.",
  },
  {
    domain: "marks.finalize",
    reason: "Explicit submit / lock / publish with server status gates.",
  },
  {
    domain: "attendance.approve",
    reason: "Explicit submit and correction approval workflows.",
  },
  {
    domain: "payment.capture",
    reason: "Financial confirmation must be user-initiated.",
  },
  {
    domain: "payroll.run",
    reason: "Payroll UI not implemented; runs must be explicit.",
  },
  {
    domain: "placement.publish",
    reason: "Drive / offer / selection publish uses expectedStatus state machine.",
  },
  {
    domain: "lead.create",
    reason: "One-shot create with duplicate checks; no partial lead draft table yet.",
  },
] as const;

## Notes

- Rows discovered via page → component import graph plus nested panel/form/modal components.
- Admissions `/admissions/applications/:applicationId` panels are enumerated explicitly (one row per workflow panel).
- Filter-only panels and pure read-only queues are omitted unless they expose a save action.
- HR: only `/super-admin/hr` workspace; payroll forms not implemented.
- Shared `useFormDraft` wiring is gated by `ISSM_FORM_DRAFTS_ENABLED` (currently pilots: marks grid, faculty attendance roster).
- Class B/C assignments follow server DRAFT tables, `beforeunload`, and Batch-1 platform audit (`docs/audits/platform-session-resilience-20261114.md`).
- Re-run: `node scripts/audit-form-inventory.mjs`.
