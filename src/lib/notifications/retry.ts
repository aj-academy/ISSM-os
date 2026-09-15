const BACKOFF_MINUTES = [1, 5, 30, 120];

export function isRetryableProviderError(code: string | number | null | undefined) {
  const value = String(code ?? "");
  if (value === "429") return true;
  if (/^5\d\d$/.test(value)) return true;
  if (value === "NETWORK") return true;
  return false;
}

export function isPermanentProviderError(code: string | number | null | undefined) {
  const value = String(code ?? "");
  if (value === "400" || value === "401" || value === "403" || value === "404" || value === "422") {
    return true;
  }
  if (value === "INVALID_RECIPIENT" || value === "HARD_BOUNCE") {
    return true;
  }
  return false;
}

export function nextAttemptAt(attemptCount: number, from = new Date()) {
  const minutes = BACKOFF_MINUTES[Math.min(attemptCount - 1, BACKOFF_MINUTES.length - 1)] ?? 120;
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

export function shouldGiveUp(attemptCount: number, maxAttempts: number, code: string | number | null | undefined) {
  if (isPermanentProviderError(code)) return true;
  return attemptCount >= maxAttempts;
}

export function sanitizeProviderError(message: string | null | undefined) {
  const raw = (message ?? "Email delivery failed.").replace(/\s+/g, " ").trim();
  return raw.slice(0, 180);
}
