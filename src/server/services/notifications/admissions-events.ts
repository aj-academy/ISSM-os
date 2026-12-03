import "server-only";

import { logger } from "@/lib/logger/logger";
import {
  currentIstDateKey,
  formatNotificationTimeIst,
  isNotificationsEnabled,
  type IssmNotificationEventType,
} from "@/lib/notifications/v1-config";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { AdmissionDomainEvent } from "@/server/services/admissions/domain-events";
import {
  dispatchNotificationEvent,
  type DispatchNotificationResult,
} from "@/server/services/notifications/service";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

async function resolveAdmissionsUsersByRoles(
  service: ServiceClient,
  institutionId: string,
  staffRoles: readonly string[],
  includeAdmissionsModuleAdmins = true,
): Promise<string[]> {
  const userIds = new Set<string>();

  if (staffRoles.length > 0) {
    const { data: staffRows } = await service
      .from("admissions_staff_memberships")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("role_code", [...staffRoles]);
    for (const row of staffRows ?? []) {
      userIds.add(String(row.user_id));
    }
  }

  if (includeAdmissionsModuleAdmins) {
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
  }

  return [...userIds];
}

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

function isScopeColMissing(error: DbErrorLike): boolean {
  if (!error) return false;
  const msg = String(error.message ?? "").toLowerCase();
  if (!msg) return error.code === "42703" || error.code === "PGRST204";
  return (
    msg.includes("scope_id") &&
    (error.code === "42703" || error.code === "PGRST204" || msg.includes("does not exist"))
  );
}

async function selectWithOptionalScopeCol<T>(
  run: (cols: string) => PromiseLike<{ data: T | null; error: DbErrorLike }>,
  cols: string,
): Promise<{ data: T | null; error: DbErrorLike }> {
  const scoped = await run(`${cols}, scope_id`);
  if (!scoped.error) return scoped;
  if (!isScopeColMissing(scoped.error)) {
    logger.warn("Notifications entity lookup failed", {
      code: scoped.error.code ?? "UNKNOWN",
    });
    return scoped;
  }
  return run(cols);
}

async function resolveLeadCounsellorForApplication(
  service: ServiceClient,
  institutionId: string,
  applicationId: string | null | undefined,
): Promise<{
  counsellorUserId: string | null;
  applicationNumber: string | null;
  applicationScopeId: string | null;
}> {
  if (!applicationId) {
    return { counsellorUserId: null, applicationNumber: null, applicationScopeId: null };
  }

  const [{ data: app }, { data: lead }] = await Promise.all([
    selectWithOptionalScopeCol<Record<string, unknown>>(
      (cols) =>
        service
          .from("admission_applications")
          .select(cols)
          .eq("id", applicationId)
          .eq("institution_id", institutionId)
          .maybeSingle(),
      "id, application_number",
    ),
    service
      .from("admission_leads")
      .select("assigned_to_user_id")
      .eq("institution_id", institutionId)
      .eq("converted_application_id", applicationId)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);

  return {
    counsellorUserId: lead?.assigned_to_user_id ? String(lead.assigned_to_user_id) : null,
    applicationNumber: app?.application_number ? String(app.application_number) : null,
    applicationScopeId: app?.scope_id ? String(app.scope_id) : null,
  };
}

/**
 * Translates a verified AdmissionDomainEvent into zero or more in-app + push notifications.
 * Safe and idempotent: duplicate/replayed domain events never duplicate notifications.
 */
export async function dispatchNotificationsForAdmissionDomainEvent(
  event: AdmissionDomainEvent,
  options: { service?: ServiceClient } = {},
): Promise<DispatchNotificationResult | null> {
  if (!isNotificationsEnabled()) return null;

  const service = options.service ?? createServiceRoleClient();
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const instId = event.institution_id;
  const eventScopeId = event.scope_id ? String(event.scope_id) : null;

  try {
    switch (event.event_type) {
      case "LEAD_CREATED": {
        const leadId = typeof payload.lead_id === "string" ? payload.lead_id : event.aggregate_id;
        const { data: lead } = await selectWithOptionalScopeCol<Record<string, unknown>>(
          (cols) =>
            service
              .from("admission_leads")
              .select(cols)
              .eq("id", leadId)
              .eq("institution_id", instId)
              .maybeSingle(),
          "id, lead_number, source, external_provider, external_form_or_campaign, created_by, first_name, last_name, assigned_to_user_id, deleted_at",
        );
        if (!lead || lead.deleted_at) return null;

        const externalProvider = String(lead.external_provider ?? "").toUpperCase();
        // Bulk Excel/CSV creates use MANUAL_IMPORT — consolidated at import finalize.
        if (externalProvider === "MANUAL_IMPORT") {
          return null;
        }

        const { resolveAdmissionsAdminRecipientIds } = await import(
          "@/server/services/notifications/lead-operational-notifications"
        );
        const createdBy =
          typeof lead.created_by === "string" && lead.created_by ? String(lead.created_by) : null;
        const formOrCampaign = String(lead.external_form_or_campaign ?? "").toUpperCase();
        const recipients = await resolveAdmissionsAdminRecipientIds(instId, {
          service,
          // The creating admin may be the only designated inbox recipient.
          excludeUserIds: createdBy && formOrCampaign !== "STAFF_MANUAL" ? [createdBy] : [],
        });
        if (recipients.length === 0) return null;

        const sourceUpper = String(lead.source ?? "").toUpperCase();
        const knownExternalProviders = new Set([
          "WEBSITE",
          "WEBSITE_API",
          "COLLEGEDUNIA",
          "SHIKSHA",
          "META",
          "META_ADS",
          "GOOGLE",
          "GOOGLE_ADS",
          "VENDOR_API",
          "PARTNER_API",
        ]);
        const isInternalStaff =
          formOrCampaign === "STAFF_MANUAL" ||
          (!externalProvider &&
            !knownExternalProviders.has(sourceUpper) &&
            sourceUpper !== "WEBSITE");
        const sourceLabel = String(
          lead.external_provider ||
            lead.source ||
            (isInternalStaff ? "Admissions CRM" : "registered source"),
        );
        const leadRef = lead.lead_number ? String(lead.lead_number) : "new lead";
        const studentName = [lead.first_name, lead.last_name === "-" ? null : lead.last_name]
          .filter(Boolean)
          .join(" ")
          .trim();
        const assignee = lead.assigned_to_user_id ? "Assigned" : "Unassigned";

        const title = isInternalStaff ? "New Lead Added" : "New Lead Received";
        const bodyText = isInternalStaff
          ? [
              "An internal employee has added a new lead to the Admissions CRM.",
              `Lead ${leadRef}.`,
              studentName ? `Student: ${studentName}.` : null,
              `Source: ${sourceLabel}.`,
              assignee,
            ]
              .filter(Boolean)
              .join(" ")
          : [
              `A new lead has been received through ${sourceLabel}.`,
              `Lead ${leadRef}.`,
              studentName ? `Student: ${studentName}.` : null,
              assignee,
            ]
              .filter(Boolean)
              .join(" ");

        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: (lead.scope_id ? String(lead.scope_id) : null) ?? eventScopeId,
            eventType: "NEW_LEAD_RECEIVED",
            sourceEntityType: "ADMISSION_LEAD",
            sourceEntityId: String(lead.id),
            recipientUserIds: recipients,
            title,
            bodyText,
            ctaPath: `/admissions/leads/${lead.id}`,
            targetType: "ADMISSION_LEAD",
            targetId: String(lead.id),
            actorUserId: createdBy,
            dedupeKey: `lead:${lead.id}`,
            priority: "NORMAL",
          },
          { service },
        );
      }

      case "LEAD_ASSIGNED":
      case "LEAD_REASSIGNED": {
        const leadId = typeof payload.lead_id === "string" ? payload.lead_id : event.aggregate_id;
        const ownerUserId =
          typeof payload.new_owner_user_id === "string" ? payload.new_owner_user_id : null;
        if (!ownerUserId) return null;

        const { data: lead } = await selectWithOptionalScopeCol<Record<string, unknown>>(
          (cols) =>
            service
              .from("admission_leads")
              .select(cols)
              .eq("id", leadId)
              .eq("institution_id", instId)
              .maybeSingle(),
          "id, lead_number, assigned_to_user_id, created_by, created_at, external_provider, deleted_at",
        );
        if (!lead || lead.deleted_at || String(lead.assigned_to_user_id ?? "") !== ownerUserId) {
          return null;
        }

        // Skip per-row assignment noise during bulk import; import summary covers assignees.
        if (String(lead.external_provider ?? "").toUpperCase() === "MANUAL_IMPORT") {
          return null;
        }

        // Create-time self-assignment: counsellor already has on-screen confirmation.
        if (event.event_type === "LEAD_ASSIGNED") {
          const createdBy = lead.created_by ? String(lead.created_by) : "";
          if (createdBy && createdBy === ownerUserId && lead.created_at) {
            const createdMs = Date.parse(String(lead.created_at));
            const eventMs = Date.parse(String(event.occurred_at || Date.now()));
            if (Number.isFinite(createdMs) && Number.isFinite(eventMs) && eventMs - createdMs < 120_000) {
              return null;
            }
          }
        }

        const { resolveEligibleLeadOwnerRecipientId } = await import(
          "@/server/services/notifications/lead-operational-notifications"
        );
        const eligibleOwner = await resolveEligibleLeadOwnerRecipientId(instId, ownerUserId, {
          service,
        });
        if (!eligibleOwner) return null;

        const eventType: IssmNotificationEventType =
          event.event_type === "LEAD_REASSIGNED" ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED";
        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: (lead.scope_id ? String(lead.scope_id) : null) ?? eventScopeId,
            eventType,
            sourceEntityType: "ADMISSION_LEAD",
            sourceEntityId: String(lead.id),
            recipientUserIds: [eligibleOwner],
            title: eventType === "LEAD_REASSIGNED" ? "Lead reassigned to you" : "New Lead Assigned",
            bodyText:
              eventType === "LEAD_REASSIGNED"
                ? `Lead ${lead.lead_number} has been reassigned to you for follow-up.`
                : "A new lead has been assigned to you.",
            ctaPath: `/admissions/leads/${lead.id}`,
            targetType: "ADMISSION_LEAD",
            targetId: String(lead.id),
            dedupeKey: event.event_key || `${eventType}:${lead.id}:${eligibleOwner}`,
            priority: "HIGH",
          },
          { service },
        );
      }

      case "APPLICATION_SUBMITTED": {
        const applicationId =
          typeof payload.application_id === "string" ? payload.application_id : event.aggregate_id;
        const [{ counsellorUserId, applicationNumber, applicationScopeId }, managers] =
          await Promise.all([
            resolveLeadCounsellorForApplication(service, instId, applicationId),
            resolveAdmissionsUsersByRoles(service, instId, [
              "ADMISSIONS_MANAGER",
              "ADMISSIONS_ADMIN",
              "APPLICATION_REVIEWER",
            ]),
          ]);
        const recipients = [...new Set([...(counsellorUserId ? [counsellorUserId] : []), ...managers])];
        if (recipients.length === 0) return null;

        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: applicationScopeId ?? eventScopeId,
            eventType: "APPLICATION_SUBMITTED",
            sourceEntityType: "ADMISSION_APPLICATION",
            sourceEntityId: applicationId,
            recipientUserIds: recipients,
            title: "Application submitted",
            bodyText: applicationNumber
              ? `Application ${applicationNumber} was submitted for review.`
              : "An admission application was submitted for review.",
            ctaPath: `/admissions/applications/${applicationId}`,
            targetType: "ADMISSION_APPLICATION",
            targetId: applicationId,
            dedupeKey: event.event_key || `app-submitted:${applicationId}`,
            priority: "NORMAL",
          },
          { service },
        );
      }

      case "ELIGIBILITY_DECIDED":
      case "SELECTION_RECORDED":
      case "SELECTION_SELECTED":
      case "SELECTION_WAITLISTED":
      case "SELECTION_REJECTED":
      case "SELECTION_HOLD": {
        const applicationId =
          typeof payload.application_id === "string" ? payload.application_id : null;
        if (!applicationId) return null;

        const [{ counsellorUserId, applicationNumber, applicationScopeId }, managers] =
          await Promise.all([
            resolveLeadCounsellorForApplication(service, instId, applicationId),
            resolveAdmissionsUsersByRoles(service, instId, [
              "ADMISSIONS_MANAGER",
              "ADMISSIONS_ADMIN",
              "APPLICATION_REVIEWER",
            ]),
          ]);
        const recipients = [...new Set([...(counsellorUserId ? [counsellorUserId] : []), ...managers])];
        if (recipients.length === 0) return null;

        const statusLabel =
          typeof payload.decision === "string"
            ? payload.decision
            : typeof payload.status === "string"
              ? payload.status
              : event.event_type;

        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: applicationScopeId ?? eventScopeId,
            eventType: "APPLICATION_STATUS_CHANGED",
            sourceEntityType: "ADMISSION_APPLICATION",
            sourceEntityId: applicationId,
            recipientUserIds: recipients,
            title: "Application status updated",
            bodyText: applicationNumber
              ? `Application ${applicationNumber} moved to ${statusLabel.replace(/_/g, " ").toLowerCase()}.`
              : "An application status has been updated.",
            ctaPath: `/admissions/applications/${applicationId}`,
            targetType: "ADMISSION_APPLICATION",
            targetId: applicationId,
            dedupeKey: event.event_key,
            priority: "NORMAL",
          },
          { service },
        );
      }

      case "INTERVIEW_SCHEDULED":
      case "INTERVIEW_RESCHEDULED": {
        const interviewId =
          typeof payload.interview_id === "string" ? payload.interview_id : event.aggregate_id;
        const { data: interview } = await selectWithOptionalScopeCol<Record<string, unknown>>(
          (cols) =>
            service
              .from("admission_interviews")
              .select(cols)
              .eq("id", interviewId)
              .eq("institution_id", instId)
              .maybeSingle(),
          "id, application_id, scheduled_at, status",
        );
        if (!interview || interview.status !== "SCHEDULED") return null;

        const interviewAppId = interview.application_id ? String(interview.application_id) : null;
        const [{ data: panelRows }, { counsellorUserId, applicationNumber, applicationScopeId }, managers] =
          await Promise.all([
            service
              .from("admission_interview_panel_assignments")
              .select("user_id")
              .eq("interview_id", String(interview.id))
              .eq("institution_id", instId)
              .eq("status", "ACTIVE"),
            resolveLeadCounsellorForApplication(service, instId, interviewAppId),
            resolveAdmissionsUsersByRoles(service, instId, [
              "ADMISSIONS_MANAGER",
              "ADMISSIONS_ADMIN",
            ]),
          ]);

        const panelUserIds = (panelRows ?? []).map((r) => String(r.user_id));
        const recipients = [
          ...new Set([
            ...panelUserIds,
            ...(counsellorUserId ? [counsellorUserId] : []),
            ...managers,
          ]),
        ];
        if (recipients.length === 0) return null;

        const eventType: IssmNotificationEventType =
          event.event_type === "INTERVIEW_RESCHEDULED"
            ? "INTERVIEW_RESCHEDULED"
            : "INTERVIEW_SCHEDULED";
        const whenIst = interview.scheduled_at
          ? formatNotificationTimeIst(String(interview.scheduled_at))
          : "";

        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId:
              (interview.scope_id ? String(interview.scope_id) : null) ??
              applicationScopeId ??
              eventScopeId,
            eventType,
            sourceEntityType: "ADMISSION_INTERVIEW",
            sourceEntityId: String(interview.id),
            recipientUserIds: recipients,
            title:
              eventType === "INTERVIEW_RESCHEDULED"
                ? "Interview rescheduled"
                : "Interview scheduled",
            bodyText: applicationNumber
              ? `Interview for ${applicationNumber}${whenIst ? ` at ${whenIst} IST` : ""}.`
              : `An admissions interview has been ${eventType === "INTERVIEW_RESCHEDULED" ? "rescheduled" : "scheduled"}.`,
            ctaPath: `/admissions/interviews`,
            targetType: "ADMISSION_INTERVIEW",
            targetId: String(interview.id),
            dedupeKey: event.event_key,
            priority: "HIGH",
          },
          { service },
        );
      }

      case "ASSESSMENT_COMPLETED": {
        const attemptId =
          typeof payload.assessment_attempt_id === "string"
            ? payload.assessment_attempt_id
            : event.aggregate_id;
        const { data: attempt } = await selectWithOptionalScopeCol<Record<string, unknown>>(
          (cols) =>
            service
              .from("admission_assessment_attempts")
              .select(cols)
              .eq("id", attemptId)
              .eq("institution_id", instId)
              .maybeSingle(),
          "id, application_id, result, attempt_status",
        );
        if (!attempt || attempt.result !== "PENDING") return null;

        const attemptAppId = attempt.application_id ? String(attempt.application_id) : null;
        const [{ counsellorUserId, applicationNumber, applicationScopeId }, reviewers] =
          await Promise.all([
            resolveLeadCounsellorForApplication(service, instId, attemptAppId),
            resolveAdmissionsUsersByRoles(service, instId, [
              "ADMISSIONS_MANAGER",
              "ADMISSIONS_ADMIN",
              "APPLICATION_REVIEWER",
            ]),
          ]);
        const recipients = [
          ...new Set([...(counsellorUserId ? [counsellorUserId] : []), ...reviewers]),
        ];
        if (recipients.length === 0) return null;

        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId:
              (attempt.scope_id ? String(attempt.scope_id) : null) ??
              applicationScopeId ??
              eventScopeId,
            eventType: "ASSESSMENT_PENDING",
            sourceEntityType: "ADMISSION_ASSESSMENT",
            sourceEntityId: String(attempt.id),
            recipientUserIds: recipients,
            title: "Assessment pending evaluation",
            bodyText: applicationNumber
              ? `Assessment for ${applicationNumber} is completed and awaiting evaluation.`
              : "A completed assessment is awaiting evaluation.",
            ctaPath: `/admissions/queues/assessments`,
            targetType: "ADMISSION_ASSESSMENT",
            targetId: String(attempt.id),
            dedupeKey: event.event_key,
            priority: "NORMAL",
          },
          { service },
        );
      }

      case "OFFER_ISSUED":
      case "OFFER_REISSUED":
      case "OFFER_ACCEPTED":
      case "OFFER_DECLINED":
      case "ADMISSION_CONFIRMED":
      case "ADMISSION_CANCELLED":
      case "STUDENT_HANDOVER_NEEDS_REVIEW": {
        const applicationId =
          typeof payload.application_id === "string" ? payload.application_id : null;
        const [{ counsellorUserId, applicationNumber, applicationScopeId }, managers] =
          await Promise.all([
            resolveLeadCounsellorForApplication(service, instId, applicationId),
            resolveAdmissionsUsersByRoles(service, instId, [
              "ADMISSIONS_MANAGER",
              "ADMISSIONS_ADMIN",
            ]),
          ]);
        const recipients = [
          ...new Set([...(counsellorUserId ? [counsellorUserId] : []), ...managers]),
        ];
        if (recipients.length === 0) return null;

        const targetPath =
          event.event_type === "ADMISSION_CONFIRMED" ||
          event.event_type === "ADMISSION_CANCELLED" ||
          event.event_type === "STUDENT_HANDOVER_NEEDS_REVIEW"
            ? "/admissions/confirmed"
            : "/admissions/offers";

        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: applicationScopeId ?? eventScopeId,
            eventType: "ADMISSION_STATUS_CHANGED",
            sourceEntityType: event.aggregate_type,
            sourceEntityId: event.aggregate_id,
            recipientUserIds: recipients,
            title: "Admission status updated",
            bodyText: applicationNumber
              ? `${applicationNumber}: ${event.event_type.replace(/_/g, " ").toLowerCase()}.`
              : `Admission update: ${event.event_type.replace(/_/g, " ").toLowerCase()}.`,
            ctaPath: applicationId ? `/admissions/applications/${applicationId}` : targetPath,
            targetType: "ADMISSION_CONFIRMATION",
            targetId: applicationId ?? event.aggregate_id,
            dedupeKey: event.event_key,
            priority:
              event.event_type === "STUDENT_HANDOVER_NEEDS_REVIEW" ? "HIGH" : "NORMAL",
          },
          { service },
        );
      }

      case "STUDENT_HANDOVER_FAILED": {
        const admins = await resolveAdmissionsUsersByRoles(service, instId, ["ADMISSIONS_ADMIN"]);
        if (admins.length === 0) return null;
        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: eventScopeId,
            eventType: "SYSTEM_WORKFLOW_FAILURE",
            sourceEntityType: event.aggregate_type,
            sourceEntityId: event.aggregate_id,
            recipientUserIds: admins,
            title: "Student handover workflow failed",
            bodyText: "An academic handover requires administrator review in Confirmed / Handover.",
            ctaPath: "/admissions/confirmed",
            targetType: "AUTOMATION",
            targetId: event.aggregate_id,
            dedupeKey: event.event_key,
            priority: "URGENT",
          },
          { service },
        );
      }

      default:
        return null;
    }
  } catch (error) {
    logger.warn("Admissions notification dispatch error", {
      eventType: event.event_type,
      reason: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN",
    });
    return null;
  }
}

/**
 * Operational failure notification helper (email, WhatsApp, website integration,
 * or background workflow failure) with hourly deduplication/cooldown.
 */
export async function notifyAdmissionsOperationalFailure(input: {
  institutionId: string;
  scopeId?: string | null;
  actorUserId?: string | null;
  eventType:
    | "EMAIL_DELIVERY_FAILURE"
    | "WHATSAPP_DELIVERY_FAILURE"
    | "WEBSITE_INTEGRATION_FAILURE"
    | "SYSTEM_WORKFLOW_FAILURE";
  sourceEntityType: string;
  sourceEntityId: string;
  title: string;
  bodyText: string;
  ctaPath: string;
  targetType: "EMAIL_CENTER" | "WHATSAPP_OPS" | "INTEGRATIONS" | "AUTOMATION";
  cooldownKey: string;
  service?: ServiceClient;
}): Promise<DispatchNotificationResult | null> {
  if (!isNotificationsEnabled()) return null;

  const service = input.service ?? createServiceRoleClient();
  const roles =
    input.eventType === "WEBSITE_INTEGRATION_FAILURE" ||
    input.eventType === "SYSTEM_WORKFLOW_FAILURE"
      ? (["ADMISSIONS_ADMIN"] as const)
      : (["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER"] as const);

  const recipients = await resolveAdmissionsUsersByRoles(service, input.institutionId, roles);
  if (recipients.length === 0) return null;

  const hourBucket = new Date().toISOString().slice(0, 13);
  return dispatchNotificationEvent(
    {
      institutionId: input.institutionId,
      scopeId: input.scopeId ?? null,
      actorUserId: input.actorUserId ?? null,
      eventType: input.eventType,
      sourceEntityType: input.sourceEntityType,
      sourceEntityId: input.sourceEntityId,
      recipientUserIds: recipients,
      title: input.title,
      bodyText: input.bodyText,
      ctaPath: input.ctaPath,
      targetType: input.targetType,
      targetId: input.sourceEntityId,
      dedupeKey: `${input.cooldownKey}:${hourBucket}`,
      priority:
        input.eventType === "SYSTEM_WORKFLOW_FAILURE" ||
        input.eventType === "WEBSITE_INTEGRATION_FAILURE"
          ? "URGENT"
          : "HIGH",
    },
    { service },
  );
}

/**
 * Idempotent follow-up due & overdue sweep (Asia/Kolkata IST aware).
 * Runs inside the existing cron-protected domain event worker pass.
 */
export async function processFollowupNotificationSweep(
  options: { now?: Date; limit?: number; service?: ServiceClient } = {},
): Promise<{ dueNotified: number; overdueNotified: number }> {
  if (!isNotificationsEnabled()) {
    return { dueNotified: 0, overdueNotified: 0 };
  }

  const service = options.service ?? createServiceRoleClient();
  const now = options.now ?? new Date();
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 250);
  const istDay = currentIstDateKey(now);
  const dueSoonCeiling = new Date(now.getTime() + 30 * 60_000).toISOString();
  const overdueThresholdMs = now.getTime() - 15 * 60_000;

  const { data: openFollowups, error } = await selectWithOptionalScopeCol<Array<Record<string, unknown>>>(
    (cols) =>
      service
        .from("admission_lead_followups")
        .select(
          cols.includes("scope_id")
            ? "id, institution_id, scope_id, lead_id, due_at, status, admission_leads!admission_lead_followups_lead_id_fkey!inner(id, scope_id, lead_number, assigned_to_user_id, deleted_at)"
            : "id, institution_id, lead_id, due_at, status, admission_leads!admission_lead_followups_lead_id_fkey!inner(id, lead_number, assigned_to_user_id, deleted_at)",
        )
        .eq("status", "OPEN")
        .not("due_at", "is", null)
        .lte("due_at", dueSoonCeiling)
        .order("due_at", { ascending: true })
        .limit(limit) as unknown as PromiseLike<{
        data: Array<Record<string, unknown>> | null;
        error: DbErrorLike;
      }>,
    "id, institution_id, lead_id, due_at, status",
  );

  if (error || !openFollowups) {
    return { dueNotified: 0, overdueNotified: 0 };
  }

  let dueNotified = 0;
  let overdueNotified = 0;

  for (const row of openFollowups) {
    const rawLead = row.admission_leads as Record<string, unknown> | Array<Record<string, unknown>> | null;
    const lead = Array.isArray(rawLead) ? rawLead[0] : rawLead;
    if (!lead || lead.deleted_at) continue;

    const dueAtIso = String(row.due_at ?? "");
    const dueMs = Date.parse(dueAtIso);
    if (Number.isNaN(dueMs)) continue;

    let recipients: string[] = lead.assigned_to_user_id
      ? [String(lead.assigned_to_user_id)]
      : [];
    if (recipients.length === 0) {
      recipients = await resolveAdmissionsUsersByRoles(
        service,
        String(row.institution_id),
        ["ADMISSIONS_MANAGER"],
        false,
      );
    }
    if (recipients.length === 0) continue;

    const isOverdue = dueMs < overdueThresholdMs;
    const eventType: IssmNotificationEventType = isOverdue
      ? "FOLLOWUP_OVERDUE"
      : "FOLLOWUP_DUE";
    const dedupeKey = isOverdue
      ? `followup-overdue:${row.id}:${istDay}`
      : `followup-due:${row.id}:${dueAtIso}`;
    const whenIst = formatNotificationTimeIst(dueAtIso);

    const res = await dispatchNotificationEvent(
      {
        institutionId: String(row.institution_id),
        scopeId:
          (row.scope_id ? String(row.scope_id) : null) ??
          (lead.scope_id ? String(lead.scope_id) : null),
        eventType,
        sourceEntityType: "ADMISSION_LEAD_FOLLOWUP",
        sourceEntityId: String(row.id),
        recipientUserIds: recipients,
        title: isOverdue ? "Follow-up overdue" : "Follow-up due",
        bodyText: isOverdue
          ? `Follow-up for lead ${lead.lead_number} was due ${whenIst} IST.`
          : `Follow-up for lead ${lead.lead_number} is due at ${whenIst} IST.`,
        ctaPath: `/admissions/leads/${lead.id}`,
        targetType: "ADMISSION_LEAD",
        targetId: String(lead.id),
        dedupeKey,
        priority: isOverdue ? "HIGH" : "NORMAL",
      },
      { service },
    );

    if (res.createdNotificationCount > 0) {
      if (isOverdue) overdueNotified += 1;
      else dueNotified += 1;
    }
  }

  // Opportunistic bounded retention cleanup on sweep
  await service.rpc("purge_expired_notifications", { p_batch_limit: 200 }).then(
    () => {},
    () => {},
  );

  return { dueNotified, overdueNotified };
}

/**
 * Best-effort immediate dispatch for domain events just emitted in the current
 * request (for instant Realtime UX). Safe to run concurrently with the worker
 * because `dispatchNotificationEvent` is idempotent by `dedupe_key`.
 */
export async function flushNotificationsForAggregateBestEffort(
  institutionId: string,
  aggregateId: string | null | undefined,
): Promise<void> {
  if (!isNotificationsEnabled() || !aggregateId) return;
  try {
    const service = createServiceRoleClient();
    const sinceIso = new Date(Date.now() - 60_000).toISOString();
    const { data } = await service
      .from("admission_domain_events")
      .select("*")
      .eq("institution_id", institutionId)
      .eq("aggregate_id", aggregateId)
      .gte("occurred_at", sinceIso)
      .order("occurred_at", { ascending: false })
      .limit(5);

    for (const row of (data ?? []) as AdmissionDomainEvent[]) {
      await dispatchNotificationsForAdmissionDomainEvent(row, { service });
    }
  } catch {
    // Never block or fail caller mutations.
  }
}
