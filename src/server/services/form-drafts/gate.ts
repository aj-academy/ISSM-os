import "server-only";

import { getServerEnv } from "@/lib/env/server";

/**
 * Shared form-draft persistence is default-OFF until:
 * 1. Migration is approved and applied on a disposable DB, then QA
 * 2. ISSM_FORM_DRAFTS_ENABLED=true on the target environment
 */
export function isFormDraftsEnabled() {
  return getServerEnv().ISSM_FORM_DRAFTS_ENABLED.trim().toLowerCase() === "true";
}
