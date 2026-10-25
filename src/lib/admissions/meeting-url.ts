const UNSAFE_SCHEME = /^(javascript|data|file|vbscript|blob):/i;

/** True only for a normal https URL with a hostname and no embedded credentials. */
export function isSafeHttpsMeetingUrl(raw: string | null | undefined) {
  const value = String(raw ?? "").trim();
  if (!value || UNSAFE_SCHEME.test(value) || /\s/.test(value)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (!parsed.hostname) return false;
  if (parsed.username || parsed.password) return false;
  return true;
}
