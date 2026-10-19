import "server-only";

import pg from "pg";
import { AppError } from "@/lib/errors/app-error";
import { getServerEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";

/**
 * Least-privilege DB role that holds EXECUTE on Gate B mutating RPCs.
 * NOLOGIN in migration; assumed only via SET LOCAL ROLE from a locked-down server login.
 */
export const DOCUMENT_RECOVERY_EXECUTOR_ROLE = "issm_document_recovery_executor";

/** Server-only connection string for the Gate B executor path. Never NEXT_PUBLIC_. */
export const DOCUMENT_RECOVERY_DATABASE_URL_ENV = "ISSM_DOCUMENT_RECOVERY_DATABASE_URL";

type RpcErrorShape = { message: string; code?: string };

function assertActorUserId(actorUserId: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      actorUserId,
    )
  ) {
    throw new AppError("INTERNAL_ERROR");
  }
}

/**
 * True when a dedicated executor database URL is configured.
 * Absence keeps mutations unavailable even if the app feature flag is true.
 */
export function isDocumentRecoveryExecutorConfigured(): boolean {
  return getServerEnv().ISSM_DOCUMENT_RECOVERY_DATABASE_URL.trim().length > 0;
}

function requireExecutorDatabaseUrl(): string {
  const url = getServerEnv().ISSM_DOCUMENT_RECOVERY_DATABASE_URL.trim();
  if (!url) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Document recovery executor is not configured on this server.",
    );
  }
  return url;
}

/**
 * Runs a mutating document-recovery SQL call as `issm_document_recovery_executor`
 * with the caller's JWT `sub` so SECURITY DEFINER RPCs still see `auth.uid()`.
 *
 * Does not use PostgREST `authenticated` or `service_role` EXECUTE.
 * Dual control remains: app flag (caller) + DB latch (RPC assert).
 */
export async function withDocumentRecoveryExecutor<T>(
  actorUserId: string,
  run: (client: pg.Client) => Promise<T>,
): Promise<T> {
  assertActorUserId(actorUserId);
  const connectionString = requireExecutorDatabaseUrl();
  const client = new pg.Client({
    connectionString,
    ssl: /localhost|127\.0\.0\.1/i.test(connectionString)
      ? undefined
      : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15_000,
  });

  await client.connect();
  try {
    await client.query("begin");
    try {
      await client.query("set local statement_timeout = '60s'");
      // Membership must be granted by ops: GRANT issm_document_recovery_executor TO <login>;
      // Role name is a fixed constant; escapeIdentifier keeps SET ROLE identifier-safe.
      await client.query(
        `set local role ${client.escapeIdentifier(DOCUMENT_RECOVERY_EXECUTOR_ROLE)}`,
      );
      // Third set_config arg `true` => transaction-local GUC (cleared on commit/rollback).
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [actorUserId]);
      await client.query(`select set_config('request.jwt.claim.role', $1, true)`, ["authenticated"]);
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: actorUserId, role: "authenticated" }),
      ]);

      const result = await run(client);
      await client.query("commit");
      return result;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        /* ignore rollback errors */
      }
      throw error;
    }
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Executes `select * from <fn>(...)` and returns a PostgREST-shaped `{ data, error }`
 * so existing `throwRpcError` / `unwrapRow` paths stay unchanged.
 */
export async function callDocumentRecoveryRpc(
  actorUserId: string,
  sql: string,
  params: unknown[],
): Promise<{ data: Record<string, unknown> | null; error: RpcErrorShape | null }> {
  try {
    const rows = await withDocumentRecoveryExecutor(actorUserId, async (client) => {
      const { rows: result } = await client.query<Record<string, unknown>>(sql, params);
      return result;
    });
    return { data: rows[0] ?? null, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code ?? "")
        : undefined;

    if (
      /permission denied|must be member of role|role .* does not exist/i.test(message) ||
      code === "42501" ||
      code === "0P000"
    ) {
      logger.error("Document recovery executor privilege failure", { code: code ?? "UNKNOWN" });
      return {
        data: null,
        error: {
          message: "DATA_PROTECTION_FORBIDDEN: document recovery executor unavailable",
          code,
        },
      };
    }

    return { data: null, error: { message, code } };
  }
}
