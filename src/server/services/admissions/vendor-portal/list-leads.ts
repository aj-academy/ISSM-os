import "server-only";

import {
  deriveVendorPortalSafeStatus,
  maskMobile,
} from "@/lib/admissions/vendor-portal-status";
import {
  requireVendorPortalUser,
  type VendorPortalContext,
} from "@/server/authz/vendor-portal";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  filterVisibleRows,
  loadActorScopeContext,
  selectWithOptionalScope,
  type ActorScopeContext,
} from "@/server/identity/service-scope";
import {
  resolveVendorPortalDateRange,
  type VendorPortalDateRange,
} from "@/server/services/admissions/vendor-portal/date-range";
import type {
  VendorPortalLeadDetail,
  VendorPortalLeadListItem,
  VendorPortalSafeStatus,
} from "@/types/vendor-portal";

const PAGE_SIZE_MAX = 50;
const DUPLICATE_RESULTS = ["DUPLICATE", "AMBIGUOUS_DUPLICATE"] as const;

function displayNameFromPayload(payload: Record<string, unknown> | null): string {
  if (!payload) return "Candidate";
  const first =
    (typeof payload.firstName === "string" && payload.firstName) ||
    (typeof payload.first_name === "string" && payload.first_name) ||
    "";
  const last =
    (typeof payload.lastName === "string" && payload.lastName) ||
    (typeof payload.last_name === "string" && payload.last_name) ||
    "";
  const combined = `${first} ${last}`.trim();
  if (combined) return combined;
  const full =
    (typeof payload.studentName === "string" && payload.studentName) ||
    (typeof payload.name === "string" && payload.name) ||
    "";
  return full.trim() || "Candidate";
}

function payloadString(payload: Record<string, unknown> | null, key: string): string | null {
  if (!payload) return null;
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function mobileFromPayload(payload: Record<string, unknown> | null): string | null {
  return (
    payloadString(payload, "mobile") ??
    payloadString(payload, "phone") ??
    payloadString(payload, "mobile_number")
  );
}

type MilestoneRow = {
  leadStatus: string | null;
  applicationStatus: string | null;
  selectionStatus: string | null;
  confirmationStatus: string | null;
  hasApplication: boolean;
  programmeLabel: string | null;
  updatedAt: string;
  email: string | null;
  mobile: string | null;
};

async function loadMilestones(
  institutionId: string,
  leadIds: string[],
  scopeCtx?: ActorScopeContext,
): Promise<Map<string, MilestoneRow>> {
  const map = new Map<string, MilestoneRow>();
  if (leadIds.length === 0) return map;

  const service = createServiceRoleClient();
  const leadsRes = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_leads")
        .select(cols)
        .eq("institution_id", institutionId)
        .in("id", leadIds),
    "id, status, email, mobile, updated_at, converted_application_id, programme_id, admission_program_offering_id",
  );
  const rawLeads = (leadsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>;
  const leads = scopeCtx ? await filterVisibleRows(rawLeads, scopeCtx, service) : rawLeads;

  const applicationIds = leads
    .map((l) => l.converted_application_id as string | null)
    .filter((id): id is string => Boolean(id));

  const applicationsById = new Map<string, Record<string, unknown>>();
  if (applicationIds.length > 0) {
    const appsRes = await selectWithOptionalScope(
      (cols) =>
        service
          .from("admission_applications")
          .select(cols)
          .eq("institution_id", institutionId)
          .in("id", applicationIds),
      "id, status, updated_at, applicant_id",
    );
    const rawApps = (appsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>;
    const visibleApps = scopeCtx ? await filterVisibleRows(rawApps, scopeCtx, service) : rawApps;
    for (const app of visibleApps) {
      applicationsById.set(String(app.id), app);
    }
  }

  const uniqueAppIds = [...new Set(applicationsById.keys())];

  const selectionByApp = new Map<string, string>();
  const confirmationByApp = new Map<string, string>();

  if (uniqueAppIds.length > 0) {
    const decisionsRes = await selectWithOptionalScope(
      (cols) =>
        service
          .from("admission_selection_decisions")
          .select(cols)
          .eq("institution_id", institutionId)
          .in("application_id", uniqueAppIds),
      "application_id, decision",
    );
    const rawDecisions = (decisionsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>;
    const visibleDecisions = scopeCtx ? await filterVisibleRows(rawDecisions, scopeCtx, service) : rawDecisions;
    for (const row of visibleDecisions) {
      const appId = String(row.application_id);
      selectionByApp.set(appId, String(row.decision ?? ""));
    }

    const confirmationsRes = await selectWithOptionalScope(
      (cols) =>
        service
          .from("admission_confirmations")
          .select(cols)
          .eq("institution_id", institutionId)
          .in("application_id", uniqueAppIds),
      "application_id, status",
    );
    const rawConfirmations = (confirmationsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>;
    const visibleConfirmations = scopeCtx ? await filterVisibleRows(rawConfirmations, scopeCtx, service) : rawConfirmations;
    for (const row of visibleConfirmations) {
      confirmationByApp.set(String(row.application_id), String(row.status ?? ""));
    }
  }

  const programmeIds = leads
    .map((l) => l.programme_id as string | null)
    .filter((id): id is string => Boolean(id));
  const programmeNames = new Map<string, string>();
  if (programmeIds.length > 0) {
    const { data: programmes } = await service
      .from("programmes")
      .select("id, name, code")
      .in("id", [...new Set(programmeIds)]);
    for (const p of programmes ?? []) {
      programmeNames.set(String(p.id), String(p.name ?? p.code ?? ""));
    }
  }

  for (const lead of leads) {
    const leadId = String(lead.id);
    const convertedAppId = lead.converted_application_id as string | null;
    const linkedApp = convertedAppId
      ? applicationsById.get(convertedAppId) ?? null
      : null;
    const appId = linkedApp ? String(linkedApp.id) : convertedAppId;
    map.set(leadId, {
      leadStatus: (lead.status as string) ?? null,
      applicationStatus: linkedApp ? String(linkedApp.status ?? "") : null,
      selectionStatus: appId ? selectionByApp.get(appId) ?? null : null,
      confirmationStatus: appId ? confirmationByApp.get(appId) ?? null : null,
      hasApplication: Boolean(linkedApp || convertedAppId),
      programmeLabel: lead.programme_id
        ? programmeNames.get(String(lead.programme_id)) ?? null
        : null,
      updatedAt: String(
        linkedApp?.updated_at ?? lead.updated_at ?? new Date().toISOString(),
      ),
      email: (lead.email as string | null) ?? null,
      mobile: (lead.mobile as string | null) ?? null,
    });
  }

  return map;
}

function submissionMethodFromEvent(event: Record<string, unknown>): "SINGLE" | "BULK" {
  const batchId = event.batch_id as string | null | undefined;
  if (batchId && String(batchId).trim()) return "BULK";
  const meta = event.normalized_payload as Record<string, unknown> | null;
  if (meta && (meta.batch_id || meta.batchId)) return "BULK";
  return "SINGLE";
}

function toListItem(
  event: Record<string, unknown>,
  milestones: MilestoneRow | undefined,
): VendorPortalLeadListItem {
  const payload =
    (event.normalized_payload as Record<string, unknown> | null) ??
    (event.original_payload as Record<string, unknown> | null) ??
    null;
  const vendorStatus = deriveVendorPortalSafeStatus({
    intakeResult: (event.result as string) ?? null,
    needsReview: event.needs_review === true,
    leadStatus: milestones?.leadStatus ?? null,
    applicationStatus: milestones?.applicationStatus ?? null,
    selectionStatus: milestones?.selectionStatus ?? null,
    confirmationStatus: milestones?.confirmationStatus ?? null,
    hasApplication: milestones?.hasApplication ?? false,
  });

  const mobile = milestones?.mobile ?? mobileFromPayload(payload);

  return {
    id: String(event.id),
    receiptCode: (event.receipt_code as string | null) ?? null,
    candidateName: displayNameFromPayload(payload),
    vendorReference:
      (event.form_or_campaign as string | null) ??
      payloadString(payload, "vendor_reference") ??
      payloadString(payload, "externalReference") ??
      (event.external_lead_id as string | null),
    submittedAt: String(event.received_at),
    programmeLabel:
      milestones?.programmeLabel ??
      payloadString(payload, "programmeCode") ??
      payloadString(payload, "programme_code"),
    vendorStatus,
    applicationStatus: milestones?.applicationStatus ?? null,
    admissionStatus: milestones?.confirmationStatus ?? null,
    updatedAt: milestones?.updatedAt ?? String(event.processed_at ?? event.received_at),
    maskedMobile: maskMobile(mobile),
    errorCategory: (event.error_category as string | null) ?? null,
    errorSummary: (event.error_summary as string | null) ?? null,
    submissionMethod: submissionMethodFromEvent(event),
  };
}

function applyStatusFilter(
  items: VendorPortalLeadListItem[],
  status: string | null | undefined,
): VendorPortalLeadListItem[] {
  if (!status?.trim()) return items;
  const wanted = status.trim().toUpperCase();
  if (wanted === "ADMISSION_CONFIRMED") {
    return items.filter((row) => row.vendorStatus === "ADMITTED");
  }
  if (wanted === "LEAD_SUBMITTED") {
    return items.filter((row) => row.vendorStatus !== "ADMITTED");
  }
  const legacy = wanted as VendorPortalSafeStatus;
  return items.filter((row) => row.vendorStatus === legacy);
}

export async function listVendorPortalLeads(input: {
  page?: number;
  pageSize?: number;
  search?: string | null;
  status?: string | null;
  programme?: string | null;
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  excludeDuplicates?: boolean;
  duplicatesOnly?: boolean;
  ctx?: VendorPortalContext;
}) {
  const portal = input.ctx ?? (await requireVendorPortalUser());
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(Math.max(input.pageSize ?? 20, 1), PAGE_SIZE_MAX);
  const range = resolveVendorPortalDateRange({
    preset: input.preset,
    from: input.from,
    to: input.to,
  });

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(portal.session.user.id, service);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const eventRes = await selectWithOptionalScope((cols) => {
    let query = service
      .from("admission_integration_intake_events")
      .select(cols, { count: "exact" })
      .eq("institution_id", portal.institutionId)
      .eq("vendor_id", portal.vendor.id)
      .order("received_at", { ascending: false });

    if (range.from) query = query.gte("received_at", range.from);
    if (range.to) query = query.lte("received_at", range.to);

    if (input.duplicatesOnly) {
      query = query.in("result", [...DUPLICATE_RESULTS]);
    } else if (input.excludeDuplicates) {
      for (const result of DUPLICATE_RESULTS) {
        query = query.neq("result", result);
      }
    }

    const search = input.search?.trim();
    if (search) {
      query = query.or(
        `receipt_code.ilike.%${search}%,form_or_campaign.ilike.%${search}%,external_lead_id.ilike.%${search}%`,
      );
    }

    return query.range(from, to);
  }, "id, receipt_code, result, needs_review, lead_id, existing_lead_id, form_or_campaign, external_lead_id, received_at, processed_at, acknowledgement_status, normalized_payload, original_payload, error_category, error_summary, batch_id");

  if (eventRes.error) {
    throw eventRes.error;
  }

  const rawEvents = (eventRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>;
  const events = await filterVisibleRows(rawEvents, scopeCtx, service);
  const hiddenCount = rawEvents.length - events.length;
  const leadIds = events
    .flatMap((e) => [e.lead_id as string | null, e.existing_lead_id as string | null])
    .filter((id): id is string => Boolean(id));
  const milestones = await loadMilestones(portal.institutionId, [...new Set(leadIds)], scopeCtx);

  let items = events.map((event) => {
    const leadId =
      (event.lead_id as string | null) ?? (event.existing_lead_id as string | null);
    return toListItem(event, leadId ? milestones.get(leadId) : undefined);
  });

  items = applyStatusFilter(items, input.status);
  if (input.programme?.trim()) {
    const needle = input.programme.trim().toLowerCase();
    items = items.filter((row) =>
      (row.programmeLabel ?? "").toLowerCase().includes(needle),
    );
  }

  return {
    items,
    page,
    pageSize,
    total: Math.max(0, (eventRes.count ?? items.length) - hiddenCount),
    range,
  };
}

export async function listVendorPortalDuplicates(
  input: Omit<
    Parameters<typeof listVendorPortalLeads>[0],
    "excludeDuplicates" | "duplicatesOnly"
  >,
) {
  return listVendorPortalLeads({ ...input, duplicatesOnly: true });
}

export async function getVendorPortalLeadDetail(
  receiptId: string,
  ctx?: VendorPortalContext,
): Promise<VendorPortalLeadDetail | null> {
  const portal = ctx ?? (await requireVendorPortalUser());
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(portal.session.user.id, service);
  const detailRes = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_integration_intake_events")
        .select(cols)
        .eq("institution_id", portal.institutionId)
        .eq("vendor_id", portal.vendor.id)
        .eq("id", receiptId)
        .maybeSingle(),
    "id, receipt_code, result, needs_review, lead_id, existing_lead_id, form_or_campaign, external_lead_id, received_at, processed_at, acknowledgement_status, normalized_payload, original_payload, vendor_id, error_category, error_summary, batch_id",
  );

  if (detailRes.error || !detailRes.data) return null;
  const visibleEvent = (
    await filterVisibleRows(
      [detailRes.data as unknown as Record<string, unknown> & { scope_id?: string | null }],
      scopeCtx,
      service,
    )
  )[0];
  if (!visibleEvent) return null;
  const event = visibleEvent;
  // IDOR guard — vendor_id must match even if query is mistyped.
  if (String(event.vendor_id) !== portal.vendor.id) return null;

  const leadId =
    (event.lead_id as string | null) ?? (event.existing_lead_id as string | null);
  const milestones = leadId
    ? (await loadMilestones(portal.institutionId, [leadId], scopeCtx)).get(leadId)
    : undefined;
  const base = toListItem(event as Record<string, unknown>, milestones);
  const payload =
    (event.normalized_payload as Record<string, unknown> | null) ??
    (event.original_payload as Record<string, unknown> | null) ??
    null;

  const timeline: VendorPortalLeadDetail["timeline"] = [
    {
      at: String(event.received_at),
      label: "Submitted",
      status: "SUBMITTED",
    },
  ];
  if (event.processed_at) {
    timeline.push({
      at: String(event.processed_at),
      label: "Processed",
      status: base.vendorStatus,
    });
  }
  if (milestones?.applicationStatus) {
    timeline.push({
      at: milestones.updatedAt,
      label: `Application: ${milestones.applicationStatus}`,
      status: base.vendorStatus,
    });
  }
  if (milestones?.confirmationStatus === "CONFIRMED") {
    timeline.push({
      at: milestones.updatedAt,
      label: "Admitted",
      status: "ADMITTED",
    });
  }

  return {
    ...base,
    maskedMobile: maskMobile(
      milestones?.mobile ?? mobileFromPayload(payload),
    ),
    email: milestones?.email ?? payloadString(payload, "email"),
    city: payloadString(payload, "city"),
    state: payloadString(payload, "state"),
    notes: payloadString(payload, "enquirySummary") ?? payloadString(payload, "notes"),
    acknowledgementStatus: (event.acknowledgement_status as string | null) ?? null,
    processingStatus: (event.result as string | null) ?? null,
    timeline,
  };
}

export type { VendorPortalDateRange };
