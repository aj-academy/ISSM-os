"use server";

import { revalidatePath } from "next/cache";
import { canonicalIntakeMobile } from "@/lib/admissions/lead-intake-helpers";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { processAdmissionApplicationIntake } from "@/server/services/admissions/application-intake";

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
};

const APPLICATIONS_PATH = "/admissions/applications";

function mapIntakeOutcome(
  outcome: string,
  _reason: string | null,
): ApplicationCsvImportRowResult["status"] {
  if (outcome === "CREATED" || outcome === "SUBMITTED") return "READY";
  if (outcome === "EXISTING_APPLICATION" || outcome === "DUPLICATE") return "EXISTING_APPLICATION";
  if (outcome === "INVALID") return "INVALID";
  return "NEEDS_REVIEW";
}

function parseCsv(text: string): string[][] {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.map((line) => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }
      if (ch === "," && !inQuotes) {
        cells.push(current.trim());
        current = "";
        continue;
      }
      current += ch;
    }
    cells.push(current.trim());
    return cells;
  });
}

function headerIndex(headers: string[], name: string) {
  const target = name.toLowerCase();
  return headers.findIndex((h) => h.toLowerCase().replace(/\s+/g, "_") === target);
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

export async function importApplicationsCsvAction(
  formData: FormData,
): Promise<ApplicationCsvImportResult> {
  try {
    const ctx = await requireAdmissionsApplicationsWriter();
    const institutionId = ctx.session.user.institution_id;
    const csvText = String(formData.get("csvText") ?? formData.get("csv") ?? "");
    const submit = String(formData.get("submit") ?? "true") === "true";

    if (!csvText.trim()) {
      return { ok: false, message: "CSV content is required.", rows: [] };
    }

    const matrix = parseCsv(csvText);
    if (matrix.length === 0) {
      return { ok: false, message: "CSV has no rows.", rows: [] };
    }

    const headerRow = matrix[0]!.map((h) => h.toLowerCase().replace(/\s+/g, "_"));
    const dataRows = matrix.slice(1);
    const idx = {
      first_name: headerIndex(headerRow, "first_name"),
      last_name: headerIndex(headerRow, "last_name"),
      mobile: headerIndex(headerRow, "mobile"),
      email: headerIndex(headerRow, "email"),
      offering_id: headerIndex(headerRow, "offering_id"),
    };

    if (idx.first_name < 0 || idx.last_name < 0 || idx.mobile < 0 || idx.offering_id < 0) {
      return {
        ok: false,
        message: "CSV must include headers: first_name, last_name, mobile, offering_id.",
        rows: [],
      };
    }

    const rows: ApplicationCsvImportRowResult[] = [];

    for (let i = 0; i < dataRows.length; i += 1) {
      const rowNumber = i + 2;
      const cells = dataRows[i]!;
      const firstName = (cells[idx.first_name] ?? "").trim();
      const lastName = (cells[idx.last_name] ?? "").trim();
      const mobileRaw = (cells[idx.mobile] ?? "").trim();
      const email = idx.email >= 0 ? (cells[idx.email] ?? "").trim() || null : null;
      const offeringId = (cells[idx.offering_id] ?? "").trim();

      const mobile = canonicalIntakeMobile(mobileRaw);
      if (!firstName || !lastName || !mobile) {
        rows.push({
          rowNumber,
          status: "INVALID",
          reason: "MISSING_IDENTITY",
        });
        continue;
      }
      if (!offeringId) {
        rows.push({
          rowNumber,
          status: "INVALID",
          reason: "MISSING_OFFERING",
        });
        continue;
      }
      if (!email) {
        rows.push({
          rowNumber,
          status: "NEEDS_REVIEW",
          reason: "MISSING_EMAIL",
        });
        continue;
      }

      const result = await processAdmissionApplicationIntake({
        institutionId,
        channel: "BULK_IMPORT",
        firstName,
        lastName,
        email,
        mobile,
        admissionProgramOfferingId: offeringId,
        idempotencyKey: `bulk-import:${institutionId}:${rowNumber}:${mobile}:${offeringId}`,
        payload: { rowNumber, firstName, lastName, mobile, email, offeringId },
        submit,
        actorUserId: ctx.session.user.id,
      });

      rows.push({
        rowNumber,
        status: mapIntakeOutcome(result.outcome, result.reason),
        reason: result.reason,
        applicationId: result.applicationId,
        applicationNumber: result.applicationNumber,
      });
    }

    revalidatePath(APPLICATIONS_PATH);
    revalidatePath("/admissions/dashboard");

    const invalid = rows.filter((r) => r.status === "INVALID").length;
    return {
      ok: invalid === 0,
      message:
        invalid === 0
          ? `Processed ${rows.length} row(s).`
          : `Processed ${rows.length} row(s); ${invalid} invalid.`,
      rows,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("importApplicationsCsvAction failed");
    }
    return { ok: false, message: safe.message, rows: [] };
  }
}
