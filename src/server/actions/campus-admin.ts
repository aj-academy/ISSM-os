"use server";

import { revalidatePath } from "next/cache";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { updateCampus } from "@/server/services/campuses/access";

export async function updateCampusAction(input: {
  campusId: string;
  name: string;
  displayOrder: number;
  status: "ACTIVE" | "INACTIVE";
}): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await updateCampus(input);
    revalidatePath("/super-admin/organization");
    revalidatePath("/super-admin/campuses");
    revalidatePath("/super-admin", "layout");
    return { ok: true };
  } catch (error) {
    if (isAppError(error)) return { ok: false, message: error.safeMessage };
    return { ok: false, message: toSafeClientError(error).message };
  }
}
