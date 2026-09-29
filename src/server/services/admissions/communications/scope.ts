import "server-only";

import { createServiceRoleClient } from "@/server/db/service-role-client";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

export type InstitutionReferences = {
  leadId: string | null;
  applicationId: string | null;
};

export type InstitutionUser = { id: string; email: string | null; full_name: string | null };

/**
 * Communications run with the service role, so RLS does not scope reads.
 * Every lead / application / applicant / user id taken from a job, event
 * payload or form must be proven to belong to the owning institution first.
 */
export async function verifyInstitutionReferences(
  service: ServiceClient,
  institutionId: string,
  refs: { leadId?: string | null; applicationId?: string | null },
): Promise<InstitutionReferences | null> {
  const leadId = refs.leadId || null;
  const applicationId = refs.applicationId || null;
  if (leadId) {
    const { data } = await service
      .from("admission_leads")
      .select("id")
      .eq("id", leadId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!data) return null;
  }
  if (applicationId) {
    const { data } = await service
      .from("admission_applications")
      .select("id")
      .eq("id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!data) return null;
  }
  return { leadId, applicationId };
}

export async function loadInstitutionApplicant(
  service: ServiceClient,
  institutionId: string,
  applicantId: string,
) {
  const { data } = await service
    .from("admission_applicants")
    .select("id, first_name, last_name, mobile, email")
    .eq("id", applicantId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return (data as {
    id: string;
    first_name: string | null;
    last_name: string | null;
    mobile: string | null;
    email: string | null;
  } | null) ?? null;
}

export async function loadInstitutionUser(
  service: ServiceClient,
  institutionId: string,
  userId: string,
): Promise<InstitutionUser | null> {
  const { data } = await service
    .from("users")
    .select("id, email, full_name")
    .eq("id", userId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return (data as InstitutionUser | null) ?? null;
}

/** Id segment of `lead:<id>:…`, `applicant:<id>:…`, `counsellor:<id>`. */
export function recipientKeyId(recipientKey: string, prefix: "lead" | "applicant" | "counsellor") {
  if (!recipientKey.startsWith(`${prefix}:`)) return null;
  const id = recipientKey.split(":")[1]?.trim();
  return id || null;
}
