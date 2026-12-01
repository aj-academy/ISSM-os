import "server-only";

/**
 * Durable lead-deletion jobs (admission_lead_deletion_jobs).
 *
 * Sync path covers the current MAX_SELECTION (1000) via archive_admission_leads_bulk
 * chunks under the caller's authenticated session. Worker advancement of job rows
 * must not bypass archive_admission_lead authz with unrestricted service-role writes.
 *
 * When MAX_SELECTION rises above SYNC_MAX, enqueue jobs from deleteLeads and extend
 * this module with an authenticated/SECURITY DEFINER job-step RPC that preserves
 * actor identity, institution, REAL/TEST scope, and counsellor isolation.
 */
export async function processLeadDeletionJobs(_options: {
  limit?: number;
} = {}): Promise<{ processed: number }> {
  return { processed: 0 };
}
