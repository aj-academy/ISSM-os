import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUDIT_CATEGORIES,
  AUDIT_CATEGORY_LABEL,
  actionsForCategory,
  auditActionLabel,
  categorizeAuditAction,
} from "@/lib/super-admin/audit-catalogue";
import {
  AUDIT_COVERAGE,
  highPriorityAuditGaps,
  mediumPriorityAuditGaps,
} from "@/lib/super-admin/audit-coverage";
import {
  auditAreaFromRecord,
  extractCampusIdFromAudit,
  resolveEntityLabel,
  sanitizeAuditRecord,
} from "@/lib/super-admin/audit-display";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin Phase D — Audit Trail + Organization", () => {
  const auditSvc = read("src/server/services/global-admin/audit.ts");
  const auditUi = read("src/components/super-admin/audit-workspace.tsx");
  const auditPage = read("src/app/(protected)/super-admin/audit/page.tsx");
  const orgSvc = read("src/server/services/global-admin/organization.ts");
  const orgUi = read("src/components/super-admin/organization-workspace.tsx");
  const orgPage = read("src/app/(protected)/super-admin/organization/page.tsx");
  const campusesPage = read("src/app/(protected)/super-admin/campuses/page.tsx");
  const nav = read("src/lib/navigation/global-super-admin-links.ts");

  it("categorizes known events without inventing modules", () => {
    expect(AUDIT_CATEGORIES).toContain("SUPER_ADMIN");
    expect(AUDIT_CATEGORIES).toContain("CAMPUS");
    expect(categorizeAuditAction({ action: "USER_CAMPUS_ASSIGNED" })).toBe("CAMPUS");
    expect(categorizeAuditAction({ action: "MODULE_ACCESS_GRANTED" })).toBe("SUPER_ADMIN");
    expect(
      categorizeAuditAction({
        action: "CUSTOM_THING",
        metadataModule: "ADMISSIONS",
      }),
    ).toBe("ADMISSIONS");
    expect(actionsForCategory("CAMPUS")).toContain("CAMPUS_UPDATED");
    expect(auditActionLabel("USER_CAMPUS_ASSIGNED")).toBe("Campus access assigned");
    expect(auditActionLabel("UNKNOWN_EVENT_XYZ")).toContain("Unknown event xyz");
  });

  it("surfaces previously hidden campus events in the audit surface", () => {
    expect(auditSvc).not.toContain('.in("action", [...PLATFORM_AUDIT_ACTIONS])');
    expect(auditSvc).toContain("actionsForCategory");
    expect(auditSvc).toContain('category: "CAMPUS"');
    const catalogue = read("src/lib/super-admin/audit-catalogue.ts");
    expect(catalogue).toContain("USER_CAMPUS_ASSIGNED");
    expect(catalogue).toContain("CAMPUS_UPDATED");
    expect(catalogue).toContain("CAMPUS_AUDIT_ACTIONS");
    expect(auditUi).toContain("AUDIT_CATEGORY_LABEL.CAMPUS");
    expect(AUDIT_CATEGORY_LABEL.CAMPUS).toBe("Campus / Organization");
    expect(auditPage).toContain("Audit Trail");
    expect(auditPage).not.toContain("who performed an action");
  });

  it("resolves actor/campus/entity/timezone helpers safely", () => {
    expect(extractCampusIdFromAudit({ after: { campus_id: "c1" } })).toBe("c1");
    expect(extractCampusIdFromAudit({ metadata: {} })).toBeNull();
    expect(
      resolveEntityLabel({
        entityType: "admission_leads",
        entityId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        metadata: { lead_code: "ISSM-LEAD-2026-000016" },
      }),
    ).toBe("ISSM-LEAD-2026-000016");
    expect(
      resolveEntityLabel({
        entityType: "campuses",
        entityId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        after: { code: "ALU", name: "Alagappa Campus" },
      }),
    ).toBe("ALU");
    const cleaned = sanitizeAuditRecord({
      ok: 1,
      password: "x",
      access_token: "y",
      nested: { service_role: "no", value: 2 },
    });
    expect(cleaned).toEqual({ ok: 1, nested: { value: 2 } });
    expect(formatInstantInTimeZone("2026-01-15T10:00:00.000Z", "Asia/Kolkata")).toBe("15/01/26, 15:30");
    expect(formatInstantInTimeZone("2026-01-15T10:00:00.000Z", null)).toContain("2026-01-15");
  });

  it("uses institution-wide label when campus cannot be derived", () => {
    expect(auditSvc).toContain("Institution-wide");
    expect(auditAreaFromRecord({ action: "AUTH_LOGIN", entityType: "auth" })).toBe(
      AUDIT_CATEGORY_LABEL.SYSTEM,
    );
  });

  it("audit search uses hardened postgrest builder and server pagination defaults", () => {
    expect(auditSvc).toContain("postgrestIlikeOr");
    expect(auditSvc).toContain("AUDIT_TRAIL_DEFAULT_PAGE_SIZE");
    expect(auditSvc).toContain("pageSize");
    expect(auditSvc).toContain('.order("id", { ascending: false })');
    expect(auditUi).toContain("DataTableSearch");
    expect(auditUi).toContain("DataTablePagination");
    expect(auditUi).toContain("TableHeaderFilter");
    expect(auditUi).toContain("category");
    expect(auditUi).toContain("campus");
    expect(auditUi).toContain("module");
  });

  it("detail view redacts secrets and keeps event code", () => {
    expect(auditUi).toContain("Event code:");
    expect(auditUi).toContain("Before");
    expect(auditUi).toContain("After");
    expect(auditUi).toContain("Metadata");
    expect(auditSvc).toContain("sanitizeAuditRecord");
    expect(auditSvc).toContain('result: "Recorded"');
    expect(auditUi).toContain("row.result");
    expect(auditUi).toContain("Success/failure is not stored");
  });

  it("organization catalogue uses accurate counts and distinguishes selector", () => {
    expect(orgSvc).toContain("user_campus_access");
    expect(orgSvc).toContain("current_campus_id");
    expect(orgSvc).toContain("faculty_profiles");
    expect(orgSvc).toContain("MODULE_ADMIN");
    expect(orgSvc).toContain("operational/security boundary");
    expect(orgSvc).toContain("academic affiliation/award context");
    expect(orgSvc).not.toContain("ALU");
    expect(orgSvc).not.toContain("MUST");
    expect(orgUi).toContain("Users → Module Admins");
    expect(orgUi).toContain("Operational campus selector");
    expect(orgPage).toContain("Organization");
  });

  it("old campuses route redirects and nav uses Organization + Audit Trail", () => {
    expect(campusesPage).toContain('redirect("/super-admin/organization")');
    expect(nav).toContain('label: "Organization"');
    expect(nav).toContain('label: "Audit Trail"');
    expect(nav).not.toContain('label: "Campuses"');
    const labels = globalSuperAdminNavLinks.map((link) => link.label);
    expect(labels).toContain("Dashboard");
    expect(labels).toContain("Users");
    expect(labels).toContain("Data Oversight");
    expect(labels).toContain("Roles & Permissions");
    expect(labels).toContain("Audit Trail");
    expect(labels).toContain("Organization");
    expect(labels).toContain("Storage");
    expect(labels).toContain("Trash & Recovery");
  });

  it("third-campus readiness is data-driven (no hardcoded campus list)", () => {
    expect(orgSvc).toContain(".order(\"display_order\"");
    expect(orgUi).toContain("campuses.map");
    expect(auditUi).toContain("initial.campuses.map");
  });

  it("publishes coverage inventory and keeps Audit Trail read-only of writers", () => {
    expect(AUDIT_COVERAGE.length).toBeGreaterThan(10);
    // Phase D2 closes HIGH/MEDIUM gaps; inventory remains the source of truth.
    expect(highPriorityAuditGaps()).toEqual([]);
    expect(mediumPriorityAuditGaps()).toEqual([]);
    expect(auditSvc).not.toContain("writeAuditLog");
    expect(orgSvc).not.toContain("writeAuditLog");
  });

  it("Phase A/B/C routes remain in navigation and users still host module admins", () => {
    expect(nav).toContain("/super-admin/users");
    expect(nav).toContain("/super-admin/data");
    expect(nav).toContain("/super-admin/roles");
    expect(orgUi).toContain("/super-admin/users?category=module-admins");
    const usersPage = read("src/app/(protected)/super-admin/users/page.tsx");
    expect(usersPage).toContain("guardGlobalSuperAdminRoute");
    const rolesPage = read("src/app/(protected)/super-admin/roles/page.tsx");
    expect(rolesPage).toContain("guardGlobalSuperAdminRoute");
    const dataPage = read("src/app/(protected)/super-admin/data/page.tsx");
    expect(dataPage).toContain("guardGlobalSuperAdminRoute");
  });
});
