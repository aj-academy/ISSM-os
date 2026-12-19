/**
 * Shared Lead Desk deletion selection / batch bounds.
 * Keep frontend validation, server parse, and DB RPC caps aligned.
 */
export const ADMISSION_LEAD_DELETE_MAX_SELECTION = 1000;
/** Max IDs accepted by archive_admission_leads_bulk in one DB call. */
export const ADMISSION_LEAD_DELETE_RPC_CHUNK = 250;
/** Sync path processes up to this many IDs in one server action (chunked RPCs). */
export const ADMISSION_LEAD_DELETE_SYNC_MAX = 1000;
/** Larger selections enqueue a durable job and return quickly. */
export const ADMISSION_LEAD_DELETE_JOB_THRESHOLD = 1000;

export function admissionLeadDeleteSelectionLimitMessage(max = ADMISSION_LEAD_DELETE_MAX_SELECTION) {
  return `You can delete at most ${max} leads in one operation. Reduce the selection and try again.`;
}
