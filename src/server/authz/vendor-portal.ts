import "server-only";

import { redirect } from "next/navigation";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { requireAuthenticatedUser, type SessionUser } from "@/server/authz/require-user";
import type {
  AdmissionVendor,
  AdmissionVendorMembership,
  VendorMasterStatus,
  VendorMembershipStatus,
} from "@/types/vendor-portal";

export type VendorPortalContext = {
  session: SessionUser;
  institutionId: string;
  vendor: AdmissionVendor;
  membership: AdmissionVendorMembership;
};

function mapVendor(row: Record<string, unknown>): AdmissionVendor {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    code: String(row.code),
    name: String(row.name),
    contact_email: (row.contact_email as string | null) ?? null,
    company_name: (row.company_name as string | null) ?? null,
    website: (row.website as string | null) ?? null,
    primary_contact_name: (row.primary_contact_name as string | null) ?? null,
    mobile: (row.mobile as string | null) ?? null,
    mobile_canonical: (row.mobile_canonical as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    config: (row.config as Record<string, unknown>) ?? {},
    status: String(row.status) as VendorMasterStatus,
    created_by: (row.created_by as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function mapMembership(row: Record<string, unknown>): AdmissionVendorMembership {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    vendor_id: String(row.vendor_id),
    user_id: String(row.user_id),
    status: String(row.status) as VendorMembershipStatus,
    invite_email: (row.invite_email as string | null) ?? null,
    invite_status: (String(row.invite_status ?? "NOT_SENT") as AdmissionVendorMembership["invite_status"]),
    invite_requested_at: (row.invite_requested_at as string | null) ?? null,
    invite_requested_by: (row.invite_requested_by as string | null) ?? null,
    last_invite_attempt_at: (row.last_invite_attempt_at as string | null) ?? null,
    last_invite_error: (row.last_invite_error as string | null) ?? null,
    invite_accepted_at: (row.invite_accepted_at as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

const VENDOR_SELECT =
  "id, institution_id, code, name, contact_email, company_name, website, primary_contact_name, mobile, mobile_canonical, notes, config, status, created_by, created_at, updated_at";

const MEMBERSHIP_SELECT =
  "id, institution_id, vendor_id, user_id, status, invite_email, invite_status, invite_requested_at, invite_requested_by, last_invite_attempt_at, last_invite_error, invite_accepted_at, created_at, updated_at";

/**
 * Authenticated Vendor Portal user: ACTIVE app user + ACTIVE membership + ACTIVE vendor.
 * Does not grant Admissions staff / Lead CRM access.
 */
export async function requireVendorPortalUser(): Promise<VendorPortalContext> {
  const session = await requireAuthenticatedUser();
  if (session.user.status !== "ACTIVE") {
    throw new AppError("FORBIDDEN", "Your account is not active.");
  }

  const institutionId = session.user.institution_id;
  const service = createServiceRoleClient();

  const { data: membershipRow, error: membershipError } = await service
    .from("admission_vendor_memberships")
    .select(MEMBERSHIP_SELECT)
    .eq("institution_id", institutionId)
    .eq("user_id", session.user.id)
    .maybeSingle();

  if (membershipError) {
    throw new AppError("INTERNAL_ERROR", "Unable to verify vendor access.");
  }
  if (!membershipRow) {
    throw new AppError("FORBIDDEN", "You do not have Vendor Portal access.");
  }

  const membership = mapMembership(membershipRow as Record<string, unknown>);
  if (membership.status === "SUSPENDED") {
    throw new AppError("FORBIDDEN", "Your vendor access has been suspended.");
  }
  if (membership.status !== "ACTIVE") {
    throw new AppError("FORBIDDEN", "Your vendor access is not active.");
  }

  const { data: vendorRow, error: vendorError } = await service
    .from("admission_vendors")
    .select(VENDOR_SELECT)
    .eq("id", membership.vendor_id)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (vendorError || !vendorRow) {
    throw new AppError("FORBIDDEN", "Vendor account was not found.");
  }

  const vendor = mapVendor(vendorRow as Record<string, unknown>);
  if (vendor.status === "SUSPENDED") {
    throw new AppError("FORBIDDEN", "This vendor account is suspended.");
  }
  if (vendor.status !== "ACTIVE") {
    throw new AppError("FORBIDDEN", "This vendor account is not active.");
  }

  return { session, institutionId, vendor, membership };
}

export async function guardVendorPortalRoute(): Promise<VendorPortalContext> {
  try {
    return await requireVendorPortalUser();
  } catch (error) {
    // Only authz failures send browsers to login. Other errors must surface,
    // not be misreported as a lost session (and must not swallow NEXT_REDIRECT).
    if (isAppError(error) && (error.code === "UNAUTHENTICATED" || error.code === "FORBIDDEN")) {
      redirect("/vendor/login");
    }
    throw error;
  }
}

/** Load membership+vendor for login gate without requiring ACTIVE (to show suspend messages). */
export async function loadVendorPortalAccessState(userId: string, institutionId: string) {
  const service = createServiceRoleClient();
  const { data: membershipRow } = await service
    .from("admission_vendor_memberships")
    .select(MEMBERSHIP_SELECT)
    .eq("institution_id", institutionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!membershipRow) {
    return { kind: "NONE" as const };
  }

  const membership = mapMembership(membershipRow as Record<string, unknown>);
  const { data: vendorRow } = await service
    .from("admission_vendors")
    .select(VENDOR_SELECT)
    .eq("id", membership.vendor_id)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (!vendorRow) {
    return { kind: "NONE" as const };
  }

  const vendor = mapVendor(vendorRow as Record<string, unknown>);
  if (membership.status === "SUSPENDED" || vendor.status === "SUSPENDED") {
    return { kind: "SUSPENDED" as const, membership, vendor };
  }
  if (membership.status !== "ACTIVE" || vendor.status !== "ACTIVE") {
    return { kind: "INACTIVE" as const, membership, vendor };
  }
  return { kind: "ACTIVE" as const, membership, vendor };
}
