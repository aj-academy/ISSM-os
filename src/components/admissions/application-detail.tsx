"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApplicationDocumentsPanel } from "@/components/admissions/application-documents-panel";
import { ApplicationEligibilityPanel } from "@/components/admissions/application-eligibility-panel";
import { ApplicationAssessmentPanel } from "@/components/admissions/application-assessment-panel";
import { ApplicationInterviewPanel } from "@/components/admissions/application-interview-panel";
import { ApplicationSelectionPanel } from "@/components/admissions/application-selection-panel";
import { ApplicationOfferPanel } from "@/components/admissions/application-offer-panel";
import { ApplicationAdmissionPanel } from "@/components/admissions/application-admission-panel";
import { ApplicationStudentHandoverPanel } from "@/components/admissions/application-student-handover-panel";
import {
  cancelApplicationAction,
  submitApplicationAction,
  updateDraftApplicationAction,
  type AdmissionsCrmActionResult,
} from "@/server/actions/admissions-applications";
import {
  ADMISSION_APPLICATION_STATUS_LABELS,
  ADMISSION_APPLICATION_TRANSITIONS,
  admissionApplicantDisplayName,
  type AdmissionApplicationAssessmentPanel,
  type AdmissionApplicationConfirmationPanel,
  type AdmissionApplicationDetail,
  type AdmissionApplicationHandoverPanel,
  type AdmissionApplicationInterviewPanel,
  type AdmissionApplicationOfferPanel,
  type AdmissionApplicationSelectionPanel,
  type AdmissionDocumentChecklistItem,
  type AdmissionDocumentCompleteness,
  type AdmissionEligibilityReviewDetail,
} from "@/types/admissions";

type EligiblePanelMember = {
  membershipId: string;
  userId: string;
  roleCode: string;
  fullName: string;
  email: string;
};

type OfferingOption = {
  id: string;
  label: string;
};

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdmissionsApplicationDetail({
  application,
  openOfferings,
  institutionId,
  canManageApplications,
  canUploadDocuments,
  canVerifyDocuments,
  canReviewEligibility,
  canScheduleAssessments,
  canEvaluateAssessments,
  canScheduleInterviews,
  canManageInterviews,
  canManageSelection,
  canManageOffers,
  canManageConfirmations,
  documentChecklist,
  documentCompleteness,
  eligibilityDetail,
  assessmentPanel,
  interviewPanel,
  selectionPanel,
  offerPanel,
  confirmationPanel,
  handoverPanel,
  eligiblePanelMembers,
  roleLabel,
}: {
  application: AdmissionApplicationDetail;
  openOfferings: OfferingOption[];
  institutionId: string;
  canManageApplications: boolean;
  canUploadDocuments: boolean;
  canVerifyDocuments: boolean;
  canReviewEligibility: boolean;
  canScheduleAssessments: boolean;
  canEvaluateAssessments: boolean;
  canScheduleInterviews: boolean;
  canManageInterviews: boolean;
  canManageSelection: boolean;
  canManageOffers: boolean;
  canManageConfirmations: boolean;
  documentChecklist: AdmissionDocumentChecklistItem[];
  documentCompleteness: AdmissionDocumentCompleteness;
  eligibilityDetail: AdmissionEligibilityReviewDetail;
  assessmentPanel: AdmissionApplicationAssessmentPanel;
  interviewPanel: AdmissionApplicationInterviewPanel;
  selectionPanel: AdmissionApplicationSelectionPanel;
  offerPanel: AdmissionApplicationOfferPanel;
  confirmationPanel: AdmissionApplicationConfirmationPanel;
  handoverPanel: AdmissionApplicationHandoverPanel;
  eligiblePanelMembers: EligiblePanelMember[];
  roleLabel: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const allowed = ADMISSION_APPLICATION_TRANSITIONS[application.status];

  const [updateResult, updateAction, updatePending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await updateDraftApplicationAction(formData);
      if (result.ok) {
        setEditing(false);
        router.refresh();
      }
      return result;
    },
    null,
  );

  const [submitResult, submitAction, submitPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await submitApplicationAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  const [cancelResult, cancelAction, cancelPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await cancelApplicationAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-sm text-[var(--issm-muted)]">
            {application.application_number}
          </p>
          <p className="text-sm text-[var(--issm-muted)]">{roleLabel}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/admissions/applications">Back to applications</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/admissions/applicants/${application.applicant_id}`}>
              View applicant
            </Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Application</CardTitle>
          <CardDescription>
            Status: {ADMISSION_APPLICATION_STATUS_LABELS[application.status]}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm md:grid-cols-2">
          <p>
            <span className="font-semibold">Application ID:</span>{" "}
            <span className="font-mono">{application.application_number}</span>
          </p>
          <p>
            <span className="font-semibold">Status:</span>{" "}
            {ADMISSION_APPLICATION_STATUS_LABELS[application.status]}
          </p>
          <p>
            <span className="font-semibold">Created:</span> {formatDateTime(application.created_at)}
          </p>
          <p>
            <span className="font-semibold">Updated:</span> {formatDateTime(application.updated_at)}
          </p>
          <p>
            <span className="font-semibold">Submitted:</span>{" "}
            {formatDateTime(application.submitted_at)}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Applicant</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm md:grid-cols-2">
          <p>
            <span className="font-semibold">Name:</span>{" "}
            {admissionApplicantDisplayName({
              first_name: application.applicant_first_name,
              middle_name: application.applicant_middle_name,
              last_name: application.applicant_last_name,
            })}
          </p>
          <p>
            <span className="font-semibold">Email:</span> {application.applicant_email}
          </p>
          <p>
            <span className="font-semibold">Mobile:</span> {application.applicant_mobile}
          </p>
          <p>
            <span className="font-semibold">Alternate mobile:</span>{" "}
            {application.applicant_alternate_mobile ?? "—"}
          </p>
          <p>
            <span className="font-semibold">Date of birth:</span>{" "}
            {application.applicant_date_of_birth ?? "—"}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Programme</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm md:grid-cols-2">
          <p>
            <span className="font-semibold">Programme:</span> {application.programme_code} —{" "}
            {application.programme_name}
          </p>
          <p>
            <span className="font-semibold">Intake:</span> {application.intake_name}
          </p>
          <p>
            <span className="font-semibold">Cycle:</span> {application.cycle_name}
          </p>
          <p>
            <span className="font-semibold">Offering status:</span> {application.offering_status}
          </p>
        </CardContent>
      </Card>

      <ApplicationDocumentsPanel
        applicationId={application.id}
        institutionId={institutionId}
        items={documentChecklist}
        completeness={documentCompleteness}
        canUpload={canUploadDocuments}
        canVerify={canVerifyDocuments}
      />

      <ApplicationEligibilityPanel
        applicationId={application.id}
        institutionId={institutionId}
        detail={eligibilityDetail}
        canReview={canReviewEligibility}
      />

      <ApplicationAssessmentPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={assessmentPanel}
        canSchedule={canScheduleAssessments}
        canEvaluate={canEvaluateAssessments}
      />

      <ApplicationInterviewPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={interviewPanel}
        eligiblePanelMembers={eligiblePanelMembers}
        canSchedule={canScheduleInterviews}
        canManage={canManageInterviews}
      />

      <ApplicationSelectionPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={selectionPanel}
        canManage={canManageSelection}
      />

      <ApplicationOfferPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={offerPanel}
        canManage={canManageOffers}
      />

      <ApplicationAdmissionPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={confirmationPanel}
        canManage={canManageConfirmations}
      />

      <ApplicationStudentHandoverPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={handoverPanel}
        canManage={canManageConfirmations}
      />

      {canManageApplications ? (
        <Card>
          <CardHeader>
            <CardTitle>Actions</CardTitle>
            <CardDescription>
              Only transitions valid for the current status are available. Server rules enforce the
              same map.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {application.status === "DRAFT" ? (
              <>
                {!editing ? (
                  <Button type="button" variant="outline" onClick={() => setEditing(true)}>
                    Edit draft
                  </Button>
                ) : (
                  <form action={updateAction} className="space-y-3">
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="id" value={application.id} />
                    <label
                      htmlFor="admissionProgramOfferingId"
                      className="text-xs font-semibold uppercase"
                    >
                      Programme offering
                    </label>
                    <select
                      id="admissionProgramOfferingId"
                      name="admissionProgramOfferingId"
                      required
                      className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                      defaultValue={application.admission_program_offering_id}
                    >
                      {openOfferings.map((offering) => (
                        <option key={offering.id} value={offering.id}>
                          {offering.label}
                        </option>
                      ))}
                      {!openOfferings.some(
                        (offering) => offering.id === application.admission_program_offering_id,
                      ) ? (
                        <option value={application.admission_program_offering_id}>
                          Current offering (may no longer be OPEN)
                        </option>
                      ) : null}
                    </select>
                    {updateResult && !updateResult.ok ? (
                      <p className="text-sm text-red-700" role="alert">
                        {updateResult.message}
                      </p>
                    ) : null}
                    <div className="flex gap-2">
                      <Button type="submit" disabled={updatePending}>
                        {updatePending ? "Saving…" : "Save draft"}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                        Cancel edit
                      </Button>
                    </div>
                  </form>
                )}
              </>
            ) : null}

            {allowed.includes("SUBMITTED") ? (
              <form action={submitAction} className="space-y-2">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="id" value={application.id} />
                {submitResult && !submitResult.ok ? (
                  <p className="text-sm text-red-700" role="alert">
                    {submitResult.message}
                  </p>
                ) : null}
                <Button type="submit" disabled={submitPending}>
                  {submitPending ? "Submitting…" : "Submit application"}
                </Button>
              </form>
            ) : null}

            {allowed.includes("CANCELLED") ? (
              <form action={cancelAction} className="space-y-2">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="id" value={application.id} />
                {cancelResult && !cancelResult.ok ? (
                  <p className="text-sm text-red-700" role="alert">
                    {cancelResult.message}
                  </p>
                ) : null}
                <Button type="submit" variant="outline" disabled={cancelPending}>
                  {cancelPending ? "Cancelling…" : "Cancel application"}
                </Button>
              </form>
            ) : null}

            {application.status === "CANCELLED" ? (
              <p className="text-sm text-[var(--issm-muted)]">
                This application is cancelled. No further Phase 3A transitions are available.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          Your Admissions role can view this application but cannot change it.
        </p>
      )}
    </div>
  );
}
