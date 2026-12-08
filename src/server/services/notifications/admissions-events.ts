import "server-only";

import { logger } from "@/lib/logger/logger";
import {
  IN_APP_ASSIGNMENT_BURST_LIMIT_PER_MINUTE,
  currentIstDateKey,
  formatNotificationTimeIst,
  getNotificationsEventCutoverIso,
  isEventBeforeNotificationCutover,
  isNotificationsEnabled,
  isNotificationsPilotTestScopeOnly,
  isWebPushEnabled,
  resolveNotificationTemplate,
  type IssmNotificationEventType,
} from "@/lib/notifications/v1-config";
import {
  buildLeadContributionAttribution,
  formatNewLeadReceivedNotificationBody,
  resolveLeadSourceDisplayLabel,
} from "@/lib/admissions/lead-contribution-attribution";
import { admissionLeadSourceLabel } from "@/types/admissions";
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
  assignedToUserId: string | null;
}> {
  if (!applicationId) {
    return {
      counsellorUserId: null,
      applicationNumber: null,
      applicationScopeId: null,
      assignedToUserId: null,
    };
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
      "id, application_number, assigned_to_user_id",
    ),
    service
      .from("admission_leads")
      .select("assigned_to_user_id")
      .eq("institution_id", institutionId)
      .eq("converted_application_id", applicationId)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);

  // Prefer live application ownership; fall back to converted-lead assignee for legacy rows.
  const assignedToUserId = app?.assigned_to_user_id
    ? String(app.assigned_to_user_id)
    : lead?.assigned_to_user_id
      ? String(lead.assigned_to_user_id)
      : null;

  return {
    counsellorUserId: assignedToUserId,
    applicationNumber: app?.application_number ? String(app.application_number) : null,
    applicationScopeId: app?.scope_id ? String(app.scope_id) : null,
    assignedToUserId,
  };
}

/**
 * Portfolio application alerts: Admissions Admin + Manager (+ GSA/module admin)
 * and the current eligible assigned counsellor only. Unassigned apps fan out to
 * portfolio admins/managers, not reviewers/counsellors.
 */
async function resolveApplicationPortfolioRecipients(
  service: ServiceClient,
  institutionId: string,
  applicationId: string | null | undefined,
): Promise<{
  recipients: string[];
  applicationNumber: string | null;
  applicationScopeId: string | null;
  assignedToUserId: string | null;
}> {
  const ownership = await resolveLeadCounsellorForApplication(service, institutionId, applicationId);
  const { resolveAdmissionsPortfolioRecipientIds, resolveEligibleLeadOwnerRecipientId } =
    await import("@/server/services/notifications/lead-operational-notifications");

  const [portfolioIds, eligibleOwnerId] = await Promise.all([
    resolveAdmissionsPortfolioRecipientIds(institutionId, { service }),
    ownership.assignedToUserId
      ? resolveEligibleLeadOwnerRecipientId(institutionId, ownership.assignedToUserId, { service })
      : Promise.resolve(null),
  ]);

  const recipients = [
    ...new Set([...portfolioIds, ...(eligibleOwnerId ? [eligibleOwnerId] : [])]),
  ];

  return {
    recipients,
    applicationNumber: ownership.applicationNumber,
    applicationScopeId: ownership.applicationScopeId,
    assignedToUserId: ownership.assignedToUserId,
  };
}

async function isAssignmentBurstLimited(
  service: ServiceClient,
  institutionId: string,
  userId: string,
): Promise<boolean> {
  try {
    const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
    const { count, error } = await service
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("user_id", userId)
      .in("event_type", ["LEAD_ASSIGNED", "LEAD_REASSIGNED", "LEAD_UNASSIGNED"])
      .gte("created_at", oneMinuteAgo);
    if (error || typeof count !== "number") return false;
    return count >= IN_APP_ASSIGNMENT_BURST_LIMIT_PER_MINUTE;
  } catch {
    return false;
  }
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

  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const providerHint = String(payload.external_provider ?? "").toUpperCase();
  if (
    (event.event_type === "LEAD_CREATED" || event.event_type === "LEAD_ASSIGNED") &&
    providerHint === "MANUAL_IMPORT"
  ) {
    return null;
  }

  if (isEventBeforeNotificationCutover(event.occurred_at)) {
    return {
      skipped: true,
      reason: "BEFORE_NOTIFICATION_CUTOVER",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const service = options.service ?? createServiceRoleClient();
  const instId = event.institution_id;
  const eventScopeId = event.scope_id ? String(event.scope_id) : null;

  try {
    switch (event.event_type) {
      case "LEAD_CREATED": {
        const leadId = typeof payload.lead_id === "string" ? payload.lead_id : event.aggregate_id;
        let leadLookup = await selectWithOptionalScopeCol<Record<string, unknown>>(
          (cols) =>
            service
              .from("admission_leads")
              .select(cols)
              .eq("id", leadId)
              .eq("institution_id", instId)
              .maybeSingle(),
          "id, lead_number, source, external_provider, external_form_or_campaign, primary_source_id, created_by, first_name, last_name, assigned_to_user_id, deleted_at",
        );
        if (
          leadLookup.error &&
          String(leadLookup.error.message ?? "").includes("primary_source_id")
        ) {
          leadLookup = await selectWithOptionalScopeCol<Record<string, unknown>>(
            (cols) =>
              service
                .from("admission_leads")
                .select(cols)
                .eq("id", leadId)
                .eq("institution_id", instId)
                .maybeSingle(),
            "id, lead_number, source, external_provider, external_form_or_campaign, created_by, first_name, last_name, assigned_to_user_id, deleted_at",
          );
        }
        const lead = leadLookup.data;
        if (!lead || lead.deleted_at) return null;

        const externalProvider = String(lead.external_provider ?? "").toUpperCase();
        // Bulk Excel/CSV creates use MANUAL_IMPORT — consolidated at import finalize.
        if (externalProvider === "MANUAL_IMPORT") {
          return null;
        }

        const {
          isTrustedExternalRealLeadOrigin,
          resolveAdmissionsPortfolioRecipientIds,
          resolveExternalRealLeadScopeId,
        } = await import("@/server/services/notifications/lead-operational-notifications");
        const createdBy =
          typeof lead.created_by === "string" && lead.created_by ? String(lead.created_by) : null;
        const formOrCampaign = String(lead.external_form_or_campaign ?? "").toUpperCase();
        const primarySourceId =
          typeof lead.primary_source_id === "string" && lead.primary_source_id
            ? String(lead.primary_source_id)
            : null;

        const [createdByName, primarySource] = await Promise.all([
          createdBy
            ? service
                .from("users")
                .select("full_name, email")
                .eq("id", createdBy)
                .maybeSingle()
                .then(({ data }) => {
                  const name = String((data as { full_name?: string | null } | null)?.full_name ?? "").trim();
                  if (name) return name;
                  const email = String((data as { email?: string | null } | null)?.email ?? "").trim();
                  return email || null;
                })
            : Promise.resolve(null),
          primarySourceId
            ? service
                .from("admission_lead_sources")
                .select("code, name, category")
                .eq("id", primarySourceId)
                .eq("institution_id", instId)
                .maybeSingle()
                .then(({ data }) => data as { code?: string | null; name?: string | null; category?: string | null } | null)
            : Promise.resolve(null),
        ]);

        let targetScopeId = (lead.scope_id ? String(lead.scope_id) : null) ?? eventScopeId;
        let requiredAdminDataClass: "REAL" | undefined;
        if (
          !targetScopeId &&
          !createdBy &&
          isTrustedExternalRealLeadOrigin({
            source: lead.source ? String(lead.source) : null,
            externalProvider: lead.external_provider ? String(lead.external_provider) : null,
            createdBy,
          })
        ) {
          const externalScope = await resolveExternalRealLeadScopeId(service, instId);
          if (externalScope.status === "AMBIGUOUS") {
            return {
              skipped: true,
              reason: "AMBIGUOUS_SCOPE",
              createdNotificationCount: 0,
              queuedPushCount: 0,
              realtimeSentCount: 0,
            };
          }
          if (externalScope.status === "UNRESOLVED") {
            return {
              skipped: true,
              reason: "UNRESOLVED_SCOPE",
              createdNotificationCount: 0,
              queuedPushCount: 0,
              realtimeSentCount: 0,
            };
          }
          if (externalScope.status === "FOUND") {
            targetScopeId = externalScope.scopeId;
            requiredAdminDataClass = "REAL";
          }
        }

        const recipients = await resolveAdmissionsPortfolioRecipientIds(instId, {
          service,
          // The creating admin/manager may be the only designated inbox recipient.
          excludeUserIds: createdBy && formOrCampaign !== "STAFF_MANUAL" ? [createdBy] : [],
          requiredDataClass: requiredAdminDataClass,
        });
        if (recipients.length === 0) return null;

        const sourceCode = lead.source ? String(lead.source) : null;
        const sourceLabel = admissionLeadSourceLabel(sourceCode);
        const attribution = buildLeadContributionAttribution({
          createdBy,
          createdByName,
          externalProvider: lead.external_provider ? String(lead.external_provider) : null,
          externalFormOrCampaign: lead.external_form_or_campaign
            ? String(lead.external_form_or_campaign)
            : null,
          primarySourceName: primarySource?.name ? String(primarySource.name) : null,
          primarySourceCategory: primarySource?.category ? String(primarySource.category) : null,
          primarySourceCode: primarySource?.code ? String(primarySource.code) : null,
          source: sourceCode,
          sourceLabel,
        });
        const displaySource = resolveLeadSourceDisplayLabel({
          externalProvider: lead.external_provider ? String(lead.external_provider) : null,
          primarySourceName: primarySource?.name ? String(primarySource.name) : null,
          primarySourceCategory: primarySource?.category ? String(primarySource.category) : null,
          source: sourceCode,
          sourceLabel,
          fallbackSourceVendorLabel: attribution.sourceVendorLabel,
        });
        const addedByLabel = createdByName?.trim() || displaySource || attribution.addedByLabel;

        const tpl = resolveNotificationTemplate("NEW_LEAD_RECEIVED");
        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: targetScopeId,
            eventType: "NEW_LEAD_RECEIVED",
            sourceEntityType: "ADMISSION_LEAD",
            sourceEntityId: String(lead.id),
            recipientUserIds: recipients,
            title: tpl.title,
            bodyText: formatNewLeadReceivedNotificationBody({
              addedByLabel,
              sourceLabel: displaySource,
            }),
            ctaPath: `/admissions/leads/${lead.id}`,
            targetType: "ADMISSION_LEAD",
            targetId: String(lead.id),
            actorUserId: createdBy,
            dedupeKey: `lead:${lead.id}`,
            priority: tpl.priority,
          },
          { service },
        );
      }

      case "LEAD_ASSIGNED":
      case "LEAD_REASSIGNED": {
        if (
          typeof payload.operation_batch_id === "string" &&
          payload.operation_batch_id.trim().length > 0
        ) {
          return null;
        }

        const leadId = typeof payload.lead_id === "string" ? payload.lead_id : event.aggregate_id;
        const ownerUserId =
          typeof payload.new_owner_user_id === "string" ? payload.new_owner_user_id : null;
        const previousOwnerUserId =
          typeof payload.previous_owner_user_id === "string"
            ? payload.previous_owner_user_id
            : null;
        if (!ownerUserId && !previousOwnerUserId) return null;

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
        if (!lead || lead.deleted_at) return null;

        if (ownerUserId && String(lead.assigned_to_user_id ?? "") !== ownerUserId) {
          return null;
        }
        if (!ownerUserId && lead.assigned_to_user_id !== null && lead.assigned_to_user_id !== undefined) {
          return null;
        }

        // Skip per-row assignment noise during bulk import; import summary covers assignees.
        if (String(lead.external_provider ?? "").toUpperCase() === "MANUAL_IMPORT") {
          return null;
        }

        // Create-time self-assignment: staff member already has on-screen confirmation.
        if (event.event_type === "LEAD_ASSIGNED" && ownerUserId) {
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
        const resolvedScopeId = (lead.scope_id ? String(lead.scope_id) : null) ?? eventScopeId;

        let primaryResult: DispatchNotificationResult | null = null;
        if (ownerUserId) {
          const eligibleOwner = await resolveEligibleLeadOwnerRecipientId(instId, ownerUserId, {
            service,
          });
          if (eligibleOwner && !(await isAssignmentBurstLimited(service, instId, eligibleOwner))) {
            const eventType: IssmNotificationEventType =
              event.event_type === "LEAD_REASSIGNED" ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED";
            const tpl = resolveNotificationTemplate(eventType);
            primaryResult = await dispatchNotificationEvent(
              {
                institutionId: instId,
                scopeId: resolvedScopeId,
                eventType,
                sourceEntityType: "ADMISSION_LEAD",
                sourceEntityId: String(lead.id),
                recipientUserIds: [eligibleOwner],
                title: tpl.title,
                bodyText: tpl.body,
                ctaPath: `/admissions/leads/${lead.id}`,
                targetType: "ADMISSION_LEAD",
                targetId: String(lead.id),
                dedupeKey: event.event_key || `${eventType}:${lead.id}:${eligibleOwner}`,
                priority: tpl.priority,
              },
              { service },
            );
          }
        }

        let removedResult: DispatchNotificationResult | null = null;
        if (previousOwnerUserId && previousOwnerUserId !== ownerUserId) {
          const performedBy =
            typeof payload.performed_by === "string" ? payload.performed_by : null;
          if (performedBy !== previousOwnerUserId) {
            const eligiblePrevOwner = await resolveEligibleLeadOwnerRecipientId(
              instId,
              previousOwnerUserId,
              { service },
            );
            if (
              eligiblePrevOwner &&
              !(await isAssignmentBurstLimited(service, instId, eligiblePrevOwner))
            ) {
              const removedTpl = resolveNotificationTemplate("LEAD_UNASSIGNED");
              removedResult = await dispatchNotificationEvent(
                {
                  institutionId: instId,
                  scopeId: resolvedScopeId,
                  eventType: "LEAD_UNASSIGNED",
                  sourceEntityType: "ADMISSION_LEAD",
                  sourceEntityId: String(lead.id),
                  recipientUserIds: [eligiblePrevOwner],
                  title: removedTpl.title,
                  bodyText: removedTpl.body,
                  ctaPath: removedTpl.defaultCtaPath,
                  targetType: "ADMISSION_LEAD",
                  targetId: null,
                  dedupeKey: `${event.event_key || `${event.event_type}:${lead.id}`}:unassigned:${eligiblePrevOwner}`,
                  priority: removedTpl.priority,
                },
                { service },
              );
            }
          }
        }

        if (primaryResult && removedResult) {
          return {
            ...primaryResult,
            createdNotificationCount:
              primaryResult.createdNotificationCount + removedResult.createdNotificationCount,
            queuedPushCount: primaryResult.queuedPushCount + removedResult.queuedPushCount,
            realtimeSentCount: primaryResult.realtimeSentCount + removedResult.realtimeSentCount,
          };
        }
        return primaryResult ?? removedResult;
      }

      case "APPLICATION_CREATED": {
        const applicationId =
          typeof payload.application_id === "string" ? payload.application_id : event.aggregate_id;
        // Skip CRM conversion creates — submission / status events cover those portfolios.
        if (payload.converted_from_lead === true) return null;

        const { recipients, applicationNumber, applicationScopeId, assignedToUserId } =
          await resolveApplicationPortfolioRecipients(service, instId, applicationId);
        if (recipients.length === 0) return null;

        return dispatchNotificationEvent(
          {
            institutionId: instId,
            scopeId: applicationScopeId ?? eventScopeId,
            eventType: "APPLICATION_SUBMITTED",
            sourceEntityType: "ADMISSION_APPLICATION",
            sourceEntityId: applicationId,
            recipientUserIds: recipients,
            title: assignedToUserId ? "Application created" : "New unassigned application",
            bodyText: applicationNumber
              ? assignedToUserId
                ? `Application ${applicationNumber} was created.`
                : `Unassigned application ${applicationNumber} needs an owner.`
              : assignedToUserId
                ? "An admission application was created."
                : "A new unassigned website application needs an owner.",
            ctaPath: `/admissions/applications/${applicationId}`,
            targetType: "ADMISSION_APPLICATION",
            targetId: applicationId,
            dedupeKey: event.event_key || `app-created:${applicationId}`,
            priority: assignedToUserId ? "NORMAL" : "HIGH",
          },
          { service },
        );
      }

      case "APPLICATION_SUBMITTED": {
        const applicationId =
          typeof payload.application_id === "string" ? payload.application_id : event.aggregate_id;
        const { recipients, applicationNumber, applicationScopeId } =
          await resolveApplicationPortfolioRecipients(service, instId, applicationId);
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

        const { recipients, applicationNumber, applicationScopeId } =
          await resolveApplicationPortfolioRecipients(service, instId, applicationId);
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
        const { recipients, applicationNumber, applicationScopeId } =
          await resolveApplicationPortfolioRecipients(service, instId, applicationId);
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
    const tpl = resolveNotificationTemplate(eventType);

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
        title: tpl.title,
        bodyText: tpl.body,
        ctaPath: `/admissions/leads/${lead.id}`,
        targetType: "ADMISSION_LEAD",
        targetId: String(lead.id),
        dedupeKey,
        priority: tpl.priority,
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
 * Schedules notification work to finish durably in Next.js `after()` (never an
 * unawaited promise dropped when a Serverless invocation responds), falling back
 * to awaited execution when invoked outside a Next.js request context (e.g. CLI/tests).
 * Errors are logged and never rethrown so original lead mutations always succeed.
 */
export async function scheduleDurableNotificationFlush(
  work: () => Promise<unknown>,
): Promise<void> {
  const safeWork = async () => {
    try {
      await work();
    } catch (error) {
      logger.warn("Durable notification flush failed", {
        reason: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN",
      });
    }
  };

  try {
    const { after } = await import("next/server");
    after(safeWork);
    return;
  } catch {
    await safeWork();
  }
}

async function dispatchWithBoundedRetry(
  row: AdmissionDomainEvent,
  service: ServiceClient,
): Promise<DispatchNotificationResult | null> {
  try {
    const first = await dispatchNotificationsForAdmissionDomainEvent(row, { service });
    if (
      first?.reason !== "EVENT_PERSIST_FAILED" &&
      first?.reason !== "NOTIFICATION_PERSIST_FAILED"
    ) {
      return first;
    }
  } catch {
    // Retry once below after a short backoff.
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
  return dispatchNotificationsForAdmissionDomainEvent(row, { service });
}

/**
 * Durable immediate dispatch for domain events emitted for an aggregate in the
 * current request, including bounded transient retry and immediate push flush
 * when push deliveries were queued. The durable outbox worker remains the backup
 * recovery safety net on cron schedules.
 */
export async function flushNotificationsForAggregateBestEffort(
  institutionId: string,
  aggregateId: string | null | undefined,
  options: { service?: ServiceClient } = {},
): Promise<{ dispatched: number; queuedPushCount: number }> {
  if (!isNotificationsEnabled() || !aggregateId) {
    return { dispatched: 0, queuedPushCount: 0 };
  }
  let dispatched = 0;
  let queuedPushCount = 0;
  try {
    const service = options.service ?? createServiceRoleClient();
    const sinceIso = new Date(Date.now() - 120_000).toISOString();
    const { data } = await service
      .from("admission_domain_events")
      .select("*")
      .eq("institution_id", institutionId)
      .eq("aggregate_id", aggregateId)
      .gte("occurred_at", sinceIso)
      .order("occurred_at", { ascending: true })
      .limit(10);

    for (const row of (data ?? []) as AdmissionDomainEvent[]) {
      const res = await dispatchWithBoundedRetry(row, service);
      if (res && !res.skipped) {
        dispatched += res.createdNotificationCount;
        queuedPushCount += res.queuedPushCount;
      }
    }

    if (queuedPushCount > 0 && isWebPushEnabled()) {
      const { processPendingPushDeliveries } = await import(
        "@/server/services/notifications/push-dispatcher"
      );
      await processPendingPushDeliveries({
        limit: Math.min(queuedPushCount + 2, 10),
        service,
      }).catch(() => {});
    }
  } catch (error) {
    logger.warn("Aggregate notification flush degraded safely", {
      reason: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN",
    });
  }
  return { dispatched, queuedPushCount };
}

export type RecentNotificationSweepSummary = {
  scanned: number;
  dispatched: number;
  skippedManualImport: number;
  errors: number;
};

/**
 * Bounded newest-first sweep for recent PENDING domain events so fresh leads
 * or assignments are never starved behind an older historical import backlog.
 */
export async function processRecentNotificationEvents(
  options: {
    limit?: number;
    lookbackMinutes?: number;
    service?: ServiceClient;
    now?: Date;
  } = {},
): Promise<RecentNotificationSweepSummary> {
  if (!isNotificationsEnabled()) {
    return { scanned: 0, dispatched: 0, skippedManualImport: 0, errors: 0 };
  }

  const service = options.service ?? createServiceRoleClient();
  const now = options.now ?? new Date();
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const lookbackMinutes = Math.min(Math.max(options.lookbackMinutes ?? 60, 1), 24 * 60);
  const lookbackMs = now.getTime() - lookbackMinutes * 60_000;
  const cutoverIso = getNotificationsEventCutoverIso();
  const cutoverMs = cutoverIso ? Date.parse(cutoverIso) : Number.NaN;
  const sinceIso =
    cutoverIso && Number.isFinite(cutoverMs) && cutoverMs > lookbackMs
      ? cutoverIso
      : new Date(lookbackMs).toISOString();

  const { data, error } = await service
    .from("admission_domain_events")
    .select("*")
    .eq("status", "PENDING")
    .gte("occurred_at", sinceIso)
    .order("occurred_at", { ascending: false })
    .limit(limit);

  if (error || !data) {
    return { scanned: 0, dispatched: 0, skippedManualImport: 0, errors: error ? 1 : 0 };
  }

  let dispatched = 0;
  let skippedManualImport = 0;
  let errors = 0;

  for (const row of data as AdmissionDomainEvent[]) {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const providerHint = String(payload.external_provider ?? "").toUpperCase();
    const sourceHint = String(payload.source ?? payload.intake_source ?? "").toUpperCase();
    if (
      (row.event_type === "LEAD_CREATED" || row.event_type === "LEAD_ASSIGNED") &&
      (providerHint === "MANUAL_IMPORT" || sourceHint === "MANUAL_IMPORT")
    ) {
      skippedManualImport += 1;
      continue;
    }

    try {
      const res = await dispatchNotificationsForAdmissionDomainEvent(row, { service });
      if (res && !res.skipped) {
        dispatched += res.createdNotificationCount;
      }
    } catch (err) {
      errors += 1;
      logger.warn("Recent notification sweep dispatch error", {
        eventType: row.event_type,
        reason: err instanceof Error ? err.message.slice(0, 80) : "UNKNOWN",
      });
    }
  }

  return {
    scanned: data.length,
    dispatched,
    skippedManualImport,
    errors,
  };
}

export type NotificationPipelineHealth = {
  pendingDomainEvents: number;
  failedDomainEvents: number;
  oldestPendingDomainEventAgeSeconds: number | null;
  queuedPushDeliveries: number;
  processingPushDeliveries: number;
  failedPushDeliveries: number;
  stuckPushDeliveries: number;
  cutoverAt: string | null;
  pilotTestScopeOnly: boolean;
  alerts: string[];
  healthy: boolean;
};

/**
 * Read-only health probe for notification backlog, stuck outbox events, and
 * push worker queue/failure visibility.
 */
export async function getNotificationPipelineHealth(
  options: { service?: ServiceClient; now?: Date } = {},
): Promise<NotificationPipelineHealth> {
  const service = options.service ?? createServiceRoleClient();
  const now = options.now ?? new Date();
  const stuckCutoffIso = new Date(now.getTime() - 10 * 60_000).toISOString();

  const [
    pendingEvtRes,
    failedEvtRes,
    oldestPendingEvtRes,
    queuedPushRes,
    processingPushRes,
    failedPushRes,
    stuckPushRes,
  ] = await Promise.all([
    service
      .from("admission_domain_events")
      .select("id", { count: "exact", head: true })
      .eq("status", "PENDING"),
    service
      .from("admission_domain_events")
      .select("id", { count: "exact", head: true })
      .eq("status", "FAILED"),
    service
      .from("admission_domain_events")
      .select("occurred_at")
      .eq("status", "PENDING")
      .order("occurred_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    service
      .from("push_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("status", "QUEUED"),
    service
      .from("push_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("status", "PROCESSING"),
    service
      .from("push_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("status", "FAILED"),
    service
      .from("push_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("status", "PROCESSING")
      .lt("updated_at", stuckCutoffIso),
  ]);

  const pendingDomainEvents = pendingEvtRes.count ?? 0;
  const failedDomainEvents = failedEvtRes.count ?? 0;
  const queuedPushDeliveries = queuedPushRes.count ?? 0;
  const processingPushDeliveries = processingPushRes.count ?? 0;
  const failedPushDeliveries = failedPushRes.count ?? 0;
  const stuckPushDeliveries = stuckPushRes.count ?? 0;

  let oldestPendingDomainEventAgeSeconds: number | null = null;
  const oldestIso = (oldestPendingEvtRes.data as { occurred_at?: string | null } | null)
    ?.occurred_at;
  if (oldestIso) {
    const oldestMs = Date.parse(oldestIso);
    if (Number.isFinite(oldestMs)) {
      oldestPendingDomainEventAgeSeconds = Math.max(0, Math.round((now.getTime() - oldestMs) / 1000));
    }
  }

  const alerts: string[] = [];
  if (failedDomainEvents > 0) {
    alerts.push(`FAILED_DOMAIN_EVENTS:${failedDomainEvents}`);
  }
  if (oldestPendingDomainEventAgeSeconds !== null && oldestPendingDomainEventAgeSeconds > 900) {
    alerts.push(`STALE_PENDING_DOMAIN_EVENT:${oldestPendingDomainEventAgeSeconds}s`);
  }
  if (stuckPushDeliveries > 0) {
    alerts.push(`STUCK_PUSH_DELIVERIES:${stuckPushDeliveries}`);
  }
  if (failedPushDeliveries > 0) {
    alerts.push(`FAILED_PUSH_DELIVERIES:${failedPushDeliveries}`);
  }

  return {
    pendingDomainEvents,
    failedDomainEvents,
    oldestPendingDomainEventAgeSeconds,
    queuedPushDeliveries,
    processingPushDeliveries,
    failedPushDeliveries,
    stuckPushDeliveries,
    cutoverAt: getNotificationsEventCutoverIso(),
    pilotTestScopeOnly: isNotificationsPilotTestScopeOnly(),
    alerts,
    healthy: alerts.length === 0,
  };
}

