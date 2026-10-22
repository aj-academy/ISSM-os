"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { setStaffCommunicationOverride } from "@/server/services/admissions/communications/staff-communication-grants";

export type StaffCommunicationGrantActionResult = {
  ok: boolean;
  message: string;
};

export async function setStaffCommunicationOverrideAction(
  _prev: StaffCommunicationGrantActionResult | null,
  formData: FormData,
): Promise<StaffCommunicationGrantActionResult> {
  try {
    const result = await setStaffCommunicationOverride({
      staffUserId: String(formData.get("staffUserId") ?? ""),
      capability: String(formData.get("capability") ?? ""),
      allowed: String(formData.get("allowed") ?? "") === "true",
      confirmed: String(formData.get("confirm") ?? "") === "yes",
    });
    revalidatePath("/admissions/settings/communication-permissions");
    revalidatePath("/admissions/team");
    const extra = [
      result.cancelled > 0 ? `${result.cancelled} pending email${result.cancelled === 1 ? "" : "s"} cancelled.` : "",
      result.processing > 0
        ? `${result.processing} already claimed by the worker and cannot be recalled if the provider accepts them.`
        : "",
      result.providerAccepted > 0
        ? `${result.providerAccepted} recently accepted by the email provider and cannot be recalled.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    return {
      ok: true,
      message: extra
        ? `Permission saved. ${extra}`
        : "Permission saved.",
    };
  } catch (error) {
    return { ok: false, message: toSafeClientError(error).message };
  }
}
