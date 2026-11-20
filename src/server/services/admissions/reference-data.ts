import "server-only";

import { cache } from "react";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AdmissionCycle, AdmissionIntake } from "@/types/admissions";

export type CachedAdmissionCycle = AdmissionCycle;
export type CachedAdmissionIntake = AdmissionIntake;
export type CachedProgramme = { id: string; code: string; name: string };
export type CachedStaffMembership = {
  user_id: string;
  users: { full_name: string } | { full_name: string }[] | null;
};
export type CachedLeadSource = {
  id: string;
  code: string;
  name: string;
  category: string;
};

/**
 * Request-memoized reference data lookups using React `cache()`.
 * Dedupes repeated queries for cycles, intakes, programmes, staff, and sources
 * within a single RSC/server action request lifecycle, eliminating redundant round-trips.
 */
export const getInstitutionAdmissionCycles = cache(
  async (institutionId: string): Promise<CachedAdmissionCycle[]> => {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("admission_cycles")
      .select(
        "id, institution_id, code, name, academic_year_label, starts_on, ends_on, status, created_at, updated_at, created_by, updated_by",
      )
      .eq("institution_id", institutionId)
      .neq("status", "ARCHIVED")
      .order("starts_on", { ascending: false });
    if (error) {
      throw error;
    }
    return (data ?? []) as CachedAdmissionCycle[];
  },
);

export const getInstitutionAdmissionIntakes = cache(
  async (institutionId: string): Promise<CachedAdmissionIntake[]> => {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("admission_intakes")
      .select(
        "id, institution_id, admission_cycle_id, code, name, starts_on, ends_on, status, created_at, updated_at, created_by, updated_by",
      )
      .eq("institution_id", institutionId)
      .neq("status", "ARCHIVED")
      .order("starts_on", { ascending: false });
    if (error) {
      throw error;
    }
    return (data ?? []) as CachedAdmissionIntake[];
  },
);

export const getInstitutionProgrammes = cache(
  async (institutionId: string): Promise<CachedProgramme[]> => {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("programmes")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("code");
    if (error) {
      throw error;
    }
    return (data ?? []) as CachedProgramme[];
  },
);

export const getInstitutionStaffMemberships = cache(
  async (institutionId: string): Promise<CachedStaffMembership[]> => {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("admissions_staff_memberships")
      .select("user_id, users!admissions_staff_memberships_user_id_fkey(full_name)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE");
    if (error) {
      throw error;
    }
    return (data ?? []) as CachedStaffMembership[];
  },
);

export const getInstitutionLeadSources = cache(
  async (institutionId: string): Promise<CachedLeadSource[]> => {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("admission_lead_sources")
      .select("id, code, name, category")
      .eq("institution_id", institutionId)
      .eq("is_active", true)
      .order("name");
    if (error) {
      throw error;
    }
    return (data ?? []) as CachedLeadSource[];
  },
);
