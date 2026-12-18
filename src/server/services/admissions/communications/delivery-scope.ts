import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { dataClassColumnMissing } from "@/lib/identity/data-class";
import {
  combineParentReads,
  liveDeliveryDecision,
  type StoredClassRead,
} from "@/lib/identity/live-delivery";
import { isTrustedExternalRealLeadOrigin } from "@/server/services/notifications/lead-operational-notifications";
import type { createServiceRoleClient } from "@/server/db/service-role-client";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

const PUBLIC_APPLICATION_CHANNELS = new Set(["WEBSITE", "ONLINE", "STUDENT_PORTAL"]);

async function readDataScopeKind(
  service: ServiceClient,
  scopeId: string | null | undefined,
): Promise<"REAL" | "TEST" | null> {
  if (!scopeId) return null;
  const scope = await service.from("data_scopes").select("kind").eq("id", scopeId).maybeSingle();
  if (scope.error || !scope.data) return null;
  const kind = String((scope.data as { kind?: string | null }).kind ?? "")
    .trim()
    .toUpperCase();
  return kind === "REAL" || kind === "TEST" ? kind : null;
}

async function readUserDataClass(
  service: ServiceClient,
  userId: string | null | undefined,
): Promise<string | null> {
  if (!userId) return null;
  const { data, error } = await service
    .from("users")
    .select("data_class")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return null;
  const value = String((data as { data_class?: string | null }).data_class ?? "")
    .trim()
    .toUpperCase();
  return value || null;
}

export async function readParentScope(
  service: ServiceClient,
  table: "admission_leads" | "admission_applications",
  id: string | null,
): Promise<StoredClassRead | null> {
  if (!id) return null;
  const selectColumns =
    table === "admission_leads"
      ? "scope_id, created_by, source"
      : "scope_id, created_by, application_channel";
  const row = await service.from(table).select(selectColumns).eq("id", id).maybeSingle();
  if (
    dataClassColumnMissing(row.error) ||
    row.error?.code === "42703" ||
    row.error?.code === "PGRST204"
  ) {
    return { readable: false, dataClass: null };
  }
  if (row.error || !row.data) return { readable: true, dataClass: null };
  const record = row.data as {
    scope_id?: string | null;
    created_by?: string | null;
    source?: string | null;
    application_channel?: string | null;
  };
  if (record.scope_id) {
    const kind = await readDataScopeKind(service, record.scope_id);
    return { readable: true, dataClass: kind };
  }
  // Unscoped legacy or service-role row: verify provenance without guessing.
  if (record.created_by) {
    const creatorClass = await readUserDataClass(service, record.created_by);
    if (creatorClass === "TEST" || creatorClass === "REAL") {
      return { readable: true, dataClass: creatorClass };
    }
    return { readable: true, dataClass: null };
  }
  if (table === "admission_applications") {
    const channel = String(record.application_channel ?? "").trim().toUpperCase();
    if (PUBLIC_APPLICATION_CHANNELS.has(channel)) {
      return { readable: true, dataClass: "REAL" };
    }
    return { readable: true, dataClass: null };
  }
  if (isTrustedExternalRealLeadOrigin({ source: record.source ?? null, createdBy: null })) {
    const { data: testIntake } = await service
      .from("admission_integration_intake_events")
      .select("id")
      .eq("lead_id", id)
      .eq("is_test", true)
      .limit(1);
    if (Array.isArray(testIntake) && testIntake.length > 0) {
      return { readable: true, dataClass: "TEST" };
    }
    return { readable: true, dataClass: "REAL" };
  }
  return { readable: true, dataClass: null };
}

export async function communicationDeliveryDecision(
  service: ServiceClient,
  input: {
    creatorUserId: string | null;
    leadId: string | null;
    applicationId: string | null;
    triggerSource: string | null;
    jobScopeId?: string | null;
  },
) {
  const [leadScope, appScope, jobScopeKind] = await Promise.all([
    readParentScope(service, "admission_leads", input.leadId),
    readParentScope(service, "admission_applications", input.applicationId),
    readDataScopeKind(service, input.jobScopeId ?? null),
  ]);
  const parent = combineParentReads([leadScope, appScope]);
  if (!input.creatorUserId) {
    return liveDeliveryDecision({
      creator: null,
      recipient: null,
      recordClass: jobScopeKind,
      parent,
      triggerSource: input.triggerSource,
    });
  }
  const { data, error } = await service
    .from("users")
    .select("data_class")
    .eq("id", input.creatorUserId)
    .maybeSingle();
  const columnMissing = dataClassColumnMissing(error);
  return liveDeliveryDecision({
    creator: {
      present: true,
      readable: !columnMissing,
      dataClass:
        error || !data ? null : ((data as { data_class?: string | null }).data_class ?? null),
    },
    recipient: null,
    recordClass: jobScopeKind,
    parent,
    triggerSource: input.triggerSource,
  });
}

export async function assertCommunicationDeliveryAllowed(
  service: ServiceClient,
  input: {
    creatorUserId: string | null;
    leadId: string | null;
    applicationId: string | null;
    triggerSource: string | null;
  },
) {
  const decision = await communicationDeliveryDecision(service, input);
  if (decision.deliver) return;
  throw new AppError(
    "FORBIDDEN",
    decision.code === "TEST_SCOPE"
      ? "TEST scope cannot send live messages."
      : "Message scope is not verified.",
  );
}
