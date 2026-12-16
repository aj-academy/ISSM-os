/**
 * PostgreSQL statement_timeout (SQLSTATE 57014).
 * A cancelled statement must not be retried or replaced by a second full scan.
 */

type TimeoutLike = { code?: string | null; message?: string | null };

function timeoutFields(error: unknown): TimeoutLike {
  if (!error || typeof error !== "object") return {};
  const record = error as TimeoutLike;
  return { code: record.code ?? null, message: record.message ?? null };
}

export function isStatementTimeoutError(
  error: unknown,
): error is { code?: string | null; message?: string | null } {
  const { code, message } = timeoutFields(error);
  return (
    code === "57014" ||
    /canceling statement due to statement timeout/i.test(`${code ?? ""} ${message ?? ""}`)
  );
}

/** Network and gateway failures only. Statement timeouts are excluded. */
export function shouldRetryTransientRead(error: unknown): boolean {
  if (isStatementTimeoutError(error)) return false;
  const { code, message } = timeoutFields(error);
  return /fetch failed|ECONNRESET|503|502|429|PGRST301/i.test(`${code ?? ""} ${message ?? ""}`);
}
