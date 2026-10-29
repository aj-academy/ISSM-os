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

/** Project ref from a bare ref or a https://<ref>.supabase.co URL. Empty when it cannot be proven. */
export function projectRefFromSupabaseUrl(value) {
  const text = String(value ?? "").trim();
  if (/^[a-z0-9]{20}$/i.test(text)) return text.toLowerCase();
  const match = text.match(/https?:\/\/([a-z0-9]{20})\.supabase\.co/i);
  return match ? match[1].toLowerCase() : "";
}

/**
 * Fail closed for communication test migrations, fake-SMTP runs and DEV writes.
 * Missing target, production ref, and any URL containing the production ref are refused.
 * There is no environment variable or CLI override.
 */
export function assertCommunicationTestTargetRefused(target) {
  const text = String(target ?? "");
  if (text.toLowerCase().includes(PRODUCTION_PROJECT_REF)) {
    throw new Error(
      "refused: communication test migrations and writes cannot target production project " +
        PRODUCTION_PROJECT_REF +
        ". No override is accepted.",
    );
  }
  const ref = projectRefFromSupabaseUrl(text);
  if (!ref || ref === PRODUCTION_PROJECT_REF) {
    throw new Error(
      "refused: communication tests require an explicit non-production Supabase project. " +
        "Production project " +
        PRODUCTION_PROJECT_REF +
        " is refused. No override is accepted.",
    );
  }
}
