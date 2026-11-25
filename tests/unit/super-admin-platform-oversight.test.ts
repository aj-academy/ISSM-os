import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  moduleAdminHandoffNote,
  ONBOARDING_ROLES_BY_MODULE,
} from "@/lib/super-admin/onboarding-roles";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function walkPages(dir: string): string[] {
  const absolute = path.resolve(process.cwd(), dir);
  const out: string[] = [];
  for (const entry of readdirSync(absolute)) {
    const full = path.join(absolute, entry);
    if (statSync(full).isDirectory()) out.push(...walkPages(path.relative(process.cwd(), full)));
    else if (entry === "page.tsx") out.push(path.relative(process.cwd(), full).replace(/\\/g, "/"));
  }
  return out;
}

describe("Super Admin — platform oversight IA and gates", () => {
  const links = globalSuperAdminNavLinks;
  const dataSvc = read("src/server/services/global-admin/platform-data.ts");
  const storageSvc = read("src/server/services/global-admin/platform-storage.ts");
  const storageUi = read("src/components/super-admin/platform-storage-workspace.tsx");
  const dataUi = read("src/components/super-admin/platform-data-workspace.tsx");
  const dashboard = read("src/components/super-admin/dashboard-view.tsx");

  it("sidebar IA matches platform governance groups", () => {
    const groups = [...new Set(links.map((link) => link.group))];
    expect(groups).toEqual([
      "Super Admin",
      "Platform",
      "Data View",
      "Governance",
      "HR (Demo)",
      "Storage",
      "Data Protection",
    ]);
    expect(links.map((l) => l.key)).toEqual([
      "dashboard",
      "users",
      "data",
      "data-admissions",
      "data-academics",
      "data-placements",
      "roles",
      "audit",
      "student-login-links",
      "organization",
      "hr",
      "staff-wellbeing",
      "storage",
      "data-protection-trash",
      "data-protection-requests",
      "data-protection-documents",
      "data-protection-retention",
      "data-protection-disaster-recovery",
    ]);
    expect(links.find((l) => l.key === "hr")).toMatchObject({
      href: "/super-admin/hr",
      label: "HR / Biometric",
      group: "HR (Demo)",
    });
    expect(links.some((l) => l.key === "modules")).toBe(false);
    expect(links.some((l) => l.key === "module-access")).toBe(false);
    expect(links.some((l) => l.key === "campuses")).toBe(false);
    expect(links.some((l) => l.key === "organization")).toBe(true);
    expect(links.some((l) => l.key === "roles")).toBe(true);
    expect(links.some((l) => l.key === "admins")).toBe(false);
    expect(links.some((l) => l.key === "permissions")).toBe(false);
    expect(links.some((l) => l.key === "settings")).toBe(false);
  });

  it("Data View and Storage routes exist without remounting DashboardShell", () => {
    const required = [
      "src/app/(protected)/super-admin/data/page.tsx",
      "src/app/(protected)/super-admin/data/admissions/page.tsx",
      "src/app/(protected)/super-admin/data/academics/page.tsx",
      "src/app/(protected)/super-admin/data/placements/page.tsx",
      "src/app/(protected)/super-admin/storage/page.tsx",
    ];
    for (const file of required) {
      const src = read(file);
      expect(src).toContain("GlobalSuperAdminPageShell");
      expect(src).toContain("guardGlobalSuperAdminRoute");
      expect(src).not.toContain("DashboardShell");
    }
    for (const file of walkPages("src/app/(protected)/super-admin")) {
      if (file.endsWith("layout.tsx")) continue;
      expect(read(file), file).not.toContain("DashboardShell");
    }
  });

  it("global data services enforce GSA and stay read-only / paginated", () => {
    expect(dataSvc).toContain("requireGlobalSuperAdmin");
    expect(dataSvc).toContain("pageBounds");
    expect(dataSvc).toContain("listPlatformLeads");
    expect(dataSvc).toContain("listPlatformStudents");
    expect(dataSvc).toContain("admission_confirmations");
    expect(dataSvc).not.toContain(".update(");
    expect(dataSvc).not.toContain(".delete(");
    expect(dataSvc).not.toContain(".insert(");
    expect(dataUi).toContain('icon="view"');
    expect(dataUi).not.toContain("Delete");
    expect(dataUi).not.toContain("Save");
  });

  it("storage uses real metadata buckets and never exposes secrets or delete", () => {
    expect(storageSvc).toContain("academic_documents");
    expect(storageSvc).toContain("admission_application_documents");
    expect(storageSvc).toContain("file_size_bytes");
    expect(storageSvc).toContain('ACADEMIC_DOCUMENTS_BUCKET');
    expect(storageSvc).toContain("ADMISSION_DOCUMENTS_BUCKET");
    expect(storageSvc).toContain("downloadAllowed: false");
    expect(storageSvc).not.toContain("service_role");
    expect(storageSvc).not.toContain("createSignedUrl");
    expect(storageUi).not.toContain("Delete");
    expect(storageUi).toContain("SENSITIVE_KEY");
    expect(storageUi).toContain("Overview");
    expect(storageUi).toContain("By Module");
    expect(storageUi).toContain("Files");
  });

  it("dashboard exposes Platform data and Storage usage cards", () => {
    expect(dashboard).toContain("Platform data");
    expect(dashboard).toContain("File storage");
    expect(dashboard).toContain("/super-admin/data");
    expect(dashboard).toContain("/super-admin/storage");
  });

  it("permissions deep route redirects into Roles & Permissions tabs", () => {
    const permissionsPage = read("src/app/(protected)/super-admin/permissions/page.tsx");
    const rolesPage = read("src/app/(protected)/super-admin/roles/page.tsx");
    expect(permissionsPage).toContain('redirect("/super-admin/roles?tab=permissions")');
    expect(rolesPage).toContain("Roles & Permissions");
    expect(rolesPage).toContain("tab=permissions");
  });

  it("keeps lower operational roles module-owned", () => {
    expect(ONBOARDING_ROLES_BY_MODULE.ACADEMICS).toEqual(["MODULE_ADMIN"]);
    expect(moduleAdminHandoffNote("ACADEMICS")).toContain("Faculty Coordinators");
    expect(moduleAdminHandoffNote("ADMISSIONS")).toContain("Admissions Staff Management");
    expect(moduleAdminHandoffNote("PLACEMENTS")).toContain("Placement Coordinators");
  });

  it("does not add migrations for this oversight phase", () => {
    expect(dataSvc).not.toContain("create table");
    expect(storageSvc).not.toContain("create table");
    expect(storageSvc).not.toContain("USING (true)");
  });
});
