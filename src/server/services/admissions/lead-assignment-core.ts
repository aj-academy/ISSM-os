import "server-only";

import { AppError } from "@/lib/errors/app-error";
import {
  ACTIVE_WORKLOAD_STATUSES,
  type AdmissionLeadEligibleCounsellor,
} from "@/types/admissions";

/**
 * Shared assignment engine primitives. Used by the session-bound assignment
 * service (lead-assignment.ts) and by the service-role intake engine so both
 * paths apply identical eligibility, load-balancing and programme rules.
 */
export const ASSIGNMENT_ELIGIBLE_ROLE_CODES = [
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
  "COUNSELLOR",
] as const;

// Accepts either the authenticated (RLS) or service-role Supabase client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AssignmentQueryClient = { from: (table: string) => any };

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export async function listEligibleAssignees(
  client: AssignmentQueryClient,
  institutionId: string,
): Promise<AdmissionLeadEligibleCounsellor[]> {
  const { data, error } = await client
    .from("admissions_staff_memberships")
    .select("user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner ( id, full_name, email, status )")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("role_code", ASSIGNMENT_ELIGIBLE_ROLE_CODES);
  if (error) throw new AppError("INTERNAL_ERROR");
  return ((data ?? []) as Array<{ role_code: string; users: unknown }>)
    .map((row) => {
      const user = one(
        row.users as
          | { id: string; full_name: string; email: string; status: string }
          | { id: string; full_name: string; email: string; status: string }[]
          | null,
      );
      if (!user || user.status !== "ACTIVE") return null;
      return {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role_code: row.role_code,
      };
    })
    .filter((value): value is AdmissionLeadEligibleCounsellor => value !== null);
}

export async function pickLoadBalancedAssignee(
  client: AssignmentQueryClient,
  institutionId: string,
  eligible: AdmissionLeadEligibleCounsellor[],
): Promise<string | null> {
  if (eligible.length === 0) return null;
  const eligibleIds = eligible.map((c) => c.id);
  const { data, error } = await client
    .from("admission_leads")
    .select("assigned_to_user_id")
    .eq("institution_id", institutionId)
    .in("status", ACTIVE_WORKLOAD_STATUSES)
    .in("assigned_to_user_id", eligibleIds);
  if (error) throw new AppError("INTERNAL_ERROR");

  const counts = new Map<string, number>();
  for (const c of eligible) counts.set(c.id, 0);
  for (const row of (data ?? []) as Array<{ assigned_to_user_id: string | null }>) {
    const id = row.assigned_to_user_id;
    if (!id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const sorted = [...eligible].sort((a, b) => {
    const countDiff = (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0);
    if (countDiff !== 0) return countDiff;
    const nameDiff = a.full_name.localeCompare(b.full_name);
    if (nameDiff !== 0) return nameDiff;
    return a.id.localeCompare(b.id);
  });
  return sorted[0]?.id ?? null;
}

export async function findProgrammeRuleAssignee(
  client: AssignmentQueryClient,
  institutionId: string,
  programmeId: string | null | undefined,
  admissionProgramOfferingId: string | null | undefined,
): Promise<string | null> {
  if (admissionProgramOfferingId) {
    const { data, error } = await client
      .from("admission_lead_assignment_programme_rules")
      .select("assignee_user_id")
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", admissionProgramOfferingId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (error) throw new AppError("INTERNAL_ERROR");
    if (data?.assignee_user_id) return data.assignee_user_id as string;
  }
  if (programmeId) {
    const { data, error } = await client
      .from("admission_lead_assignment_programme_rules")
      .select("assignee_user_id")
      .eq("institution_id", institutionId)
      .eq("programme_id", programmeId)
      .is("admission_program_offering_id", null)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (error) throw new AppError("INTERNAL_ERROR");
    if (data?.assignee_user_id) return data.assignee_user_id as string;
  }
  return null;
}
