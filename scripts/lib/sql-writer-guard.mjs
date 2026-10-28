/**
 * Fail closed before a SQL write reaches the network.
 * Development, QA, and demo writes cannot target production.
 * No environment flag overrides that refusal.
 *
 * A production migration is a separate workflow and is not executed here.
 * It requires the project ref, an exact confirmation, CONFIRM_PRODUCTION_MIGRATION
 * equal to that same ref, mode apply-one, and a filename in
 * scripts/production-migration-allowlist.txt.
 * Bulk apply is always refused.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { PRODUCTION_PROJECT_REF, QA_PROJECT_REF } from "./production-identity-guard.mjs";
import { assertProductionBlockedMigrationsRefused } from "./refuse-production-blocked-migrations.mjs";

export { PRODUCTION_PROJECT_REF, QA_PROJECT_REF };
export {
  PRODUCTION_BLOCKED_MIGRATION_VERSIONS,
  PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE,
  assertProductionBlockedMigrationsRefused,
} from "./refuse-production-blocked-migrations.mjs";

export const READ_ONLY_SQL_MODES = new Set([
  "list",
  "rls",
  "policies",
  "fixtures",
  "advisors",
  "secdef",
  "users",
  "authcols",
  "tables",
  "constraints",
]);

const BYPASS_FLAGS = [
  "ALLOW_PRODUCTION",
  "ALLOW_PRODUCTION_WRITE",
  "ISSM_ALLOW_PRODUCTION",
  "ISSM_ALLOW_DEV_PROVISION",
  "SKIP_SQL_GUARD",
  "FORCE_PRODUCTION",
  "CONFIRM_PRODUCTION",
];

export function assertNoSqlWriterBypass(env = {}) {
  for (const flag of BYPASS_FLAGS) {
    if (String(env[flag] ?? "").trim() !== "") {
      throw new Error("refused: SQL writer bypass flags are not accepted");
    }
  }
}

export function readProductionMigrationAllowlist(root) {
  const file = path.join(root, "scripts", "production-migration-allowlist.txt");
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter((line) => line.endsWith(".sql"));
}

function normalizedRef(value) {
  return String(value ?? "").trim().toLowerCase();
}

function refsIn(value) {
  const text = String(value ?? "").toLowerCase();
  const found = new Set();
  if (text.includes(PRODUCTION_PROJECT_REF)) found.add(PRODUCTION_PROJECT_REF);
  if (text.includes(QA_PROJECT_REF)) found.add(QA_PROJECT_REF);
  return found;
}

export function evaluateSqlOperation(input = {}) {
  const ref = normalizedRef(input.projectRef);
  const confirmation = normalizedRef(input.confirmation);
  const mode = String(input.mode ?? "").trim();
  if (!/^[a-z0-9]{20}$/.test(ref)) {
    throw new Error("refused: explicit Supabase project ref is required before any database call");
  }
  if (confirmation !== ref) {
    throw new Error("refused: project confirmation must exactly match the target project ref");
  }
  for (const target of input.targets ?? []) {
    if (!String(target ?? "").trim()) continue;
    const seen = refsIn(target);
    if (seen.size === 0) continue;
    if (!seen.has(ref) || seen.size > 1) {
      throw new Error("refused: project alias does not match the confirmed project ref");
    }
  }
  if (READ_ONLY_SQL_MODES.has(mode)) {
    return { projectRef: ref, access: "read" };
  }
  if (mode === "apply") {
    throw new Error("refused: pending migrations are not applied automatically");
  }
  if (mode === "demo-write") {
    if (ref === PRODUCTION_PROJECT_REF) {
      throw new Error(
        "refused: demo scope writes cannot target production project " + PRODUCTION_PROJECT_REF,
      );
    }
    return { projectRef: ref, access: "non-production-write" };
  }
  if (mode !== "apply-one" && mode !== "reload") {
    throw new Error("refused: unknown SQL operation");
  }
  if (ref !== PRODUCTION_PROJECT_REF) {
    return { projectRef: ref, access: "non-production-write" };
  }
  if (mode === "reload") {
    throw new Error("refused: production schema reload is not a reviewed migration");
  }
  if (normalizedRef(input.productionApproval) !== PRODUCTION_PROJECT_REF) {
    throw new Error("refused: production migration approval missing");
  }
  const allowed = new Set(input.allowlist ?? []);
  const names = input.migrationNames ?? [];
  if (names.length === 0 || names.some((name) => !allowed.has(String(name)))) {
    throw new Error("refused: production migration is not on the reviewed allowlist");
  }
  // Historical-equivalence versions must never execute on production, even if
  // mistakenly added to the allowlist. DEV/QA apply-one is allowed above.
  assertProductionBlockedMigrationsRefused({
    projectRef: ref,
    versions: names,
  });
  return { projectRef: ref, access: "production-migration" };
}

export function resolveSqlTarget(env, { mode, migrationNames = [], root }) {
  assertNoSqlWriterBypass(env);
  return evaluateSqlOperation({
    projectRef: env.ISSM_SQL_PROJECT_REF,
    confirmation: env.ISSM_SQL_PROJECT_CONFIRMATION,
    mode,
    migrationNames,
    productionApproval: env.CONFIRM_PRODUCTION_MIGRATION,
    allowlist: readProductionMigrationAllowlist(root),
    targets: [
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.SUPABASE_URL,
      env.DATABASE_URL,
      env.ISSM_QA_DATABASE_URL,
    ],
  });
}
