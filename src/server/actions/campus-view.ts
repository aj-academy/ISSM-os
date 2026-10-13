"use server";

import { cookies } from "next/headers";
import { CAMPUS_COOKIE } from "@/lib/campus/view-context";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { listActiveCampuses } from "@/server/services/campuses/access";

export async function setCampusViewAction(
  campusId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await requireGlobalSuperAdmin();
    const campuses = await listActiveCampuses();
    const selected = campuses.find((campus) => campus.id === campusId && campus.status === "ACTIVE");
    if (!selected) {
      return { ok: false, message: "Choose an active campus in your institution." };
    }
    const cookieStore = await cookies();
    cookieStore.set(CAMPUS_COOKIE, selected.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
    });
    return { ok: true };
  } catch (error) {
    if (isAppError(error)) return { ok: false, message: error.safeMessage };
    return { ok: false, message: toSafeClientError(error).message };
  }
}
