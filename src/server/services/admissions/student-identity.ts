import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  decideIdentityResolution,
  normalizeIdentityEmail,
  phonesMatch,
  type IdentityCandidate,
} from "@/lib/admissions/student-identity-match";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AdmissionIdentityResolution } from "@/types/admissions";

export {
  admissionNumberToRegisterNumber,
  decideIdentityResolution,
  normalizeIdentityEmail,
  normalizeIdentityPhone,
  phonesMatch,
} from "@/lib/admissions/student-identity-match";

export async function resolveApplicantIdentity(
  applicantId: string,
): Promise<AdmissionIdentityResolution> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: applicant, error } = await supabase
    .from("admission_applicants")
    .select("id, institution_id, user_id, email, mobile")
    .eq("id", applicantId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!applicant) throw new AppError("NOT_FOUND", "Applicant was not found.");

  let linkedUser: {
    id: string;
    institutionId: string;
    email: string;
    status: string;
  } | null = null;

  if (applicant.user_id) {
    const { data: user, error: userError } = await supabase
      .from("users")
      .select("id, institution_id, email, status")
      .eq("id", applicant.user_id)
      .maybeSingle();
    if (userError) throw new AppError("INTERNAL_ERROR");
    if (user) {
      linkedUser = {
        id: user.id as string,
        institutionId: user.institution_id as string,
        email: user.email as string,
        status: user.status as string,
      };
    }
  }

  const candidates: IdentityCandidate[] = [];
  const email = normalizeIdentityEmail(applicant.email as string);
  const mobile = (applicant.mobile as string | null)?.trim() ?? "";

  if (email) {
    const { data: emailMatches, error: emailError } = await supabase
      .from("users")
      .select("id, institution_id, email, phone, status")
      .eq("institution_id", institutionId)
      .ilike("email", email);
    if (emailError) throw new AppError("INTERNAL_ERROR");
    for (const row of emailMatches ?? []) {
      if (normalizeIdentityEmail(row.email as string) !== email) continue;
      candidates.push({
        userId: row.id as string,
        email: row.email as string,
        phone: (row.phone as string | null) ?? null,
        institutionId: row.institution_id as string,
        status: row.status as string,
        matchedByEmail: true,
        matchedByPhone: phonesMatch(row.phone as string | null, mobile),
      });
    }
  }

  if (mobile) {
    const { data: phoneRows, error: phoneError } = await supabase
      .from("users")
      .select("id, institution_id, email, phone, status")
      .eq("institution_id", institutionId)
      .not("phone", "is", null);
    if (phoneError) throw new AppError("INTERNAL_ERROR");
    for (const row of phoneRows ?? []) {
      if (!phonesMatch(row.phone as string | null, mobile)) continue;
      if (candidates.some((c) => c.userId === row.id)) {
        const existing = candidates.find((c) => c.userId === row.id)!;
        existing.matchedByPhone = true;
        continue;
      }
      candidates.push({
        userId: row.id as string,
        email: row.email as string,
        phone: (row.phone as string | null) ?? null,
        institutionId: row.institution_id as string,
        status: row.status as string,
        matchedByEmail: false,
        matchedByPhone: true,
      });
    }
  }

  return decideIdentityResolution({
    linkedUserId: (applicant.user_id as string | null) ?? null,
    linkedUser,
    applicantInstitutionId: applicant.institution_id as string,
    applicantEmail: (applicant.email as string) ?? "",
    candidates,
  });
}
