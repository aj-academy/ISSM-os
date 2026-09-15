import { AppError } from "@/lib/errors/app-error";
import type { RoleCode, UserStatus } from "@/types/roles";
import { hasAnyRole } from "@/types/roles";

export function assertActiveStatus(status: UserStatus) {
  if (status !== "ACTIVE") {
    throw new AppError(
      "FORBIDDEN",
      "This account is disabled. Contact the administrator.",
    );
  }
}

export function assertHasRole(roles: RoleCode[], required: RoleCode[]) {
  if (!hasAnyRole(roles, required)) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
}

export function canAccessRoleRoute(roles: RoleCode[], required: RoleCode[]) {
  return hasAnyRole(roles, required);
}
