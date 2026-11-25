import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canManageAdmissionsTeam } from "@/lib/admissions/access";
import { isIdentityVisibleToActor } from "@/lib/identity/data-class";
import { admissionsStaffInviteSchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/team-workspace.tsx");
const staffInvite = read("src/server/services/admissions/staff-invite.ts");
const provision = read("src/server/services/user-provisioning/provision.ts");

const PROTECTED_ACCOUNT_MESSAGE =
  "This email belongs to a protected account outside your data scope and cannot be modified here.";

describe("Add Staff invite error presentation", () => {
  it("clears stale invite form state when reopening the modal or changing email", () => {
    expect(workspace).toContain("inviteSessionKey");
    expect(workspace).toContain("setInviteSessionKey((key) => key + 1)");
    expect(workspace).toContain("openAddStaff");
    expect(workspace).toContain("AddStaffInviteSession");
    expect(workspace).toContain("key={sessionKey}");
    expect(workspace).toContain("submittedEmail");
    expect(workspace).toContain("setClientError(null)");
    expect(workspace).toMatch(/onChange=\{\(event\) => \{[\s\S]*setEmail\(event\.target\.value\)/);
  });

  it("keeps invite failures inside the modal and out of the page banner", () => {
    expect(workspace).toContain("Invite failures stay inside the Add Staff modal only");
    expect(workspace).toMatch(
      /const notice =\s*removeResult \?\? assignResult \?\? updateResult \?\? statusResult \?\? resetResult;/,
    );
    expect(workspace).not.toMatch(
      /const notice =\s*(?:removeResult \?\?\s*)?inviteResult/,
    );
    expect(workspace).toContain("AddStaffInviteModal");
    expect(workspace).toContain('role="alert"');
    expect(workspace).not.toContain("Supabase Auth");
    expect(workspace).not.toContain("SMTP");
    expect(workspace).not.toContain("Auth invite");
  });

  it("uses simple staff-facing Add Staff copy without technical jargon", () => {
    const actions = read("src/server/actions/admissions.ts");
    expect(workspace).toContain('title="Add Staff"');
    expect(workspace).toContain(
      "Enter the staff member's details and select their role. They will receive an email to set up their password.",
    );
    expect(workspace).toContain(
      "Staff members can access features based on their assigned role and permissions.",
    );
    expect(workspace).toContain("Send Invitation");
    expect(workspace).toContain("Full Name");
    expect(workspace).toContain("Email Address");
    expect(workspace).toContain("Mobile Number");
    expect(workspace).toContain("Admissions Role");
    expect(actions).toContain("Invitation sent successfully.");
    expect(actions).toContain(
      "Unable to send the invitation. Please try again or contact your administrator.",
    );
    expect(actions).toContain('detail: safe.message');
    expect(actions).toContain("Admissions staff invite failed");
  });

  it("validates required fields before calling the invite server action", () => {
    expect(workspace).toContain("Full name, email, and Admissions role are required.");
    expect(workspace).toContain("Enter the staff member's full name.");
    expect(workspace).toContain("Enter a work email address.");
    expect(workspace).toContain("Select an Admissions role.");
    expect(workspace).toContain('id="fullName"');
    expect(workspace).toContain('name="fullName"');
    expect(workspace).toContain('name="email"');
    expect(workspace).toContain('name="roleCode"');
    expect(workspace).toContain("required");

    expect(() =>
      admissionsStaffInviteSchema.parse({
        fullName: "",
        email: "counsellor@issm.example",
        roleCode: "COUNSELLOR",
      }),
    ).toThrow();
    expect(() =>
      admissionsStaffInviteSchema.parse({
        fullName: "New Counsellor",
        email: "",
        roleCode: "COUNSELLOR",
      }),
    ).toThrow();
  });
});

describe("Add Staff account protection and invitation path", () => {
  it("preserves protected-account and institution isolation checks", () => {
    expect(staffInvite).toContain("isUserDataClassVisibleToActor");
    expect(staffInvite).toContain("loadActorScopeContext");
    expect(staffInvite).toContain(PROTECTED_ACCOUNT_MESSAGE);
    expect(staffInvite).toContain("another institution and cannot be invited here");
    expect(staffInvite).toContain("resolveInstitutionId");

    expect(isIdentityVisibleToActor("REAL", "REAL")).toBe(true);
    expect(isIdentityVisibleToActor("REAL", "UNKNOWN")).toBe(true);
    expect(isIdentityVisibleToActor("REAL", "TEST")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "REAL")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "TEST")).toBe(true);
  });

  it("still invites through ensureAuthAppUser / Supabase Auth inviteUserByEmail", () => {
    expect(staffInvite).toContain("ensureAuthAppUser");
    expect(staffInvite).toContain('inviteRedirectModule: "ADMISSIONS"');
    expect(provision).toContain("inviteUserByEmail");
    expect(provision).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(provision).not.toMatch(/admin\.createUser\s*\(/);
  });

  it("allows GSA and Admissions module admin to invite; staff Manager alone cannot", () => {
    expect(canManageAdmissionsTeam(["GLOBAL_SUPER_ADMIN"], true, [])).toBe(true);
    expect(
      canManageAdmissionsTeam([], true, [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(canManageAdmissionsTeam([], true, [])).toBe(false);
    expect(staffInvite).toContain("requireAdmissionsSuperAdmin");
  });

  it("accepts eligible new-account payloads and rejects invalid invite emails", () => {
    const created = admissionsStaffInviteSchema.parse({
      fullName: "Eligible Counsellor",
      email: " New.Staff@College.Example ",
      phone: "",
      roleCode: "COUNSELLOR",
    });
    expect(created.email).toBe("new.staff@college.example");
    expect(created.phone).toBeNull();

    const existingEligible = admissionsStaffInviteSchema.parse({
      fullName: "Existing Staff",
      email: "existing.staff@college.example",
      roleCode: "ADMISSIONS_MANAGER",
      existingUserId: "11111111-1111-4111-8111-111111111111",
    });
    expect(existingEligible.existingUserId).toBe("11111111-1111-4111-8111-111111111111");

    expect(() =>
      admissionsStaffInviteSchema.parse({
        fullName: "Protected Probe",
        email: "not-an-email",
        roleCode: "COUNSELLOR",
      }),
    ).toThrow();
  });
});
