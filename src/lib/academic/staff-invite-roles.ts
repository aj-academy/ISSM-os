/** Academics Module Admin may invite only these lower roles (not MODULE_ADMIN). */
export const ACADEMICS_STAFF_INVITE_ROLES = ["FACULTY_COORDINATOR", "FACULTY"] as const;
export type AcademicsStaffInviteRole = (typeof ACADEMICS_STAFF_INVITE_ROLES)[number];

export const ACADEMICS_STAFF_ROLE_LABELS: Record<AcademicsStaffInviteRole, string> = {
  FACULTY_COORDINATOR: "Academic Coordinator",
  FACULTY: "Faculty",
};

export function isAcademicsStaffInviteRole(value: string): value is AcademicsStaffInviteRole {
  return (ACADEMICS_STAFF_INVITE_ROLES as readonly string[]).includes(value);
}

/**
 * Future mail hook name for Academics staff invitations.
 * Payload must omit passwords and plaintext invite tokens.
 */
export const ACADEMICS_STAFF_INVITATION_MAIL_EVENT = "academics_staff_invitation_created" as const;
