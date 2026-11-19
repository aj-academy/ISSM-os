import "server-only";

import { randomUUID } from "crypto";
import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import { zodFieldErrors } from "@/lib/validation/admissions";
import {
  mapIntakeResultToVendorSubmitOutcome,
  vendorDuplicateReasonLabel,
} from "@/lib/admissions/vendor-portal-status";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireVendorPortalUser,
  type VendorPortalContext,
} from "@/server/authz/vendor-portal";
import {
  assertRowVisibleToActor,
  loadActorScopeContext,
} from "@/server/identity/service-scope";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { processAdmissionLeadIntake } from "@/server/services/admissions/lead-intake";
import type { VendorSubmitOutcome } from "@/types/vendor-portal";

/** FormData.get / bulk rows may pass null; coerce nullish → "" before string rules. */
function optionalText(max: number) {
  return z.preprocess(
    (v) => (v == null ? "" : String(v)),
    z
      .string()
      .trim()
      .max(max)
      .transform((v) => v || null),
  );
}

const submitSchema = z.object({
  studentName: z.preprocess(
    (v) => (v == null ? "" : String(v)),
    z.string().trim().min(1, "Student name is required").max(120),
  ),
  mobile: z.preprocess(
    (v) => (v == null ? "" : String(v)),
    z.string().trim().min(8, "Mobile is required").max(20),
  ),
  email: z.preprocess(
    (v) => (v == null ? "" : String(v)).trim(),
    z.union([z.literal(""), z.string().email()]).transform((v) => v || null),
  ),
  programmeCode: optionalText(64),
  offeringId: z.preprocess(
    (v) => (v == null ? "" : String(v)).trim(),
    z.union([z.literal(""), z.string().uuid()]).transform((v) => v || null),
  ),
  city: optionalText(80),
  state: optionalText(80),
  notes: optionalText(1000),
  vendorReference: optionalText(120),
  externalReference: optionalText(120),
});

function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "Unknown", lastName: "Candidate" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "Candidate" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

async function ensureVendorLeadSource(
  institutionId: string,
  vendorCode: string,
  vendorName: string,
  actorUserId: string,
) {
  const service = createServiceRoleClient();
  const code = `VENDOR_${vendorCode}`.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 40);
  const { data: existing } = await service
    .from("admission_lead_sources")
    .select("id, code")
    .eq("institution_id", institutionId)
    .eq("code", code)
    .maybeSingle();
  if (existing?.code) return existing.code as string;

  const { error } = await service.from("admission_lead_sources").insert({
    institution_id: institutionId,
    code,
    name: vendorName,
    category: "VENDOR",
    is_active: true,
    is_system: false,
    created_by: actorUserId,
    updated_by: actorUserId,
  });
  if (error && error.code !== "23505") {
    // Fall back to generic vendor-ish source code
    return "OTHER_LEAD_SOURCE";
  }
  return code;
}

export type VendorSubmitLeadResult = {
  outcome: VendorSubmitOutcome;
  receiptCode: string | null;
  intakeEventId: string | null;
  message: string;
};

function outcomeMessage(
  outcome: VendorSubmitOutcome,
  receiptCode: string | null,
  duplicateReason?: { errorCategory?: string | null; errorSummary?: string | null },
): string {
  const receipt = receiptCode ? ` Receipt ${receiptCode}.` : "";
  switch (outcome) {
    case "ACCEPTED":
      return `Lead submitted successfully.${receipt}`;
    case "DUPLICATE": {
      const reason = vendorDuplicateReasonLabel({
        errorCategory: duplicateReason?.errorCategory,
        errorSummary: duplicateReason?.errorSummary,
      });
      return `Duplicate Lead. Reason: ${reason}.${receipt}`;
    }
    case "NEEDS_REVIEW":
      return `Submission received and needs review.${receipt}`;
    case "REJECTED":
      return `Submission could not be accepted. Check the details and try again.${receipt}`;
    default:
      return `Submission received.${receipt}`;
  }
}

export async function submitVendorPortalLead(
  input: unknown,
  ctx?: VendorPortalContext,
): Promise<VendorSubmitLeadResult> {
  const portal = ctx ?? (await requireVendorPortalUser());
  const scopeCtx = await loadActorScopeContext(portal.session.user.id);
  await assertRowVisibleToActor(scopeCtx, "admission_vendors", portal.vendor.id);
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const data = parsed.data;
  const { firstName, lastName } = splitName(data.studentName);
  const sourceCode = await ensureVendorLeadSource(
    portal.institutionId,
    portal.vendor.code,
    portal.vendor.name,
    portal.session.user.id,
  );

  const externalLeadId =
    data.externalReference ?? data.vendorReference ?? `vp-${randomUUID()}`;
  const idempotencyKey = `vendor-portal:${portal.vendor.id}:${externalLeadId}:${data.mobile}`;

  const enquiryParts = [
    data.notes,
    data.city ? `City: ${data.city}` : null,
    data.state ? `State: ${data.state}` : null,
    data.vendorReference ? `Vendor ref: ${data.vendorReference}` : null,
  ].filter(Boolean);

  // Service-role intake keeps NULL scope_id by design (assignment happens on controlled TEST/REAL pathways).
  const intake = await processAdmissionLeadIntake({
    institutionId: portal.institutionId,
    provider: "VENDOR_PORTAL",
    vendorId: portal.vendor.id,
    idempotencyKey,
    externalLeadId,
    source: sourceCode,
    firstName,
    lastName,
    mobile: data.mobile,
    email: data.email,
    programmeCode: data.programmeCode,
    admissionProgramOfferingId: data.offeringId,
    enquirySummary: enquiryParts.length ? enquiryParts.join(" | ") : null,
    formOrCampaign: data.vendorReference,
    forceUnassigned: true,
    metadata: {
      vendor: portal.vendor.code,
      city: data.city,
      state: data.state,
      vendor_reference: data.vendorReference,
    },
  });

  const outcome = mapIntakeResultToVendorSubmitOutcome(intake.result);
  const receiptCode = intake.receiptCode ?? null;

  await writeAuditLog({
    institutionId: portal.institutionId,
    actorUserId: portal.session.user.id,
    action: "VENDOR_LEAD_SUBMITTED",
    entityType: "ADMISSION_INTEGRATION_INTAKE_EVENT",
    entityId: intake.intakeEventId,
    after: {
      vendor_id: portal.vendor.id,
      outcome,
      receipt_code: receiptCode,
      result: intake.result,
    },
    metadata: { provider: "VENDOR_PORTAL" },
  });

  return {
    outcome,
    receiptCode,
    intakeEventId: intake.intakeEventId,
    message: outcomeMessage(outcome, receiptCode, {
      errorCategory: intake.errorCategory ?? null,
      errorSummary: intake.reason ?? null,
    }),
  };
}
