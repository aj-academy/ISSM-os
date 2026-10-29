import "server-only";

import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import { zodFieldErrors } from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { canManageAdmissionVendors, assertCanManageAdmissionVendors } from "@/lib/admissions/access";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { AdmissionVendor, VendorMasterStatus } from "@/types/vendor-portal";

const vendorUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, underscore or hyphen."),
  name: z.string().trim().min(2).max(120),
  contactEmail: z
    .string()
    .trim()
    .email()
    .optional()
    .or(z.literal(""))
    .transform((v) => v || null),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]).optional(),
});

function mapVendor(row: Record<string, unknown>): AdmissionVendor {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    code: String(row.code),
    name: String(row.name),
    contact_email: (row.contact_email as string | null) ?? null,
    config: (row.config as Record<string, unknown>) ?? {},
    status: String(row.status) as VendorMasterStatus,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function requireVendorAdmin() {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionVendors(
    canManageAdmissionVendors(
      ctx.session.roles,
      true,
      ctx.session.moduleRoles,
      ctx.membership?.role_code ?? null,
    ),
  );
  return ctx;
}

export async function listAdmissionVendors() {
  const ctx = await requireVendorAdmin();
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_vendors")
    .select("id, institution_id, code, name, contact_email, config, status, created_at, updated_at")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("name", { ascending: true });
  if (error) throw new AppError("INTERNAL_ERROR", "Unable to load vendors.");
  return (data ?? []).map((row) => mapVendor(row as Record<string, unknown>));
}

export async function upsertAdmissionVendor(input: unknown) {
  const ctx = await requireVendorAdmin();
  const parsed = vendorUpsertSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check vendor details.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const code = parsed.data.code.toUpperCase();

  if (parsed.data.id) {
    const { data: before } = await service
      .from("admission_vendors")
      .select("*")
      .eq("id", parsed.data.id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!before) throw new AppError("NOT_FOUND", "Vendor not found.");

    const { data, error } = await service
      .from("admission_vendors")
      .update({
        code,
        name: parsed.data.name,
        contact_email: parsed.data.contactEmail,
        status: parsed.data.status ?? before.status,
        updated_by: ctx.session.user.id,
      })
      .eq("id", parsed.data.id)
      .eq("institution_id", institutionId)
      .select("*")
      .maybeSingle();
    if (error || !data) throw new AppError("INTERNAL_ERROR", "Unable to update vendor.");

    await writeAuditLog({
      institutionId,
      actorUserId: ctx.session.user.id,
      action: "VENDOR_UPDATED",
      entityType: "ADMISSION_VENDOR",
      entityId: parsed.data.id,
      before: before as Record<string, unknown>,
      after: data as Record<string, unknown>,
    });
    return mapVendor(data as Record<string, unknown>);
  }

  const { data, error } = await service
    .from("admission_vendors")
    .insert({
      institution_id: institutionId,
      code,
      name: parsed.data.name,
      contact_email: parsed.data.contactEmail,
      status: parsed.data.status ?? "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .maybeSingle();

  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "A vendor with this code already exists.");
  }
  if (error || !data) throw new AppError("INTERNAL_ERROR", "Unable to create vendor.");

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action: "VENDOR_CREATED",
    entityType: "ADMISSION_VENDOR",
    entityId: String(data.id),
    after: data as Record<string, unknown>,
  });

  return mapVendor(data as Record<string, unknown>);
}

export async function setAdmissionVendorStatus(vendorId: string, status: VendorMasterStatus) {
  const ctx = await requireVendorAdmin();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const { data: before } = await service
    .from("admission_vendors")
    .select("*")
    .eq("id", vendorId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Vendor not found.");

  const { data, error } = await service
    .from("admission_vendors")
    .update({ status, updated_by: ctx.session.user.id })
    .eq("id", vendorId)
    .eq("institution_id", institutionId)
    .select("*")
    .maybeSingle();
  if (error || !data) throw new AppError("INTERNAL_ERROR", "Unable to update vendor status.");

  const action =
    status === "ACTIVE"
      ? "VENDOR_ACTIVATED"
      : status === "SUSPENDED"
        ? "VENDOR_SUSPENDED"
        : "VENDOR_DEACTIVATED";

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action,
    entityType: "ADMISSION_VENDOR",
    entityId: vendorId,
    before: before as Record<string, unknown>,
    after: data as Record<string, unknown>,
  });

  return mapVendor(data as Record<string, unknown>);
}

export async function getAdmissionVendorVolume(vendorId: string) {
  const ctx = await requireVendorAdmin();
  const service = createServiceRoleClient();
  const institutionId = ctx.session.user.institution_id;

  const { count: total } = await service
    .from("admission_integration_intake_events")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("vendor_id", vendorId);

  const { count: duplicates } = await service
    .from("admission_integration_intake_events")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("vendor_id", vendorId)
    .eq("result", "DUPLICATE");

  const { count: created } = await service
    .from("admission_integration_intake_events")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("vendor_id", vendorId)
    .eq("result", "CREATED");

  return {
    total: total ?? 0,
    duplicates: duplicates ?? 0,
    created: created ?? 0,
  };
}
