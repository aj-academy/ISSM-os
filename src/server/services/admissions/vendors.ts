import "server-only";

import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { zodFieldErrors } from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { canManageAdmissionVendors, assertCanManageAdmissionVendors } from "@/lib/admissions/access";
import { canonicalIntakeMobile } from "@/lib/admissions/lead-intake-helpers";
import { nextAdmissionVendorCode } from "@/lib/admissions/vendor-code";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  assertRowVisibleToActor,
  filterVisibleRows,
  isScopeColumnMissing,
  isScopeVisibleToActor,
  loadActorScopeContext,
  resolveActorWriteScopeId,
  selectWithOptionalScope,
  visibleIdsForTable,
} from "@/server/identity/service-scope";
import type {
  AdmissionVendor,
  VendorDirectoryRow,
  VendorMasterStatus,
} from "@/types/vendor-portal";

export type { VendorDirectoryRow };

export { nextAdmissionVendorCode } from "@/lib/admissions/vendor-code";

const VENDOR_SELECT =
  "id, institution_id, code, name, contact_email, company_name, website, primary_contact_name, mobile, mobile_canonical, notes, config, status, created_by, created_at, updated_at";

/** Pre-migration projection — keeps Vendor Directory loadable if additive columns are not yet applied. */
const VENDOR_SELECT_LEGACY =
  "id, institution_id, code, name, contact_email, config, status, created_by, created_at, updated_at";

const MEMBERSHIP_SELECT =
  "id, vendor_id, status, invite_status, last_invite_attempt_at, last_invite_error, invite_email, created_at";

const MEMBERSHIP_SELECT_LEGACY = "id, vendor_id, status, created_at";

function isMissingColumnError(error: { message?: string; code?: string } | null | undefined) {
  const message = String(error?.message ?? "").toLowerCase();
  const code = String(error?.code ?? "");
  return (
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("does not exist") ||
    message.includes("could not find") ||
    message.includes("schema cache")
  );
}

function warnVendorSchemaLagFallback(operation: string, code?: string | null) {
  logger.warn("Vendor directory schema-lag fallback activated", {
    operation,
    errorCode: code ?? "unknown",
  });
}

async function selectAdmissionVendors(
  service: ReturnType<typeof createServiceRoleClient>,
  institutionId: string,
) {
  const full = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_vendors")
        .select(cols)
        .eq("institution_id", institutionId)
        .order("created_at", { ascending: false }),
    VENDOR_SELECT,
  );
  if (!full.error) return full;

  if (!isMissingColumnError(full.error)) return full;

  warnVendorSchemaLagFallback("listAdmissionVendors.select", full.error.code);
  return selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_vendors")
        .select(cols)
        .eq("institution_id", institutionId)
        .order("created_at", { ascending: false }),
    VENDOR_SELECT_LEGACY,
  );
}

async function selectVendorMemberships(
  service: ReturnType<typeof createServiceRoleClient>,
  institutionId: string,
  vendorIds: string[],
) {
  const full = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_vendor_memberships")
        .select(cols)
        .eq("institution_id", institutionId)
        .in("vendor_id", vendorIds)
        .order("created_at", { ascending: false }),
    MEMBERSHIP_SELECT,
  );
  if (!full.error) return full;

  if (!isMissingColumnError(full.error)) return full;

  warnVendorSchemaLagFallback("listAdmissionVendorDirectory.membershipSelect", full.error.code);
  return selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_vendor_memberships")
        .select(cols)
        .eq("institution_id", institutionId)
        .in("vendor_id", vendorIds)
        .order("created_at", { ascending: false }),
    MEMBERSHIP_SELECT_LEGACY,
  );
}

const vendorCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, underscore or hyphen.");

function normalizeOptionalWebsite(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const withProtocol = raw.includes("://") ? raw : `https://${raw}`;
  try {
    const u = new URL(withProtocol);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      throw new Error("invalid");
    }
    return u.toString();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Enter a valid website URL.", {
      fieldErrors: { website: "Enter a valid website URL." },
    });
  }
}

const vendorUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  /** Optional on create — server assigns VP-######. Kept stable on update. */
  code: z.preprocess(
    (v) => (v == null || v === "" ? undefined : String(v).trim()),
    z
      .string()
      .min(2)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, underscore or hyphen.")
      .optional(),
  ),
  name: z.string().trim().min(2).max(120),
  companyName: z
    .string()
    .trim()
    .max(160)
    .optional()
    .or(z.literal(""))
    .transform((v) => v || null),
  website: z.preprocess((v) => String(v ?? "").trim(), z.string().max(300)).optional(),
  primaryContactName: z.string().trim().min(2).max(120),
  mobile: z.string().trim().min(8).max(32),
  contactEmail: z
    .string()
    .trim()
    .email()
    .optional()
    .or(z.literal(""))
    .transform((v) => v || null),
  notes: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .or(z.literal(""))
    .transform((v) => v || null),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]).optional(),
});

export type VendorDirectoryFilters = {
  q?: string;
  status?: VendorMasterStatus | "ALL";
  portalLogin?: "ALL" | "NOT_CREATED" | "ACTIVE" | "SUSPENDED";
  inviteStatus?: "ALL" | "NOT_SENT" | "SENT" | "FAILED" | "ACCEPTED";
  createdFrom?: string | null;
  createdTo?: string | null;
  page?: number;
  pageSize?: number;
};

async function allocateAdmissionVendorCode(
  service: ReturnType<typeof createServiceRoleClient>,
  institutionId: string,
): Promise<string> {
  const { data, error } = await service
    .from("admission_vendors")
    .select("code")
    .eq("institution_id", institutionId);
  if (error) throw new AppError("INTERNAL_ERROR", "Unable to allocate vendor code.");
  const codes = (data ?? []).map((row) => String(row.code ?? ""));
  let candidate = nextAdmissionVendorCode(codes);
  const used = new Set(codes.map((c) => c.toUpperCase()));
  let attempts = 0;
  while (used.has(candidate) && attempts < 50) {
    attempts += 1;
    candidate = nextAdmissionVendorCode([...used, candidate]);
  }
  const parsed = vendorCodeSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError("INTERNAL_ERROR", "Unable to allocate vendor code.");
  }
  return parsed.data.toUpperCase();
}

function mapVendor(row: Record<string, unknown>): AdmissionVendor {
  const config = (row.config as Record<string, unknown>) ?? {};
  const fromConfig = (key: string) =>
    (row[key] as string | null | undefined) ??
    (typeof config[key] === "string" ? (config[key] as string) : null) ??
    null;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    code: String(row.code),
    name: String(row.name),
    contact_email: (row.contact_email as string | null) ?? null,
    company_name: fromConfig("company_name"),
    website: fromConfig("website"),
    primary_contact_name: fromConfig("primary_contact_name"),
    mobile: fromConfig("mobile"),
    mobile_canonical: fromConfig("mobile_canonical"),
    notes: fromConfig("notes"),
    config,
    status: String(row.status) as VendorMasterStatus,
    created_by: (row.created_by as string | null) ?? null,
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
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const { data, error } = await selectAdmissionVendors(
    service,
    ctx.session.user.institution_id,
  );
  if (error) throw new AppError("INTERNAL_ERROR", "Unable to load vendors.");
  const visible = await filterVisibleRows(
    (data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );
  return visible
    .map((row) => mapVendor(row))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getAdmissionVendor(vendorId: string) {
  const ctx = await requireVendorAdmin();
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_vendors", vendorId, { service });
  let { data, error } = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_vendors")
        .select(cols)
        .eq("id", vendorId)
        .eq("institution_id", ctx.session.user.institution_id)
        .maybeSingle(),
    VENDOR_SELECT,
  );
  if (error && isMissingColumnError(error)) {
    warnVendorSchemaLagFallback("getAdmissionVendor.select", error.code);
    ({ data, error } = await selectWithOptionalScope(
      (cols) =>
        service
          .from("admission_vendors")
          .select(cols)
          .eq("id", vendorId)
          .eq("institution_id", ctx.session.user.institution_id)
          .maybeSingle(),
      VENDOR_SELECT_LEGACY,
    ));
  }
  if (error) throw new AppError("INTERNAL_ERROR", "Unable to load vendor.");
  if (!data) throw new AppError("NOT_FOUND", "Vendor not found.");
  const record = data as unknown as Record<string, unknown> & { scope_id?: string | null };
  if (!isScopeVisibleToActor(scopeCtx, record.scope_id)) {
    throw new AppError("NOT_FOUND", "Vendor not found.");
  }
  return mapVendor(record);
}

export async function listAdmissionVendorDirectory(
  filters: VendorDirectoryFilters = {},
): Promise<{ rows: VendorDirectoryRow[]; total: number; page: number; pageSize: number }> {
  const ctx = await requireVendorAdmin();
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const institutionId = ctx.session.user.institution_id;
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(10, filters.pageSize ?? 20));
  const q = (filters.q ?? "").trim().toLowerCase();

  const { data: vendors, error } = await selectAdmissionVendors(service, institutionId);
  if (error) throw new AppError("INTERNAL_ERROR", "Unable to load vendors.");

  const visibleVendors = await filterVisibleRows(
    (vendors ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );
  const vendorRows = visibleVendors.map((row) => mapVendor(row));
  const vendorIds = vendorRows.map((v) => v.id);

  const membershipsByVendor = new Map<
    string,
    {
      id: string;
      status: string;
      invite_status: string;
      last_invite_attempt_at: string | null;
      last_invite_error: string | null;
      invite_email: string | null;
    }
  >();

  if (vendorIds.length > 0) {
    const { data: memberships, error: membershipError } = await selectVendorMemberships(
      service,
      institutionId,
      vendorIds,
    );
    if (membershipError) {
      throw new AppError("INTERNAL_ERROR", "Unable to load vendor portal logins.");
    }

    const visibleMemberships = await filterVisibleRows(
      (memberships ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
      scopeCtx,
      service,
    );

    for (const m of visibleMemberships) {
      const vendorId = String(m.vendor_id);
      if (membershipsByVendor.has(vendorId)) continue;
      membershipsByVendor.set(vendorId, {
        id: String(m.id),
        status: String(m.status),
        invite_status: String(
          (m as { invite_status?: string | null }).invite_status ?? "NOT_SENT",
        ),
        last_invite_attempt_at:
          ((m as { last_invite_attempt_at?: string | null }).last_invite_attempt_at as
            | string
            | null) ?? null,
        last_invite_error:
          ((m as { last_invite_error?: string | null }).last_invite_error as string | null) ??
          null,
        invite_email:
          ((m as { invite_email?: string | null }).invite_email as string | null) ?? null,
      });
    }
  }

  let volumes: Record<string, { total: number; duplicates: number; confirmed: number }> = {};
  try {
    volumes = await getAdmissionVendorVolumesBatch(vendorIds);
  } catch {
    for (const id of vendorIds) volumes[id] = { total: 0, duplicates: 0, confirmed: 0 };
  }

  let filtered: VendorDirectoryRow[] = vendorRows.map((vendor) => {
    const membership = membershipsByVendor.get(vendor.id) ?? null;
    let portalLoginStatus: VendorDirectoryRow["portalLoginStatus"] = "NOT_CREATED";
    if (membership) {
      portalLoginStatus = membership.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
      if (membership.status === "INACTIVE") portalLoginStatus = "SUSPENDED";
    }
    const inviteStatus = (membership?.invite_status ??
      "NOT_SENT") as VendorDirectoryRow["inviteStatus"];
    return {
      ...vendor,
      portalLoginStatus,
      inviteStatus,
      lastInviteAttemptAt: membership?.last_invite_attempt_at ?? null,
      lastInviteError: membership?.last_invite_error ?? null,
      membershipId: membership?.id ?? null,
      loginEmail: membership?.invite_email ?? vendor.contact_email,
      volumes: volumes[vendor.id] ?? { total: 0, duplicates: 0, confirmed: 0 },
    };
  });

  if (filters.status && filters.status !== "ALL") {
    filtered = filtered.filter((row) => row.status === filters.status);
  }
  if (filters.portalLogin && filters.portalLogin !== "ALL") {
    filtered = filtered.filter((row) => row.portalLoginStatus === filters.portalLogin);
  }
  if (filters.inviteStatus && filters.inviteStatus !== "ALL") {
    filtered = filtered.filter((row) => row.inviteStatus === filters.inviteStatus);
  }
  if (filters.createdFrom) {
    const from = new Date(filters.createdFrom).getTime();
    if (!Number.isNaN(from)) {
      filtered = filtered.filter((row) => new Date(row.created_at).getTime() >= from);
    }
  }
  if (filters.createdTo) {
    const to = new Date(filters.createdTo).getTime();
    if (!Number.isNaN(to)) {
      filtered = filtered.filter((row) => new Date(row.created_at).getTime() <= to);
    }
  }
  if (q) {
    filtered = filtered.filter((row) => {
      const hay = [
        row.name,
        row.code,
        row.primary_contact_name,
        row.mobile,
        row.mobile_canonical,
        row.contact_email,
        row.company_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  const rows = filtered.slice(start, start + pageSize);
  return { rows, total, page, pageSize };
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
  const mobileDisplay = parsed.data.mobile.trim();
  const mobileCanonical = canonicalIntakeMobile(mobileDisplay);
  if (mobileCanonical.length < 10) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid mobile number.", {
      fieldErrors: { mobile: "Enter a valid mobile number." },
    });
  }
  const website = normalizeOptionalWebsite(parsed.data.website ?? "");

  const patchExtended = {
    name: parsed.data.name,
    company_name: parsed.data.companyName,
    website,
    primary_contact_name: parsed.data.primaryContactName,
    mobile: mobileDisplay,
    mobile_canonical: mobileCanonical,
    contact_email: parsed.data.contactEmail,
    notes: parsed.data.notes,
    status: parsed.data.status ?? "ACTIVE",
    updated_by: ctx.session.user.id,
  };
  const patchLegacy = {
    name: parsed.data.name,
    contact_email: parsed.data.contactEmail,
    status: parsed.data.status ?? "ACTIVE",
    updated_by: ctx.session.user.id,
    // Preserve contact in config until additive columns exist in this environment.
    config: {
      primary_contact_name: parsed.data.primaryContactName,
      mobile: mobileDisplay,
      mobile_canonical: mobileCanonical,
      company_name: parsed.data.companyName,
      website,
      notes: parsed.data.notes,
    },
  };

  async function selectAfterWrite(id: string) {
    let result = await service
      .from("admission_vendors")
      .select(VENDOR_SELECT)
      .eq("id", id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (result.error && isMissingColumnError(result.error)) {
      warnVendorSchemaLagFallback("upsertAdmissionVendor.selectAfterWrite", result.error.code);
      result = await service
        .from("admission_vendors")
        .select(VENDOR_SELECT_LEGACY)
        .eq("id", id)
        .eq("institution_id", institutionId)
        .maybeSingle();
    }
    return result;
  }

  if (parsed.data.id) {
    const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
    await assertRowVisibleToActor(scopeCtx, "admission_vendors", parsed.data.id, { service });
    const { data: before } = await service
      .from("admission_vendors")
      .select("*")
      .eq("id", parsed.data.id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!before) throw new AppError("NOT_FOUND", "Vendor not found.");

    const code = String(before.code).toUpperCase();
    let { data, error } = await service
      .from("admission_vendors")
      .update({
        code,
        ...patchExtended,
        status: parsed.data.status ?? before.status,
      })
      .eq("id", parsed.data.id)
      .eq("institution_id", institutionId)
      .select("id")
      .maybeSingle();

    if (error && isMissingColumnError(error)) {
      warnVendorSchemaLagFallback("upsertAdmissionVendor.update", error.code);
      ({ data, error } = await service
        .from("admission_vendors")
        .update({
          code,
          ...patchLegacy,
          status: parsed.data.status ?? before.status,
          config: {
            ...((before.config as Record<string, unknown>) ?? {}),
            ...patchLegacy.config,
          },
        })
        .eq("id", parsed.data.id)
        .eq("institution_id", institutionId)
        .select("id")
        .maybeSingle());
    }
    if (error || !data) throw new AppError("INTERNAL_ERROR", "Unable to update vendor.");

    const loaded = await selectAfterWrite(String(data.id));
    if (loaded.error || !loaded.data) {
      throw new AppError("INTERNAL_ERROR", "Unable to update vendor.");
    }

    await writeAuditLog({
      institutionId,
      actorUserId: ctx.session.user.id,
      action: "VENDOR_UPDATED",
      entityType: "ADMISSION_VENDOR",
      entityId: parsed.data.id,
      before: before as Record<string, unknown>,
      after: loaded.data as Record<string, unknown>,
    });
    return mapVendor(loaded.data as Record<string, unknown>);
  }

  const code =
    parsed.data.code && vendorCodeSchema.safeParse(parsed.data.code).success
      ? parsed.data.code.toUpperCase()
      : await allocateAdmissionVendorCode(service, institutionId);

  const writeScopeId = await resolveActorWriteScopeId(ctx.session.user.id, institutionId, service);
  let { data, error } = await service
    .from("admission_vendors")
    .insert({
      institution_id: institutionId,
      code,
      ...patchExtended,
      status: parsed.data.status ?? "ACTIVE",
      created_by: ctx.session.user.id,
      ...(writeScopeId ? { scope_id: writeScopeId } : {}),
    })
    .select("id")
    .maybeSingle();

  if (error && writeScopeId && isScopeColumnMissing(error)) {
    ({ data, error } = await service
      .from("admission_vendors")
      .insert({
        institution_id: institutionId,
        code,
        ...patchExtended,
        status: parsed.data.status ?? "ACTIVE",
        created_by: ctx.session.user.id,
      })
      .select("id")
      .maybeSingle());
  }

  if (error && isMissingColumnError(error)) {
    warnVendorSchemaLagFallback("upsertAdmissionVendor.insert", error.code);
    ({ data, error } = await service
      .from("admission_vendors")
      .insert({
        institution_id: institutionId,
        code,
        ...patchLegacy,
        status: parsed.data.status ?? "ACTIVE",
        created_by: ctx.session.user.id,
        ...(writeScopeId ? { scope_id: writeScopeId } : {}),
      })
      .select("id")
      .maybeSingle());
  }

  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "A vendor with this code already exists. Retry create.");
  }
  if (error || !data) throw new AppError("INTERNAL_ERROR", "Unable to create vendor.");

  const loaded = await selectAfterWrite(String(data.id));
  if (loaded.error || !loaded.data) {
    throw new AppError("INTERNAL_ERROR", "Unable to create vendor.");
  }
  data = loaded.data;
  error = loaded.error;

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
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_vendors", vendorId, { service });
  const { data: before } = await service
    .from("admission_vendors")
    .select("*")
    .eq("id", vendorId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Vendor not found.");

  let { data, error } = await service
    .from("admission_vendors")
    .update({ status, updated_by: ctx.session.user.id })
    .eq("id", vendorId)
    .eq("institution_id", institutionId)
    .select(VENDOR_SELECT)
    .maybeSingle();
  if (error && isMissingColumnError(error)) {
    warnVendorSchemaLagFallback("setAdmissionVendorStatus.select", error.code);
    ({ data, error } = await service
      .from("admission_vendors")
      .update({ status, updated_by: ctx.session.user.id })
      .eq("id", vendorId)
      .eq("institution_id", institutionId)
      .select(VENDOR_SELECT_LEGACY)
      .maybeSingle());
  }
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
  const batch = await getAdmissionVendorVolumesBatch([vendorId]);
  return {
    total: batch[vendorId]?.total ?? 0,
    duplicates: batch[vendorId]?.duplicates ?? 0,
    created: batch[vendorId]?.confirmed ?? 0,
    confirmed: batch[vendorId]?.confirmed ?? 0,
  };
}

export async function getAdmissionVendorVolumesBatch(vendorIds: string[]) {
  const ctx = await requireVendorAdmin();
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const institutionId = ctx.session.user.institution_id;
  const empty = () => ({ total: 0, duplicates: 0, confirmed: 0 });
  const out: Record<string, { total: number; duplicates: number; confirmed: number }> = {};
  for (const id of vendorIds) out[id] = empty();
  if (vendorIds.length === 0) return out;

  const visibleVendorIds = [
    ...(await visibleIdsForTable(scopeCtx, "admission_vendors", vendorIds, { service })),
  ];
  if (visibleVendorIds.length === 0) return out;

  const eventsRes = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_integration_intake_events")
        .select(cols)
        .eq("institution_id", institutionId)
        .in("vendor_id", visibleVendorIds),
    "vendor_id, result, lead_id, existing_lead_id",
  );
  const events = await filterVisibleRows(
    (eventsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );

  const leadToVendor = new Map<string, string>();
  for (const event of events) {
    const vendorId = String(event.vendor_id);
    if (!out[vendorId]) out[vendorId] = empty();
    out[vendorId].total += 1;
    if (event.result === "DUPLICATE") out[vendorId].duplicates += 1;
    const leadId =
      (event.lead_id as string | null) ?? (event.existing_lead_id as string | null);
    if (leadId) leadToVendor.set(String(leadId), vendorId);
  }

  const leadIds = [...leadToVendor.keys()];
  if (leadIds.length === 0) return out;

  const leadsRes = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_leads")
        .select(cols)
        .eq("institution_id", institutionId)
        .in("id", leadIds),
    "id, converted_application_id",
  );
  const leads = await filterVisibleRows(
    (leadsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );

  const appToVendor = new Map<string, string>();
  for (const lead of leads) {
    const appId = lead.converted_application_id as string | null;
    const vendorId = leadToVendor.get(String(lead.id));
    if (appId && vendorId) appToVendor.set(String(appId), vendorId);
  }

  const appIds = [...appToVendor.keys()];
  if (appIds.length === 0) return out;

  const confRes = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_confirmations")
        .select(cols)
        .eq("institution_id", institutionId)
        .eq("status", "CONFIRMED")
        .in("application_id", appIds),
    "application_id, status",
  );
  const confirmations = await filterVisibleRows(
    (confRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );

  for (const row of confirmations) {
    const vendorId = appToVendor.get(String(row.application_id));
    if (!vendorId || !out[vendorId]) continue;
    out[vendorId].confirmed += 1;
  }

  return out;
}

/** Vendor-safe profile update (self-service). Never changes login email, status, or code. */
export async function updateVendorSelfProfile(input: {
  companyName?: string | null;
  website?: string | null;
  primaryContactName?: string | null;
  mobile?: string | null;
}) {
  const { requireVendorPortalUser } = await import("@/server/authz/vendor-portal");
  const portal = await requireVendorPortalUser();
  const service = createServiceRoleClient();

  const companyName =
    input.companyName === undefined
      ? undefined
      : String(input.companyName ?? "").trim() || null;
  const website =
    input.website === undefined ? undefined : normalizeOptionalWebsite(input.website);
  const primaryContactName =
    input.primaryContactName === undefined
      ? undefined
      : String(input.primaryContactName ?? "").trim();
  if (primaryContactName !== undefined && primaryContactName.length < 2) {
    throw new AppError("VALIDATION_ERROR", "Contact name is required.", {
      fieldErrors: { primaryContactName: "Contact name is required." },
    });
  }
  let mobile: string | undefined;
  let mobileCanonical: string | undefined;
  if (input.mobile !== undefined) {
    mobile = String(input.mobile ?? "").trim();
    mobileCanonical = canonicalIntakeMobile(mobile);
    if (mobileCanonical.length < 10) {
      throw new AppError("VALIDATION_ERROR", "Enter a valid mobile number.", {
        fieldErrors: { mobile: "Enter a valid mobile number." },
      });
    }
  }

  const patch: Record<string, unknown> = {
    updated_by: portal.session.user.id,
  };
  if (companyName !== undefined) patch.company_name = companyName;
  if (website !== undefined) patch.website = website;
  if (primaryContactName !== undefined) patch.primary_contact_name = primaryContactName;
  if (mobile !== undefined) {
    patch.mobile = mobile;
    patch.mobile_canonical = mobileCanonical;
  }

  const { data, error } = await service
    .from("admission_vendors")
    .update(patch)
    .eq("id", portal.vendor.id)
    .eq("institution_id", portal.session.user.institution_id)
    .select(VENDOR_SELECT)
    .maybeSingle();
  if (error || !data) throw new AppError("INTERNAL_ERROR", "Unable to update profile.");
  return mapVendor(data as Record<string, unknown>);
}
