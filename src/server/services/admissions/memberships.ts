import "server-only";

import { cache } from "react";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  admissionsListOffset,
  admissionsListQuerySchema,
  admissionsMembershipStatusSchema,
  admissionsRoleAssignSchema,
  admissionsRoleUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsSuperAdmin,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { mapAdmissionsMembershipLifecycleError } from "@/server/services/admissions/staff-removal";
import {
  ACTIVE_WORKLOAD_STATUSES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  type AdmissionsStaffMembershipListItem,
  type AdmissionsStaffStatusCounts,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function requireManager() {
  requireConfigured();
  return requireAdmissionsSuperAdmin();
}

function mapMembershipError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (
    message.includes("ADMISSIONS_SELF_REMOVE") ||
    message.includes("ADMISSIONS_SELF_STATUS") ||
    message.includes("ADMISSIONS_LAST_ADMIN")
  ) {
    mapAdmissionsMembershipLifecycleError(error);
  }
  if (message.includes("ADMISSIONS_CONFLICT") || error?.code === "23505") {
    throw new AppError("CONFLICT", "This user already has an Admissions membership.");
  }
  if (message.includes("ADMISSIONS_FORBIDDEN") || message.includes("ADMISSIONS_INSTITUTION")) {
    throw new AppError("FORBIDDEN", "You cannot manage Admissions access for another institution.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "The selected user or membership was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  logger.error("Admissions membership mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

type MembershipJoinRow = {
  id: string;
  institution_id: string;
  user_id: string;
  role_code: AdmissionsStaffMembershipListItem["role_code"];
  status: AdmissionsStaffMembershipListItem["status"];
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  users:
    | { full_name: string; email: string; status: string }
    | { full_name: string; email: string; status: string }[]
    | null;
};

function mapMembershipRow(row: MembershipJoinRow): AdmissionsStaffMembershipListItem {
  const user = Array.isArray(row.users) ? row.users[0] : row.users;
  return {
    id: row.id,
    institution_id: row.institution_id,
    user_id: row.user_id,
    role_code: row.role_code,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    created_by: row.created_by,
    updated_by: row.updated_by,
    full_name: user?.full_name ?? "",
    email: user?.email ?? "",
    user_status: user?.status ?? "",
  };
}

export async function listAdmissionsStaffMemberships(input: unknown) {
  const session = await requireManager();
  const query = admissionsListQuerySchema.parse(input);
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);
  // Prefer ACTIVE first (ACTIVE < INACTIVE < SUSPENDED alphabetically is not ideal).
  // Use status ascending then name: ACTIVE sorts before INACTIVE/SUSPENDED in ASCII.
  let request = supabase
    .from("admissions_staff_memberships")
    .select(
      "id, institution_id, user_id, role_code, status, created_at, updated_at, created_by, updated_by, users!admissions_staff_memberships_user_id_fkey!inner(full_name, email, status)",
      { count: "exact" },
    )
    .eq("institution_id", session.session.user.institution_id)
    .order("status", { ascending: true })
    .order("full_name", { ascending: true, referencedTable: "users" })
    .range(from, from + query.pageSize - 1);

  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(["full_name", "email"], term);
    if (filters) {
      request = request.or(filters, {
        referencedTable: "users",
      });
    }
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Admissions membership list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const items = ((data ?? []) as MembershipJoinRow[]).map(mapMembershipRow);
  const userIds = items.map((row) => row.user_id);
  const leadCounts = new Map<string, number>();
  if (userIds.length > 0) {
    const { data: leadRows, error: leadError } = await supabase
      .from("admission_leads")
      .select("assigned_to_user_id")
      .eq("institution_id", session.session.user.institution_id)
      .in("assigned_to_user_id", userIds)
      .is("deleted_at", null)
      .in("status", ACTIVE_WORKLOAD_STATUSES);
    if (leadError) {
      logger.error("Admissions team assigned-work count failed", { code: leadError.code });
    } else {
      for (const row of leadRows ?? []) {
        const owner = row.assigned_to_user_id as string | null;
        if (!owner) continue;
        leadCounts.set(owner, (leadCounts.get(owner) ?? 0) + 1);
      }
    }
  }

  return {
    items: items.map((row) => ({
      ...row,
      assigned_lead_count: leadCounts.get(row.user_id) ?? 0,
    })),
    total: count ?? 0,
    query,
  };
}

export async function getAdmissionsStaffStatusCounts(): Promise<AdmissionsStaffStatusCounts> {
  const session = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.session.user.institution_id;

  const [totalRes, activeRes, suspendedRes, inactiveRes] = await Promise.all([
    supabase
      .from("admissions_staff_memberships")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId),
    supabase
      .from("admissions_staff_memberships")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
    supabase
      .from("admissions_staff_memberships")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "SUSPENDED"),
    supabase
      .from("admissions_staff_memberships")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "INACTIVE"),
  ]);

  for (const result of [totalRes, activeRes, suspendedRes, inactiveRes]) {
    if (result.error) {
      logger.error("Admissions membership status counts failed", { code: result.error.code });
      throw new AppError("INTERNAL_ERROR");
    }
  }

  return {
    total: totalRes.count ?? 0,
    active: activeRes.count ?? 0,
    suspended: suspendedRes.count ?? 0,
    inactive: inactiveRes.count ?? 0,
  };
}

export async function assignAdmissionsStaffRole(
  input: unknown,
  requestedInstitutionId?: string,
  verification?: { campusId: string; email: string },
) {
  const ctx = await requireManager();
  resolveInstitutionId(ctx.session.user.institution_id, requestedInstitutionId);
  const parsed = admissionsRoleAssignSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const args = {
    p_user_id: parsed.data.userId,
    p_role_code: parsed.data.roleCode,
  };
  const { data, error } = verification
    ? await supabase.rpc("assign_verified_admissions_staff_membership", {
        ...args,
        p_campus_id: verification.campusId,
        p_verified_email: verification.email,
      })
    : await supabase.rpc("assign_admissions_staff_membership", args);
  if (error?.message === "ADMISSIONS_IDENTITY_VERIFICATION_FORBIDDEN") {
    throw new AppError("FORBIDDEN", "Identity verification requires a verified Global Super Admin.");
  }
  if (error?.message === "ADMISSIONS_IDENTITY_VERIFICATION_INELIGIBLE") {
    throw new AppError("FORBIDDEN", "This account cannot be verified as institutional staff.");
  }
  if (error?.message === "ADMISSIONS_VERIFIED_INVITE_CAMPUS_CONFLICT") {
    throw new AppError("FORBIDDEN", "You cannot assign a user to another campus.");
  }
  if (error) mapMembershipError(error);
  return data;
}

export async function updateAdmissionsStaffRole(input: unknown, requestedInstitutionId?: string) {
  const ctx = await requireManager();
  resolveInstitutionId(ctx.session.user.institution_id, requestedInstitutionId);
  const parsed = admissionsRoleUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_admissions_staff_membership_role", {
    p_membership_id: parsed.data.id,
    p_role_code: parsed.data.roleCode,
  });
  if (error) mapMembershipError(error);
  return data;
}

export async function setAdmissionsStaffMembershipStatus(
  input: unknown,
  requestedInstitutionId?: string,
) {
  const ctx = await requireManager();
  resolveInstitutionId(ctx.session.user.institution_id, requestedInstitutionId);
  const parsed = admissionsMembershipStatusSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("set_admissions_staff_membership_status", {
    p_membership_id: parsed.data.id,
    p_status: parsed.data.status,
  });
  if (error) mapMembershipError(error);
  return data;
}

/** Request-scoped Admissions chrome context (dedupes layout + page loads). */
export const getAdmissionsDashboardContext = cache(async () => {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: institution } = await supabase
    .from("institutions")
    .select("name, short_name")
    .eq("id", ctx.session.user.institution_id)
    .maybeSingle();

  return {
    ...ctx,
    institutionName: institution?.name ?? "ISSM",
    institutionShortName: institution?.short_name ?? "ISSM",
    roleLabel:
      ctx.admissionsRole === "SUPER_ADMIN" || ctx.admissionsRole === "GLOBAL_SUPER_ADMIN"
        ? "Global Super Admin"
        : ctx.admissionsRole === "MODULE_ADMIN"
          ? "Admin"
          : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole],
  };
});

export function admissionsRoleLabel(ctx: AdmissionsAccessContext) {
  if (ctx.admissionsRole === "SUPER_ADMIN" || ctx.admissionsRole === "GLOBAL_SUPER_ADMIN") {
    return "Global Super Admin";
  }
  if (ctx.admissionsRole === "MODULE_ADMIN") return "Admin";
  return ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];
}
