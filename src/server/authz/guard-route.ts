import "server-only";

import { redirect } from "next/navigation";
import { isAppError } from "@/lib/errors/app-error";
import { requireRole } from "@/server/authz/require-user";
import type { RoleCode } from "@/types/roles";

export async function guardRoleRoute(required: RoleCode[]) {
  try {
    return await requireRole(required);
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      redirect("/login");
    }
    redirect("/unauthorized");
  }
}
