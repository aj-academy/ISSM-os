"use server";

import { isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { AdmissionMonitoringGrantCapability } from "@/lib/admissions/assessment-monitoring";
import {
  applyAssessmentMonitoringGrant,
  getAssessmentMonitoringDossier,
  getSecureMonitoringSnapshotUrl,
  listApplicantMonitoringSummaries,
  listTestAttemptMonitoringSummaries,
  storeMetMonitoringSnapshotFromToken,
} from "@/server/services/admissions/assessment-monitoring";

function failure(error: unknown, action: string) {
  if (isAppError(error)) {
    return { ok: false as const, message: error.message, code: error.code };
  }
  logger.error(`admissions assessment monitoring ${action} failed`, {
    code: error instanceof Error ? error.name : "UNKNOWN",
  });
  return { ok: false as const, message: "Unable to load monitoring evidence.", code: "INTERNAL_ERROR" };
}

export async function getAssessmentMonitoringDossierAction(attemptId: string) {
  try {
    const dossier = await getAssessmentMonitoringDossier(attemptId);
    return { ok: true as const, dossier };
  } catch (error) {
    return failure(error, "dossier");
  }
}

export async function getSecureMonitoringSnapshotUrlAction(snapshotId: string) {
  try {
    const signed = await getSecureMonitoringSnapshotUrl(snapshotId);
    return { ok: true as const, ...signed };
  } catch (error) {
    return failure(error, "snapshot-url");
  }
}

export async function listApplicantMonitoringSummariesAction(applicantId: string) {
  try {
    const summaries = await listApplicantMonitoringSummaries(applicantId);
    return { ok: true as const, summaries };
  } catch (error) {
    return failure(error, "applicant-summaries");
  }
}

export async function listTestAttemptMonitoringSummariesAction(testId: string) {
  try {
    const attempts = await listTestAttemptMonitoringSummaries(testId);
    return { ok: true as const, attempts };
  } catch (error) {
    return failure(error, "test-attempts");
  }
}

export async function storeMetMonitoringSnapshotAction(input: {
  token: string;
  imageBase64: string;
  contentType?: string;
  consentCaptured?: boolean;
}) {
  try {
    const result = await storeMetMonitoringSnapshotFromToken({
      rawToken: input.token,
      imageBase64: input.imageBase64,
      contentType: input.contentType,
      consentCaptured: input.consentCaptured,
    });
    return { ok: true as const, ...result };
  } catch (error) {
    return failure(error, "store-snapshot");
  }
}

export async function applyAssessmentMonitoringGrantAction(input: {
  staffUserId: string;
  capability: AdmissionMonitoringGrantCapability;
  allowed: boolean;
}) {
  try {
    await applyAssessmentMonitoringGrant(input);
    return { ok: true as const };
  } catch (error) {
    return failure(error, "grant");
  }
}
