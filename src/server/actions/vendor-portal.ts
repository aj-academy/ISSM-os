"use server";

import { revalidatePath } from "next/cache";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import type { ActionResult } from "@/server/auth/actions";
import { requireVendorPortalUser } from "@/server/authz/vendor-portal";
import {
  buildVendorBulkTemplateCsv,
  processVendorBulkImport,
  vendorBulkErrorsCsv,
} from "@/server/services/admissions/vendor-portal/bulk-import";
import { exportVendorPortalLeadsCsv } from "@/server/services/admissions/vendor-portal/reports";
import { submitVendorPortalLead } from "@/server/services/admissions/vendor-portal/submit-lead";

/** Next redirect / navigation control-flow must not become ActionResult failures. */
function isNavigationRedirect(error: unknown): boolean {
  if (isRedirectError(error)) return true;
  if (error && typeof error === "object" && "digest" in error) {
    const digest = String((error as { digest?: unknown }).digest ?? "");
    if (digest.includes("NEXT_REDIRECT")) return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /NEXT_REDIRECT|destination stream closed early/i.test(message);
}

/**
 * FormData.get() returns null for absent keys; Zod optional string fields reject null.
 * Prefer present entries only (missing → undefined) and coerce nullish values to "".
 */
function vendorLeadFormPayload(formData: FormData): Record<string, string> {
  const raw = admissionsFormPayload(formData);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") out[key] = value;
    else if (value == null) out[key] = "";
  }
  return out;
}

export async function submitVendorLeadAction(formData: FormData): Promise<ActionResult> {
  try {
    const result = await submitVendorPortalLead(vendorLeadFormPayload(formData));
    revalidatePath("/vendor/leads");
    revalidatePath("/vendor/dashboard");
    return { ok: true, message: result.message };
  } catch (error) {
    if (isNavigationRedirect(error)) throw error;
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function importVendorLeadsAction(formData: FormData): Promise<
  ActionResult & {
    summary?: {
      rowCount: number;
      valid: number;
      invalid: number;
      duplicates: number;
      accepted: number;
      errorsCsv?: string;
    };
  }
> {
  try {
    await requireVendorPortalUser();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, message: "Choose a CSV or XLSX file." };
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const result = await processVendorBulkImport({
      fileName: file.name,
      bytes,
    });
    revalidatePath("/vendor/leads");
    revalidatePath("/vendor/dashboard");
    revalidatePath("/vendor/import");
    return {
      ok: true,
      message: `Processed ${result.rowCount} rows (${result.valid} valid, ${result.invalid} invalid).`,
      summary: {
        rowCount: result.rowCount,
        valid: result.valid,
        invalid: result.invalid,
        duplicates: result.duplicates,
        accepted: result.accepted,
        errorsCsv: vendorBulkErrorsCsv(result.results),
      },
    };
  } catch (error) {
    if (isNavigationRedirect(error)) throw error;
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function downloadVendorTemplateAction(): Promise<{
  ok: true;
  filename: string;
  content: string;
}> {
  await requireVendorPortalUser();
  return {
    ok: true,
    filename: "vendor-lead-template.csv",
    content: buildVendorBulkTemplateCsv(),
  };
}

export async function exportVendorLeadsAction(formData: FormData): Promise<
  ActionResult & { filename?: string; content?: string }
> {
  try {
    const exported = await exportVendorPortalLeadsCsv({
      preset: String(formData.get("preset") || "LAST_30_DAYS"),
      from: String(formData.get("from") || "") || null,
      to: String(formData.get("to") || "") || null,
      status: String(formData.get("status") || "") || null,
      programme: String(formData.get("programme") || "") || null,
    });
    return { ok: true, filename: exported.filename, content: exported.content };
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: "Unable to export." };
  }
}
