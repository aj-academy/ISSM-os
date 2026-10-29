"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import type { ActionResult } from "@/server/auth/actions";
import {
  setAdmissionVendorStatus,
  upsertAdmissionVendor,
} from "@/server/services/admissions/vendors";
import {
  deleteVendorUserAccount,
  inviteVendorUser,
  resendVendorInvite,
  resetVendorUserAccess,
  setVendorUserStatus,
  type VendorInviteResult,
} from "@/server/services/admissions/vendor-users";
import {
  getInternalVendorPerformanceReport,
  vendorPerformanceToCsv,
} from "@/server/services/admissions/vendor-performance";
import type { VendorMasterStatus, VendorMembershipStatus } from "@/types/vendor-portal";

function revalidateVendorAdmin() {
  revalidatePath("/admissions/integrations/vendors");
  revalidatePath("/admissions/reports/vendors");
  revalidatePath("/admissions/integrations");
  revalidatePath("/vendor/profile");
}

export type VendorInviteActionResult = ActionResult & {
  invite?: VendorInviteResult;
};

export async function upsertAdmissionVendorAction(formData: FormData): Promise<ActionResult & { vendorId?: string }> {
  try {
    const vendor = await upsertAdmissionVendor({
      id: String(formData.get("id") || "") || undefined,
      code: formData.get("code"),
      name: formData.get("name"),
      companyName: formData.get("companyName"),
      website: formData.get("website"),
      primaryContactName: formData.get("primaryContactName"),
      mobile: formData.get("mobile"),
      contactEmail: formData.get("contactEmail"),
      notes: formData.get("notes"),
      status: String(formData.get("status") || "ACTIVE") || "ACTIVE",
    });
    revalidateVendorAdmin();
    const isCreate = !String(formData.get("id") || "").trim();
    return {
      ok: true,
      vendorId: vendor.id,
      message: isCreate
        ? `Vendor created. Code ${vendor.code} was assigned automatically.`
        : "Vendor saved.",
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createVendorAndInviteAction(
  formData: FormData,
): Promise<VendorInviteActionResult & { vendorId?: string }> {
  try {
    const vendor = await upsertAdmissionVendor({
      id: String(formData.get("id") || "") || undefined,
      code: formData.get("code"),
      name: formData.get("name"),
      companyName: formData.get("companyName"),
      website: formData.get("website"),
      primaryContactName: formData.get("primaryContactName"),
      mobile: formData.get("mobile"),
      contactEmail: formData.get("contactEmail"),
      notes: formData.get("notes"),
      status: String(formData.get("status") || "ACTIVE") || "ACTIVE",
    });

    const invite = await inviteVendorUser({
      vendorId: vendor.id,
      fullName: formData.get("primaryContactName"),
      email: formData.get("contactEmail"),
    });

    revalidateVendorAdmin();
    return {
      ok: invite.inviteStatus !== "FAILED",
      vendorId: vendor.id,
      message: invite.message,
      invite,
      fieldErrors:
        invite.inviteStatus === "FAILED"
          ? { inviteStatus: invite.inviteStatus, safeFailureReason: invite.safeFailureReason ?? "" }
          : undefined,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function setAdmissionVendorStatusAction(
  vendorId: string,
  status: VendorMasterStatus,
): Promise<ActionResult> {
  try {
    await setAdmissionVendorStatus(vendorId, status);
    revalidateVendorAdmin();
    return { ok: true, message: `Vendor marked ${status}.` };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function inviteVendorUserAction(formData: FormData): Promise<VendorInviteActionResult> {
  try {
    const result = await inviteVendorUser({
      vendorId: formData.get("vendorId"),
      fullName: formData.get("fullName"),
      email: formData.get("email"),
    });
    revalidateVendorAdmin();
    return {
      ok: result.inviteStatus !== "FAILED",
      message: result.message,
      invite: result,
      fieldErrors:
        result.inviteStatus === "FAILED"
          ? {
              inviteStatus: result.inviteStatus,
              safeFailureReason: result.safeFailureReason ?? "",
            }
          : undefined,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function resendVendorInviteAction(membershipId: string): Promise<VendorInviteActionResult> {
  try {
    const result = await resendVendorInvite(membershipId);
    revalidateVendorAdmin();
    return {
      ok: result.inviteStatus !== "FAILED",
      message: result.message,
      invite: result,
      fieldErrors:
        result.inviteStatus === "FAILED"
          ? {
              inviteStatus: result.inviteStatus,
              safeFailureReason: result.safeFailureReason ?? "",
            }
          : undefined,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function setVendorUserStatusAction(
  membershipId: string,
  status: VendorMembershipStatus,
): Promise<ActionResult> {
  try {
    await setVendorUserStatus(membershipId, status);
    revalidateVendorAdmin();
    return { ok: true, message: `Vendor user marked ${status}.` };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function resetVendorUserAccessAction(membershipId: string): Promise<ActionResult> {
  try {
    const result = await resetVendorUserAccess(membershipId);
    revalidateVendorAdmin();
    return { ok: true, message: result.message };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function deleteVendorUserAccountAction(membershipId: string): Promise<ActionResult> {
  try {
    const result = await deleteVendorUserAccount(membershipId);
    revalidateVendorAdmin();
    return { ok: true, message: result.message };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function exportVendorPerformanceAction(formData: FormData): Promise<
  ActionResult & { filename?: string; content?: string }
> {
  try {
    const vendorIdsRaw = String(formData.get("vendorIds") || "");
    const vendorIds = vendorIdsRaw
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const report = await getInternalVendorPerformanceReport({
      preset: String(formData.get("preset") || "LAST_30_DAYS"),
      from: String(formData.get("from") || "") || null,
      to: String(formData.get("to") || "") || null,
      vendorIds: vendorIds.length ? vendorIds : null,
    });
    return {
      ok: true,
      filename: `vendor-performance-${new Date().toISOString().slice(0, 10)}.csv`,
      content: vendorPerformanceToCsv(report.rows),
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}
