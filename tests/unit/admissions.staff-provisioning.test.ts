import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { admissionsStaffInviteSchema } from "@/lib/validation/admissions";
import { canManageAdmissionsTeam } from "@/lib/admissions/access";
import { ADMISSIONS_PROVISIONABLE_STAFF_ROLES } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const provision = read("src/server/services/user-provisioning/provision.ts");
const staffInvite = read("src/server/services/admissions/staff-invite.ts");
const actions = read("src/server/actions/admissions.ts");
const workspace = read("src/components/admissions/team-workspace.tsx");
const memberships = read("src/server/services/admissions/memberships.ts");

describe("admissions staff provisioning", () => {
  it("reuses ensureAuthAppUser without assigning FACULTY/STUDENT or ACADEMICS for staff invite", () => {
    expect(provision).toContain("export async function ensureAuthAppUser");
    expect(provision).toContain("inviteUserByEmail");
    expect(provision).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(provision).not.toMatch(/admin\.createUser\s*\(/);
    expect(provision).not.toMatch(/password:/i);
    expect(staffInvite).toContain("ensureAuthAppUser");
    expect(staffInvite).toContain("assignAdmissionsStaffRole");
    expect(staffInvite).not.toContain('role: "FACULTY"');
    expect(staffInvite).not.toContain('role: "STUDENT"');
    expect(staffInvite).not.toContain('module: "ACADEMICS"');
    expect(staffInvite).toContain("ADMISSIONS_STAFF_INVITED");
  });

  it("passes invite redirectTo via resolveAppUrl and shared auth callback", () => {
    expect(provision).toContain("authInviteRedirectTo");
    expect(provision).toContain("redirectTo:");
    expect(provision).toContain("authInviteRedirectTo(");
    expect(provision).toContain('inviteRedirectModule ?? "ACADEMICS"');
    expect(staffInvite).toContain('inviteRedirectModule: "ADMISSIONS"');
    expect(staffInvite).toContain('authInviteRedirectTo("ADMISSIONS")');
    expect(provision).not.toContain("issm-os.vercel.app");
    expect(staffInvite).not.toContain("issm-os.vercel.app");
  });

  it("authorizes only GSA and ADMISSIONS MODULE_ADMIN for team provisioning", () => {
    expect(canManageAdmissionsTeam(["GLOBAL_SUPER_ADMIN"], true, [])).toBe(true);
    expect(
      canManageAdmissionsTeam([], true, [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(canManageAdmissionsTeam(["MODULE_ADMIN"], true, [])).toBe(false);
    expect(canManageAdmissionsTeam([], true, [])).toBe(false);
    expect(staffInvite).toContain("requireAdmissionsSuperAdmin");
    expect(actions).toContain("inviteAdmissionsStaffAction");
    expect(actions).toContain("sendAdmissionsStaffPasswordResetAction");
  });

  it("validates invite payload and provisionable operational roles only", () => {
    expect(ADMISSIONS_PROVISIONABLE_STAFF_ROLES).toEqual([
      "ADMISSIONS_ADMIN",
      "ADMISSIONS_MANAGER",
      "COUNSELLOR",
      "APPLICATION_REVIEWER",
      "PANEL_MEMBER",
    ]);
    const ok = admissionsStaffInviteSchema.parse({
      fullName: "TEMP Counsellor",
      email: " Admissions-Provisioning-Test@ISSM.TEST ",
      phone: "",
      roleCode: "COUNSELLOR",
    });
    expect(ok.email).toBe("admissions-provisioning-test@issm.test");
    expect(ok.phone).toBeNull();
    expect(() =>
      admissionsStaffInviteSchema.parse({
        fullName: "X",
        email: "bad",
        roleCode: "COUNSELLOR",
      }),
    ).toThrow();
    expect(() =>
      admissionsStaffInviteSchema.parse({
        fullName: "X",
        email: "ok@issm.test",
        roleCode: "MARKETING_USER",
      }),
    ).toThrow();
  });

  it("blocks duplicate membership and preserves institution scoping", () => {
    expect(staffInvite).toContain("already has an Admissions membership");
    expect(staffInvite).toContain("resolveInstitutionId");
    expect(staffInvite).toContain("another institution");
    expect(staffInvite).toContain("Existing account was reused");
    expect(memberships).toContain("assign_admissions_staff_membership");
  });

  it("accepts only explicit identity attestation and keeps the ordinary invite valid", () => {
    const payload = {
      fullName: "Admissions Counsellor",
      email: "staff@college.example",
      roleCode: "COUNSELLOR",
    };
    expect(admissionsStaffInviteSchema.parse(payload).verifiedIdentity).toBeUndefined();
    expect(admissionsStaffInviteSchema.parse({ ...payload, verifiedIdentity: "yes" }).verifiedIdentity)
      .toBe("yes");
    expect(admissionsStaffInviteSchema.safeParse({ ...payload, verifiedIdentity: "no" }).success)
      .toBe(false);
    expect(admissionsStaffInviteSchema.safeParse({ ...payload, verifiedIdentity: true }).success)
      .toBe(false);
  });

  it("exposes Add Staff invite UI without password fields or global delete wording", () => {
    expect(workspace).toContain("+ Add Staff");
    expect(workspace).toContain("Send Invitation");
    expect(workspace).toContain("inviteAdmissionsStaffAction");
    expect(workspace).toContain("Send password reset");
    expect(workspace).toContain("View Details");
    expect(workspace).toContain("Remove from Admissions");
    expect(workspace).not.toMatch(/\bDelete\b/);
    expect(workspace).not.toMatch(/name=["']password["']/i);
    expect(workspace).not.toMatch(/\btemporary passwords?\b/i);
    expect(workspace).not.toContain("SUPABASE_SECRET_KEY");
  });

  it("preserves suspend/reactivate membership RPCs", () => {
    expect(memberships).toContain("set_admissions_staff_membership_status");
    expect(workspace).toContain("Suspend");
    expect(workspace).toContain("Deactivate");
    expect(workspace).toContain("Activate");
  });

  it("audits invite and password reset without logging secrets", () => {
    expect(staffInvite).toContain("ADMISSIONS_STAFF_INVITED");
    expect(staffInvite).toContain("ADMISSIONS_STAFF_PASSWORD_RESET_SENT");
    expect(staffInvite).not.toMatch(/password:/i);
    expect(staffInvite).not.toContain("generateLink");
  });
});

describe("authInviteRedirectTo", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("builds callback URL from NEXT_PUBLIC_APP_URL without localhost when configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://issm-os.vercel.app");
    const { authInviteRedirectTo } = await import("@/lib/env/app-url");
    const url = authInviteRedirectTo("ADMISSIONS");
    expect(url).toBe(
      "https://issm-os.vercel.app/auth/callback?next=%2Freset-password%3Fmodule%3DADMISSIONS",
    );
    expect(url).not.toContain("localhost");
  });
});
