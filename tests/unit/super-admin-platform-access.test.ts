import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin Phase 1 — platform access administration", () => {
  const links = read("src/lib/navigation/global-super-admin-links.ts");
  const service = read("src/server/services/global-admin/platform-access.ts");
  const actions = read("src/server/actions/super-admin-platform.ts");
  const usersPage = read("src/app/(protected)/super-admin/users/page.tsx");
  const accessPage = read("src/app/(protected)/super-admin/module-access/page.tsx");
  const adminsPage = read("src/app/(protected)/super-admin/admins/page.tsx");
  const usersUi = read("src/components/super-admin/users-workspace.tsx");
  const accessUi = read("src/components/super-admin/module-access-workspace.tsx");
  const adminsUi = read("src/components/super-admin/module-admins-workspace.tsx");
  const labels = read("src/lib/super-admin/role-labels.ts");
  const layout = read("src/app/(protected)/super-admin/layout.tsx");

  it("protects Super Admin routes with guardGlobalSuperAdminRoute", () => {
    expect(layout).toContain("guardGlobalSuperAdminRoute");
    expect(usersPage).toContain("guardGlobalSuperAdminRoute");
    expect(accessPage).toContain("redirect(");
    expect(adminsPage).toContain("redirect(");
  });

  it("groups Super Admin navigation without standalone Module/Campuses/System items", () => {
    expect(links).toContain('group: "Platform"');
    expect(links).toContain('group: "Governance"');
    expect(links).not.toContain('group: "System"');
    expect(links).toContain('group: "Data View"');
    expect(links).toContain('group: "Storage"');
    expect(links).toContain('label: "Users"');
    expect(links).toContain('label: "Organization"');
    expect(links).toContain('label: "Audit Trail"');
    expect(links).not.toContain('label: "Module Administration"');
    expect(links).not.toContain('label: "Module Access"');
    expect(links).not.toContain('label: "Campuses"');
    expect(links).not.toContain("/super-admin/institutions");
  });

  it("user directory renders searchable filters and action icons", () => {
    expect(usersUi).toContain("Search people");
    expect(usersUi).toContain("Status");
    expect(usersUi).toContain("Module");
    expect(usersUi).toContain("Role");
    expect(usersUi).toContain('data-action="VIEW"');
    expect(usersUi).toContain('data-action="MANAGE_ACCESS"');
    expect(usersUi).toContain('data-action="DEACTIVATE"');
    expect(usersUi).toContain("AcademicsLargeModal");
    expect(usersUi).toContain(">Module access</h3>");
  });

  it("module access grant/revoke live in Users and keep confirm revoke", () => {
    expect(usersUi).toContain("Grant access");
    expect(usersUi).toContain("Revoke access");
    expect(usersUi).toContain("AcademicConfirmDialog");
    expect(usersUi).toContain("grantModuleAccessAction");
    expect(usersUi).toContain("revokeModuleAccessAction");
    expect(accessUi).toContain("does not automatically grant Module Admin");
  });

  it("module admins assign/revoke use existing RPCs via actions", () => {
    expect(adminsUi).toContain("Add Module Admin");
    expect(adminsUi).toContain("assignModuleAdminAction");
    expect(adminsUi).toContain("revokeModuleAdminAction");
    expect(adminsUi).toContain("does not delete the user");
    expect(service).toContain("users!user_module_roles_user_id_fkey!inner");
    expect(service).not.toContain("users!inner(full_name, email, status, institution_id)");
    expect(adminsUi).toContain("if (loadError)");
    expect(service).toContain('rpc("assign_module_admin"');
    expect(service).toContain('rpc("revoke_module_admin"');
    expect(service).toContain("FORBIDDEN_SELF_ASSIGN");
  });

  it("status management protects the final Global Super Admin", () => {
    expect(service).toContain("Cannot deactivate the final active Global Super Admin account");
    expect(service).toContain("countActiveGlobalSuperAdmins");
    expect(service).toContain("syncAppUserStatus");
    expect(actions).toContain("setPlatformUserStatusAction");
  });

  it("mutations require GSA and write audits for access changes", () => {
    expect(service).toContain("requireGlobalSuperAdmin");
    expect(service).toContain("MODULE_ACCESS_GRANTED");
    expect(service).toContain("MODULE_ACCESS_REVOKED");
    expect(service).toContain("USER_STATUS_CHANGED");
    expect(service).toContain("assertSameInstitution");
    expect(actions).toContain("grantModuleAccessAction");
    expect(actions).toContain("revokeModuleAccessAction");
  });

  it("role labels stay human-readable without inventing Admissions writes", () => {
    expect(labels).toContain("Global Super Admin");
    expect(labels).toContain("Faculty Coordinator");
    expect(labels).toContain("ADMISSIONS_STAFF_ROLE_LABELS");
    expect(labels).toContain("FINANCE_OFFICER");
    expect(adminsUi).toContain("does not create");
    expect(adminsUi).toContain("Lower operational roles are not");
  });

  it("does not introduce schema migrations in this phase", () => {
    expect(service).not.toContain("create table");
    expect(actions).not.toContain("create table");
  });
});
