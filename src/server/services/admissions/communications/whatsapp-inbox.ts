import "server-only";

import {
  WHATSAPP_CONVERSATION_ID_KEY,
  WHATSAPP_SESSION_BODY_KEY,
  WHATSAPP_SESSION_MEDIA_FILENAME_KEY,
  WHATSAPP_SESSION_MEDIA_LINK_KEY,
  WHATSAPP_SESSION_MEDIA_TYPE_KEY,
  canCounsellorReplyToConversation,
  canLinkWhatsAppLead,
  canManageWhatsAppAssignment,
  isWhatsAppInboxScope,
  isWhatsAppSessionWindowOpen,
  sanitizeSessionText,
  type WhatsAppInboxScope,
} from "@/lib/admissions/communications/whatsapp-inbox-policy";
import {
  evaluateWhatsAppSendGate,
  isSafeWhatsAppMediaLink,
  isValidWhatsAppE164,
  normalizeWhatsAppE164,
  parseWhatsAppChannelSecurityConfig,
  type WhatsAppSessionMediaType,
} from "@/lib/admissions/communications/whatsapp-security";
import {
  dataClassColumnMissing,
  isIdentityVisibleToActor,
  resolveStoredDataClass,
} from "@/lib/identity/data-class";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsLeadOpsManager,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  filterVisibleRows,
  loadActorScopeContext,
  selectWithOptionalScope,
} from "@/server/identity/service-scope";
import { assertWhatsAppOutboundRateLimit } from "@/server/services/admissions/communications/jobs";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { loadWhatsAppConsentStatus } from "@/server/services/admissions/communications/whatsapp-consent";
import { persistWhatsAppOutboundMessage } from "@/server/services/admissions/communications/whatsapp-outbound-persist";
import type {
  AdmissionCommunicationJob,
  AdmissionCommunicationTemplate,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export type WhatsAppInboxConversationRow = {
  id: string;
  institution_id: string;
  lead_id: string | null;
  wa_id: string | null;
  mobile_e164: string;
  status: string;
  assigned_counsellor_user_id: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  service_window_expires_at: string | null;
  match_reason: string | null;
  last_message_preview: string | null;
  last_message_at: string | null;
  last_message_direction: string | null;
  staff_last_read_at: string | null;
  unread_inbound_count: number;
  created_at: string;
  updated_at: string;
  lead_full_name: string | null;
  lead_number: string | null;
  programme_label: string | null;
  assigned_counsellor_name: string | null;
  consent_status: string | null;
  window_open: boolean;
};

export type WhatsAppInboxMessageRow = {
  id: string;
  conversation_id: string;
  lead_id: string | null;
  direction: string;
  message_type: string;
  body_text: string | null;
  media_kind: string | null;
  media_id: string | null;
  media_mime_type: string | null;
  media_filename: string | null;
  provider_message_id: string | null;
  outbound_job_id: string | null;
  delivery_status: string | null;
  provider_timestamp: string | null;
  sent_by_user_id: string | null;
  sent_by_name: string | null;
  created_at: string;
  last_error_message: string | null;
};

export type WhatsAppInboxListResult = {
  items: WhatsAppInboxConversationRow[];
  page: number;
  pageSize: number;
  total: number;
  scope: WhatsAppInboxScope;
};

export type WhatsAppInboxThreadResult = {
  conversation: WhatsAppInboxConversationRow;
  messages: WhatsAppInboxMessageRow[];
  assignmentEvents: Array<{
    id: string;
    event_type: string;
    from_counsellor_user_id: string | null;
    to_counsellor_user_id: string | null;
    from_lead_id: string | null;
    to_lead_id: string | null;
    from_status: string | null;
    to_status: string | null;
    notes: string | null;
    performed_by: string | null;
    created_at: string;
  }>;
  canReply: boolean;
  canAssign: boolean;
  canLinkLead: boolean;
  windowOpen: boolean;
};

function displayName(row: {
  full_name?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
  email?: string | null;
} | null): string | null {
  if (!row) return null;
  const full = String(row.full_name ?? "").trim();
  if (full) return full;
  const parts = [row.first_name, row.middle_name, row.last_name]
    .filter((part) => typeof part === "string" && part.trim().length > 0 && part.trim() !== "-")
    .join(" ")
    .trim();
  if (parts) return parts;
  return row.email ?? null;
}

async function enrichConversations(
  ctx: AdmissionsAccessContext,
  rows: Array<Record<string, unknown>>,
): Promise<WhatsAppInboxConversationRow[]> {
  if (rows.length === 0) return [];
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const institutionId = ctx.session.user.institution_id;
  const leadIds = [
    ...new Set(rows.map((r) => r.lead_id as string | null).filter((id): id is string => Boolean(id))),
  ];
  const counsellorIds = [
    ...new Set(
      rows
        .map((r) => r.assigned_counsellor_user_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const leadsById = new Map<
    string,
    { full_name: string | null; lead_number: string | null; programme_label: string | null }
  >();
  if (leadIds.length > 0) {
    const leadsRes = await selectWithOptionalScope(
      (cols) =>
        service
          .from("admission_leads")
          .select(cols)
          .eq("institution_id", institutionId)
          .in("id", leadIds),
      "id, first_name, middle_name, last_name, lead_number, programme_id",
    );
    const visibleLeads = await filterVisibleRows(
      (leadsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
      scopeCtx,
      service,
    );
    const programmeIds = [
      ...new Set(
        visibleLeads
          .map((l) => l.programme_id)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    ];
    const programmeLabels = new Map<string, string>();
    if (programmeIds.length > 0) {
      const { data: progs } = await service
        .from("programmes")
        .select("id, code, name")
        .eq("institution_id", institutionId)
        .in("id", programmeIds);
      for (const prog of (progs ?? []) as Array<{ id: string; code?: string | null; name?: string | null }>) {
        const label = [prog.code, prog.name].filter(Boolean).join(" — ").trim();
        if (label) programmeLabels.set(prog.id, label);
      }
    }
    for (const lead of visibleLeads) {
      const progId = typeof lead.programme_id === "string" ? lead.programme_id : null;
      leadsById.set(lead.id as string, {
        full_name: displayName(lead as never),
        lead_number: (lead.lead_number as string | null) ?? null,
        programme_label: progId ? (programmeLabels.get(progId) ?? null) : null,
      });
    }
  }

  const namesById = new Map<string, string>();
  if (counsellorIds.length > 0) {
    const scopedUsers = await service
      .from("users")
      .select("id, full_name, first_name, last_name, email, data_class")
      .eq("institution_id", institutionId)
      .in("id", counsellorIds);
    const users =
      scopedUsers.error && dataClassColumnMissing(scopedUsers.error)
        ? (
            await service
              .from("users")
              .select("id, full_name, first_name, last_name, email")
              .eq("institution_id", institutionId)
              .in("id", counsellorIds)
          ).data
        : scopedUsers.data;
    const hasDataClass = !scopedUsers.error;
    for (const user of (users ?? []) as Array<Record<string, unknown>>) {
      const uid = String(user.id);
      if (hasDataClass && scopeCtx.scopesAvailable) {
        const targetClass = resolveStoredDataClass(user.data_class as string | null | undefined);
        if (!isIdentityVisibleToActor(scopeCtx.actorKind, targetClass, uid === ctx.session.user.id)) {
          continue;
        }
      }
      namesById.set(uid, displayName(user as never) ?? "Staff");
    }
  }

  const visibleLeadIds = [...leadsById.keys()];
  const consentByLead = new Map<string, string>();
  if (visibleLeadIds.length > 0) {
    const { data: consents } = await service
      .from("admission_whatsapp_consent")
      .select("lead_id, status")
      .eq("institution_id", institutionId)
      .in("lead_id", visibleLeadIds);
    for (const row of consents ?? []) {
      consentByLead.set(row.lead_id as string, row.status as string);
    }
  }

  return rows.map((row) => {
    const leadId = (row.lead_id as string | null) ?? null;
    const lead = leadId ? leadsById.get(leadId) : null;
    const assignedId = (row.assigned_counsellor_user_id as string | null) ?? null;
    return {
      id: row.id as string,
      institution_id: row.institution_id as string,
      lead_id: leadId,
      wa_id: (row.wa_id as string | null) ?? null,
      mobile_e164: row.mobile_e164 as string,
      status: row.status as string,
      assigned_counsellor_user_id: assignedId,
      last_inbound_at: (row.last_inbound_at as string | null) ?? null,
      last_outbound_at: (row.last_outbound_at as string | null) ?? null,
      service_window_expires_at: (row.service_window_expires_at as string | null) ?? null,
      match_reason: (row.match_reason as string | null) ?? null,
      last_message_preview: (row.last_message_preview as string | null) ?? null,
      last_message_at: (row.last_message_at as string | null) ?? null,
      last_message_direction: (row.last_message_direction as string | null) ?? null,
      staff_last_read_at: (row.staff_last_read_at as string | null) ?? null,
      unread_inbound_count: Number(row.unread_inbound_count ?? 0),
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
      lead_full_name: lead?.full_name ?? null,
      lead_number: lead?.lead_number ?? null,
      programme_label: lead?.programme_label ?? null,
      assigned_counsellor_name: assignedId ? (namesById.get(assignedId) ?? null) : null,
      consent_status: leadId ? (consentByLead.get(leadId) ?? null) : null,
      window_open: isWhatsAppSessionWindowOpen(
        (row.service_window_expires_at as string | null) ?? null,
      ),
    };
  });
}

export async function listWhatsAppTemplatesForInbox(): Promise<
  AdmissionCommunicationTemplate[]
> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_communication_templates")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("channel", "WHATSAPP")
    .eq("active", true)
    .order("name", { ascending: true });
  if (error) {
    logger.error("listWhatsAppTemplatesForInbox failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Templates could not be loaded.");
  }
  return (data ?? [])
    .filter((row) => Boolean(row.whatsapp_template_name))
    .map((row) => row as AdmissionCommunicationTemplate);
}

export async function listWhatsAppInbox(input: {
  scope?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  status?: string;
}): Promise<WhatsAppInboxListResult> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();

  const scopeRaw = String(input.scope ?? "MY").toUpperCase();
  const scope: WhatsAppInboxScope = isWhatsAppInboxScope(scopeRaw) ? scopeRaw : "MY";

  const page = Math.max(1, Number(input.page ?? 1) || 1);
  const pageSize = Math.min(50, Math.max(10, Number(input.pageSize ?? 25) || 25));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const search = sanitizeSearchTerm(input.search ?? "");

  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_whatsapp_conversations")
    .select("*", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .order("updated_at", { ascending: false });

  switch (scope) {
    case "MY":
      query = query.eq("assigned_counsellor_user_id", ctx.session.user.id);
      break;
    case "UNASSIGNED":
      query = query.is("assigned_counsellor_user_id", null).in("status", ["OPEN", "UNMATCHED", "AMBIGUOUS"]);
      break;
    case "UNMATCHED":
      query = query.eq("status", "UNMATCHED");
      break;
    case "AMBIGUOUS":
      query = query.eq("status", "AMBIGUOUS");
      break;
    case "OPEN":
      query = query.eq("status", "OPEN");
      break;
    case "CLOSED":
      query = query.eq("status", "CLOSED");
      break;
    case "OPTED_OUT":
      query = query.eq("status", "OPTED_OUT");
      break;
    case "ALL":
    default:
      break;
  }

  if (input.status && input.status !== "ALL") {
    query = query.eq("status", input.status);
  }
  if (search) {
    query = query.or(`mobile_e164.ilike.%${search}%,match_reason.ilike.%${search}%`);
  }

  const { data, error, count } = await query.range(from, to);
  if (error) {
    logger.error("listWhatsAppInbox failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "WhatsApp conversations could not be loaded.");
  }

  let items = await enrichConversations(ctx, (data ?? []) as Array<Record<string, unknown>>);
  if (search) {
    const needle = search.toLowerCase();
    items = items.filter(
      (row) =>
        row.mobile_e164.includes(needle) ||
        (row.lead_full_name ?? "").toLowerCase().includes(needle) ||
        (row.lead_number ?? "").toLowerCase().includes(needle) ||
        (row.programme_label ?? "").toLowerCase().includes(needle),
    );
  }

  return {
    items,
    page,
    pageSize,
    total: count ?? items.length,
    scope,
  };
}

export async function getWhatsAppInboxThread(
  conversationId: string,
): Promise<WhatsAppInboxThreadResult> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: conversation, error } = await supabase
    .from("admission_whatsapp_conversations")
    .select("*")
    .eq("id", conversationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error || !conversation) {
    throw new AppError("NOT_FOUND", "Conversation was not found.");
  }

  const { data: messages, error: msgError } = await supabase
    .from("admission_whatsapp_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (msgError) {
    logger.error("getWhatsAppInboxThread messages failed", { code: msgError.code });
    throw new AppError("INTERNAL_ERROR", "Messages could not be loaded.");
  }

  const eventsResult = await supabase
    .from("admission_whatsapp_assignment_events")
    .select(
      "id, event_type, from_counsellor_user_id, to_counsellor_user_id, from_lead_id, to_lead_id, from_status, to_status, notes, performed_by, created_at",
    )
    .eq("conversation_id", conversationId)
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false })
    .limit(50);
  const events = eventsResult.error ? [] : (eventsResult.data ?? []);

  const senderIds = [
    ...new Set(
      (messages ?? [])
        .map((m) => m.sent_by_user_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const namesById = new Map<string, string>();
  if (senderIds.length > 0) {
    const service = createServiceRoleClient();
    const { data: users } = await service
      .from("users")
      .select("id, full_name, first_name, last_name, email")
      .eq("institution_id", institutionId)
      .in("id", senderIds);
    for (const user of users ?? []) {
      namesById.set(user.id as string, displayName(user as never) ?? "Staff");
    }
  }

  const jobIds = [
    ...new Set(
      (messages ?? [])
        .map((m) => m.outbound_job_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const jobErrors = new Map<string, string | null>();
  if (jobIds.length > 0) {
    const service = createServiceRoleClient();
    const { data: jobs } = await service
      .from("admission_communication_jobs")
      .select("id, last_error_message")
      .eq("institution_id", institutionId)
      .in("id", jobIds);
    for (const job of jobs ?? []) {
      jobErrors.set(job.id as string, (job.last_error_message as string | null) ?? null);
    }
  }

  const [enriched] = await enrichConversations(ctx, [conversation as Record<string, unknown>]);
  const windowOpen = isWhatsAppSessionWindowOpen(enriched.service_window_expires_at);

  return {
    conversation: enriched,
    messages: (messages ?? []).map((m) => ({
      id: m.id as string,
      conversation_id: m.conversation_id as string,
      lead_id: (m.lead_id as string | null) ?? null,
      direction: m.direction as string,
      message_type: m.message_type as string,
      body_text: (m.body_text as string | null) ?? null,
      media_kind: (m.media_kind as string | null) ?? null,
      media_id: (m.media_id as string | null) ?? null,
      media_mime_type: (m.media_mime_type as string | null) ?? null,
      media_filename: (m.media_filename as string | null) ?? null,
      provider_message_id: (m.provider_message_id as string | null) ?? null,
      outbound_job_id: (m.outbound_job_id as string | null) ?? null,
      delivery_status: (m.delivery_status as string | null) ?? null,
      provider_timestamp: (m.provider_timestamp as string | null) ?? null,
      sent_by_user_id: (m.sent_by_user_id as string | null) ?? null,
      sent_by_name: m.sent_by_user_id
        ? (namesById.get(m.sent_by_user_id as string) ?? null)
        : null,
      created_at: m.created_at as string,
      last_error_message: m.outbound_job_id
        ? (jobErrors.get(m.outbound_job_id as string) ?? null)
        : null,
    })),
    assignmentEvents: (events ?? []) as WhatsAppInboxThreadResult["assignmentEvents"],
    canReply: canCounsellorReplyToConversation({
      canManageLeadOps: ctx.canManageLeadOps,
      canManageLeads: ctx.canManageLeads,
      actorUserId: ctx.session.user.id,
      assignedCounsellorUserId: enriched.assigned_counsellor_user_id,
      status: enriched.status,
    }),
    canAssign: canManageWhatsAppAssignment({ canManageLeadOps: ctx.canManageLeadOps }),
    canLinkLead: canLinkWhatsAppLead({
      canManageLeadOps: ctx.canManageLeadOps,
      status: enriched.status,
    }),
    windowOpen,
  };
}

export async function markWhatsAppConversationRead(conversationId: string): Promise<void> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_whatsapp_conversations")
    .update({
      staff_last_read_at: new Date().toISOString(),
      unread_inbound_count: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", conversationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    throw new AppError("NOT_FOUND", "Conversation was not found.");
  }
}

async function loadConversationForWrite(conversationId: string, institutionId: string) {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_whatsapp_conversations")
    .select("*")
    .eq("id", conversationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error || !data) throw new AppError("NOT_FOUND", "Conversation was not found.");
  return { service, conversation: data as Record<string, unknown> };
}

async function recordAssignmentEvent(input: {
  service: ReturnType<typeof createServiceRoleClient>;
  institutionId: string;
  conversationId: string;
  eventType: "ASSIGNED" | "REASSIGNED" | "UNASSIGNED" | "LEAD_LINKED" | "STATUS_CHANGED";
  fromCounsellorUserId?: string | null;
  toCounsellorUserId?: string | null;
  fromLeadId?: string | null;
  toLeadId?: string | null;
  fromStatus?: string | null;
  toStatus?: string | null;
  notes?: string | null;
  performedBy: string;
}) {
  await input.service.from("admission_whatsapp_assignment_events").insert({
    institution_id: input.institutionId,
    conversation_id: input.conversationId,
    event_type: input.eventType,
    from_counsellor_user_id: input.fromCounsellorUserId ?? null,
    to_counsellor_user_id: input.toCounsellorUserId ?? null,
    from_lead_id: input.fromLeadId ?? null,
    to_lead_id: input.toLeadId ?? null,
    from_status: input.fromStatus ?? null,
    to_status: input.toStatus ?? null,
    notes: input.notes ? input.notes.slice(0, 500) : null,
    performed_by: input.performedBy,
  });
}

async function recordLeadCrmEvent(input: {
  service: ReturnType<typeof createServiceRoleClient>;
  institutionId: string;
  leadId: string | null;
  eventType: string;
  remarks: string;
  performedBy: string;
}) {
  if (!input.leadId) return;
  await input.service.from("admission_lead_crm_events").insert({
    institution_id: input.institutionId,
    lead_id: input.leadId,
    event_type: input.eventType,
    remarks: input.remarks.slice(0, 500),
    performed_by: input.performedBy,
  });
}

export async function assignWhatsAppConversation(input: {
  conversationId: string;
  counsellorUserId: string | null;
  notes?: string | null;
}): Promise<void> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const { service, conversation } = await loadConversationForWrite(
    input.conversationId,
    institutionId,
  );

  const previous = (conversation.assigned_counsellor_user_id as string | null) ?? null;
  const next = input.counsellorUserId?.trim() || null;
  if (previous === next) return;

  if (next) {
    const { data: membership } = await service
      .from("admissions_staff_memberships")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("user_id", next)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (!membership) {
      throw new AppError("VALIDATION_ERROR", "Assignee must be an active admissions staff member.");
    }
  }

  const eventType = !next ? "UNASSIGNED" : previous ? "REASSIGNED" : "ASSIGNED";
  const { error } = await service
    .from("admission_whatsapp_conversations")
    .update({
      assigned_counsellor_user_id: next,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.conversationId)
    .eq("institution_id", institutionId);
  if (error) throw new AppError("INTERNAL_ERROR", "Assignment could not be saved.");

  await recordAssignmentEvent({
    service,
    institutionId,
    conversationId: input.conversationId,
    eventType,
    fromCounsellorUserId: previous,
    toCounsellorUserId: next,
    notes: input.notes ?? null,
    performedBy: ctx.session.user.id,
  });

  const crmType =
    eventType === "UNASSIGNED"
      ? "WHATSAPP_UNASSIGNED"
      : eventType === "REASSIGNED"
        ? "WHATSAPP_REASSIGNED"
        : "WHATSAPP_ASSIGNED";
  await recordLeadCrmEvent({
    service,
    institutionId,
    leadId: (conversation.lead_id as string | null) ?? null,
    eventType: crmType,
    remarks: `WhatsApp conversation ${eventType.toLowerCase()}`,
    performedBy: ctx.session.user.id,
  });

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: `WHATSAPP_CONVERSATION_${eventType}`,
    entityType: "ADMISSION_WHATSAPP_CONVERSATION",
    entityId: input.conversationId,
    after: { from: previous, to: next },
  });
}

export async function setWhatsAppConversationStatus(input: {
  conversationId: string;
  status: "OPEN" | "CLOSED";
}): Promise<void> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const { service, conversation } = await loadConversationForWrite(
    input.conversationId,
    institutionId,
  );

  if (
    !canCounsellorReplyToConversation({
      canManageLeadOps: ctx.canManageLeadOps,
      canManageLeads: ctx.canManageLeads,
      actorUserId: ctx.session.user.id,
      assignedCounsellorUserId:
        (conversation.assigned_counsellor_user_id as string | null) ?? null,
      status: conversation.status as string,
    })
  ) {
    throw new AppError("FORBIDDEN", "You cannot change this conversation status.");
  }

  const previous = conversation.status as string;
  if (previous === input.status) return;
  if (previous === "OPTED_OUT" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "Opted-out conversations can only be managed by Lead Ops.");
  }

  const { error } = await service
    .from("admission_whatsapp_conversations")
    .update({ status: input.status, updated_at: new Date().toISOString() })
    .eq("id", input.conversationId)
    .eq("institution_id", institutionId);
  if (error) throw new AppError("INTERNAL_ERROR", "Status could not be updated.");

  await recordAssignmentEvent({
    service,
    institutionId,
    conversationId: input.conversationId,
    eventType: "STATUS_CHANGED",
    fromStatus: previous,
    toStatus: input.status,
    performedBy: ctx.session.user.id,
  });
  await recordLeadCrmEvent({
    service,
    institutionId,
    leadId: (conversation.lead_id as string | null) ?? null,
    eventType: "WHATSAPP_STATUS_CHANGED",
    remarks: `WhatsApp conversation ${previous} → ${input.status}`,
    performedBy: ctx.session.user.id,
  });
}

export async function linkWhatsAppConversationLead(input: {
  conversationId: string;
  leadId: string;
  notes?: string | null;
}): Promise<void> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const { service, conversation } = await loadConversationForWrite(
    input.conversationId,
    institutionId,
  );

  if (
    !canLinkWhatsAppLead({
      canManageLeadOps: true,
      status: conversation.status as string,
    }) &&
    conversation.lead_id
  ) {
    throw new AppError("VALIDATION_ERROR", "Conversation already has a linked lead.");
  }

  const { data: lead } = await service
    .from("admission_leads")
    .select("id, assigned_to_user_id, mobile")
    .eq("id", input.leadId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found in this institution.");

  const previousLead = (conversation.lead_id as string | null) ?? null;
  const { error } = await service
    .from("admission_whatsapp_conversations")
    .update({
      lead_id: input.leadId,
      status: "OPEN",
      assigned_counsellor_user_id:
        (lead.assigned_to_user_id as string | null) ??
        (conversation.assigned_counsellor_user_id as string | null),
      match_reason: "STAFF_LINKED",
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.conversationId)
    .eq("institution_id", institutionId);
  if (error) throw new AppError("INTERNAL_ERROR", "Lead could not be linked.");

  await service
    .from("admission_whatsapp_messages")
    .update({ lead_id: input.leadId })
    .eq("conversation_id", input.conversationId)
    .eq("institution_id", institutionId)
    .is("lead_id", null);

  await recordAssignmentEvent({
    service,
    institutionId,
    conversationId: input.conversationId,
    eventType: "LEAD_LINKED",
    fromLeadId: previousLead,
    toLeadId: input.leadId,
    fromStatus: conversation.status as string,
    toStatus: "OPEN",
    notes: input.notes ?? null,
    performedBy: ctx.session.user.id,
  });
  await recordLeadCrmEvent({
    service,
    institutionId,
    leadId: input.leadId,
    eventType: "WHATSAPP_LEAD_LINKED",
    remarks: input.notes?.trim() || "WhatsApp conversation manually linked to lead",
    performedBy: ctx.session.user.id,
  });
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_CONVERSATION_LEAD_LINKED",
    entityType: "ADMISSION_WHATSAPP_CONVERSATION",
    entityId: input.conversationId,
    after: { leadId: input.leadId, previousLead },
  });
}

export async function getWhatsAppLeadInboxSummary(leadId: string): Promise<{
  conversationId: string | null;
  status: string | null;
  assignedCounsellorUserId: string | null;
  assignedCounsellorName: string | null;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  lastMessagePreview: string | null;
  serviceWindowExpiresAt: string | null;
  windowOpen: boolean;
  unreadInboundCount: number;
  consentStatus: string | null;
  lastOutboundDeliveryStatus: string | null;
} | null> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const { data: conversation } = await service
    .from("admission_whatsapp_conversations")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("lead_id", leadId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const consentStatus = await loadWhatsAppConsentStatus({ institutionId, leadId });

  if (!conversation) {
    return {
      conversationId: null,
      status: null,
      assignedCounsellorUserId: null,
      assignedCounsellorName: null,
      lastInboundAt: null,
      lastOutboundAt: null,
      lastMessagePreview: null,
      serviceWindowExpiresAt: null,
      windowOpen: false,
      unreadInboundCount: 0,
      consentStatus,
      lastOutboundDeliveryStatus: null,
    };
  }

  let assignedName: string | null = null;
  if (conversation.assigned_counsellor_user_id) {
    const { data: user } = await service
      .from("users")
      .select("id, full_name, first_name, last_name, email")
      .eq("id", conversation.assigned_counsellor_user_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    assignedName = displayName(user as never);
  }

  const { data: lastOutbound } = await service
    .from("admission_whatsapp_messages")
    .select("delivery_status")
    .eq("institution_id", institutionId)
    .eq("conversation_id", conversation.id)
    .eq("direction", "OUTBOUND")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    conversationId: conversation.id as string,
    status: conversation.status as string,
    assignedCounsellorUserId: (conversation.assigned_counsellor_user_id as string | null) ?? null,
    assignedCounsellorName: assignedName,
    lastInboundAt: (conversation.last_inbound_at as string | null) ?? null,
    lastOutboundAt: (conversation.last_outbound_at as string | null) ?? null,
    lastMessagePreview: (conversation.last_message_preview as string | null) ?? null,
    serviceWindowExpiresAt: (conversation.service_window_expires_at as string | null) ?? null,
    windowOpen: isWhatsAppSessionWindowOpen(
      (conversation.service_window_expires_at as string | null) ?? null,
    ),
    unreadInboundCount: Number(conversation.unread_inbound_count ?? 0),
    consentStatus,
    lastOutboundDeliveryStatus: (lastOutbound?.delivery_status as string | null) ?? null,
  };
}

/**
 * Queue a CS-window session text reply through the communication job queue.
 * Never calls Meta from the browser path; worker performs the Graph send.
 */
export async function queueWhatsAppSessionReply(input: {
  conversationId: string;
  body: string;
  operationKey: string;
}): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const { service, conversation } = await loadConversationForWrite(
    input.conversationId,
    institutionId,
  );

  if (
    !canCounsellorReplyToConversation({
      canManageLeadOps: ctx.canManageLeadOps,
      canManageLeads: ctx.canManageLeads,
      actorUserId: ctx.session.user.id,
      assignedCounsellorUserId:
        (conversation.assigned_counsellor_user_id as string | null) ?? null,
      status: conversation.status as string,
    })
  ) {
    throw new AppError("FORBIDDEN", "You cannot reply to this conversation.");
  }

  const body = sanitizeSessionText(input.body);
  if (!body) {
    throw new AppError("VALIDATION_ERROR", "Message must be 1–4096 characters.");
  }
  if (!isWhatsAppSessionWindowOpen(conversation.service_window_expires_at as string | null)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The 24-hour reply window is closed. Send an approved template instead.",
    );
  }

  const mobile = normalizeWhatsAppE164(conversation.mobile_e164 as string);
  if (!mobile || !isValidWhatsAppE164(mobile)) {
    throw new AppError("VALIDATION_ERROR", "Conversation mobile is not a valid E.164 number.");
  }
  const leadId = (conversation.lead_id as string | null) ?? null;
  if (!leadId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Link this conversation to a lead before sending a reply.",
    );
  }

  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
  const { evaluateWhatsAppQaDiagnosticOnlyOutbound } = await import(
    "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only"
  );
  const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
    isSessionMessage: true,
    triggerSource: "MANUAL",
    templateCode: null,
    phoneNumberId,
    recipientMobile: mobile,
  });
  if (!qaGate.allowed) {
    throw new AppError("FORBIDDEN", qaGate.message);
  }
  const consentStatus = await loadWhatsAppConsentStatus({
    institutionId,
    leadId,
  });
  const gate = evaluateWhatsAppSendGate({
    channelEnabled: enabled,
    liveEnabled: security.liveEnabled,
    consentStatus,
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(phoneNumberId),
  });
  if (!gate.allowed) {
    throw new AppError("VALIDATION_ERROR", gate.message);
  }
  await assertWhatsAppOutboundRateLimit({
    institutionId,
    rateLimitPerHour: security.rateLimitPerHour,
  });

  const operationKey = String(input.operationKey ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationKey)) {
    throw new AppError("VALIDATION_ERROR", "A valid operation key is required.");
  }
  const idempotencyKey = `wa-session:${operationKey}`;

  const { data, error } = await service
    .from("admission_communication_jobs")
    .insert({
      institution_id: institutionId,
      domain_event_id: null,
      rule_id: null,
      template_id: null,
      channel: "WHATSAPP",
      status: "PENDING",
      recipient_type: "LEAD",
      recipient_key: `lead:${leadId}:mobile`,
      recipient_address_redacted: `***${mobile.slice(-4)}`,
      lead_id: leadId,
      application_id: null,
      idempotency_key: idempotencyKey,
      scheduled_for: new Date().toISOString(),
      trigger_source: "MANUAL",
      variable_overrides: {
        [WHATSAPP_SESSION_BODY_KEY]: body,
        [WHATSAPP_CONVERSATION_ID_KEY]: input.conversationId,
      },
      created_by_user_id: ctx.session.user.id,
      manual_stage: null,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      const { data: existing } = await service
        .from("admission_communication_jobs")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (existing) return existing as AdmissionCommunicationJob;
    }
    logger.error("queueWhatsAppSessionReply failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Message could not be queued.");
  }

  await persistWhatsAppOutboundMessage({
    service,
    institutionId,
    conversationId: input.conversationId,
    leadId: (conversation.lead_id as string | null) ?? null,
    mobileE164: mobile,
    bodyText: body,
    messageType: "TEXT",
    outboundJobId: (data as AdmissionCommunicationJob).id,
    deliveryStatus: "SENT",
    sentByUserId: ctx.session.user.id,
  });

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_SESSION_REPLY_QUEUED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: (data as AdmissionCommunicationJob).id,
    after: { conversationId: input.conversationId },
  });

  return data as AdmissionCommunicationJob;
}

export async function queueWhatsAppSessionMediaReply(input: {
  conversationId: string;
  mediaLink: string;
  mediaType: WhatsAppSessionMediaType;
  filename?: string | null;
  operationKey: string;
}): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const { service, conversation } = await loadConversationForWrite(
    input.conversationId,
    institutionId,
  );

  if (
    !canCounsellorReplyToConversation({
      canManageLeadOps: ctx.canManageLeadOps,
      canManageLeads: ctx.canManageLeads,
      actorUserId: ctx.session.user.id,
      assignedCounsellorUserId:
        (conversation.assigned_counsellor_user_id as string | null) ?? null,
      status: conversation.status as string,
    })
  ) {
    throw new AppError("FORBIDDEN", "You cannot reply to this conversation.");
  }
  if (!isWhatsAppSessionWindowOpen(conversation.service_window_expires_at as string | null)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The 24-hour reply window is closed. Send an approved template instead.",
    );
  }
  if (!isSafeWhatsAppMediaLink(input.mediaLink)) {
    throw new AppError("VALIDATION_ERROR", "Media link must be a safe HTTPS URL.");
  }

  const mobile = normalizeWhatsAppE164(conversation.mobile_e164 as string);
  if (!mobile) throw new AppError("VALIDATION_ERROR", "Invalid conversation mobile.");
  const leadId = (conversation.lead_id as string | null) ?? null;
  if (!leadId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Link this conversation to a lead before sending media.",
    );
  }

  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
  const { evaluateWhatsAppQaDiagnosticOnlyOutbound } = await import(
    "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only"
  );
  const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
    isSessionMessage: true,
    triggerSource: "MANUAL",
    templateCode: null,
    phoneNumberId,
    recipientMobile: mobile,
  });
  if (!qaGate.allowed) throw new AppError("FORBIDDEN", qaGate.message);
  const consentStatus = await loadWhatsAppConsentStatus({
    institutionId,
    leadId,
  });
  const gate = evaluateWhatsAppSendGate({
    channelEnabled: enabled,
    liveEnabled: security.liveEnabled,
    consentStatus,
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(phoneNumberId),
  });
  if (!gate.allowed) throw new AppError("VALIDATION_ERROR", gate.message);
  await assertWhatsAppOutboundRateLimit({
    institutionId,
    rateLimitPerHour: security.rateLimitPerHour,
  });

  const operationKey = String(input.operationKey ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationKey)) {
    throw new AppError("VALIDATION_ERROR", "A valid operation key is required.");
  }
  const idempotencyKey = `wa-session-media:${operationKey}`;
  const filename = input.filename?.trim().slice(0, 240) || null;

  const { data, error } = await service
    .from("admission_communication_jobs")
    .insert({
      institution_id: institutionId,
      template_id: null,
      channel: "WHATSAPP",
      status: "PENDING",
      recipient_type: "LEAD",
      recipient_key: `lead:${leadId}:mobile`,
      recipient_address_redacted: `***${mobile.slice(-4)}`,
      lead_id: leadId,
      idempotency_key: idempotencyKey,
      scheduled_for: new Date().toISOString(),
      trigger_source: "MANUAL",
      variable_overrides: {
        [WHATSAPP_SESSION_MEDIA_LINK_KEY]: input.mediaLink,
        [WHATSAPP_SESSION_MEDIA_TYPE_KEY]: input.mediaType,
        ...(filename ? { [WHATSAPP_SESSION_MEDIA_FILENAME_KEY]: filename } : {}),
        [WHATSAPP_CONVERSATION_ID_KEY]: input.conversationId,
      },
      created_by_user_id: ctx.session.user.id,
      manual_stage: null,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      const { data: existing } = await service
        .from("admission_communication_jobs")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (existing) return existing as AdmissionCommunicationJob;
    }
    throw new AppError("INTERNAL_ERROR", "Media message could not be queued.");
  }

  await persistWhatsAppOutboundMessage({
    service,
    institutionId,
    conversationId: input.conversationId,
    leadId: (conversation.lead_id as string | null) ?? null,
    mobileE164: mobile,
    bodyText: filename ?? `[${input.mediaType}]`,
    messageType: input.mediaType.toUpperCase(),
    mediaKind: input.mediaType,
    mediaMimeType: null,
    mediaFilename: filename,
    outboundJobId: (data as AdmissionCommunicationJob).id,
    deliveryStatus: "SENT",
    sentByUserId: ctx.session.user.id,
  });

  return data as AdmissionCommunicationJob;
}
