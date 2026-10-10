"use server";

import { revalidatePath } from "next/cache";
import {
  coerceImportMatrix,
  parseCsvText,
  parseImportMatrix,
  type ImportRowInput,
} from "@/lib/admissions/application-import";
import { canonicalIntakeMobile, normalizeIntakeEmail } from "@/lib/admissions/lead-intake-helpers";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import type { OfferingResolution } from "@/lib/admissions/offering-resolution";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  processAdmissionApplicationIntake,
  saveAdmissionApplicationIntakeReceipt,
} from "@/server/services/admissions/application-intake";
import { retryApplicationIntakeReceipt } from "@/server/services/admissions/application-intake-inbox";
import { resolveOfferingForInstitution } from "@/server/services/admissions/application-offering-resolver";

export type AdmissionsIntakeActionResult =
  | { ok: true; message: string; applicationId?: string; applicationNumber?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export type ApplicationCsvImportRowResult = {
  rowNumber: number;
  status: "READY" | "EXISTING_APPLICATION" | "NEEDS_REVIEW" | "INVALID";
  reason?: string | null;
  applicationId?: string | null;
  applicationNumber?: string | null;
};

export type ApplicationCsvImportResult = {
  ok: boolean;
  message: string;
  rows: ApplicationCsvImportRowResult[];
  batchId?: string | null;
};

const APPLICATIONS_PATH = "/admissions/applications";
const INTAKE_INBOX_PATH = "/admissions/applications/intake-inbox";
const MAX_CSV_TEXT_CHARS = 2_000_000;
const MAX_STORED_ROW_RESULTS = 200;

function mapIntakeOutcome(
  outcome: string,
  reason: string | null,
): ApplicationCsvImportRowResult["status"] {
  if (reason === "MISSING_EMAIL" && outcome !== "INVALID") return "NEEDS_REVIEW";
  if (outcome === "CREATED" || outcome === "SUBMITTED") return "READY";
  if (outcome === "EXISTING_APPLICATION" || outcome === "DUPLICATE") return "EXISTING_APPLICATION";
  if (outcome === "INVALID") return "INVALID";
  return "NEEDS_REVIEW";
}

export async function createManualApplicationIntakeAction(
  formData: FormData,
): Promise<AdmissionsIntakeActionResult> {
  try {
    const ctx = await requireAdmissionsApplicationsWriter();
    const payload = admissionsFormPayload(formData);
    const institutionId = ctx.session.user.institution_id;
    const submit = String(formData.get("submit") ?? payload.submit ?? "false") === "true";

    const result = await processAdmissionApplicationIntake({
      institutionId,
      channel: "STAFF_MANUAL",
      firstName: String(payload.firstName ?? payload.first_name ?? "").trim(),
      lastName: String(payload.lastName ?? payload.last_name ?? "").trim(),
      middleName: String(payload.middleName ?? payload.middle_name ?? "").trim() || null,
      email: String(payload.email ?? "").trim() || null,
      mobile: String(payload.mobile ?? "").trim(),
      dateOfBirth: String(payload.dateOfBirth ?? payload.date_of_birth ?? "").trim() || null,
      admissionProgramOfferingId: String(
        payload.admissionProgramOfferingId ?? payload.offering_id ?? "",
      ).trim(),
      awardingUniversityId:
        String(payload.awardingUniversityId ?? payload.awarding_university_id ?? "").trim() ||
        null,
      applicantId: String(payload.applicantId ?? "").trim() || null,
      applicationId: String(payload.applicationId ?? "").trim() || null,
      submit,
      actorUserId: ctx.session.user.id,
      payload: payload as Record<string, unknown>,
    });

    if (result.outcome === "INVALID") {
      return {
        ok: false,
        message: result.reason ?? "Unable to create application from submitted data.",
      };
    }

    revalidatePath(APPLICATIONS_PATH);
    revalidatePath("/admissions/dashboard");
    if (result.applicationId) {
      revalidatePath(`${APPLICATIONS_PATH}/${result.applicationId}`);
    }

    return {
      ok: true,
      message: submit ? "Application submitted." : "Draft application saved.",
      applicationId: result.applicationId ?? undefined,
      applicationNumber: result.applicationNumber ?? undefined,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("createManualApplicationIntakeAction failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

/**
 * Bulk application import (CSV text or XLSX first-sheet matrix parsed in the browser).
 * Form fields: fileName, fileFormat (CSV | XLSX), csvText | rowsJson, submit.
 */
export async function importApplicationsAction(
  formData: FormData,
): Promise<ApplicationCsvImportResult> {
  let batchId: string | null = null;
  try {
    const ctx = await requireAdmissionsApplicationsWriter();
    const institutionId = ctx.session.user.institution_id;
    const submit = String(formData.get("submit") ?? "true") === "true";
    const fileName = String(formData.get("fileName") ?? "import").trim().slice(0, 200) || "import";
    const fileFormat = String(formData.get("fileFormat") ?? "CSV").toUpperCase() === "XLSX"
      ? "XLSX"
      : "CSV";

    let matrix: string[][] | null = null;
    const rowsJson = String(formData.get("rowsJson") ?? "");
    if (rowsJson.trim()) {
      if (rowsJson.length > MAX_CSV_TEXT_CHARS) {
        return { ok: false, message: "The file is too large to import.", rows: [] };
      }
      try {
        matrix = coerceImportMatrix(JSON.parse(rowsJson));
      } catch {
        matrix = null;
      }
      if (!matrix) {
        return { ok: false, message: "The spreadsheet data could not be read.", rows: [] };
      }
    } else {
      const csvText = String(formData.get("csvText") ?? formData.get("csv") ?? "");
      if (!csvText.trim()) {
        return { ok: false, message: "File content is required.", rows: [] };
      }
      if (csvText.length > MAX_CSV_TEXT_CHARS) {
        return { ok: false, message: "The file is too large to import.", rows: [] };
      }
      matrix = parseCsvText(csvText);
    }

    const parsed = parseImportMatrix(matrix);
    if (!parsed.ok) return { ok: false, message: parsed.message, rows: [] };

    const service = createServiceRoleClient();
    const { data: batch } = await service
      .from("admission_application_import_batches")
      .insert({
        institution_id: institutionId,
        file_name: fileName,
        file_format: fileFormat,
        uploaded_by: ctx.session.user.id,
        total_rows: parsed.rows.length,
        status: "PROCESSING",
      })
      .select("id")
      .maybeSingle();
    batchId = (batch?.id as string | undefined) ?? null;

    const resolutionCache = new Map<string, Promise<OfferingResolution>>();
    const resolveOffering = (row: ImportRowInput) => {
      const key = [row.offeringId, row.offeringCode, row.programmeCode].join("\u0000");
      let pending = resolutionCache.get(key);
      if (!pending) {
        pending = resolveOfferingForInstitution({
          institutionId,
          reference: {
            offeringId: row.offeringId,
            offeringCode: row.offeringCode,
            programmeCode: row.programmeCode,
          },
        });
        resolutionCache.set(key, pending);
      }
      return pending;
    };

    const rows: ApplicationCsvImportRowResult[] = [];

    for (const row of parsed.rows) {
      const { rowNumber } = row;
      try {
        const mobile = canonicalIntakeMobile(row.mobile);
        const email = normalizeIntakeEmail(row.email);
        if (!row.firstName || !row.lastName || !mobile) {
          rows.push({ rowNumber, status: "INVALID", reason: "MISSING_IDENTITY" });
          continue;
        }

        const resolution = await resolveOffering(row);
        const idempotencyKey = batchId
          ? `bulk-import:${batchId}:${rowNumber}`
          : `bulk-import:${institutionId}:${rowNumber}:${mobile}:${row.offeringId || row.offeringCode || row.programmeCode}`;

        if (!resolution.ok) {
          if (resolution.result === "INVALID") {
            rows.push({ rowNumber, status: "INVALID", reason: resolution.reason });
            continue;
          }
          await saveAdmissionApplicationIntakeReceipt({
            institutionId,
            channel: "BULK_IMPORT",
            idempotencyKey,
            payload: {
              rowNumber,
              batchId,
              _normalized: {
                firstName: row.firstName,
                lastName: row.lastName,
                mobile,
                email,
                offeringId: row.offeringId || null,
                offeringCode: row.offeringCode || null,
                programmeCode: row.programmeCode || null,
              },
            },
            result: resolution.result,
            reason: resolution.reason,
          });
          rows.push({
            rowNumber,
            status: "NEEDS_REVIEW",
            reason: `${resolution.result}:${resolution.reason}`,
          });
          continue;
        }

        const result = await processAdmissionApplicationIntake({
          institutionId,
          channel: "BULK_IMPORT",
          firstName: row.firstName,
          lastName: row.lastName,
          email,
          mobile,
          admissionProgramOfferingId: resolution.offeringId,
          idempotencyKey,
          payload: {
            rowNumber,
            batchId,
            firstName: row.firstName,
            lastName: row.lastName,
            mobile,
            email,
            offeringId: resolution.offeringId,
            offeringCode: row.offeringCode || null,
            programmeCode: row.programmeCode || null,
          },
          submit,
          actorUserId: ctx.session.user.id,
          allowMissingEmail: true,
        });

        rows.push({
          rowNumber,
          status: mapIntakeOutcome(result.outcome, result.reason),
          reason: result.reason,
          applicationId: result.applicationId,
          applicationNumber: result.applicationNumber,
        });
      } catch {
        rows.push({ rowNumber, status: "INVALID", reason: "PROCESSING_FAILED" });
      }
    }

    const count = (status: ApplicationCsvImportRowResult["status"]) =>
      rows.filter((r) => r.status === status).length;
    const createdCount = count("READY");
    const existingCount = count("EXISTING_APPLICATION");
    const needsReviewCount = count("NEEDS_REVIEW");
    const invalidCount = count("INVALID");

    if (batchId) {
      await service
        .from("admission_application_import_batches")
        .update({
          status: "COMPLETED",
          created_count: createdCount,
          existing_count: existingCount,
          needs_review_count: needsReviewCount,
          invalid_count: invalidCount,
          result_summary: {
            rows: rows
              .filter((r) => r.status !== "READY")
              .slice(0, MAX_STORED_ROW_RESULTS)
              .map((r) => ({ rowNumber: r.rowNumber, status: r.status, reason: r.reason ?? null })),
          },
          completed_at: new Date().toISOString(),
        })
        .eq("id", batchId)
        .eq("institution_id", institutionId);
    }

    revalidatePath(APPLICATIONS_PATH);
    revalidatePath(INTAKE_INBOX_PATH);
    revalidatePath("/admissions/dashboard");

    return {
      ok: invalidCount === 0,
      message:
        `Processed ${rows.length} row(s): ${createdCount} created, ${existingCount} existing, ` +
        `${needsReviewCount} need review, ${invalidCount} invalid.`,
      rows,
      batchId,
    };
  } catch (error) {
    if (batchId) {
      try {
        await createServiceRoleClient()
          .from("admission_application_import_batches")
          .update({ status: "FAILED", completed_at: new Date().toISOString() })
          .eq("id", batchId);
      } catch {
        // best effort
      }
    }
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("importApplicationsAction failed");
    }
    return { ok: false, message: safe.message, rows: [], batchId };
  }
}

/** Backwards-compatible name for CSV-only callers. */
export async function importApplicationsCsvAction(
  formData: FormData,
): Promise<ApplicationCsvImportResult> {
  return importApplicationsAction(formData);
}

export async function retryApplicationIntakeReceiptAction(
  formData: FormData,
): Promise<AdmissionsIntakeActionResult> {
  try {
    const result = await retryApplicationIntakeReceipt({
      receiptId: String(formData.get("receiptId") ?? "").trim(),
      offeringId: String(formData.get("offeringId") ?? "").trim(),
    });
    revalidatePath(INTAKE_INBOX_PATH);
    revalidatePath(APPLICATIONS_PATH);
    if (!result.ok) return { ok: false, message: result.message };
    return {
      ok: true,
      message: "Intake retried and application created.",
      applicationId: result.applicationId,
      applicationNumber: result.applicationNumber ?? undefined,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("retryApplicationIntakeReceiptAction failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
