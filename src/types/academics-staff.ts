import type { AcademicsInvitationLifecycleStatus } from "@/lib/academic/staff-invitation-status";
import type { AcademicsStaffInviteRole } from "@/lib/academic/staff-invite-roles";

export type AcademicsTeamMember = {
  userId: string;
  userRoleId: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  role: AcademicsStaffInviteRole;
  accountStatus: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  academicsAccessStatus: "ACTIVE" | "INACTIVE";
  campuses: Array<{
    id: string;
    code: string;
    name: string;
  }>;
  campusDisplay: string;
  canEdit: boolean;
  canDelete: boolean;
  canToggleStatus: boolean;
  statusAction: "DISABLE" | "ENABLE" | null;
  invitationStatus: "Pending Invitation" | "Active" | "Inactive";
  invitationLifecycleStatus: AcademicsInvitationLifecycleStatus;
  invitationLifecycleLabel: string;
  invitedAt: string | null;
  acceptedAt: string | null;
  canResendInvitation: boolean;
  scopes: Array<{
    id: string;
    programmeId: string | null;
    batchId: string | null;
    semesterId: string | null;
    sectionId: string | null;
    programmeLabel: string;
    semesterLabel: string;
    sectionLabel: string;
    academicYearLabel: string;
  }>;
};

export type AcademicsStaffScopeInput = {
  programmeId: string;
  academicYearId: string;
  semesterId: string;
  sectionId: string;
};
