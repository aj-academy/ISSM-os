import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { dataClassColumnMissing } from "@/lib/identity/data-class";
import {
  combineParentReads,
  liveDeliveryDecision,
  type StoredClassRead,
} from "@/lib/identity/live-delivery";
import type { createServiceRoleClient } from "@/server/db/service-role-client";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

export async function readParentScope(
  service: ServiceClient,
  table: "admission_leads" | "admission_applications",
  id: string | null,
): Promise<StoredClassRead | null> {
  if (!id) return null;
  const row = await service.from(table).select("scope_id").eq("id", id).maybeSingle();
  if (
    dataClassColumnMissing(row.error) ||
    row.error?.code === "42703" ||
    row.error?.code === "PGRST204"
  ) {
    return { readable: false, dataClass: null };
  }
  if (row.error || !row.data) return { readable: true, dataClass: null };
  const scopeId = (row.data as { scope_id?: string | null }).scope_id;
  if (!scopeId) return { readable: true, dataClass: null };
  const scope = await service.from("data_scopes").select("kind").eq("id", scopeId).maybeSingle();
  if (scope.error || !scope.data) return { readable: true, dataClass: null };
  const kind = String((scope.data as { kind?: string | null }).kind ?? "")
    .trim()
    .toUpperCase();
  if (kind === "REAL" || kind === "TEST") return { readable: true, dataClass: kind };
  return { readable: true, dataClass: null };
}

export async function communicationDeliveryDecision(
  service: ServiceClient,
  input: {
    creatorUserId: string | null;
    leadId: string | null;
    applicationId: string | null;
    triggerSource: string | null;
  },
) {
  const parent = combineParentReads([
    await readParentScope(service, "admission_leads", input.leadId),
    await readParentScope(service, "admission_applications", input.applicationId),
  ]);
  if (!input.creatorUserId) {
    return liveDeliveryDecision({
      creator: null,
      recipient: null,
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
