import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole } from "@/types/roles";

export function canManagePeople(roles: RoleCode[]) {
  return hasAnyRole(roles, ["SUPER_ADMIN"]);
}

export function assertCanManagePeople(roles: RoleCode[]) {
  if (!canManagePeople(roles)) {
    throw new AppError("FORBIDDEN", "Only a Super Admin can manage students and faculty.");
  }
}

export function canAccessImports(roles: RoleCode[]) {
  return canManagePeople(roles);
}

export function assertCanAccessImports(roles: RoleCode[]) {
  if (!canAccessImports(roles)) {
    throw new AppError("FORBIDDEN", "Only a Super Admin can access imports.");
  }
}

export function assertOwnsStudent(sessionUserId: string, profileUserId: string) {
  if (sessionUserId !== profileUserId) {
    throw new AppError("FORBIDDEN", "You can only access your own student profile.");
  }
}

export function assertOwnsFaculty(sessionUserId: string, profileUserId: string) {
  if (sessionUserId !== profileUserId) {
    throw new AppError("FORBIDDEN", "You can only access your own faculty profile.");
  }
}
