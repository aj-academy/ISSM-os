/**
 * Fail closed before any Management API migration write to the known production project.
 *
 * Identity provision, identity reset, demo seed, and remote migration apply scripts
 * historically treated ulfpefapjpglqrqbmgxp as the allowed "DEV" project. That project
 * is production. A URL check that requires the production ref therefore does not
 * protect production.
 *
 * Break-glass (explicit, never a default):
 *   ISSM_ALLOW_PRODUCTION_MIGRATION_WRITER=I_UNDERSTAND_THIS_IS_PRODUCTION
 *   and CLI flag --allow-production-project
 */
export const PRODUCTION_PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const BREAK_GLASS = "I_UNDERSTAND_THIS_IS_PRODUCTION";

export function assertProductionMigrationWriterRefused(projectRef, argv = process.argv) {
  if (String(projectRef) !== PRODUCTION_PROJECT_REF) return;
  const allowed =
    process.env.ISSM_ALLOW_PRODUCTION_MIGRATION_WRITER === BREAK_GLASS &&
    argv.includes("--allow-production-project");
  if (allowed) {
    console.error(
      "warning=PRODUCTION_MIGRATION_WRITER_BREAK_GLASS project=" + PRODUCTION_PROJECT_REF,
    );
    return;
  }
  throw new Error(
    "refused: this script would record a migration on production project " +
      PRODUCTION_PROJECT_REF +
      ". Identity, seed, and remote migration writers are blocked. " +
      "Point them at a non-production project. Break-glass requires " +
      "ISSM_ALLOW_PRODUCTION_MIGRATION_WRITER=" +
      BREAK_GLASS +
      " and --allow-production-project.",
  );
}
