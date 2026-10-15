import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildStaticRoleCatalogue,
  permissionAreaFromKey,
  PLATFORM_MATRIX_ROLE_CODES,
} from "@/lib/super-admin/governance-catalog";
import { platformAuditActionLabel } from "@/lib/super-admin/audit-display";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin Phase 3 — governance closure", () => {
  const links = read("src/lib/navigation/global-super-admin-links.ts");
  const rolesPage = read("src/app/(protected)/super-admin/roles/page.tsx");
  const permsPage = read("src/app/(protected)/super-admin/permissions/page.tsx");
  const modulesPage = read("src/app/(protected)/super-admin/modules/page.tsx");
  const settingsPage = read("src/app/(protected)/super-admin/settings/page.tsx");
  const rolesUi = read("src/components/super-admin/roles-workspace.tsx");
  const permsUi = read("src/components/super-admin/permissions-workspace.tsx");
  const modulesUi = read("src/components/super-admin/modules-workspace.tsx");
  const usersUi = read("src/components/super-admin/users-workspace.tsx");
  const inviteUi = read("src/components/super-admin/invite-user-wizard.tsx");
  const governanceSvc = read("src/server/services/global-admin/governance.ts");
  const inviteSvc = read("src/server/services/global-admin/invite.ts");
  const platformSvc = read("src/server/services/global-admin/platform-access.ts");
  const actions = read("src/server/actions/super-admin-governance.ts");

  it("retires Settings from navigation and redirects the route", () => {
    expect(links).not.toContain('key: "settings"');
    expect(links).not.toContain("/super-admin/settings");
    expect(settingsPage).toContain('redirect("/super-admin/dashboard")');
    expect(settingsPage).not.toContain("guardGlobalSuperAdminRoute");
    expect(read("src/app/(protected)/super-admin/layout.tsx")).toContain("guardGlobalSuperAdminRoute");
  });

  it("keeps Trash & Recovery under Data Protection and redirects the old Deleted Leads URL", () => {
    expect(links).toContain("/super-admin/data-protection/trash");
    expect(links).toContain('group: "Data Protection"');
    expect(links).toContain('group: "System"');
    const deleted = read("src/app/(protected)/super-admin/deleted-leads/page.tsx");
    expect(deleted).toContain('redirect("/super-admin/data-protection/trash")');
  });

  it("roles page is a read-only governance catalogue with platform vs module clarity", () => {
    expect(rolesPage).toContain("listGovernanceRoles");
    expect(rolesPage).toContain("guardGlobalSuperAdminRoute");
    expect(rolesUi).toContain("Platform role");
    expect(rolesUi).toContain("Module role");
    expect(rolesUi).toContain("Admissions membership");
    expect(rolesUi).toContain("AcademicsLargeModal");
    expect(rolesUi).toContain('data-action="VIEW_ROLE"');
    expect(rolesUi).not.toContain("Coming soon");
    const catalogue = buildStaticRoleCatalogue();
    expect(catalogue.some((row) => row.code === "GLOBAL_SUPER_ADMIN" && row.kind === "PLATFORM")).toBe(
      true,
    );
    expect(catalogue.some((row) => row.code === "MODULE_ADMIN" && row.kind === "MODULE")).toBe(true);
    expect(catalogue.some((row) => row.code === "COUNSELLOR" && row.kind === "ADMISSIONS")).toBe(true);
  });

  it("permissions matrix is read-only, grouped by module area, with detail modal", () => {
    expect(permsPage).toContain('redirect("/super-admin/roles?tab=permissions")');
    expect(rolesPage).toContain("getPermissionMatrix");
    expect(rolesPage).toContain("Roles & Permissions");
    expect(permsUi).toContain("Platform");
    expect(permsUi).toContain("Academics");
    expect(permsUi).toContain("Admissions");
    expect(permsUi).toContain("Placements");
    expect(permsUi).toContain('data-action="VIEW_PERMISSION"');
    expect(permsUi).toContain("editing is not available");
    expect(permissionAreaFromKey("global.users.view")).toBe("Platform");
    expect(permissionAreaFromKey("placements.drives.manage")).toBe("Placements");
    expect(PLATFORM_MATRIX_ROLE_CODES).toContain("GLOBAL_SUPER_ADMIN");
  });

  it("modules catalogue shows access and admin counts with detail action", () => {
    expect(modulesPage).toContain("listModuleCatalogue");
    expect(modulesUi).toContain("Users with access");
    expect(modulesUi).toContain("Module Admins");
    expect(modulesUi).toContain('data-action="VIEW_MODULE"');
    expect(governanceSvc).toContain("requireGlobalSuperAdmin");
    expect(governanceSvc).toContain("Promise.all");
  });

  it("supports secure invite/provision without inventing passwords", () => {
    expect(usersUi).toContain('data-action="INVITE_USER"');
    expect(usersUi).toContain("InviteUserWizard");
    expect(inviteUi).toContain("Module access");
    expect(inviteUi).toContain("Module roles");
    expect(inviteUi).toContain("Create / Invite");
    expect(inviteUi).toContain("Passwords are never");
    expect(inviteSvc).toContain("ensureAuthAppUser");
    expect(inviteSvc).toContain("grantModuleAccessForUser");
    expect(inviteSvc).toContain("assignModuleAdmin");
    expect(inviteSvc).toContain("requireGlobalSuperAdmin");
    expect(inviteSvc).not.toContain("password:");
    expect(actions).toContain("invitePlatformUserAction");
  });

  it("user detail includes profile, platform, access, and recent access audit summary", () => {
    expect(usersUi).toContain(">Profile</h3>");
    expect(usersUi).toContain(">Platform</h3>");
    expect(usersUi).toContain(">Module access</h3>");
    expect(usersUi).toContain("Recent access changes");
    expect(platformSvc).toContain("recentAccessActivity");
    expect(platformAuditActionLabel("PLATFORM_USER_INVITED")).toBe("User invited");
  });

  it("does not introduce migrations or Institutions CRUD", () => {
    expect(governanceSvc).not.toContain("create table");
    expect(inviteSvc).not.toContain("create table");
    expect(links).not.toContain("/super-admin/institutions");
    expect(rolesUi).not.toContain("Coming soon");
    expect(permsUi).not.toContain("Coming soon");
    expect(modulesUi).not.toContain("Coming soon");
  });
});
