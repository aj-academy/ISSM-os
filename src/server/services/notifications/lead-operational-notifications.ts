/**
 * Internal-only operational notifications for admissions lead create / duplicate /
 * import-summary events. Recipients are always authorised Admissions Admin and
 * (when reliably established) the current assigned counsellor — never vendors,
 * students, or external integrations.
 */
import "server-only";

import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { isNotificationsEnabled, resolveNotificationTemplate } from "@/lib/notifications/v1-config";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { dispatchNotificationEvent } from "@/server/services/notifications/service";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

const STAFF_VENDOR_PREFIX = "STAFF:";

export type LeadSubmissionOrigin = "INTERNAL" | "EXTERNAL" | "IMPORT";

/** Active institution users with GLOBAL_SUPER_ADMIN or SUPER_ADMIN platform roles. */
export async function resolveSuperAdminRecipientIds(
  institutionId: string,
  options: { service?: ServiceClient } = {},
): Promise<string[]> {
  const service = options.service ?? createServiceRoleClient();
  const userIds = new Set<string>();
  const { data: globalRoleRows } = await service
    .from("user_roles")
    .select("user_id, users!inner(institution_id, status), roles!inner(code)")
    .eq("status", "ACTIVE")
    .eq("users.institution_id", institutionId)
    .eq("users.status", "ACTIVE");
  for (const row of globalRoleRows ?? []) {
    const roleObj = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    const code = (roleObj as { code?: string } | null)?.code;
    if (code === "GLOBAL_SUPER_ADMIN" || code === "SUPER_ADMIN") {
      userIds.add(String(row.user_id));
    }
  }
  return [...userIds];
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TRUSTED_EXTERNAL_LEAD_SOURCES = new Set([
  "WEBSITE",
  "COLLEGEDUNIA",
  "SHIKSHA",
  "META_ADS",
  "GOOGLE_ADS",
]);

const TRUSTED_EXTERNAL_LEAD_PROVIDERS = new Set([
  "WEBSITE_API",
  "WEBSITE",
  "COLLEGEDUNIA",
  "SHIKSHA",
  "META_ADS",
  "META",
  "GOOGLE_ADS",
  "GOOGLE",
]);

/**
 * True only for unauthenticated external integration leads from allowlisted
 * external channels (never manual staff entry or bulk import).
 */
export function isTrustedExternalRealLeadOrigin(input: {
  source?: string | null;
  externalProvider?: string | null;
  createdBy?: string | null;
}): boolean {
  if (typeof input.createdBy === "string" && input.createdBy.trim().length > 0) {
    return false;
  }
  const source = String(input.source ?? "").trim().toUpperCase();
  const provider = String(input.externalProvider ?? "").trim().toUpperCase();
  if (provider === "MANUAL_IMPORT" || source === "MANUAL_IMPORT") {
    return false;
  }
  return TRUSTED_EXTERNAL_LEAD_PROVIDERS.has(provider) || TRUSTED_EXTERNAL_LEAD_SOURCES.has(source);
}

/**
 * Resolves the single authoritative REAL scope for an unscoped trusted external lead.
 * Fails closed (`AMBIGUOUS` / `UNRESOLVED`) if 0 or >1 REAL scopes exist.
 */
export async function resolveExternalRealLeadScopeId(
  service: ServiceClient,
  institutionId: string,
): Promise<
  | { status: "FOUND"; scopeId: string }
  | { status: "NOT_AVAILABLE" }
  | { status: "AMBIGUOUS" | "UNRESOLVED" }
> {
  if (!UUID_PATTERN.test(institutionId)) {
    return { status: "UNRESOLVED" };
  }
  try {
    const res = await service
      .from("data_scopes")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("kind", "REAL")
      .limit(2);

    if (res.error) {
      const code = String((res.error as { code?: unknown }).code ?? "").toUpperCase();
      const msg = String((res.error as { message?: unknown }).message ?? "").toLowerCase();
      if (
        code === "42P01" ||
        code === "PGRST205" ||
        (msg.includes("data_scopes") &&
          (msg.includes("does not exist") || msg.includes("schema cache")))
      ) {
        return { status: "NOT_AVAILABLE" };
      }
      return { status: "UNRESOLVED" };
    }

    const rows = (res.data ?? []) as Array<{ id?: unknown }>;
    if (rows.length === 0) return { status: "UNRESOLVED" };
    if (rows.length > 1) return { status: "AMBIGUOUS" };
    const scopeId = String(rows[0]?.id ?? "").trim();
    return UUID_PATTERN.test(scopeId)
      ? { status: "FOUND", scopeId }
      : { status: "UNRESOLVED" };
  } catch {
    return { status: "NOT_AVAILABLE" };
  }
}

type AdmissionsStaffRecipientRole = "ADMISSIONS_ADMIN" | "ADMISSIONS_MANAGER";

async function resolveAdmissionsStaffRecipientIds(
  institutionId: string,
  staffRoles: readonly AdmissionsStaffRecipientRole[],
  options: {
    service?: ServiceClient;
    excludeUserIds?: readonly string[];
    requiredDataClass?: "REAL" | "TEST";
  } = {},
): Promise<string[]> {
  const service = options.service ?? createServiceRoleClient();
  const userIds = new Set<string>();

  const { data: staffRows } = await service
    .from("admissions_staff_memberships")
    .select("user_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("role_code", [...staffRoles]);
  for (const row of staffRows ?? []) {
    userIds.add(String(row.user_id));
  }

  // Include Admissions MODULE_ADMIN and Global Super Admin for external lead / ownership alerts.
  async function loadAdmissionsModuleAdmins(): Promise<Array<{ user_id: unknown }>> {
    const direct = await service
      .from("user_module_roles")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("module_code", "ADMISSIONS")
      .eq("role_code", "MODULE_ADMIN")
      .eq("status", "ACTIVE");
    if (!direct.error) return (direct.data ?? []) as Array<{ user_id: unknown }>;
    const joined = await service
      .from("user_module_roles")
      .select("user_id, modules!inner(code), roles!inner(code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE");
    if (joined.error || !joined.data) return [];
    const matched: Array<{ user_id: unknown }> = [];
    for (const row of joined.data as Array<{
      user_id?: unknown;
      modules?: { code?: string } | Array<{ code?: string }> | null;
      roles?: { code?: string } | Array<{ code?: string }> | null;
    }>) {
      const mod = Array.isArray(row.modules) ? row.modules[0] : row.modules;
      const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      if (mod?.code === "ADMISSIONS" && role?.code === "MODULE_ADMIN" && row.user_id) {
        matched.push({ user_id: row.user_id });
      }
    }
    return matched;
  }

  const [moduleAdminRows, { data: globalRoleRows }] = await Promise.all([
    loadAdmissionsModuleAdmins(),
    service
      .from("user_roles")
      .select("user_id, users!inner(institution_id, status), roles!inner(code)")
      .eq("status", "ACTIVE")
      .eq("users.institution_id", institutionId)
      .eq("users.status", "ACTIVE"),
  ]);
  for (const row of moduleAdminRows) {
    userIds.add(String(row.user_id));
  }
  for (const row of globalRoleRows ?? []) {
    const roleObj = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    const code = (roleObj as { code?: string } | null)?.code;
    if (code === "GLOBAL_SUPER_ADMIN" || code === "SUPER_ADMIN") {
      userIds.add(String(row.user_id));
    }
  }

  const exclude = new Set(options.excludeUserIds ?? []);
  const filteredIds = [...userIds].filter((id) => !exclude.has(id));
  if (!options.requiredDataClass || filteredIds.length === 0) {
    return filteredIds;
  }

  const { data: userRows, error } = await service
    .from("users")
    .select("id, data_class")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("id", filteredIds);
  if (error || !userRows) {
    return [];
  }

  const matched = new Set<string>();
  for (const row of userRows as Array<{ id?: unknown; data_class?: unknown }>) {
    const dataClass = String(row.data_class ?? "").trim().toUpperCase();
    if (row.id && dataClass === options.requiredDataClass) {
      matched.add(String(row.id));
    }
  }
  return filteredIds.filter((id) => matched.has(id));
}

/**
 * Sensitive / Admin-inbox recipients: ADMISSIONS_ADMIN + MODULE_ADMIN + GSA.
 * Do not use for Manager operational portfolio alerts.
 */
export async function resolveAdmissionsAdminRecipientIds(
  institutionId: string,
  options: {
    service?: ServiceClient;
    excludeUserIds?: readonly string[];
    requiredDataClass?: "REAL" | "TEST";
  } = {},
): Promise<string[]> {
  return resolveAdmissionsStaffRecipientIds(institutionId, ["ADMISSIONS_ADMIN"], options);
}

/**
 * Operational portfolio recipients: Admin + Manager (+ MODULE_ADMIN + GSA).
 * Use for external lead, application submission/status, and assign fan-out.
 * Keep deletion / system-config alerts on resolveAdmissionsAdminRecipientIds.
 */
export async function resolveAdmissionsPortfolioRecipientIds(
  institutionId: string,
  options: {
    service?: ServiceClient;
    excludeUserIds?: readonly string[];
    requiredDataClass?: "REAL" | "TEST";
  } = {},
): Promise<string[]> {
  return resolveAdmissionsStaffRecipientIds(
    institutionId,
    ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER"],
    options,
  );
}

const NON_OPERATIONAL_LEAD_NOTIFICATION_ROLES = new Set([
  "VENDOR_USER",
  "MARKETING_USER",
  "ADMISSIONS_AUDITOR",
]);

/**
 * Owner is eligible when active in the institution and holding an active
 * operational Admissions membership (Admin, Manager, Counsellor, Reviewer,
 * Coordinator, Panel Member) or active Admissions Module/Super Admin role.
 * Never grants access or alerts to VENDOR_USER / MARKETING_USER / AUDITOR / inactive users.
 */
export async function resolveEligibleLeadOwnerRecipientId(
  institutionId: string,
  ownerUserId: string | null | undefined,
  options: { service?: ServiceClient } = {},
): Promise<string | null> {
  if (!ownerUserId) return null;
  const service = options.service ?? createServiceRoleClient();

  const { data: user } = await service
    .from("users")
    .select("id, status, institution_id")
    .eq("id", ownerUserId)
    .maybeSingle();
  if (!user || user.status !== "ACTIVE" || String(user.institution_id) !== institutionId) {
    return null;
  }

  const { data: membership } = await service
    .from("admissions_staff_memberships")
    .select("user_id, role_code")
    .eq("institution_id", institutionId)
    .eq("user_id", ownerUserId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (membership?.user_id) {
    const roleCode = String((membership as { role_code?: string | null }).role_code ?? "")
      .trim()
      .toUpperCase();
    if (roleCode && NON_OPERATIONAL_LEAD_NOTIFICATION_ROLES.has(roleCode)) {
      return null;
    }
    return String(membership.user_id);
  }

  // Also support Admissions Module Admin / Super Admin when explicitly assigned ownership.
  try {
    const { data: modAdmin } = await service
      .from("user_module_roles")
      .select("user_id, module_code, role_code, status")
      .eq("institution_id", institutionId)
      .eq("user_id", ownerUserId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (
      modAdmin?.user_id &&
      String((modAdmin as { module_code?: string }).module_code ?? "").toUpperCase() ===
        "ADMISSIONS" &&
      String((modAdmin as { role_code?: string }).role_code ?? "").toUpperCase() ===
        "MODULE_ADMIN"
    ) {
      return String(modAdmin.user_id);
    }
  } catch {
    // Ignore optional schema/mock difference cleanly.
  }

  try {
    const { data: globalRoles } = await service
      .from("user_roles")
      .select("user_id, roles!inner(code)")
      .eq("user_id", ownerUserId)
      .eq("status", "ACTIVE");
    for (const row of globalRoles ?? []) {
      const roleObj = Array.isArray((row as { roles?: unknown }).roles)
        ? ((row as { roles: Array<{ code?: string }> }).roles[0] ?? null)
        : ((row as { roles?: { code?: string } | null }).roles ?? null);
      const code = String(roleObj?.code ?? "").toUpperCase();
      if (code === "GLOBAL_SUPER_ADMIN" || code === "SUPER_ADMIN") {
        return ownerUserId;
      }
    }
  } catch {
    // Ignore optional schema/mock difference cleanly.
  }

  return null;
}

function parseStaffActorFromVendorLabel(vendorLabel: string | null | undefined): string | null {
  const raw = String(vendorLabel ?? "");
  if (!raw.startsWith(STAFF_VENDOR_PREFIX)) return null;
  const rest = raw.slice(STAFF_VENDOR_PREFIX.length);
  const userId = rest.split(":")[0]?.trim() ?? "";
  return /^[0-9a-f-]{36}$/i.test(userId) ? userId : null;
}

function isExternalOrigin(params: {
  origin?: LeadSubmissionOrigin | null;
  duplicateType?: string | null;
  actorUserId?: string | null;
  vendorLabel?: string | null;
}): boolean {
  if (params.origin === "INTERNAL") return false;
  if (params.origin === "EXTERNAL" || params.origin === "IMPORT") return true;
  if (params.actorUserId || parseStaffActorFromVendorLabel(params.vendorLabel)) return false;
  const type = String(params.duplicateType ?? "").toUpperCase();
  return type === "INTEGRATION" || type === "VENDOR" || type === "IMPORT";
}

function sourceDisplayLabel(params: {
  sourceCode?: string | null;
  vendorLabel?: string | null;
  external?: boolean;
}): string {
  const vendor = String(params.vendorLabel ?? "").trim();
  if (vendor && !vendor.startsWith(STAFF_VENDOR_PREFIX)) return vendor;
  const code = String(params.sourceCode ?? "").trim();
  if (!code) return params.external ? "registered source" : "Admissions CRM";
  return code.replace(/_/g, " ");
}

async function loadLeadNotifyContext(
  service: ServiceClient,
  institutionId: string,
  leadId: string,
): Promise<{
  id: string;
  lead_number: string | null;
  assigned_to_user_id: string | null;
  scope_id: string | null;
  first_name: string | null;
  last_name: string | null;
  deleted_at: string | null;
} | null> {
  const { data } = await service
    .from("admission_leads")
    .select("id, lead_number, assigned_to_user_id, scope_id, first_name, last_name, deleted_at")
    .eq("id", leadId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return (data as typeof data & { deleted_at?: string | null }) ?? null;
}

async function loadUserDisplayName(
  service: ServiceClient,
  userId: string | null | undefined,
): Promise<string | null> {
  if (!userId) return null;
  const { data } = await service
    .from("users")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();
  if (!data) return null;
  const name = String((data as { full_name?: string | null }).full_name ?? "").trim();
  if (name) return name;
  const email = String((data as { email?: string | null }).email ?? "").trim();
  return email || null;
}

export type NotifyDuplicateLeadInput = {
  institutionId: string;
  existingLeadId: string;
  duplicateSubmissionId?: string | null;
  matchReason?: string | null;
  sourceCode?: string | null;
  vendorLabel?: string | null;
  duplicateType?: string | null;
  origin?: LeadSubmissionOrigin | null;
  actorUserId?: string | null;
  intakeEventId?: string | null;
  importBatchId?: string | null;
  /** Bulk / import rows are summarised at batch finalize — skip per-row alerts. */
  suppressNotification?: boolean;
};

/**
 * Best-effort duplicate-lead operational notification.
 * Durable after successful duplicate-inbox insert; never throws to callers.
 */
export async function notifyDuplicateLeadDetected(
  input: NotifyDuplicateLeadInput,
): Promise<{ notified: boolean; reason?: string }> {
  if (!isNotificationsEnabled()) return { notified: false, reason: "FEATURE_DISABLED" };
  if (input.suppressNotification || input.importBatchId) {
    return { notified: false, reason: "DEFERRED_TO_BATCH_SUMMARY" };
  }
  if (String(input.duplicateType ?? "").toUpperCase() === "IMPORT") {
    return { notified: false, reason: "DEFERRED_TO_BATCH_SUMMARY" };
  }

  try {
    const service = createServiceRoleClient();
    const lead = await loadLeadNotifyContext(service, input.institutionId, input.existingLeadId);
    if (!lead || lead.deleted_at) return { notified: false, reason: "LEAD_UNAVAILABLE" };

    const actorUserId =
      input.actorUserId ?? parseStaffActorFromVendorLabel(input.vendorLabel) ?? null;
    const external = isExternalOrigin({
      origin: input.origin,
      duplicateType: input.duplicateType,
      actorUserId,
      vendorLabel: input.vendorLabel,
    });

    const matchCategory = String(input.matchReason ?? input.duplicateType ?? "DUPLICATE")
      .replace(/_/g, " ")
      .slice(0, 80);

    const ownerId = await resolveEligibleLeadOwnerRecipientId(
      input.institutionId,
      lead.assigned_to_user_id,
      { service },
    );

    // Ambiguous / conflicting matches: admin only.
    const ambiguous =
      String(input.matchReason ?? "").includes("AMBIGUOUS") ||
      String(input.duplicateType ?? "").toUpperCase() === "WITHIN_FILE";

    let targetScopeId = lead.scope_id;
    let requiredAdminDataClass: "REAL" | undefined;
    if (
      !targetScopeId &&
      external &&
      !actorUserId &&
      isTrustedExternalRealLeadOrigin({
        source: input.sourceCode,
        externalProvider: input.vendorLabel,
        createdBy: actorUserId,
      })
    ) {
      const externalScope = await resolveExternalRealLeadScopeId(service, input.institutionId);
      if (externalScope.status === "AMBIGUOUS") {
        return { notified: false, reason: "AMBIGUOUS_SCOPE" };
      }
      if (externalScope.status === "UNRESOLVED") {
        return { notified: false, reason: "UNRESOLVED_SCOPE" };
      }
      if (externalScope.status === "FOUND") {
        targetScopeId = externalScope.scopeId;
        requiredAdminDataClass = "REAL";
      }
    }

    const portfolioIds = await resolveAdmissionsPortfolioRecipientIds(input.institutionId, {
      service,
      // Avoid redundant self-alert when the submitting admin/manager is also a recipient.
      excludeUserIds: actorUserId ? [actorUserId] : [],
      requiredDataClass: requiredAdminDataClass,
    });

    const recipientIds = new Set<string>(portfolioIds);
    if (!ambiguous && ownerId) {
      // Scenario H: counsellor submits own lead — still notify admin; skip self owner push.
      if (!actorUserId || ownerId !== actorUserId) {
        recipientIds.add(ownerId);
      }
    }

    if (recipientIds.size === 0) {
      return { notified: false, reason: "NO_ELIGIBLE_RECIPIENTS" };
    }

    const sourceLabel = sourceDisplayLabel({
      sourceCode: input.sourceCode,
      vendorLabel: input.vendorLabel,
      external,
    });
    const actorName = actorUserId ? await loadUserDisplayName(service, actorUserId) : null;
    const ownerName = lead.assigned_to_user_id
      ? await loadUserDisplayName(service, lead.assigned_to_user_id)
      : null;

    const leadRef = lead.lead_number ? String(lead.lead_number) : "existing lead";
    const studentName = [lead.first_name, lead.last_name === "-" ? null : lead.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();

    // Owner-facing copy differs for internal vs external submissions.
    const ownerRecipients = ownerId && recipientIds.has(ownerId) ? [ownerId] : [];
    const adminRecipients = [...recipientIds].filter((id) => id !== ownerId);

    const operationKey =
      input.duplicateSubmissionId ||
      input.intakeEventId ||
      `lead:${input.existingLeadId}:actor:${actorUserId ?? sourceLabel}:ts:${Date.now()}`;

    let created = 0;

    if (ownerRecipients.length > 0) {
      const title = external ? "Existing Lead Received Again" : "Duplicate Lead Detected";
      const body = external
        ? `A new enquiry matching an existing lead assigned to you has been received (${sourceLabel}).`
        : actorName
          ? `${actorName} attempted to add an existing lead currently assigned to you.`
          : "An internal employee attempted to add an existing lead currently assigned to you.";
      const result = await dispatchNotificationEvent(
        {
          institutionId: input.institutionId,
          scopeId: targetScopeId,
          eventType: "DUPLICATE_LEAD_DETECTED",
          sourceEntityType: "ADMISSION_LEAD",
          sourceEntityId: lead.id,
          recipientUserIds: ownerRecipients,
          title,
          bodyText: body,
          ctaPath: `/admissions/leads/${lead.id}`,
          targetType: "ADMISSION_LEAD",
          targetId: lead.id,
          dedupeKey: `dup-owner:${operationKey}`,
          priority: "HIGH",
        },
        { service },
      );
      created += result.createdNotificationCount;
    }

    if (adminRecipients.length > 0) {
      const assigneeLabel = ownerName
        ? ownerName
        : lead.assigned_to_user_id
          ? "Assigned (owner inactive)"
          : "Unassigned";
      const submitter = actorName
        ? `Employee: ${actorName}`
        : external
          ? `Source: ${sourceLabel}`
          : `Source: ${sourceLabel}`;
      const body = [
        `Existing lead ${leadRef} retained.`,
        studentName ? `Student: ${studentName}.` : null,
        submitter,
        `Assigned: ${assigneeLabel}.`,
        `Match: ${matchCategory}.`,
        "No new lead was created.",
      ]
        .filter(Boolean)
        .join(" ");

      const result = await dispatchNotificationEvent(
        {
          institutionId: input.institutionId,
          scopeId: targetScopeId,
          eventType: "DUPLICATE_LEAD_DETECTED",
          sourceEntityType: "ADMISSION_LEAD",
          sourceEntityId: lead.id,
          recipientUserIds: adminRecipients,
          title: "Duplicate Lead Detected",
          bodyText: body,
          // Admins land on Duplicate Inbox so the notified row is visible in the table.
          ctaPath: "/admissions/duplicates",
          targetType: "ADMISSION_LEAD",
          targetId: lead.id,
          dedupeKey: `dup-admin:${operationKey}`,
          priority: "HIGH",
        },
        { service },
      );
      created += result.createdNotificationCount;
    }

    return { notified: created > 0 };
  } catch {
    return { notified: false, reason: "NOTIFY_FAILED" };
  }
}

export type ImportBatchNotifySummary = {
  institutionId: string;
  batchId: string;
  sourceFilename?: string | null;
  uploadedByUserId?: string | null;
  acceptedNewLeads: number;
  existingUniqueLeads: number;
  /** ownerUserId → unique existing lead count (unassigned key = ""). */
  existingByOwner: Record<string, number>;
  /** ownerUserId → newly created+assigned lead count during this batch. */
  newAssignedByOwner?: Record<string, number>;
  /** ownerUserId → existing lead ids re-submitted in this batch. */
  existingLeadIdsByOwner?: Record<string, string[]>;
  /** ownerUserId → newly created lead ids assigned in this batch. */
  newAssignedLeadIdsByOwner?: Record<string, string[]>;
  failedRows?: number;
};

const IMPORT_SUMMARY_CTA_LEAD_ID_CAP = 80;

/** Lead Desk deep link for the leads named in an owner import summary. */
export function buildImportOwnerLeadDeskCta(leadIds: string[]): string {
  const unique = Array.from(
    new Set(leadIds.map((id) => String(id ?? "").trim()).filter(Boolean)),
  ).slice(0, IMPORT_SUMMARY_CTA_LEAD_ID_CAP);
  const params = new URLSearchParams();
  params.set("queue", "MY");
  params.set("createdPreset", "ALL");
  if (unique.length > 0) params.set("ids", unique.join(","));
  if (unique.length === 1) params.set("desk", unique[0]!);
  return `/admissions/leads?${params.toString()}`;
}

/**
 * One consolidated admin summary + per-counsellor summaries for a finished import batch.
 */
export async function notifyImportBatchLeadSummary(
  input: ImportBatchNotifySummary,
): Promise<{ notified: boolean; reason?: string }> {
  if (!isNotificationsEnabled()) return { notified: false, reason: "FEATURE_DISABLED" };
  if (input.acceptedNewLeads <= 0 && input.existingUniqueLeads <= 0) {
    return { notified: false, reason: "NO_LEAD_ACTIVITY" };
  }

  try {
    const service = createServiceRoleClient();
    const fileLabel = String(input.sourceFilename ?? "lead import").slice(0, 80);
    const adminIds = await resolveAdmissionsAdminRecipientIds(input.institutionId, {
      service,
      excludeUserIds: input.uploadedByUserId ? [input.uploadedByUserId] : [],
    });

    let created = 0;
    if (adminIds.length > 0) {
      const body = [
        `Import "${fileLabel}" finished.`,
        `${input.acceptedNewLeads} new lead(s) created.`,
        `${input.existingUniqueLeads} existing lead(s) submitted again.`,
        input.failedRows ? `${input.failedRows} row(s) failed.` : null,
        "Original ownership and vendor attribution were preserved.",
      ]
        .filter(Boolean)
        .join(" ");

      const result = await dispatchNotificationEvent(
        {
          institutionId: input.institutionId,
          scopeId: null,
          eventType: "IMPORT_LEAD_SUMMARY",
          sourceEntityType: "ADMISSION_LEAD_IMPORT_BATCH",
          sourceEntityId: input.batchId,
          recipientUserIds: adminIds,
          title: "Lead Import Summary",
          bodyText: body,
          ctaPath: `/admissions/imports/${input.batchId}`,
          targetType: "AUTOMATION",
          targetId: input.batchId,
          actorUserId: input.uploadedByUserId ?? null,
          dedupeKey: `import-admin:${input.batchId}`,
          priority: "NORMAL",
          requireAdmissionsScope: true,
        },
        { service },
      );
      created += result.createdNotificationCount;
    }

    const ownerCounts = new Map<
      string,
      { existing: number; assignedNew: number; leadIds: string[] }
    >();
    for (const [ownerId, count] of Object.entries(input.existingByOwner)) {
      if (!ownerId || count <= 0) continue;
      const cur = ownerCounts.get(ownerId) ?? { existing: 0, assignedNew: 0, leadIds: [] };
      cur.existing += count;
      ownerCounts.set(ownerId, cur);
    }
    for (const [ownerId, count] of Object.entries(input.newAssignedByOwner ?? {})) {
      if (!ownerId || count <= 0) continue;
      const cur = ownerCounts.get(ownerId) ?? { existing: 0, assignedNew: 0, leadIds: [] };
      cur.assignedNew += count;
      ownerCounts.set(ownerId, cur);
    }
    for (const [ownerId, leadIds] of Object.entries(input.existingLeadIdsByOwner ?? {})) {
      if (!ownerId || !leadIds?.length) continue;
      const cur = ownerCounts.get(ownerId) ?? {
        existing: leadIds.length,
        assignedNew: 0,
        leadIds: [],
      };
      cur.leadIds.push(...leadIds);
      if (cur.existing <= 0) cur.existing = leadIds.length;
      ownerCounts.set(ownerId, cur);
    }
    for (const [ownerId, leadIds] of Object.entries(input.newAssignedLeadIdsByOwner ?? {})) {
      if (!ownerId || !leadIds?.length) continue;
      const cur = ownerCounts.get(ownerId) ?? {
        existing: 0,
        assignedNew: leadIds.length,
        leadIds: [],
      };
      cur.leadIds.push(...leadIds);
      if (cur.assignedNew <= 0) cur.assignedNew = leadIds.length;
      ownerCounts.set(ownerId, cur);
    }

    for (const [ownerId, counts] of ownerCounts) {
      const eligible = await resolveEligibleLeadOwnerRecipientId(input.institutionId, ownerId, {
        service,
      });
      if (!eligible) continue;
      // Skip uploader self-summary noise when they are also an assignee bucket.
      if (input.uploadedByUserId && eligible === input.uploadedByUserId && counts.existing === 0) {
        continue;
      }

      const parts: string[] = [`Import "${fileLabel}" finished.`];
      if (counts.existing > 0) {
        parts.push(
          `${counts.existing} existing lead(s) assigned to you were submitted again.`,
        );
      }
      if (counts.assignedNew > 0) {
        parts.push(`${counts.assignedNew} new lead(s) were assigned to you.`);
      }
      parts.push("Open Lead Desk to review.");

      const ownerLeadIds = Array.from(
        new Set(counts.leadIds.map((id) => String(id ?? "").trim()).filter(Boolean)),
      );
      const ctaPath = buildImportOwnerLeadDeskCta(ownerLeadIds);
      // Prefer a lead target so counsellors are not blocked by the AUTOMATION ops gate.
      // Multi-lead CTAs still carry all ids; open resolves ownership against the set.
      const primaryLeadId = ownerLeadIds[0] ?? null;

      const result = await dispatchNotificationEvent(
        {
          institutionId: input.institutionId,
          scopeId: null,
          eventType: "IMPORT_LEAD_SUMMARY",
          sourceEntityType: "ADMISSION_LEAD_IMPORT_BATCH",
          sourceEntityId: input.batchId,
          recipientUserIds: [eligible],
          title: "Lead Import Summary",
          bodyText: parts.join(" "),
          ctaPath,
          targetType: primaryLeadId ? "ADMISSION_LEAD" : "AUTOMATION",
          targetId: primaryLeadId ?? input.batchId,
          actorUserId: input.uploadedByUserId ?? null,
          dedupeKey: `import-owner:${input.batchId}:${eligible}`,
          priority: "NORMAL",
          requireAdmissionsScope: true,
        },
        { service },
      );
      created += result.createdNotificationCount;
    }

    return { notified: created > 0 };
  } catch {
    return { notified: false, reason: "NOTIFY_FAILED" };
  }
}

/** Build owner buckets from finished import rows (unique lead ids). */
export async function buildImportBatchNotifySummaryFromRows(
  institutionId: string,
  batchId: string,
  options: {
    service?: ServiceClient;
    sourceFilename?: string | null;
    uploadedByUserId?: string | null;
    acceptedNewLeads: number;
    existingUniqueLeads: number;
    failedRows?: number;
  },
): Promise<ImportBatchNotifySummary> {
  const service = options.service ?? createServiceRoleClient();
  const { data: rows } = await service
    .from("admission_lead_import_rows")
    .select("status, created_lead_id, assigned_to_user_id")
    .eq("batch_id", batchId)
    .eq("institution_id", institutionId)
    .in("status", ["ACCEPTED", "SKIPPED", "DUPLICATE"]);

  const existingLeadIds = new Set<string>();
  const newAssignedLeadIds = new Map<string, Set<string>>();
  const existingByOwnerLeadIds = new Map<string, Set<string>>();

  const leadIdsNeedingOwner = new Set<string>();
  for (const row of rows ?? []) {
    const leadId = row.created_lead_id ? String(row.created_lead_id) : "";
    if (!leadId) continue;
    const status = String(row.status);
    if (status === "SKIPPED" || status === "DUPLICATE") {
      existingLeadIds.add(leadId);
      leadIdsNeedingOwner.add(leadId);
    } else if (status === "ACCEPTED") {
      const assigned = row.assigned_to_user_id ? String(row.assigned_to_user_id) : "";
      if (assigned) {
        const set = newAssignedLeadIds.get(assigned) ?? new Set<string>();
        set.add(leadId);
        newAssignedLeadIds.set(assigned, set);
      }
    }
  }

  // Batch-load current owners for existing leads (ownership may differ from row stamp).
  const existingOwnerByLead = new Map<string, string | null>();
  const idList = [...leadIdsNeedingOwner];
  const CHUNK = 200;
  for (let i = 0; i < idList.length; i += CHUNK) {
    const slice = idList.slice(i, i + CHUNK);
    const { data: leads } = await service
      .from("admission_leads")
      .select("id, assigned_to_user_id")
      .eq("institution_id", institutionId)
      .in("id", slice)
      .is("deleted_at", null);
    for (const lead of leads ?? []) {
      existingOwnerByLead.set(
        String(lead.id),
        lead.assigned_to_user_id ? String(lead.assigned_to_user_id) : null,
      );
    }
  }

  for (const leadId of existingLeadIds) {
    const owner = existingOwnerByLead.get(leadId) ?? null;
    if (!owner) continue;
    const set = existingByOwnerLeadIds.get(owner) ?? new Set<string>();
    set.add(leadId);
    existingByOwnerLeadIds.set(owner, set);
  }

  const existingByOwner: Record<string, number> = {};
  const existingLeadIdsByOwner: Record<string, string[]> = {};
  for (const [owner, set] of existingByOwnerLeadIds) {
    existingByOwner[owner] = set.size;
    existingLeadIdsByOwner[owner] = [...set];
  }
  const newAssignedByOwner: Record<string, number> = {};
  const newAssignedLeadIdsByOwner: Record<string, string[]> = {};
  for (const [owner, set] of newAssignedLeadIds) {
    newAssignedByOwner[owner] = set.size;
    newAssignedLeadIdsByOwner[owner] = [...set];
  }

  return {
    institutionId,
    batchId,
    sourceFilename: options.sourceFilename,
    uploadedByUserId: options.uploadedByUserId,
    acceptedNewLeads: options.acceptedNewLeads,
    existingUniqueLeads: options.existingUniqueLeads || existingLeadIds.size,
    existingByOwner,
    newAssignedByOwner,
    existingLeadIdsByOwner,
    newAssignedLeadIdsByOwner,
    failedRows: options.failedRows,
  };
}

function formatActorRoleLabel(roleCode: string | null | undefined): string {
  const code = String(roleCode ?? "").trim();
  if (!code) return "Admissions staff";
  return code.replace(/_/g, " ");
}

export type NotifyLeadDeletedInput = {
  institutionId: string;
  actorUserId: string;
  reason: string | null;
  deletedAt: string;
  /** Single delete */
  leadId?: string;
  leadNumber?: string | null;
  scopeId?: string | null;
  deletionEventId?: string | null;
  actorRole?: string | null;
  /** Bulk delete */
  bulkOperationId?: string | null;
  deletedCount?: number;
};

/**
 * Admissions Admin + Super Admin alert when leads are soft-deleted.
 * Best-effort; never throws. Actor may receive the alert when eligible.
 */
export async function notifyLeadDeleted(
  input: NotifyLeadDeletedInput,
): Promise<{ notified: boolean; reason?: string }> {
  if (!isNotificationsEnabled()) return { notified: false, reason: "FEATURE_DISABLED" };

  const isBulk =
    typeof input.deletedCount === "number" &&
    input.deletedCount >= 1 &&
    typeof input.bulkOperationId === "string" &&
    input.bulkOperationId.length > 0;
  const isSingle = !isBulk && typeof input.leadId === "string" && input.leadId.length > 0;
  if (!isBulk && !isSingle) {
    return { notified: false, reason: "INVALID_INPUT" };
  }

  try {
    const service = createServiceRoleClient();
    const [adminIds, superAdminIds] = await Promise.all([
      resolveAdmissionsAdminRecipientIds(input.institutionId, { service }),
      resolveSuperAdminRecipientIds(input.institutionId, { service }),
    ]);
    const recipientIds = [...new Set([...adminIds, ...superAdminIds])];
    if (recipientIds.length === 0) {
      return { notified: false, reason: "NO_ELIGIBLE_RECIPIENTS" };
    }

    const actorName = await loadUserDisplayName(service, input.actorUserId);
    const actorRoleLabel = formatActorRoleLabel(input.actorRole);
    const actorLead = actorName ? `${actorName} (${actorRoleLabel})` : actorRoleLabel;
    const reasonLine = input.reason ? `Reason: ${input.reason}.` : "";
    const when = formatDeletionNotifyTime(input.deletedAt);

    if (isBulk) {
      const count = input.deletedCount ?? 0;
      const bulkId = input.bulkOperationId!;
      const body = [
        `${actorLead} deleted ${count} lead(s).`,
        reasonLine,
        when ? `Time: ${when}.` : null,
        `Bulk operation ${bulkId.slice(0, 8)}.`,
      ]
        .filter(Boolean)
        .join(" ");

      const result = await dispatchNotificationEvent(
        {
          institutionId: input.institutionId,
          scopeId: null,
          eventType: "LEAD_DELETED",
          sourceEntityType: "ADMISSION_LEAD",
          sourceEntityId: bulkId,
          recipientUserIds: recipientIds,
          title: "Leads deleted (bulk)",
          bodyText: body,
          ctaPath: `/admissions/deleted-leads?bulk=${bulkId}`,
          targetType: "ADMISSION_LEAD",
          targetId: bulkId,
          actorUserId: input.actorUserId,
          dedupeKey: `lead-deleted-bulk:${bulkId}`,
          priority: "HIGH",
        },
        { service },
      );
      return { notified: result.createdNotificationCount > 0 };
    }

    const leadRef = input.leadNumber ? String(input.leadNumber) : "lead";
    const body = [
      `${actorLead} deleted lead ${leadRef}.`,
      reasonLine,
      when ? `Time: ${when}.` : null,
    ]
      .filter(Boolean)
      .join(" ");
    const dedupe =
      input.deletionEventId ??
      `lead-deleted:${input.leadId}:${input.deletedAt.slice(0, 19)}`;

    const result = await dispatchNotificationEvent(
      {
        institutionId: input.institutionId,
        scopeId: input.scopeId ?? null,
        eventType: "LEAD_DELETED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: input.leadId!,
        recipientUserIds: recipientIds,
        title: "Lead deleted",
        bodyText: body,
        ctaPath: `/admissions/deleted-leads/${input.leadId}`,
        targetType: "ADMISSION_LEAD",
        targetId: input.leadId!,
        actorUserId: input.actorUserId,
        dedupeKey: `lead-deleted:${dedupe}`,
        priority: "HIGH",
      },
      { service },
    );
    return { notified: result.createdNotificationCount > 0 };
  } catch {
    return { notified: false, reason: "NOTIFY_FAILED" };
  }
}

export type ProcessLeadDeletionNotifyIntentsInput = {
  institutionId: string;
  bulkOperationId?: string | null;
  deletionEventIds?: string[];
};

/**
 * Drain PENDING rows from admission_lead_deletion_notify_intents.
 * Best-effort; never throws to deleteLeads callers.
 */
export async function processLeadDeletionNotifyIntents(
  input: ProcessLeadDeletionNotifyIntentsInput,
): Promise<void> {
  try {
    const service = createServiceRoleClient();
    const nowIso = new Date().toISOString();

    const markIntent = async (
      id: string,
      patch: Record<string, unknown>,
    ): Promise<void> => {
      await service
        .from("admission_lead_deletion_notify_intents")
        .update({ ...patch, updated_at: nowIso })
        .eq("id", id);
    };

    if (!isNotificationsEnabled()) {
      if (input.bulkOperationId) {
        await service
          .from("admission_lead_deletion_notify_intents")
          .update({ status: "DEFERRED", last_error: "FEATURE_DISABLED", updated_at: nowIso })
          .eq("institution_id", input.institutionId)
          .eq("bulk_operation_id", input.bulkOperationId)
          .eq("status", "PENDING");
      }
      if (input.deletionEventIds?.length) {
        await service
          .from("admission_lead_deletion_notify_intents")
          .update({ status: "DEFERRED", last_error: "FEATURE_DISABLED", updated_at: nowIso })
          .eq("institution_id", input.institutionId)
          .in("deletion_event_id", input.deletionEventIds)
          .eq("kind", "SINGLE")
          .eq("status", "PENDING");
      }
      return;
    }

    if (input.bulkOperationId) {
      const { data: bulkRows, error: bulkError } = await service
        .from("admission_lead_deletion_notify_intents")
        .select("*")
        .eq("institution_id", input.institutionId)
        .eq("bulk_operation_id", input.bulkOperationId)
        .eq("kind", "BULK")
        .eq("status", "PENDING")
        .limit(1);
      if (bulkError) return;

      const bulkIntent = bulkRows?.[0] as Record<string, unknown> | undefined;
      if (bulkIntent && typeof bulkIntent.id === "string") {
        const result = await notifyLeadDeleted({
          institutionId: input.institutionId,
          actorUserId: String(bulkIntent.actor_user_id ?? ""),
          reason: typeof bulkIntent.reason === "string" ? bulkIntent.reason : null,
          deletedAt:
            typeof bulkIntent.deleted_at === "string"
              ? bulkIntent.deleted_at
              : nowIso,
          bulkOperationId: input.bulkOperationId,
          deletedCount: Number(bulkIntent.deleted_count ?? 1),
          actorRole:
            typeof bulkIntent.actor_role === "string" ? bulkIntent.actor_role : null,
        });
        let bulkOk = false;
        if (result.reason === "NO_ELIGIBLE_RECIPIENTS") {
          await markIntent(bulkIntent.id, {
            status: "FAILED",
            attempts: Number(bulkIntent.attempts ?? 0) + 1,
            last_error: "NO_ELIGIBLE_RECIPIENTS",
          });
        } else if (result.notified) {
          bulkOk = true;
          await markIntent(bulkIntent.id, {
            status: "DELIVERED",
            attempts: Number(bulkIntent.attempts ?? 0) + 1,
            last_error: null,
          });
        } else {
          await markIntent(bulkIntent.id, {
            status: "FAILED",
            attempts: Number(bulkIntent.attempts ?? 0) + 1,
            last_error: result.reason ?? "NOTIFY_FAILED",
          });
        }

        // Individual rows are covered by the bulk summary only after successful fanout.
        // Leave them PENDING on failure so a later retry can re-process the bulk intent.
        if (bulkOk && input.deletionEventIds?.length) {
          await service
            .from("admission_lead_deletion_notify_intents")
            .update({
              status: "DELIVERED",
              last_error: "COVERED_BY_BULK",
              updated_at: nowIso,
            })
            .eq("institution_id", input.institutionId)
            .eq("kind", "SINGLE")
            .in("deletion_event_id", input.deletionEventIds)
            .eq("status", "PENDING");
        }
      }
      return;
    }

    if (!input.deletionEventIds?.length) return;

    const { data: singleRows, error: singleError } = await service
      .from("admission_lead_deletion_notify_intents")
      .select("*")
      .eq("institution_id", input.institutionId)
      .eq("kind", "SINGLE")
      .in("deletion_event_id", input.deletionEventIds)
      .eq("status", "PENDING");
    if (singleError) return;

    for (const row of singleRows ?? []) {
      const intent = row as Record<string, unknown>;
      const id = typeof intent.id === "string" ? intent.id : null;
      if (!id) continue;

      const result = await notifyLeadDeleted({
        institutionId: input.institutionId,
        actorUserId: String(intent.actor_user_id ?? ""),
        reason: typeof intent.reason === "string" ? intent.reason : null,
        deletedAt:
          typeof intent.deleted_at === "string" ? intent.deleted_at : nowIso,
        leadId: typeof intent.lead_id === "string" ? intent.lead_id : undefined,
        leadNumber:
          typeof intent.lead_number === "string" ? intent.lead_number : null,
        scopeId: typeof intent.scope_id === "string" ? intent.scope_id : null,
        deletionEventId:
          typeof intent.deletion_event_id === "string"
            ? intent.deletion_event_id
            : null,
        actorRole:
          typeof intent.actor_role === "string" ? intent.actor_role : null,
      });

      if (result.reason === "NO_ELIGIBLE_RECIPIENTS") {
        await markIntent(id, {
          status: "FAILED",
          attempts: Number(intent.attempts ?? 0) + 1,
          last_error: "NO_ELIGIBLE_RECIPIENTS",
        });
      } else if (result.notified) {
        await markIntent(id, {
          status: "DELIVERED",
          attempts: Number(intent.attempts ?? 0) + 1,
          last_error: null,
        });
      } else {
        await markIntent(id, {
          status: "FAILED",
          attempts: Number(intent.attempts ?? 0) + 1,
          last_error: result.reason ?? "NOTIFY_FAILED",
        });
      }
    }
  } catch {
    // never throw
  }
}

function formatDeletionNotifyTime(iso: string): string {
  return formatDisplayDateTime(iso, { timeZone: "Asia/Kolkata", fallback: "" });
}

/**
 * Worker drain for PENDING deletion notify intents (BULK first, then SINGLE).
 * Safe to call without an open browser tab; durable outbox remains source of truth.
 */
export async function processPendingLeadDeletionNotifyIntents(options: {
  limit?: number;
} = {}): Promise<{ processed: number }> {
  const limit = Math.max(1, Math.min(options.limit ?? 25, 100));
  let processed = 0;
  try {
    const service = createServiceRoleClient();
    const { data: bulkRows } = await service
      .from("admission_lead_deletion_notify_intents")
      .select("institution_id, bulk_operation_id")
      .eq("kind", "BULK")
      .eq("status", "PENDING")
      .order("created_at", { ascending: true })
      .limit(limit);

    for (const row of bulkRows ?? []) {
      const institutionId =
        typeof row.institution_id === "string" ? row.institution_id : null;
      const bulkOperationId =
        typeof row.bulk_operation_id === "string" ? row.bulk_operation_id : null;
      if (!institutionId || !bulkOperationId) continue;
      await processLeadDeletionNotifyIntents({ institutionId, bulkOperationId });
      processed += 1;
    }

    const remaining = Math.max(0, limit - processed);
    if (remaining === 0) return { processed };

    const { data: singleRows } = await service
      .from("admission_lead_deletion_notify_intents")
      .select("institution_id, deletion_event_id")
      .eq("kind", "SINGLE")
      .eq("status", "PENDING")
      .order("created_at", { ascending: true })
      .limit(remaining);

    const byInstitution = new Map<string, string[]>();
    for (const row of singleRows ?? []) {
      const institutionId =
        typeof row.institution_id === "string" ? row.institution_id : null;
      const eventId =
        typeof row.deletion_event_id === "string" ? row.deletion_event_id : null;
      if (!institutionId || !eventId) continue;
      const list = byInstitution.get(institutionId) ?? [];
      list.push(eventId);
      byInstitution.set(institutionId, list);
    }
    for (const [institutionId, deletionEventIds] of byInstitution) {
      await processLeadDeletionNotifyIntents({ institutionId, deletionEventIds });
      processed += deletionEventIds.length;
    }
  } catch {
    // never throw to workers
  }
  return { processed };
}

export type NotifyBulkLeadAssignmentSummaryInput = {
  institutionId: string;
  operationBatchId: string;
  actorUserId?: string | null;
  scopeId?: string | null;
  assignedCountsByUser?: Record<string, number>;
  reassignedCountsByUser?: Record<string, number>;
  removedCountsByUser?: Record<string, number>;
  service?: ServiceClient;
};

/**
 * Sends at most one coalesced summary notification per recipient user for a bulk
 * lead assignment/reassignment operation, preventing alert floods and spam.
 */
export async function notifyBulkLeadAssignmentSummary(
  input: NotifyBulkLeadAssignmentSummaryInput,
): Promise<{ sent: number }> {
  if (!isNotificationsEnabled()) return { sent: 0 };
  if (!input.operationBatchId) return { sent: 0 };

  const service = input.service ?? createServiceRoleClient();
  let sent = 0;

  const groups: Array<{
    counts: Record<string, number> | undefined;
    eventType: "LEAD_ASSIGNED" | "LEAD_REASSIGNED" | "LEAD_UNASSIGNED";
    dedupePrefix: string;
    pluralBody: (count: number) => string;
  }> = [
    {
      counts: input.assignedCountsByUser,
      eventType: "LEAD_ASSIGNED",
      dedupePrefix: "bulk-assign",
      pluralBody: (n) =>
        `${n} new admissions leads have been assigned to you. Open ISSM to view the details.`,
    },
    {
      counts: input.reassignedCountsByUser,
      eventType: "LEAD_REASSIGNED",
      dedupePrefix: "bulk-reassign",
      pluralBody: (n) =>
        `${n} admissions leads have been reassigned to you. Open ISSM to review them.`,
    },
    {
      counts: input.removedCountsByUser,
      eventType: "LEAD_UNASSIGNED",
      dedupePrefix: "bulk-unassign",
      pluralBody: (n) =>
        `${n} leads are no longer assigned to you. Open ISSM for details.`,
    },
  ];

  for (const group of groups) {
    const entries = Object.entries(group.counts ?? {}).filter(([, count]) => count > 0);
    if (entries.length === 0) continue;
    const tpl = resolveNotificationTemplate(group.eventType);

    for (const [rawUserId, count] of entries) {
      const eligibleId = await resolveEligibleLeadOwnerRecipientId(
        input.institutionId,
        rawUserId,
        { service },
      );
      if (!eligibleId) continue;
      // Avoid noisy ownership-removed alert if actor removed leads from themselves.
      if (group.eventType === "LEAD_UNASSIGNED" && input.actorUserId === eligibleId) {
        continue;
      }
      const res = await dispatchNotificationEvent(
        {
          institutionId: input.institutionId,
          scopeId: input.scopeId ?? null,
          actorUserId: input.actorUserId ?? null,
          eventType: group.eventType,
          sourceEntityType: "ADMISSION_LEAD",
          sourceEntityId: input.operationBatchId,
          recipientUserIds: [eligibleId],
          title: tpl.title,
          bodyText: count > 1 ? group.pluralBody(count) : tpl.body,
          ctaPath: tpl.defaultCtaPath,
          targetType: "ADMISSION_LEAD",
          targetId: null,
          dedupeKey: `${group.dedupePrefix}:${input.operationBatchId}:${eligibleId}`,
          priority: tpl.priority,
        },
        { service },
      );
      sent += res.createdNotificationCount;
    }
  }

  return { sent };
}

