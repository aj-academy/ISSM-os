export function nameOf(value: unknown, fallback = "—") {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name ?? fallback);
  }
  return fallback;
}
