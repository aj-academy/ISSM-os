import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { admissionsListOffset, admissionsUserSearchSchema } from "@/lib/validation/admissions";
import { requireAdmissionsSuperAdmin } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AdmissionsEligibleUser } from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export async function searchAdmissionsEligibleUsers(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsSuperAdmin();
  const query = admissionsUserSearchSchema.parse(input);
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);

  const existing = await supabase
    .from("admissions_staff_memberships")
    .select("user_id")
    .eq("institution_id", ctx.session.user.institution_id);
  if (existing.error) {
    logger.error("Admissions eligible-user membership lookup failed", { code: existing.error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const taken = (existing.data ?? []).map((row) => row.user_id);

  let request = supabase
    .from("users")
    .select("id, full_name, email, status", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("full_name", { ascending: true });

  if (taken.length > 0) {
    request = request.not("id", "in", `(${taken.join(",")})`);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(["full_name", "email"], term);
    if (filters) request = request.or(filters);
  }

  const { data, error, count } = await request.range(from, from + query.pageSize - 1);
  if (error) {
    logger.error("Admissions eligible-user search failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return { items: (data ?? []) as AdmissionsEligibleUser[], total: count ?? 0, query };
}
