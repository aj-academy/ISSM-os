"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import type { ActionResult } from "@/server/auth/actions";
import { updateVendorSelfProfile } from "@/server/services/admissions/vendors";

export async function updateVendorSelfProfileAction(formData: FormData): Promise<ActionResult> {
  try {
    await updateVendorSelfProfile({
      companyName: String(formData.get("companyName") ?? ""),
      website: String(formData.get("website") ?? ""),
      primaryContactName: String(formData.get("primaryContactName") ?? ""),
      mobile: String(formData.get("mobile") ?? ""),
    });
    revalidatePath("/vendor/profile");
    return { ok: true, message: "Profile updated." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
