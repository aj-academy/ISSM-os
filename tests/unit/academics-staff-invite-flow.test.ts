import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACADEMICS_STAFF_INVITATION_MAIL_EVENT,
  ACADEMICS_STAFF_INVITE_ROLES,
  ACADEMICS_STAFF_ROLE_LABELS,
  isAcademicsStaffInviteRole,
} from "@/lib/academic/staff-invite-roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics staff invitation + access flow", () => {
  const wizard = read("src/components/academic/academics-staff-invite-wizard.tsx");
  const workspace = read("src/components/academic/academics-team-workspace.tsx");
  const service = read("src/server/services/academic-mapping/staff-invite.ts");
  const actions = read("src/server/actions/academic-mapping.ts");
  const page = read("src/app/(protected)/academics/admin/scopes/page.tsx");

  it("exposes only Academics lower roles (not Module Admin or cross-module)", () => {
    expect([...ACADEMICS_STAFF_INVITE_ROLES]).toEqual(["FACULTY_COORDINATOR", "FACULTY"]);
    expect(isAcademicsStaffInviteRole("FACULTY")).toBe(true);
    expect(isAcademicsStaffInviteRole("MODULE_ADMIN")).toBe(false);
    expect(isAcademicsStaffInviteRole("COUNSELLOR")).toBe(false);
    expect(isAcademicsStaffInviteRole("PLACEMENT_COORDINATOR")).toBe(false);
    expect(wizard).toContain("FACULTY_COORDINATOR");
    expect(wizard).toContain("FACULTY");
    expect(wizard).not.toContain("MODULE_ADMIN");
    expect(wizard).not.toContain("COUNSELLOR");
    expect(wizard).not.toContain("PLACEMENT_COORDINATOR");
  });

  it("uses a 3-step Person / Role & Access / Review wizard without Batch field", () => {
    expect(wizard).toContain("Personal details");
    expect(wizard).toContain("Role & access");
    expect(wizard).toContain("Review invitation");
    expect(wizard).toContain("Create Invitation");
    expect(wizard).toContain("Full Name");
    expect(wizard).toContain("Official Email");
    expect(wizard).toContain("Programme");
    expect(wizard).toContain("Academic Year");
    expect(wizard).toContain("Semester");
    expect(wizard).toContain("Section");
    expect(wizard).not.toMatch(/Batch/);
    expect(wizard).toContain("+ Add Another Scope");
    expect(wizard).toContain('from "@/components/ui/input"');
    expect(wizard).toContain("cursor-pointer");
    expect(wizard).toContain("disabled:cursor-not-allowed");
  });

  it("reuses Supabase invite provisioning and never claims inbox delivery", () => {
    expect(service).toContain("provisionAuthUser");
    expect(service).toContain("requireAcademicAdmin");
    expect(service).toContain("assignCoordinatorScope");
    expect(service).toContain("ACADEMICS_STAFF_INVITATION_CREATED");
    expect(service).toContain("ACADEMICS_STAFF_INVITATION_MAIL_EVENT");
    expect(service).toContain("maybeSendInstitutionStaffWelcomeEmail");
    expect(ACADEMICS_STAFF_INVITATION_MAIL_EVENT).toBe("academics_staff_invitation_created");
    expect(actions).toContain("Invitation created successfully.");
    expect(actions).toContain("Academics access assigned successfully.");
    expect(actions).not.toContain("Email sent successfully");
    expect(wizard).not.toContain("Email sent successfully");
    expect(wizard).toContain("Supabase Auth will attempt to send a password-setup invitation");
    expect(wizard).toContain("does not claim the message reached the inbox");
    expect(wizard).not.toContain("when mail delivery");
    expect(wizard).not.toContain("later ISSM mail integration");
    expect(workspace).toContain("Copy Setup Link is not available");
  });

  it("completes faculty profiles via service role and reconciles partial invites without resend", () => {
    expect(service).toContain("createServiceRoleClient");
    expect(service).toContain("FACULTY_PROFILE_PROVISION_FAILED");
    expect(service).toContain("hasFacultyProfile");
    expect(service).toContain("Complete the profile without re-sending an invitation email");
    expect(actions).toContain("FACULTY_PROFILE_PROVISION_FAILED");
    expect(actions).toContain("invitation email may already have been sent");
    const faculty = read("src/server/services/faculty-management/faculty.ts");
    expect(faculty).toContain("createServiceRoleClient");
    expect(faculty).toContain("FACULTY_PROFILE_PROVISION_FAILED");
  });

  it("derives batch from section and never shows batch in the Team UI", () => {
    expect(service).toContain("batchId: batch.id");
    expect(service).toContain("resolveSectionContext");
    expect(page).toContain("AcademicsTeamWorkspace");
    expect(workspace).toContain("Batch is applied automatically");
    expect(workspace).not.toContain(">Batch<");
    expect(workspace).toContain("ACADEMICS_INVITATION_LIFECYCLE_LABELS");
    expect(workspace).toContain("Resend Invite");
  });

  it("keeps Faculty subject mapping out of the invite path", () => {
    expect(wizard).toContain("Teaching Assignments");
    expect(service).toContain("facultyMappingRequired");
    expect(service).not.toContain("createFacultyAssignment");
  });

  it("labels Academic Coordinator in the invite role dropdown and Staff Invitations page", () => {
    expect(ACADEMICS_STAFF_ROLE_LABELS.FACULTY_COORDINATOR).toBe("Academic Coordinator");
    expect(ACADEMICS_STAFF_ROLE_LABELS.FACULTY).toBe("Faculty");
    expect(workspace).toContain("Staff Invitations");
    expect(workspace).toContain("Academic Coordinators and Faculty");
    expect(page).toContain('guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"])');
  });
});
