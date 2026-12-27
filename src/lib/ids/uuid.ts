const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True only for a canonical 8-4-4-4-12 hex UUID. Blank and malformed values fail. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

/** Returns a trimmed UUID or null. Never coerces blank strings into query values. */
export function parseUuid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export function parseUuidList(values: readonly unknown[]): string[] {
  const ids: string[] = [];
  for (const value of values) {
    const id = parseUuid(value);
    if (id) ids.push(id);
  }
  return ids;
}
