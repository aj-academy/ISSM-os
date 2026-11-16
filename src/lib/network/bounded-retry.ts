export type BoundedRetryOptions = {
  /** Max attempts including the first try. */
  attempts?: number;
  /** Base delay in ms; doubles each retry. */
  baseDelayMs?: number;
  /** Optional abort / cancellation. */
  signal?: AbortSignal;
  /** Return true to retry this failure. Writes must opt in carefully. */
  shouldRetry?: (error: unknown, attempt: number) => boolean;
};

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new Error("aborted"));
      },
      { once: true },
    );
  });
}

/**
 * Bounded exponential backoff for idempotent reads.
 * Do not use for irreversible writes unless the caller guarantees idempotency.
 */
export async function withBoundedRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: BoundedRetryOptions = {},
): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 250);
  const shouldRetry =
    options.shouldRetry ??
    ((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      return /network|timeout|fetch failed|ECONNRESET|503|502|429/i.test(message);
    });

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !shouldRetry(error, attempt)) throw error;
      await sleep(baseDelayMs * 2 ** (attempt - 1), options.signal);
    }
  }
  throw lastError;
}
