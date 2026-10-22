/**
 * Hard block for DEV identity, identity-reset, and demo-seed scripts.
 *
 * ulfpefapjpglqrqbmgxp is production. These scripts must not target it.
 * There is no environment variable or CLI override.
 *
 * Approved production schema changes stay on the separate Session Pooler
 * procedure. They do not pass through this guard.
 */
import { PRODUCTION_PROJECT_REF } from "./isolated-dev-write-target.mjs";

export {
  ISOLATED_DEV_PROJECT_REF,
  PRODUCTION_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
  isolatedDevDatabaseWriteAllowed,
  projectRefsInConnectionTarget,
} from "./isolated-dev-write-target.mjs";

export function assertProductionIdentityWriterRefused(projectRef) {
  if (String(projectRef) !== PRODUCTION_PROJECT_REF) return;
  throw new Error(
    "refused: DEV identity and demo-seed scripts cannot target production project " +
      PRODUCTION_PROJECT_REF +
      ". No override is accepted. Use a non-production Supabase project. " +
      "Approved production migrations use the separate Session Pooler procedure.",
  );
}

/** @deprecated Use assertProductionIdentityWriterRefused. Still hard-refuses production. */
export function assertProductionMigrationWriterRefused(projectRef) {
  assertProductionIdentityWriterRefused(projectRef);
}
