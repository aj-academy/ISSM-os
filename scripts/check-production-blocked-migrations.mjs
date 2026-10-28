/**
 * Offline preflight for operators before any production migration command.
 * Refuses when the confirmed target is production and a blocked historical-
 * equivalence version is in scope. Unspecified / DEV / QA targets pass.
 *
 * Usage:
 *   node scripts/check-production-blocked-migrations.mjs
 *   node scripts/check-production-blocked-migrations.mjs <file.sql> [...]
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import {
  assertProductionBlockedMigrationsRefused,
  isProductionMigrationTarget,
  PRODUCTION_BLOCKED_MIGRATION_VERSIONS,
} from "./lib/refuse-production-blocked-migrations.mjs";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const versions =
  args.length > 0
    ? args
    : readdirSync(path.join(ROOT, "supabase", "migrations"))
        .filter((name) => name.endsWith(".sql"))
        .filter((name) =>
          PRODUCTION_BLOCKED_MIGRATION_VERSIONS.some((version) => name.startsWith(version)),
        );

const projectRef = String(process.env.ISSM_SQL_PROJECT_REF || "").trim();
const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || "";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";

if (!isProductionMigrationTarget({ projectRef, databaseUrl, supabaseUrl })) {
  console.log(
    `status=OK target=${projectRef || "non-production"} blocked_in_scope=${versions.join(",") || "(none)"} production_refused=false`,
  );
  process.exit(0);
}

try {
  assertProductionBlockedMigrationsRefused({
    projectRef,
    databaseUrl,
    supabaseUrl,
    versions,
  });
  console.log(
    `status=OK target=${projectRef || "production"} blocked_in_scope=${versions.join(",") || "(none)"} production_refused=false`,
  );
} catch (error) {
  console.error(String(error?.message || error));
  process.exit(1);
}
