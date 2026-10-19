/**
 * PostgreSQL logical backup adapter (Phase 6A).
 *
 * Designed for GitHub Actions / dedicated worker hosts — not Vercel request handlers.
 * Does not connect to production from the Next.js app path.
 *
 * Coverage: application schema/tables + migration history when dump includes them.
 * Auth metadata: PARTIAL. Platform secrets / Edge Functions: UNSUPPORTED.
 */

export type DatabaseBackupAdapterResult =
  | {
      code: "OK";
      bytes: Buffer;
      format: "custom" | "plain" | "directory-tar";
      includedSchemas: string[];
      notes: string[];
    }
  | { code: "NOT_CONFIGURED"; message: string }
  | { code: "FAILED"; message: string };

export interface DatabaseBackupAdapter {
  isConfigured(): boolean;
  createLogicalDump(input: {
    jobId: string;
    /** Must never be a production URL in Phase 6A automated runs without owner auth. */
    databaseUrl: string | null;
  }): Promise<DatabaseBackupAdapterResult>;
}

export function createDatabaseBackupAdapter(): DatabaseBackupAdapter {
  const dumpBin = (process.env.ISSM_BACKUP_PG_DUMP_PATH ?? "").trim();
  const allowUrl = (process.env.ISSM_BACKUP_DATABASE_URL ?? "").trim();

  return {
    isConfigured: () => Boolean(dumpBin && allowUrl),
    async createLogicalDump(input) {
      if (!dumpBin || !allowUrl) {
        return {
          code: "NOT_CONFIGURED",
          message:
            "Database backup adapter requires ISSM_BACKUP_PG_DUMP_PATH and ISSM_BACKUP_DATABASE_URL.",
        };
      }
      if (!input.databaseUrl || input.databaseUrl !== allowUrl) {
        return {
          code: "FAILED",
          message: "Database URL mismatch — refusing dump (fail closed).",
        };
      }
      // Phase 6A: adapter contract only. Actual pg_dump spawn is Phase 6B worker activation.
      // Keeping spawn out of the Next.js bundle avoids accidental production dumps.
      return {
        code: "NOT_CONFIGURED",
        message:
          "pg_dump execution is reserved for the dedicated backup worker (Phase 6B). Adapter is ready but inactive.",
      };
    },
  };
}

/** In-memory stub for unit tests — never used against production. */
export function createSyntheticDatabaseBackupAdapter(
  payload: Buffer,
): DatabaseBackupAdapter {
  return {
    isConfigured: () => true,
    async createLogicalDump() {
      return {
        code: "OK",
        bytes: payload,
        format: "plain",
        includedSchemas: ["public"],
        notes: ["Synthetic dump for isolated tests only."],
      };
    },
  };
}
