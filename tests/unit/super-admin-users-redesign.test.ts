import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseUserDirectoryCategory,
  userBelongsToCategory,
  USER_DIRECTORY_CATEGORIES,
} from "@/lib/super-admin/user-categories";
import { DIRECTORY_ROLE_FILTERS, moduleRoleLabel } from "@/lib/super-admin/role-labels";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin Phase A — user management redesign", () => {
  const links = read("src/lib/navigation/global-super-admin-links.ts");
  const usersPage = read("src/app/(protected)/super-admin/users/page.tsx");
  const usersUi = read("src/components/super-admin/users-workspace.tsx");
  const accessPage = read("src/app/(protected)/super-admin/module-access/page.tsx");
  const adminsPage = read("src/app/(protected)/super-admin/admins/page.tsx");
  const inviteUi = read("src/components/super-admin/invite-user-wizard.tsx");
  const inviteService = read("src/server/services/global-admin/invite.ts");
  const categories = read("src/lib/super-admin/user-categories.ts");
  const headerFilter = read("src/components/data-table/table-header-filter.tsx");
  const platformAccess = read("src/server/services/global-admin/platform-access.ts");

  it("removes Module Access and Module Administration from primary nav", () => {
    expect(links).not.toContain('label: "Module Access"');
    expect(links).not.toContain('label: "Module Administration"');
    expect(links).toContain('label: "Users"');
    expect(globalSuperAdminNavLinks.some((link) => link.href === "/super-admin/module-access")).toBe(
      false,
    );
    expect(globalSuperAdminNavLinks.some((link) => link.href === "/super-admin/admins")).toBe(false);
  });

  it("redirects old Module Access and Admins routes into Users", () => {
    expect(accessPage).toContain('redirect("/super-admin/users?category=all")');
    expect(adminsPage).toContain('redirect("/super-admin/users?category=module-admins")');
  });

  it("defines deterministic user categories including FINANCE_OFFICER admissions membership", () => {
    expect(USER_DIRECTORY_CATEGORIES).toEqual([
      "all",
      "gsa",
      "module-admins",
      "admissions",
      "academics",
      "placement",
      "faculty",
      "students",
      "other",
    ]);
    expect(parseUserDirectoryCategory("module-access")).toBe("all");
    expect(parseUserDirectoryCategory("module-admins")).toBe("module-admins");

    const financeOfficer = {
      platform_roles: [] as string[],
      module_access: [] as string[],
      module_roles: [] as Array<{ module: string; role: string }>,
      admissions_roles: ["FINANCE_OFFICER"],
    };
    expect(userBelongsToCategory(financeOfficer, "admissions")).toBe(true);
    expect(userBelongsToCategory(financeOfficer, "faculty")).toBe(false);
    expect(moduleRoleLabel("FINANCE_OFFICER")).toBe("FINANCE_OFFICER");
    expect(DIRECTORY_ROLE_FILTERS).toContain("FINANCE_OFFICER");
    expect(categories).toContain("FINANCE_OFFICER catalogue gap");
  });

  it("multi-role users belong to multiple categories without inventing identity rows", () => {
    const row = {
      platform_roles: ["FACULTY"],
      module_access: ["ACADEMICS", "ADMISSIONS"],
      module_roles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
      admissions_roles: ["COUNSELLOR"],
    };
    expect(userBelongsToCategory(row, "all")).toBe(true);
    expect(userBelongsToCategory(row, "module-admins")).toBe(true);
    expect(userBelongsToCategory(row, "academics")).toBe(true);
    expect(userBelongsToCategory(row, "admissions")).toBe(true);
    expect(userBelongsToCategory(row, "faculty")).toBe(true);
  });

  it("users workspace wires IssmDataTable, URL filters, and module access actions", () => {
    expect(usersPage).toContain("listOperationalPlatformUsers");
    expect(usersPage).toContain("guardGlobalSuperAdminRoute");
    expect(usersPage).not.toContain("countOperationalUsersByCategory");
    expect(usersUi).toContain("IssmDataTable");
    expect(usersUi).toContain("users-access-table");
    expect(usersUi).toContain('data-action="VIEW"');
    expect(usersUi).toContain('data-action="MANAGE_ACCESS"');
    expect(usersUi).toContain("grantModuleAccessAction");
    expect(usersUi).toContain('statusFilter');
    expect(usersUi).toContain('moduleFilter');
    expect(usersUi).toContain('roleFilter');
    expect(headerFilter).toContain('role="listbox"');
    expect(headerFilter).toContain("Clear filter");
  });

  it("directory preserves phone and raw admissions role codes including FINANCE_OFFICER", () => {
    expect(platformAccess).toContain("phone: string | null");
    expect(platformAccess).toContain("Preserve exact stored codes");
    expect(platformAccess).toContain("FINANCE_OFFICER");
    expect(platformAccess).toContain("countOperationalUsersByCategory");
    expect(platformAccess).toContain("campusFilter");
  });

  it("invite flow is a single form with campus from active master and partial failure handling", () => {
    expect(inviteUi).toContain("Full name");
    expect(inviteUi).toContain("Email address");
    expect(inviteUi).toContain("Mobile number");
    expect(inviteUi).toContain("Assign Module Admin");
    expect(inviteUi).toContain("Create & Invite");
    expect(inviteUi).toContain("resolveInviteCampus");
    expect(inviteUi).not.toContain("Review & invite");
    expect(inviteService).toContain("partial");
    expect(inviteService).toContain("failedModules");
    expect(inviteService).toContain("Partial failure");
  });

  it("keeps non-GSA denial via existing users page guard", () => {
    expect(usersPage).toContain("guardGlobalSuperAdminRoute");
    expect(accessPage).toContain('redirect("/super-admin/users?category=all")');
  });

  it("third-campus readiness uses campus master ids rather than ALU/MUST literals in Users UI", () => {
    expect(usersUi).not.toContain('"ALU"');
    expect(usersUi).not.toContain('"MUST"');
    expect(usersUi).toContain("campuses={campuses}");
    expect(inviteUi).toContain("campuses.map((campus)");
  });
});

