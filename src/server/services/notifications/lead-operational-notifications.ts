/**
 * Internal-only operational notifications for admissions lead create / duplicate /
 * import-summary events. Recipients are always authorised Admissions Admin and
 * (when reliably established) the current assigned counsellor — never vendors,
 * students, or external integrations.
 */
import "server-only";

import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { dispatchNotificationEvent } from "@/server/services/notifications/service";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

const STAFF_VENDOR_PREFIX = "STAFF:";

export type LeadSubmissionOrigin = "INTERNAL" | "EXTERNAL" | "IMPORT";

/** Active Admissions Admin (+ module/GSA admins). Never includes Managers by default. */
export async function resolveAdmissionsAdminRecipientIds(
  institutionId: string,
  options: { service?: ServiceClient; excludeUserIds?: readonly string[] } = {},
): Promise<string[]> {
  const service = options.service ?? createServiceRoleClient();
  const userIds = new Set<string>();

  const { data: staffRows } = await service
    .from("admissions_staff_memberships")
    .select("user_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .eq("role_code", "ADMISSIONS_ADMIN");
  for (const row of staffRows ?? []) {
    userIds.add(String(row.user_id));
  }

  async function loadAdmissionsModuleAdmins(): Promise<Array<{ user_id: unknown }>> {
    const direct = await service
      .from("user_module_roles")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("module_code", "ADMISSIONS")
      .eq("role_code", "MODULE_ADMIN")
      .eq("status", "ACTIVE");
    if (!direct.error) {
      return (direct.data ?? []) as Array<{ user_id: unknown }>;
    }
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

  for (const row of moduleAdminRows ?? []) {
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
  return [...userIds].filter((id) => !exclude.has(id));
}

/** Owner is eligible only when active institution member with admissions staff membership. */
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
    .select("user_id")
    .eq("institution_id", institutionId)
    .eq("user_id", ownerUserId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (!membership?.user_id) return null;
  return String(membership.user_id);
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

    const adminIds = await resolveAdmissionsAdminRecipientIds(input.institutionId, {
      service,
      // Avoid redundant self-alert when the submitting admin is also an admin recipient.
      excludeUserIds: actorUserId ? [actorUserId] : [],
    });

    const recipientIds = new Set<string>(adminIds);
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
          scopeId: lead.scope_id,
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
          scopeId: lead.scope_id,
          eventType: "DUPLICATE_LEAD_DETECTED",
          sourceEntityType: "ADMISSION_LEAD",
          sourceEntityId: lead.id,
          recipientUserIds: adminRecipients,
          title: "Duplicate Lead Detected",
          bodyText: body,
          ctaPath: `/admissions/leads/${lead.id}`,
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
  failedRows?: number;
};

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

    const ownerCounts = new Map<string, { existing: number; assignedNew: number }>();
    for (const [ownerId, count] of Object.entries(input.existingByOwner)) {
      if (!ownerId || count <= 0) continue;
      const cur = ownerCounts.get(ownerId) ?? { existing: 0, assignedNew: 0 };
      cur.existing += count;
      ownerCounts.set(ownerId, cur);
    }
    for (const [ownerId, count] of Object.entries(input.newAssignedByOwner ?? {})) {
      if (!ownerId || count <= 0) continue;
      const cur = ownerCounts.get(ownerId) ?? { existing: 0, assignedNew: 0 };
      cur.assignedNew += count;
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
          ctaPath: "/admissions/leads",
          targetType: "AUTOMATION",
          targetId: input.batchId,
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
  for (const [owner, set] of existingByOwnerLeadIds) {
    existingByOwner[owner] = set.size;
  }
  const newAssignedByOwner: Record<string, number> = {};
  for (const [owner, set] of newAssignedLeadIds) {
    newAssignedByOwner[owner] = set.size;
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
    failedRows: options.failedRows,
  };
}
