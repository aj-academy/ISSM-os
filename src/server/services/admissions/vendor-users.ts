import "server-only";

import { z } from "zod";
import { AppError } from "@/lib/errors/app-error";
import { zodFieldErrors } from "@/lib/validation/admissions";
import { authVendorInviteRedirectTo } from "@/lib/env/app-url";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  canManageAdmissionVendors,
  assertCanManageAdmissionVendors,
} from "@/lib/admissions/access";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isServiceRoleConfigured } from "@/lib/env/server";
import {
  ensureAuthAppUser,
  syncAppUserStatus,
} from "@/server/services/user-provisioning/provision";
import type { VendorMembershipStatus } from "@/types/vendor-portal";

const inviteSchema = z.object({
  vendorId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
});

async function requireVendorAdmin() {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionVendors(
    canManageAdmissionVendors(
      ctx.session.roles,
      true,
      ctx.session.moduleRoles,
      ctx.membership?.role_code ?? null,
    ),
  );
  return ctx;
}

export async function listVendorUsers(vendorId: string) {
  const ctx = await requireVendorAdmin();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const { data, error } = await service
    .from("admission_vendor_memberships")
    .select("id, institution_id, vendor_id, user_id, status, created_at, updated_at")
    .eq("institution_id", institutionId)
    .eq("vendor_id", vendorId)
    .order("created_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR", "Unable to load vendor users.");

  const userIds = (data ?? []).map((row) => row.user_id as string);
  const usersById = new Map<string, { full_name: string; email: string; status: string }>();
  if (userIds.length > 0) {
    const { data: users } = await service
      .from("users")
      .select("id, full_name, email, status")
      .eq("institution_id", institutionId)
      .in("id", userIds);
    for (const user of users ?? []) {
      usersById.set(String(user.id), {
        full_name: String(user.full_name ?? ""),
        email: String(user.email ?? ""),
        status: String(user.status ?? ""),
      });
    }
  }

  return (data ?? []).map((row) => {
    const user = usersById.get(String(row.user_id));
    return {
      id: String(row.id),
      vendor_id: String(row.vendor_id),
      user_id: String(row.user_id),
      status: String(row.status) as VendorMembershipStatus,
      created_at: String(row.created_at),
      full_name: user?.full_name ?? "",
      email: user?.email ?? "",
      user_status: user?.status ?? "",
    };
  });
}

/**
 * Invite / link a Vendor Portal user.
 * Creates Auth + public.users + vendor membership.
 * Does NOT assign admissions_staff_memberships or Admissions staff roles.
 */
export async function inviteVendorUser(input: unknown) {
  const ctx = await requireVendorAdmin();
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Provisioning requires a configured Supabase project.");
  }

  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check invite details.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const { data: vendor } = await service
    .from("admission_vendors")
    .select("id, status, name")
    .eq("id", parsed.data.vendorId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!vendor) throw new AppError("NOT_FOUND", "Vendor not found.");
  if (vendor.status === "SUSPENDED" || vendor.status === "INACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Activate the vendor before inviting users.");
  }

  // Reuse ensureAuthAppUser with ADMISSIONS redirect module, then override redirect via
  // a dedicated invite when creating new identities.
  const identity = await ensureAuthAppUser({
    email: parsed.data.email,
    fullName: parsed.data.fullName,
    institutionId,
    existingUserId: null,
    inviteRedirectTo: authVendorInviteRedirectTo(),
  });

  await syncAppUserStatus({
    userId: identity.id,
    institutionId,
    status: "ACTIVE",
    fullName: parsed.data.fullName,
    phone: null,
  });

  const { data: appUser } = await service
    .from("users")
    .select("id, institution_id, status")
    .eq("id", identity.id)
    .maybeSingle();
  if (!appUser || appUser.institution_id !== institutionId) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to another institution and cannot be invited here.",
    );
  }

  const { data: existing } = await service
    .from("admission_vendor_memberships")
    .select("id, status, vendor_id")
    .eq("institution_id", institutionId)
    .eq("user_id", identity.id)
    .maybeSingle();

  if (existing) {
    if (existing.vendor_id !== parsed.data.vendorId) {
      throw new AppError(
        "CONFLICT",
        "This user already has Vendor Portal access for another vendor at this institution.",
      );
    }
    throw new AppError("CONFLICT", "This user already has Vendor Portal access for this vendor.");
  }

  // Guard: do not auto-create admissions staff membership.
  const { data: staff } = await service
    .from("admissions_staff_memberships")
    .select("id, role_code")
    .eq("institution_id", institutionId)
    .eq("user_id", identity.id)
    .maybeSingle();
  if (staff) {
    throw new AppError(
      "CONFLICT",
      `This user already has Admissions staff access (${staff.role_code}). Use a separate vendor identity.`,
    );
  }

  const { data: membership, error } = await service
    .from("admission_vendor_memberships")
    .insert({
      institution_id: institutionId,
      vendor_id: parsed.data.vendorId,
      user_id: identity.id,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .maybeSingle();

  if (error || !membership) {
    throw new AppError("INTERNAL_ERROR", "Unable to create vendor membership.");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action: "VENDOR_USER_INVITED",
    entityType: "ADMISSION_VENDOR_MEMBERSHIP",
    entityId: String(membership.id),
    after: {
      vendor_id: parsed.data.vendorId,
      user_id: identity.id,
      email: parsed.data.email,
      delivery: identity.delivery,
      reused: identity.reused,
    },
  });

  return {
    membershipId: String(membership.id),
    userId: identity.id,
    email: identity.email,
    delivery: identity.delivery,
    reused: identity.reused,
    message: identity.reused
      ? "Vendor Portal access assigned. Existing account was reused — no duplicate identity created."
      : "Invite sent. The vendor user sets their own password from the email link.",
  };
}

export async function setVendorUserStatus(
  membershipId: string,
  status: VendorMembershipStatus,
) {
  const ctx = await requireVendorAdmin();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const { data: before } = await service
    .from("admission_vendor_memberships")
    .select("*")
    .eq("id", membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Vendor user not found.");

  const { data, error } = await service
    .from("admission_vendor_memberships")
    .update({ status, updated_by: ctx.session.user.id })
    .eq("id", membershipId)
    .eq("institution_id", institutionId)
    .select("*")
    .maybeSingle();
  if (error || !data) throw new AppError("INTERNAL_ERROR", "Unable to update vendor user.");

  const action =
    status === "ACTIVE"
      ? "VENDOR_USER_REACTIVATED"
      : status === "SUSPENDED"
        ? "VENDOR_USER_SUSPENDED"
        : "VENDOR_USER_SUSPENDED";

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action,
    entityType: "ADMISSION_VENDOR_MEMBERSHIP",
    entityId: membershipId,
    before: before as Record<string, unknown>,
    after: data as Record<string, unknown>,
  });

  return data;
}

export async function resetVendorUserAccess(membershipId: string) {
  const ctx = await requireVendorAdmin();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const { data: membership } = await service
    .from("admission_vendor_memberships")
    .select("id, user_id, vendor_id, status")
    .eq("id", membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!membership) throw new AppError("NOT_FOUND", "Vendor user not found.");

  const { data: user } = await service
    .from("users")
    .select("id, email")
    .eq("id", membership.user_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!user?.email) throw new AppError("NOT_FOUND", "User email not found.");

  const { error: linkError } = await service.auth.admin.generateLink({
    type: "recovery",
    email: user.email as string,
    options: { redirectTo: authVendorInviteRedirectTo() },
  });
  if (linkError) {
    throw new AppError("INTERNAL_ERROR", "Unable to send reset access email.");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action: "VENDOR_USER_RESET_ACCESS",
    entityType: "ADMISSION_VENDOR_MEMBERSHIP",
    entityId: membershipId,
    after: { user_id: membership.user_id, vendor_id: membership.vendor_id },
  });

  return { ok: true, message: "Reset access email sent. No password was shown." };
}
