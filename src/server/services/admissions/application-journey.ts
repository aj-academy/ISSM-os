import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  buildApplicationJourney,
  type AdmissionApplicationJourney,
} from "@/lib/admissions/application-journey";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { getApplicationConfirmationPanel } from "@/server/services/admissions/admission-confirmations";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplication } from "@/server/services/admissions/applications";
import { getApplicationAssessmentPanel } from "@/server/services/admissions/assessment-attempts";
import { getApplicationCounsellorPanel } from "@/server/services/admissions/counsellor-discussions";
import { getEligibilityReview } from "@/server/services/admissions/eligibility-reviews";
import { getApplicationFeePanel } from "@/server/services/admissions/fee-discussions";
import { getApplicationInterviewPanel } from "@/server/services/admissions/interviews";
import { getApplicationOfferPanel } from "@/server/services/admissions/offers";
import { getApplicationSelectionPanel } from "@/server/services/admissions/selection";
import { getApplicationHandoverPanel } from "@/server/services/admissions/student-handover";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

/**
 * Authoritative derived journey for an application.
 * Does not invent admission_applications.status values.
 */
export async function getApplicationJourney(
  applicationId: string,
): Promise<AdmissionApplicationJourney> {
  requireConfigured();
  await requireAdmissionsUser();

  const [
    application,
    documentChecklist,
    eligibilityDetail,
    assessmentPanel,
    interviewPanel,
    selectionPanel,
    offerPanel,
    confirmationPanel,
    handoverPanel,
    counsellorPanel,
    feePanel,
  ] = await Promise.all([
    getApplication(applicationId),
    getApplicationDocumentChecklist(applicationId),
    getEligibilityReview(applicationId),
    getApplicationAssessmentPanel(applicationId),
    getApplicationInterviewPanel(applicationId),
    getApplicationSelectionPanel(applicationId),
    getApplicationOfferPanel(applicationId),
    getApplicationConfirmationPanel(applicationId),
    getApplicationHandoverPanel(applicationId),
    getApplicationCounsellorPanel(applicationId),
    getApplicationFeePanel(applicationId),
  ]);

  if (!application) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }

  return buildApplicationJourney({
    application,
    documentCompleteness: documentChecklist.completeness,
    eligibilityDetail,
    assessmentPanel,
    interviewPanel,
    selectionPanel,
    offerPanel,
    confirmationPanel,
    handoverPanel,
    counsellorDiscussionStatus: counsellorPanel.discussion?.status ?? null,
    feeDiscussionStatus: feePanel.discussion?.status ?? null,
  });
}
