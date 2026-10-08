const UNSAFE_SCHEMES = ["javascript:", "data:", "file:", "vbscript:", "blob:"];

export function normalizeCompanyApplicationUrl(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? "").trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function validateCompanyApplicationUrl(raw: string | null | undefined): {
  ok: true;
  url: string;
} | { ok: false; message: string } {
  const url = normalizeCompanyApplicationUrl(raw);
  if (!url) {
    return { ok: false, message: "Enter the company application form URL." };
  }
  const lower = url.toLowerCase();
  for (const scheme of UNSAFE_SCHEMES) {
    if (lower.startsWith(scheme)) {
      return { ok: false, message: "Enter an http or https company form URL." };
    }
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, message: "Enter a valid company application form URL." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, message: "Enter an http or https company form URL." };
  }
  return { ok: true, url: parsed.toString() };
}
