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
  const config = (row.config as Record<string, unknown>) ?? {};
  const fromConfig = (key: string) =>
    (row[key] as string | null | undefined) ??
    (typeof config[key] === "string" ? (config[key] as string) : null) ??
    null;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    code: String(row.code),
    name: String(row.name),
    contact_email: (row.contact_email as string | null) ?? null,
    company_name: fromConfig("company_name"),
    website: fromConfig("website"),
    primary_contact_name: fromConfig("primary_contact_name"),
    mobile: fromConfig("mobile"),
    mobile_canonical: fromConfig("mobile_canonical"),
    notes: fromConfig("notes"),
    config,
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
const VENDOR_SELECT_LEGACY =
  "id, institution_id, code, name, contact_email, config, status, created_by, created_at, updated_at";

const MEMBERSHIP_SELECT =
  "id, institution_id, vendor_id, user_id, status, invite_email, invite_status, invite_requested_at, invite_requested_by, last_invite_attempt_at, last_invite_error, invite_accepted_at, created_at, updated_at";
const MEMBERSHIP_SELECT_LEGACY =
  "id, institution_id, vendor_id, user_id, status, created_at, updated_at";

function isMissingColumnError(error: { message?: string; code?: string } | null | undefined) {
  const message = String(error?.message ?? "").toLowerCase();
  const code = String(error?.code ?? "");
  return (
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("does not exist") ||
    message.includes("could not find") ||
    message.includes("schema cache")
  );
}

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

  let { data: membershipRow, error: membershipError } = await service
    .from("admission_vendor_memberships")
    .select(MEMBERSHIP_SELECT)
    .eq("institution_id", institutionId)
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (membershipError && isMissingColumnError(membershipError)) {
    ({ data: membershipRow, error: membershipError } = await service
      .from("admission_vendor_memberships")
      .select(MEMBERSHIP_SELECT_LEGACY)
      .eq("institution_id", institutionId)
      .eq("user_id", session.user.id)
      .maybeSingle());
  }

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

  let { data: vendorRow, error: vendorError } = await service
    .from("admission_vendors")
    .select(VENDOR_SELECT)
    .eq("id", membership.vendor_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (vendorError && isMissingColumnError(vendorError)) {
    ({ data: vendorRow, error: vendorError } = await service
      .from("admission_vendors")
      .select(VENDOR_SELECT_LEGACY)
      .eq("id", membership.vendor_id)
      .eq("institution_id", institutionId)
      .maybeSingle());
  }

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
  let { data: membershipRow, error: membershipError } = await service
    .from("admission_vendor_memberships")
    .select(MEMBERSHIP_SELECT)
    .eq("institution_id", institutionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (membershipError && isMissingColumnError(membershipError)) {
    ({ data: membershipRow } = await service
      .from("admission_vendor_memberships")
      .select(MEMBERSHIP_SELECT_LEGACY)
      .eq("institution_id", institutionId)
      .eq("user_id", userId)
      .maybeSingle());
  }

  if (!membershipRow) {
    return { kind: "NONE" as const };
  }

  const membership = mapMembership(membershipRow as Record<string, unknown>);
  let { data: vendorRow, error: vendorError } = await service
    .from("admission_vendors")
    .select(VENDOR_SELECT)
    .eq("id", membership.vendor_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (vendorError && isMissingColumnError(vendorError)) {
    ({ data: vendorRow } = await service
      .from("admission_vendors")
      .select(VENDOR_SELECT_LEGACY)
      .eq("id", membership.vendor_id)
      .eq("institution_id", institutionId)
      .maybeSingle());
  }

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
