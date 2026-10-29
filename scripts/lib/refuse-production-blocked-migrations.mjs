/**
 * Fail-closed guard: refuse production execution of migration versions whose
 * intended effects are already present under earlier production history.
 *
 * Do not mark these versions applied. Do not rewrite the production ledger.
 * There is no environment-variable override.
 */
export const PRODUCTION_PROJECT_REF = "ulfpefapjpglqrqbmgxp";

/** Versions that must never run against production (historical equivalence). */
export const PRODUCTION_BLOCKED_MIGRATION_VERSIONS = Object.freeze([
  "20261026120000",
  "20261030170000",
  "20261030180000",
  "20261031120000",
]);

export const PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE = Object.freeze({
  "20261026120000": {
    name: "academic_attendance_class_teacher_twice_daily",
    priorLedgerVersion: "20261029052832",
    priorEffect:
      "PR #261 Phase 3 applied this reviewed SQL via Management API. Production ledger records version 20261029052832 with name 20261026120000_academic_attendance_class_teacher_twice_daily. Unwrapped statements LF-SHA-256 matches the repository file (77f83b2d2aa53a37ef943f1565d404b03ddd6c67608e33875dd1ab43d3c440ce). Schema effects (class_teacher_assignment_id, protect_identity, twice_daily index) are present. Do not re-execute and do not rewrite the ledger version.",
  },
  "20261031120000": {
    name: "academic_attendance_class_teacher_select_scope",
    priorLedgerVersion: "20261029054456",
    priorEffect:
      "PR #261 Phase 3 applied this reviewed SQL via Management API. Production ledger records version 20261029054456 with name 20261031120000_academic_attendance_class_teacher_select_scope. Unwrapped statements LF-SHA-256 matches the repository file (f1969c749cb3a7f99ada26b9df889072cbf9e37c543939275bdb950707ceeb60). Schema effects (class_teacher_section_in_coordinator_scope, section_class_teacher_assignments_select) are present. Do not re-execute and do not rewrite the ledger version.",
  },
  "20261030170000": {
    name: "placement_opportunity_list_read_only",
    priorLedgerVersion: null,
    priorEffect:
      "Production already exposes read-only public.placement_current_student_identity_id() (STABLE, lookup-only), plus public.placement_own_journey_identity_state() and public.ensure_own_placement_journey_identity(). Replaying this file would recreate objects that already match the reviewed SQL intent.",
  },
  "20261030180000": {
    name: "admissions_intake_service_role_grants",
    priorLedgerVersion: "20261030130000",
    priorEffect:
      "Production ledger already records admissions_intake_service_role_grants as 20261030130000. service_role already has EXECUTE on admissions_intake_resolve_and_create_lead(...), SELECT/UPDATE on admission_leads, and SELECT on admission_lead_sources.",
  },
});

export function migrationVersionFromName(value) {
  const base = String(value ?? "")
    .split(/[\\/]/)
    .pop();
  const match = /^(\d{14})/.exec(base || "");
  return match ? match[1] : "";
}

export function normalizeMigrationVersions(versions) {
  const out = [];
  for (const value of versions ?? []) {
    const version = migrationVersionFromName(value);
    if (version) out.push(version);
  }
  return [...new Set(out)];
}

export function isProductionMigrationTarget({ projectRef, databaseUrl, supabaseUrl } = {}) {
  const haystack = [projectRef, databaseUrl, supabaseUrl]
    .map((value) => String(value ?? "").toLowerCase())
    .join(" ");
  return haystack.includes(PRODUCTION_PROJECT_REF);
}

export function findProductionBlockedMigrationVersions(versions) {
  const set = new Set(PRODUCTION_BLOCKED_MIGRATION_VERSIONS);
  return normalizeMigrationVersions(versions).filter((version) => set.has(version));
}

/**
 * Refuse when the target is production and any blocked version is in scope.
 * Non-production targets (DEV/QA) are allowed so those workflows stay functional.
 */
export function assertProductionBlockedMigrationsRefused({
  projectRef,
  databaseUrl,
  supabaseUrl,
  versions,
} = {}) {
  if (!isProductionMigrationTarget({ projectRef, databaseUrl, supabaseUrl })) return;
  const blocked = findProductionBlockedMigrationVersions(versions);
  if (blocked.length === 0) return;

  const details = blocked
    .map((version) => {
      const meta = PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE[version];
      const prior = meta?.priorLedgerVersion
        ? `prior ledger ${meta.priorLedgerVersion}`
        : "prior production objects (no matching ledger row)";
      return `${version} (${meta?.name || "unknown"}; ${prior})`;
    })
    .join("; ");

  throw new Error(
    "refused: production project " +
      PRODUCTION_PROJECT_REF +
      " must not execute migration version(s) " +
      details +
      ". Intended effects are already present under previous production history. " +
      "Do not apply, repair, or insert these versions into the production ledger. " +
      "No override is accepted. DEV/QA migration workflows remain allowed.",
  );
}
