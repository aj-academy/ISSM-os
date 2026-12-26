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
import {
  assertRowVisibleToActor,
  filterVisibleRows,
  isScopeColumnMissing,
  isUserDataClassVisibleToActor,
  loadActorScopeContext,
  resolveActorWriteScopeId,
  selectWithOptionalScope,
} from "@/server/identity/service-scope";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";
import {
  ensureAuthAppUser,
  syncAppUserStatus,
} from "@/server/services/user-provisioning/provision";
import type { VendorInviteStatus, VendorMembershipStatus } from "@/types/vendor-portal";

const inviteSchema = z.object({
  vendorId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
});

export type VendorInviteResult = {
  membershipId: string;
  userId: string;
  email: string;
  vendorName: string;
  accountCreated: boolean;
  membershipActive: boolean;
  inviteStatus: VendorInviteStatus;
  delivery: "INVITE_SENT" | "REUSED" | "FAILED";
  reused: boolean;
  message: string;
  safeFailureReason: string | null;
};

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

function mapInviteStatusFromDelivery(
  delivery: "INVITE_SENT" | "REUSED",
  activated: boolean,
): VendorInviteStatus {
  if (activated) return "ACCEPTED";
  if (delivery === "INVITE_SENT") return "SENT";
  return "NOT_SENT";
}

async function getAuthActivated(userId: string): Promise<boolean> {
  try {
    const service = createServiceRoleClient();
    const { data } = await service.auth.admin.getUserById(userId);
    return Boolean(data?.user?.last_sign_in_at);
  } catch {
    return false;
  }
}

async function patchMembershipInvite(
  membershipId: string,
  institutionId: string,
  patch: Record<string, unknown>,
) {
  const service = createServiceRoleClient();
  await service
    .from("admission_vendor_memberships")
    .update(patch)
    .eq("id", membershipId)
    .eq("institution_id", institutionId);
}

export async function listVendorUsers(vendorId: string) {
  const ctx = await requireVendorAdmin();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_vendors", vendorId, { service });

  const { data, error } = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_vendor_memberships")
        .select(cols)
        .eq("institution_id", institutionId)
        .eq("vendor_id", vendorId)
        .order("created_at", { ascending: false }),
    "id, institution_id, vendor_id, user_id, status, invite_email, invite_status, invite_requested_at, last_invite_attempt_at, last_invite_error, invite_accepted_at, created_at, updated_at",
  );
  if (error) throw new AppError("INTERNAL_ERROR", "Unable to load vendor users.");

  const visibleMemberships = await filterVisibleRows(
    (data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );
  const filteredMemberships: Array<Record<string, unknown>> = [];
  for (const row of visibleMemberships) {
    if (
      await isUserDataClassVisibleToActor(
        scopeCtx,
        String(row.user_id),
        service,
        ctx.session.user.id,
      )
    ) {
      filteredMemberships.push(row);
    }
  }

  const userIds = filteredMemberships.map((row) => row.user_id as string);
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

  return filteredMemberships.map((row) => {
    const user = usersById.get(String(row.user_id));
    return {
      id: String(row.id),
      vendor_id: String(row.vendor_id),
      user_id: String(row.user_id),
      status: String(row.status) as VendorMembershipStatus,
      invite_email: (row.invite_email as string | null) ?? user?.email ?? null,
      invite_status: String(row.invite_status ?? "NOT_SENT") as VendorInviteStatus,
      invite_requested_at: (row.invite_requested_at as string | null) ?? null,
      last_invite_attempt_at: (row.last_invite_attempt_at as string | null) ?? null,
      last_invite_error: (row.last_invite_error as string | null) ?? null,
      invite_accepted_at: (row.invite_accepted_at as string | null) ?? null,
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
 * Invite status is honest: SENT = Auth invite API accepted (not mailbox DELIVERED).
 */
export async function inviteVendorUser(input: unknown): Promise<VendorInviteResult> {
  const ctx = await requireVendorAdmin();
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Account setup is temporarily unavailable. Please try again shortly.");
  }

  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check invite details.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_vendors", parsed.data.vendorId, { service });
  const nowIso = new Date().toISOString();

  const { data: vendor } = await service
    .from("admission_vendors")
    .select("id, status, name, contact_email, primary_contact_name")
    .eq("id", parsed.data.vendorId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!vendor) throw new AppError("NOT_FOUND", "Vendor not found.");
  if (vendor.status === "SUSPENDED" || vendor.status === "INACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Activate the vendor before inviting users.");
  }

  let identity: Awaited<ReturnType<typeof ensureAuthAppUser>> | null = null;
  let inviteFailedReason: string | null = null;
  let inviteStatus: VendorInviteStatus = "SENDING";

  try {
    identity = await ensureAuthAppUser({
      email: parsed.data.email,
      fullName: parsed.data.fullName,
      institutionId,
      existingUserId: null,
      inviteRedirectTo: authVendorInviteRedirectTo(),
    });
    const activated = await getAuthActivated(identity.id);
    inviteStatus = mapInviteStatusFromDelivery(identity.delivery, activated);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    const failureCode = error.fieldErrors?.failureCode;
    const orphanMayExist = error.fieldErrors?.orphanAuthMayExist === "true";
    const resolvedUserId = error.fieldErrors?.resolvedUserId;

    if (
      failureCode === "INVITE_EMAIL_DELIVERY_FAILED" ||
      failureCode === "INVITE_PROVISION_FAILED"
    ) {
      inviteFailedReason =
        failureCode === "INVITE_EMAIL_DELIVERY_FAILED"
          ? "Invite email could not be sent. Ask an administrator to check invitation email delivery, then retry."
          : "Account provisioning failed before invite could complete.";

      // Prefer explicit resolved id; otherwise look up by email if Auth orphan may exist.
      let orphanId = resolvedUserId ?? null;
      if (!orphanId && orphanMayExist) {
        const { data: byEmail } = await service
          .from("users")
          .select("id")
          .eq("institution_id", institutionId)
          .ilike("email", parsed.data.email)
          .maybeSingle();
        orphanId = byEmail?.id ? String(byEmail.id) : null;
      }

      if (!orphanId) {
        // Nothing durable was created — fail closed with clear UI message.
        throw new AppError(
          "INTERNAL_ERROR",
          "Vendor login was not created because the invite email could not be sent.",
          { fieldErrors: error.fieldErrors },
        );
      }

      identity = {
        id: orphanId,
        email: parsed.data.email.trim().toLowerCase(),
        reused: true,
        provisioned: false,
        delivery: "INVITE_SENT",
      };
      inviteStatus = "FAILED";
    } else {
      throw error;
    }
  }

  if (!identity) {
    throw new AppError("INTERNAL_ERROR", "Unable to provision vendor login.");
  }

  // Fail closed: never grant ACTIVE portal membership when invite email failed.
  const membershipStatus: VendorMembershipStatus =
    inviteStatus === "FAILED" ? "INACTIVE" : "ACTIVE";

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
  if (!(await isUserDataClassVisibleToActor(scopeCtx, String(appUser.id), service, ctx.session.user.id))) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to a protected account outside your data scope and cannot be invited here.",
    );
  }

  const { data: existing } = await service
    .from("admission_vendor_memberships")
    .select("id, status, vendor_id, invite_status")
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
    // Treat as resend path for existing membership on same vendor.
    return resendVendorInvite(String(existing.id));
  }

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

  const invitePatch = {
    invite_email: parsed.data.email.trim().toLowerCase(),
    invite_status: inviteStatus,
    invite_requested_at: nowIso,
    invite_requested_by: ctx.session.user.id,
    last_invite_attempt_at: nowIso,
    last_invite_error: inviteFailedReason,
    invite_accepted_at: inviteStatus === "ACCEPTED" ? nowIso : null,
  };

  const writeScopeId = await resolveActorWriteScopeId(ctx.session.user.id, institutionId, service);
  let { data: membership, error } = await service
    .from("admission_vendor_memberships")
    .insert({
      institution_id: institutionId,
      vendor_id: parsed.data.vendorId,
      user_id: identity.id,
      status: membershipStatus,
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
      ...(writeScopeId ? { scope_id: writeScopeId } : {}),
      ...invitePatch,
    })
    .select("*")
    .maybeSingle();

  if (error && writeScopeId && isScopeColumnMissing(error)) {
    ({ data: membership, error } = await service
      .from("admission_vendor_memberships")
      .insert({
        institution_id: institutionId,
        vendor_id: parsed.data.vendorId,
        user_id: identity.id,
        status: membershipStatus,
        created_by: ctx.session.user.id,
        updated_by: ctx.session.user.id,
        ...invitePatch,
      })
      .select("*")
      .maybeSingle());
  }

  // Pre-migration environments: create membership without invite audit columns.
  if (
    error &&
    (/invite_|does not exist|could not find|schema cache|PGRST204|42703/i.test(
      `${error.code ?? ""} ${error.message ?? ""}`,
    ))
  ) {
    logger.warn("Vendor directory schema-lag fallback activated", {
      operation: "inviteVendorUser.membershipInsert",
      errorCode: error.code ?? "unknown",
    });
    ({ data: membership, error } = await service
      .from("admission_vendor_memberships")
      .insert({
        institution_id: institutionId,
        vendor_id: parsed.data.vendorId,
        user_id: identity.id,
        status: membershipStatus,
        created_by: ctx.session.user.id,
        updated_by: ctx.session.user.id,
      })
      .select("*")
      .maybeSingle());
  }

  if (error || !membership) {
    throw new AppError("INTERNAL_ERROR", "Unable to create vendor membership.");
  }

  // Keep vendor master contact in sync when inviting with contact details.
  const contactUpdate = await service
    .from("admission_vendors")
    .update({
      contact_email: parsed.data.email.trim().toLowerCase(),
      primary_contact_name: parsed.data.fullName,
      updated_by: ctx.session.user.id,
    })
    .eq("id", parsed.data.vendorId)
    .eq("institution_id", institutionId);
  if (
    contactUpdate.error &&
    /primary_contact_name|does not exist|could not find|schema cache|PGRST204|42703/i.test(
      `${contactUpdate.error.code ?? ""} ${contactUpdate.error.message ?? ""}`,
    )
  ) {
    await service
      .from("admission_vendors")
      .update({
        contact_email: parsed.data.email.trim().toLowerCase(),
        updated_by: ctx.session.user.id,
      })
      .eq("id", parsed.data.vendorId)
      .eq("institution_id", institutionId);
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
      delivery: inviteStatus === "FAILED" ? "FAILED" : identity.delivery,
      invite_status: inviteStatus,
      reused: identity.reused,
      safe_failure_reason: inviteFailedReason,
    },
  });

  const delivery =
    inviteStatus === "FAILED"
      ? ("FAILED" as const)
      : identity.delivery === "REUSED"
        ? ("REUSED" as const)
        : ("INVITE_SENT" as const);

  return {
    membershipId: String(membership.id),
    userId: identity.id,
    email: identity.email,
    vendorName: String(vendor.name),
    accountCreated: true,
    membershipActive: membershipStatus === "ACTIVE",
    inviteStatus,
    delivery,
    reused: identity.reused,
    message:
      inviteStatus === "FAILED"
        ? "Invite email failed. Vendor Portal access was not activated — fix Auth SMTP and retry invite."
        : inviteStatus === "ACCEPTED"
          ? "Vendor Portal access assigned. Account already activated."
          : inviteStatus === "SENT"
            ? "Invite sent. The vendor sets their password from the email link."
            : "Vendor Portal access assigned. Existing account was reused — no invite email was sent.",
    safeFailureReason: inviteFailedReason,
  };
}

export async function resendVendorInvite(membershipId: string): Promise<VendorInviteResult> {
  const ctx = await requireVendorAdmin();
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Account setup is temporarily unavailable. Please try again shortly.");
  }

  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const nowIso = new Date().toISOString();

  const { data: membership } = await service
    .from("admission_vendor_memberships")
    .select("id, user_id, vendor_id, status, invite_email, invite_status")
    .eq("id", membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!membership) throw new AppError("NOT_FOUND", "Vendor user not found.");
  await assertRowVisibleToActor(scopeCtx, "admission_vendors", String(membership.vendor_id), { service });
  // Allow retry when invite never delivered (FAILED + INACTIVE). Otherwise require reactivation.
  if (
    membership.status === "INACTIVE" &&
    String(membership.invite_status ?? "") !== "FAILED"
  ) {
    throw new AppError("VALIDATION_ERROR", "Reactivate the login before resending an invite.");
  }

  const { data: user } = await service
    .from("users")
    .select("id, email, full_name")
    .eq("id", membership.user_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!user?.email) throw new AppError("NOT_FOUND", "User email not found.");

  const { data: vendor } = await service
    .from("admission_vendors")
    .select("id, name, status")
    .eq("id", membership.vendor_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!vendor) throw new AppError("NOT_FOUND", "Vendor not found.");

  const email = String(membership.invite_email ?? user.email).trim().toLowerCase();
  const fullName = String(user.full_name ?? email);

  await patchMembershipInvite(membershipId, institutionId, {
    invite_status: "SENDING",
    last_invite_attempt_at: nowIso,
    last_invite_error: null,
    updated_by: ctx.session.user.id,
  });

  let inviteStatus: VendorInviteStatus = "SENT";
  let safeFailureReason: string | null = null;
  let delivery: VendorInviteResult["delivery"] = "INVITE_SENT";
  let reused = false;

  try {
    const identity = await ensureAuthAppUser({
      email,
      fullName,
      institutionId,
      existingUserId: null,
      inviteRedirectTo: authVendorInviteRedirectTo(),
    });
    reused = identity.reused;
    const activated = await getAuthActivated(identity.id);
    if (activated) {
      inviteStatus = "ACCEPTED";
      delivery = "REUSED";
      await patchMembershipInvite(membershipId, institutionId, {
        invite_status: "ACCEPTED",
        invite_accepted_at: nowIso,
        last_invite_attempt_at: nowIso,
        last_invite_error: null,
        invite_requested_by: ctx.session.user.id,
        updated_by: ctx.session.user.id,
        status: "ACTIVE",
      });
    } else if (identity.delivery === "INVITE_SENT") {
      inviteStatus = "SENT";
      delivery = "INVITE_SENT";
      await patchMembershipInvite(membershipId, institutionId, {
        invite_status: "SENT",
        last_invite_attempt_at: nowIso,
        last_invite_error: null,
        invite_requested_at: nowIso,
        invite_requested_by: ctx.session.user.id,
        updated_by: ctx.session.user.id,
        status: "ACTIVE",
      });
    } else {
      // REUSED without activation and without a new invite — force recovery email.
      const { error: resetError } = await service.auth.resetPasswordForEmail(email, {
        redirectTo: authVendorInviteRedirectTo(),
      });
      if (resetError) {
        inviteStatus = "FAILED";
        delivery = "FAILED";
        safeFailureReason =
          "Invite or reset email could not be sent. Ask an administrator to check invitation email delivery, then retry.";
        await patchMembershipInvite(membershipId, institutionId, {
          invite_status: "FAILED",
          last_invite_attempt_at: nowIso,
          last_invite_error: safeFailureReason,
          updated_by: ctx.session.user.id,
        });
      } else {
        inviteStatus = "SENT";
        delivery = "INVITE_SENT";
        await patchMembershipInvite(membershipId, institutionId, {
          invite_status: "SENT",
          last_invite_attempt_at: nowIso,
          last_invite_error: null,
          invite_requested_at: nowIso,
          invite_requested_by: ctx.session.user.id,
          updated_by: ctx.session.user.id,
          status: "ACTIVE",
        });
      }
    }
  } catch (error) {
    inviteStatus = "FAILED";
    delivery = "FAILED";
    safeFailureReason =
      error instanceof AppError
        ? error.safeMessage
        : "Invite email could not be sent. Ask an administrator to check invitation email delivery, then retry.";
    await patchMembershipInvite(membershipId, institutionId, {
      invite_status: "FAILED",
      last_invite_attempt_at: nowIso,
      last_invite_error: safeFailureReason,
      updated_by: ctx.session.user.id,
    });
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action: "VENDOR_USER_INVITED",
    entityType: "ADMISSION_VENDOR_MEMBERSHIP",
    entityId: membershipId,
    after: {
      vendor_id: membership.vendor_id,
      user_id: membership.user_id,
      email,
      invite_status: inviteStatus,
      resend: true,
      safe_failure_reason: safeFailureReason,
    },
  });

  return {
    membershipId,
    userId: String(membership.user_id),
    email,
    vendorName: String(vendor.name),
    accountCreated: true,
    membershipActive: inviteStatus !== "FAILED",
    inviteStatus,
    delivery,
    reused,
    message:
      inviteStatus === "FAILED"
        ? "Invite email failed. Vendor Portal access remains inactive until Auth SMTP succeeds."
        : inviteStatus === "ACCEPTED"
          ? "Account already activated — no invite needed."
          : "Invite sent. Awaiting vendor activation.",
    safeFailureReason,
  };
}

export async function setVendorUserStatus(
  membershipId: string,
  status: VendorMembershipStatus,
) {
  const ctx = await requireVendorAdmin();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_vendor_memberships", membershipId, { service });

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
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_vendor_memberships", membershipId, { service });

  const { data: membership } = await service
    .from("admission_vendor_memberships")
    .select("id, user_id, vendor_id, status, invite_email")
    .eq("id", membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!membership) throw new AppError("NOT_FOUND", "Vendor user not found.");
  if (membership.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Reactivate the login before sending a password reset.");
  }

  const { data: user } = await service
    .from("users")
    .select("id, email")
    .eq("id", membership.user_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  const email = String(membership.invite_email ?? user?.email ?? "")
    .trim()
    .toLowerCase();
  if (!email) throw new AppError("NOT_FOUND", "User email not found.");

  const { error: resetError } = await service.auth.resetPasswordForEmail(email, {
    redirectTo: authVendorInviteRedirectTo(),
  });
  if (resetError) {
    logger.error("Vendor password reset email failed", {
      code: resetError.code ?? "resetPasswordForEmail",
    });
    const deliveryBlocked =
      resetError.status === 429 ||
      /rate.?limit|smtp|email.*(not|un)configured|error sending|unable to send/i.test(
        resetError.message ?? "",
      );
    throw new AppError(
      "INTERNAL_ERROR",
      deliveryBlocked
        ? "Password reset email could not be delivered. Ask an administrator to check invitation email delivery, then retry."
        : "Unable to send password reset email.",
    );
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action: "VENDOR_USER_RESET_ACCESS",
    entityType: "ADMISSION_VENDOR_MEMBERSHIP",
    entityId: membershipId,
    after: { user_id: membership.user_id, vendor_id: membership.vendor_id },
  });

  return { ok: true, message: "Password reset email sent. No password was shown." };
}

/**
 * Delete Vendor Portal login/access for a membership.
 * Preserves vendor master + lead/intake/audit history.
 * Deletes Auth identity only when exclusive to this vendor account
 * (no other staff/module/platform roles).
 */
export async function deleteVendorUserAccount(membershipId: string) {
  const ctx = await requireVendorAdmin();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  await assertRowVisibleToActor(scopeCtx, "admission_vendor_memberships", membershipId, { service });

  const { data: membership } = await service
    .from("admission_vendor_memberships")
    .select("*")
    .eq("id", membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!membership) throw new AppError("NOT_FOUND", "Vendor user not found.");

  const userId = String(membership.user_id);

  const [{ data: staff }, { data: moduleRoles }, { data: platformRoles }, { data: otherVendor }] =
    await Promise.all([
      service
        .from("admissions_staff_memberships")
        .select("id")
        .eq("user_id", userId)
        .limit(1),
      service.from("user_module_roles").select("id").eq("user_id", userId).limit(1),
      service.from("user_roles").select("id").eq("user_id", userId).limit(1),
      service
        .from("admission_vendor_memberships")
        .select("id")
        .eq("user_id", userId)
        .neq("id", membershipId)
        .limit(1),
    ]);

  const hasOtherAccess = Boolean(
    (staff && staff.length > 0) ||
      (moduleRoles && moduleRoles.length > 0) ||
      (platformRoles && platformRoles.length > 0) ||
      (otherVendor && otherVendor.length > 0),
  );

  const { error: deleteMembershipError } = await service
    .from("admission_vendor_memberships")
    .delete()
    .eq("id", membershipId)
    .eq("institution_id", institutionId);
  if (deleteMembershipError) {
    // Soft-revoke if hard delete blocked by FK/policy.
    const { error: softError } = await service
      .from("admission_vendor_memberships")
      .update({ status: "INACTIVE", updated_by: ctx.session.user.id })
      .eq("id", membershipId)
      .eq("institution_id", institutionId);
    if (softError) {
      throw new AppError("INTERNAL_ERROR", "Unable to remove vendor portal access.");
    }
  }

  let authDeleted = false;
  if (!hasOtherAccess) {
    try {
      const { error: authError } = await service.auth.admin.deleteUser(userId);
      if (!authError) {
        authDeleted = true;
        await service.from("users").update({ status: "INACTIVE" }).eq("id", userId);
      } else {
        logger.error("Vendor Auth delete skipped", { code: authError.code ?? "deleteUser" });
        await service.from("users").update({ status: "INACTIVE" }).eq("id", userId);
      }
    } catch (error) {
      logger.error("Vendor Auth delete failed closed to membership revoke only", {
        code: error instanceof Error ? error.name : "deleteUser",
      });
      await service.from("users").update({ status: "INACTIVE" }).eq("id", userId);
    }
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    action: "VENDOR_USER_SUSPENDED",
    entityType: "ADMISSION_VENDOR_MEMBERSHIP",
    entityId: membershipId,
    before: membership as Record<string, unknown>,
    after: {
      revoked: true,
      auth_deleted: authDeleted,
      preserved_identity_due_to_other_roles: hasOtherAccess,
      vendor_id: membership.vendor_id,
      user_id: userId,
    },
  });

  return {
    ok: true,
    authDeleted,
    preservedIdentityDueToOtherRoles: hasOtherAccess,
    message: hasOtherAccess
      ? "Vendor Portal access removed. Global identity retained because other roles exist."
      : authDeleted
        ? "Vendor Portal login deleted. Vendor record and lead history were preserved."
        : "Vendor Portal access revoked. Auth identity was deactivated; vendor history preserved.",
  };
}
