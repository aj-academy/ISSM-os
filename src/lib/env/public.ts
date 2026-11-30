import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().optional().default(""),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().optional().default(""),
  NEXT_PUBLIC_APP_URL: z.string().optional().default("http://localhost:3000"),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

/** Exact QA Supabase host used only for boolean diagnostics (never logged as a secret). */
export const QA_SUPABASE_HOST = "wfjfqrhrvfxhtehipnwv.supabase.co";

type PublicEnvKey =
  | "NEXT_PUBLIC_SUPABASE_URL"
  | "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
  | "NEXT_PUBLIC_APP_URL";

/**
 * Normalize dashboard-pasted values (trim + strip a single wrapping quote pair).
 * Does not alter valid keys/URLs beyond whitespace/quote cleanup.
 */
export function normalizePublicEnvValue(raw: string | undefined | null): string {
  let value = String(raw ?? "").trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

/**
 * Read a NEXT_PUBLIC_ value for auth/config checks.
 *
 * Next.js inlines `process.env.NEXT_PUBLIC_*` at build time. If a Preview build
 * somehow froze an empty inline, server code would keep failing even after the
 * Vercel dashboard shows correct Preview env. On the server we therefore also
 * perform a dynamic `process.env[key]` read (not inlined) so Vercel runtime
 * Preview env can satisfy login without renaming variables.
 *
 * Browser bundles still rely on build-time inlining of the static access path.
 */
export function readPublicEnvValue(key: PublicEnvKey): string {
  let direct = "";
  switch (key) {
    case "NEXT_PUBLIC_SUPABASE_URL":
      direct = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
      break;
    case "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY":
      direct = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
      break;
    case "NEXT_PUBLIC_APP_URL":
      direct = process.env.NEXT_PUBLIC_APP_URL ?? "";
      break;
    default:
      direct = "";
  }

  const normalized = normalizePublicEnvValue(direct);
  if (normalized) return normalized;

  // Server-only runtime fallback (dynamic key — not build-inlined).
  if (typeof window === "undefined") {
    return normalizePublicEnvValue(process.env[key]);
  }
  return "";
}

export function getPublicEnv(): PublicEnv {
  const parsed = publicEnvSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: readPublicEnvValue("NEXT_PUBLIC_SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: readPublicEnvValue(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    ),
    NEXT_PUBLIC_APP_URL:
      readPublicEnvValue("NEXT_PUBLIC_APP_URL") || "http://localhost:3000",
  });
  return parsed;
}

export function isPublicSupabaseConfigured(): boolean {
  const env = getPublicEnv();
  return (
    env.NEXT_PUBLIC_SUPABASE_URL.startsWith("https://") &&
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.length > 0
  );
}

/**
 * Boolean-only auth configuration probe for temporary Preview diagnostics.
 * Never include raw URL/key material beyond hostname equality flags.
 */
export function getPublicSupabaseConfigDiagnostics() {
  const url = readPublicEnvValue("NEXT_PUBLIC_SUPABASE_URL");
  const key = readPublicEnvValue("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  let hostname = "";
  try {
    hostname = url ? new URL(url).hostname : "";
  } catch {
    hostname = "";
  }
  const configured =
    url.startsWith("https://") && key.length > 0;
  return {
    qaUrlPresent: url.length > 0,
    urlHasHttps: url.startsWith("https://"),
    urlMatchesQaHost: hostname === QA_SUPABASE_HOST,
    publishableKeyPresent: key.length > 0,
    configurationCheckResult: configured,
    vercelPreviewEnv: process.env.VERCEL_ENV === "preview",
  };
}

export const PUBLIC_ENV_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_APP_URL",
] as const;

export const SERVER_ONLY_ENV_KEYS = [
  "SUPABASE_SECRET_KEY",
  "EMAIL_PROVIDER",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "CRON_SECRET",
  "RESEND_WEBHOOK_SECRET",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST",
  "ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST",
  "ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE",
  "ISSM_DOCUMENT_RECOVERY_ENABLED",
  "ISSM_DOCUMENT_RECOVERY_DATABASE_URL",
  "ISSM_RETENTION_GOVERNANCE_ENABLED",
  "ISSM_DR_CENTER_ENABLED",
  // Backup secret *names* live in server-only keystore / scan script — never list them
  // here: this module is imported by client components and would fail AUTH-F10.
  "ISSM_BACKUP_SCHEDULE_ENABLED",
  "ISSM_BACKUP_WORKER_ENABLED",
  "ISSM_BACKUP_OFFSITE_PROVIDER",
  "ISSM_BACKUP_S3_MULTIPART_ENABLED",
  "ISSM_BACKUP_TARGET_RPO_HOURS",
  "ISSM_BACKUP_TARGET_RTO_HOURS",
  "ISSM_NOTIFICATIONS_ENABLED",
  "ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY",
  "ISSM_WEB_PUSH_ENABLED",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
] as const;
