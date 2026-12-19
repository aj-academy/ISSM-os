import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canSubmitModuleAdminInvite,
  isValidInviteEmail,
  isValidInvitePhone,
  parseInviteModule,
  resolveInviteCampus,
} from "@/lib/super-admin/invite-module-admin-form";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Module Admin invite form helpers", () => {
  const campuses = [
    { id: "campus-a" },
    { id: "campus-b" },
  ];

  it("validates email, phone, and supported modules only", () => {
    expect(isValidInviteEmail("Admin@ISSM.ac.in")).toBe(true);
    expect(isValidInviteEmail("not-an-email")).toBe(false);
    expect(isValidInvitePhone("+91 98765 43210")).toBe(true);
    expect(isValidInvitePhone("123")).toBe(false);
    expect(parseInviteModule("ACADEMICS")).toBe("ACADEMICS");
    expect(parseInviteModule("admissions")).toBe("ADMISSIONS");
    expect(parseInviteModule("PLACEMENTS")).toBe("PLACEMENTS");
    expect(parseInviteModule("HR")).toBeNull();
    expect(parseInviteModule("FACULTY")).toBeNull();
  });

  it("resolves campus unambiguously or prompts when multiple exist", () => {
    expect(resolveInviteCampus({ campuses: [], selectedCampusId: "" })).toEqual({
      ok: false,
      campusId: null,
      promptRequired: true,
      reason: "none_available",
    });
    expect(resolveInviteCampus({ campuses: [{ id: "only" }], selectedCampusId: "" })).toEqual({
      ok: true,
      campusId: "only",
      promptRequired: false,
    });
    expect(resolveInviteCampus({ campuses, selectedCampusId: "" }).ok).toBe(false);
    expect(resolveInviteCampus({ campuses, selectedCampusId: "campus-b" })).toEqual({
      ok: true,
      campusId: "campus-b",
      promptRequired: true,
    });
  });

  it("enables Create & Invite only when required fields and campus are valid", () => {
    const base = {
      fullName: "Ada Admin",
      email: "ada@issm.test",
      phone: "9876543210",
      module: "ACADEMICS",
      campuses: [{ id: "only" }],
      selectedCampusId: "",
      pending: false,
    };
    expect(canSubmitModuleAdminInvite(base)).toBe(true);
    expect(canSubmitModuleAdminInvite({ ...base, fullName: "" })).toBe(false);
    expect(canSubmitModuleAdminInvite({ ...base, email: "bad" })).toBe(false);
    expect(canSubmitModuleAdminInvite({ ...base, phone: "" })).toBe(false);
    expect(canSubmitModuleAdminInvite({ ...base, module: "" })).toBe(false);
    expect(canSubmitModuleAdminInvite({ ...base, module: "FACULTY" })).toBe(false);
    expect(canSubmitModuleAdminInvite({ ...base, pending: true })).toBe(false);
    expect(
      canSubmitModuleAdminInvite({
        ...base,
        campuses,
        selectedCampusId: "",
      }),
    ).toBe(false);
    expect(
      canSubmitModuleAdminInvite({
        ...base,
        campuses,
        selectedCampusId: "campus-a",
      }),
    ).toBe(true);
  });

  it("UI and action force Module Admin through the constrained invite path", () => {
    const ui = read("src/components/super-admin/invite-user-wizard.tsx");
    const actions = read("src/server/actions/super-admin-governance.ts");
    const invite = read("src/server/services/global-admin/invite.ts");
    const provision = read("src/server/services/user-provisioning/provision.ts");

    expect(ui).toContain("inviteModuleAdminAction");
    expect(ui).toContain('data-action="CREATE_AND_INVITE"');
    expect(ui).toContain("Create & Invite");
    expect(ui).toContain(">All Campuses</option>");
    expect(ui).toContain("INVITE_BOTH_CAMPUSES_VALUE");
    expect(ui).not.toContain(">Both Campuses</option>");
    expect(ui).not.toContain("type: Step");
    expect(ui).not.toContain("Review & invite");
    expect(ui).not.toContain("Module access only");

    expect(actions).toContain("inviteModuleAdminAction");
    expect(actions).toContain('moduleRoles: { [osModule]: "MODULE_ADMIN" }');
    expect(actions).toContain("parseInviteModule(input.module)");
    expect(actions).toContain("isValidInvitePhone(phone)");

    expect(invite).toContain("ensureAuthAppUser");
    expect(invite).toContain("assignModuleAdmin");
    expect(invite).toContain("requireGlobalSuperAdmin");
    expect(invite).not.toContain("password:");

    expect(provision).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(provision).toContain("refusing silent createUser fallback");
  });
});
