import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseDeletedLeadDateGroupList,
  parseDeletionRequestList,
  parseDeletionRequestMutation,
  parseDeletionRequestPreview,
  parseStaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261015180000_data_protection_deletion_requests.sql",
);
const phase1 = read(
  "supabase/migrations/20261015133000_data_protection_admission_lead_restore.sql",
);
const service = read("src/server/services/data-protection/deletion-requests.ts");
const action = read("src/server/actions/data-protection-deletion-requests.ts");
const gsaPage = read("src/app/(protected)/super-admin/data-protection/requests/page.tsx");
const staffPage = read("src/app/(protected)/admissions/deletion-requests/page.tsx");
const gsaUi = read("src/components/super-admin/data-protection-requests-workspace.tsx");
const staffUi = read("src/components/admissions/deletion-requests-workspace.tsx");
const nav = read("src/lib/navigation/global-super-admin-links.ts");
const admissionsNav = read("src/lib/navigation/module-links.ts");

describe("data protection deletion requests contract", () => {
  it("authorizes create/cancel for admissions writers and decisions for canonical GSA only", () => {
    expect(migration).toContain("is_admissions_leads_writer()");
    expect(migration).toContain("is_canonical_global_super_admin()");
    expect(migration).not.toContain("r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')");
    expect(migration).toContain("SELF_APPROVAL_DENIED");
    expect(service).toContain("requireAdmissionsLeadsWriter");
    expect(service).toContain("requireCanonicalGlobalSuperAdmin");
    expect(gsaPage).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(staffPage).toContain("guardAdmissionsStaffRoute");
  });

  it("keeps helpers private and grants only intended RPCs to authenticated", () => {
    expect(migration).toContain(
      "revoke all on function public.data_protection_write_deletion_request_audit",
    );
    expect(migration).toContain(
      "revoke all on function public.data_protection_deletion_request_eligibility(uuid)",
    );
    expect(migration).toContain(
      "grant execute on function public.create_data_protection_deletion_request(uuid, text, text)",
    );
    expect(migration).toContain(
      "grant execute on function public.approve_data_protection_deletion_request(uuid, text, text, text)",
    );
    expect(migration).toContain(
      "grant execute on function public.reject_data_protection_deletion_request(uuid, text, text)",
    );
    expect(migration).toContain(
      "grant execute on function public.cancel_data_protection_deletion_request(uuid, text)",
    );
    expect(migration).toMatch(
      /grant execute on function public\.create_data_protection_deletion_request[\s\S]*?to authenticated/i,
    );
    expect(migration).not.toMatch(
      /grant execute on function public\.approve_data_protection_deletion_request[\s\S]*to anon/i,
    );
    expect(migration).not.toMatch(
      /grant (select|insert|update|delete) on table public\.data_protection_deletion_requests to authenticated/i,
    );
  });

  it("approves governance only without purge or lead mutation", () => {
    expect(migration).toContain("purgeAuthorized");
    expect(migration).toContain("'This approval does not permanently delete the record.'");
    expect(migration).toContain("DATA_PROTECTION_INVARIANT: approval must not mutate lead rows");
    expect(migration).not.toMatch(/delete from public\.admission_leads/i);
    expect(migration).not.toMatch(/delete from public\.admission_deleted_leads/i);
    expect(migration).not.toMatch(/deleted_at\s*=\s*null/i);
    expect(migration).not.toMatch(/insert into public\.admission_communication_jobs/i);
    expect(migration).not.toMatch(/insert into public\.student_profiles/i);
    expect(gsaUi).toContain("This approval does not permanently delete the record.");
    expect(gsaUi).not.toContain("Permanently delete");
    expect(gsaUi).not.toContain("Execute purge");
    expect(staffUi).toContain("does not permanently delete");
    expect(service).not.toMatch(/whatsapp|sendEmail|nodemailer/i);
    expect(action).not.toMatch(/whatsapp|sendEmail/i);
  });

  it("enforces workflow statuses, unique pending, and audit actions", () => {
    for (const status of ["PENDING", "APPROVED", "REJECTED", "CANCELLED"]) {
      expect(migration).toContain(`'${status}'`);
    }
    expect(migration).toContain(
      "data_protection_deletion_requests_pending_lead_uidx",
    );
    expect(migration).toContain("DELETION_REQUEST_CREATED");
    expect(migration).toContain("DELETION_REQUEST_APPROVED");
    expect(migration).toContain("DELETION_REQUEST_REJECTED");
    expect(migration).toContain("DELETION_REQUEST_CANCELLED");
    expect(migration).toContain("for update");
    expect(migration).toContain("pg_advisory_xact_lock");
    expect(migration).toContain("LEAD_RESTORED");
    expect(migration).toContain("DUPLICATE_PENDING");
    expect(migration).toContain("Retention policy not configured.");
  });

  it("wires Super Admin and Admissions navigation without rebuilding Phase 1", () => {
    expect(nav).toContain('href: "/super-admin/data-protection/requests"');
    expect(nav).toContain('label: "Deletion Requests"');
    expect(nav).toContain('key: "data-protection-requests"');
    expect(admissionsNav).toContain('href: "/admissions/deletion-requests"');
    expect(gsaUi).toContain("DataProtectionSummaryStrip");
    expect(gsaUi).toContain("Filters (");
    expect(gsaUi).toContain("Apply");
    expect(gsaUi).toContain("Clear All");
    expect(phase1).toContain("restore_admission_deleted_lead");
    expect(migration).not.toContain("create or replace function public.restore_admission_deleted_lead");
  });
});

describe("deletion request payload parsing", () => {
  it("hides details when unauthorized and never claims purge", () => {
    const preview = parseDeletionRequestPreview({
      code: "NOT_AUTHORIZED",
      requestReference: "ISSM-DR-2026-000001",
      displayName: "Hidden",
      purgeAuthorized: true,
    });
    expect(preview.code).toBe("NOT_AUTHORIZED");
    expect(preview.requestReference).toBeNull();
    expect(preview.displayName).toBeNull();
    expect(preview.purgeAuthorized).toBe(false);

    const list = parseDeletionRequestList({
      code: "NOT_AUTHORIZED",
      items: [{ id: "x", requestReference: "hidden" }],
      summary: { pending: 3, approved: 1, rejected: 0, cancelled: 0, total: 4 },
    });
    expect(list.items).toEqual([]);
    expect(list.summary.pending).toBe(3);
  });

  it("parses create/approve outcomes and staff lead lists", () => {
    const created = parseDeletionRequestMutation({
      code: "CREATED",
      id: "11111111-1111-4111-8111-111111111111",
      requestReference: "ISSM-DR-2026-000010",
      status: "PENDING",
      purgeAuthorized: true,
    });
    expect(created.code).toBe("CREATED");
    expect(created.purgeAuthorized).toBe(false);

    const staff = parseStaffDeletedLeadList({
      code: "OK",
      total: 1,
      limit: 25,
      offset: 0,
      items: [
        {
          leadId: "22222222-2222-4222-8222-222222222222",
          leadNumber: "ISSM-LEAD-2026-000001",
          displayName: "Asha Rao",
          deletedAt: "2026-10-15T00:00:00.000Z",
          eligibility: "ELIGIBLE",
          pendingRequestReference: null,
          pendingIsOwn: false,
        },
      ],
    });
    expect(staff.items[0]?.displayName).toBe("Asha Rao");
    expect(staff.items[0]?.eligibility).toBe("ELIGIBLE");
  });

  it("soft-degrades when RPCs are unavailable", () => {
    const list = parseDeletionRequestList({ code: "UNAVAILABLE" });
    expect(list.code).toBe("UNAVAILABLE");
    expect(list.items).toEqual([]);
    const preview = parseDeletionRequestPreview({ code: "UNAVAILABLE" });
    expect(preview.code).toBe("UNAVAILABLE");
    const dateGroups = parseDeletedLeadDateGroupList({ code: "UNAVAILABLE" });
    expect(dateGroups.code).toBe("UNAVAILABLE");
    expect(dateGroups.items).toEqual([]);
  });

  it("parses request summary counts including cancelled", () => {
    const list = parseDeletionRequestList({
      code: "OK",
      summary: { pending: 2, approved: 1, rejected: 0, cancelled: 3, total: 6 },
      total: 6,
      limit: 25,
      offset: 0,
      items: [],
      institutions: [],
      requesters: [],
      viewerIsGlobalSuperAdmin: false,
    });
    expect(list.summary).toEqual({
      pending: 2,
      approved: 1,
      rejected: 0,
      cancelled: 3,
      total: 6,
    });
  });

  it("supports split availability: date groups down, request history ok", () => {
    expect(service).toContain("loadStaffAdmissionsDeletionRequestsWorkspace");
    expect(service).toContain("listStaffDeletedLeadsForDeletionRequest");
    expect(staffPage).toContain("loadStaffAdmissionsDeletionRequestsWorkspace");
    expect(staffPage).toContain("flatLeads");
    expect(staffUi).toContain("flatLeads");
    expect(staffUi).toContain("Date grouping is unavailable until the batch migration is applied");
    expect(staffUi).toContain("workflowFullyUnavailable");
    expect(staffUi).toContain("soft-deleted Admissions leads with archive records");
    expect(staffUi).not.toMatch(
      /dateGroups\.code === "UNAVAILABLE" \|\| myRequests\.code === "UNAVAILABLE"/,
    );
  });

  it("keeps duplicate pending and permission contracts in staff UI", () => {
    expect(staffUi).toContain("DUPLICATE_PENDING");
    expect(staffPage).toContain(
      "Deletion review requests are available to Admissions leads writers only.",
    );
    expect(staffPage).toContain("guardAdmissionsStaffRoute");
    expect(staffPage).toContain("canManageLeads");
  });
});
