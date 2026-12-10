"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { CAMPUS_COOKIE } from "@/lib/campus/view-context";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { requireActiveUser } from "@/server/authz/require-user";
import { listActiveCampuses } from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole } from "@/types/roles";

function revalidateCampusDependentPaths() {
  revalidatePath("/academics", "layout");
  revalidatePath("/coordinator", "layout");
  revalidatePath("/faculty", "layout");
  revalidatePath("/super-admin", "layout");
}

export async function setCampusViewAction(
  campusId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const session = await requireActiveUser();
    const isGsa = isGlobalSuperAdminRole(session.roles);

    let authorizedIds: string[] = [];
    if (!isGsa) {
      if (Array.isArray(session.activeCampusIds) && session.activeCampusIds.length > 0) {
        authorizedIds = session.activeCampusIds.filter(Boolean);
      } else {
        const { loadActiveCampusAccessRowsForUser } = await import(
          "@/server/services/campuses/session-campus-prefetch"
        );
        const prefetched = await loadActiveCampusAccessRowsForUser(session.user.id);
        authorizedIds = prefetched.rows
          .filter((row) => row.institution_id === session.user.institution_id)
          .map((row) => row.campus_id)
          .filter(Boolean);
      }
      if (authorizedIds.length <= 1) {
        return {
          ok: false,
          message: "Campus switching is only available for multi-campus staff.",
        };
      }
    }

    const campuses = await listActiveCampuses();
    const selected = campuses.find((campus) => campus.id === campusId && campus.status === "ACTIVE");
    if (!selected) {
      return { ok: false, message: "Choose an active campus in your institution." };
    }
    if (!isGsa && !authorizedIds.includes(selected.id)) {
      return { ok: false, message: "That campus is not in your authorized campus set." };
    }

    const cookieStore = await cookies();
    cookieStore.set(CAMPUS_COOKIE, selected.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
    });
    revalidateCampusDependentPaths();
    return { ok: true };
  } catch (error) {
    if (isAppError(error)) return { ok: false, message: error.safeMessage };
    return { ok: false, message: toSafeClientError(error).message };
  }
}
