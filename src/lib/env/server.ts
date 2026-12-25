import "server-only";

import { z } from "zod";
import { matchesCronBearer } from "@/lib/env/cron-auth";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";

const serverEnvSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().optional().default(""),
  EMAIL_PROVIDER: z.string().optional().default(""),
  RESEND_API_KEY: z.string().optional().default(""),
  EMAIL_FROM: z.string().optional().default(""),
  CRON_SECRET: z.string().optional().default(""),
  RESEND_WEBHOOK_SECRET: z.string().optional().default(""),
  EMAIL_WORKER_BATCH_SIZE: z.string().optional().default("25"),
  ADMISSIONS_SECRETS_ENCRYPTION_KEY: z.string().optional().default(""),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.string().optional().default(""),
  SMTP_SECURE: z.string().optional().default(""),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASSWORD: z.string().optional().default(""),
  /**
   * Optional extra diagnostic QA recipients (exact emails only).
   * Comma/newline separated. Optional label: email|Label
   * Never use wildcards or domain opens. Server-only.
   */
  ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST: z.string().optional().default(""),
  /**
   * Optional WhatsApp diagnostic QA handsets (exact E.164 only).
   * Comma/newline separated. Optional label: +9198…|Lab phone
   * Never use wildcards. Server-only. Empty = diagnostics cannot send.
   */
  ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST: z.string().optional().default(""),
  /**
   * QA-only: when true AND deployment identity is conclusively QA Preview/local,
   * block all non-diagnostic WhatsApp Cloud API sends. Default off.
   * Never activates on Vercel Production. Server-only.
   */
  ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE: z.string().optional().default(""),
  /**
   * QA-only WhatsApp Embedded Signup / coexistence connect. Default off.
   * Production writes remain blocked by deployment isolation gates.
   */
  ADMISSIONS_WHATSAPP_EMBEDDED_SIGNUP_QA_ONLY: z.string().optional().default(""),
  /** Phase 4 document quarantine/restore. Default off; explicit true required. */
  ISSM_DOCUMENT_RECOVERY_ENABLED: z.string().optional().default(""),
  /**
   * Direct Postgres URL for Gate B mutating RPCs (SET ROLE issm_document_recovery_executor).
   * Default empty — mutations stay unavailable. Never expose as NEXT_PUBLIC_*.
   */
  ISSM_DOCUMENT_RECOVERY_DATABASE_URL: z.string().optional().default(""),
  /**
   * Phase 5A retention policies / legal holds / eligibility. Default off;
   * explicit true required. Keeps production UI safe until SQL is applied.
   */
  ISSM_RETENTION_GOVERNANCE_ENABLED: z.string().optional().default(""),
  /**
   * Phase 6A Disaster Recovery Center UI. Default off; explicit true required.
   * Does not enable backup execution by itself.
   */
  ISSM_DR_CENTER_ENABLED: z.string().optional().default(""),
  /**
   * Admissions/CRM notifications master gate + Stage 3A TEST-scope pilot gate + Web Push gate.
   * Master & Push default OFF; ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY defaults fail-closed ON (TEST only).
   * VAPID_PRIVATE_KEY & VAPID_SUBJECT must NEVER be exposed to browser bundles.
   */
  ISSM_NOTIFICATIONS_ENABLED: z.string().optional().default(""),
  ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY: z.string().optional().default(""),
  ISSM_WEB_PUSH_ENABLED: z.string().optional().default(""),
  VAPID_PUBLIC_KEY: z.string().optional().default(""),
  VAPID_PRIVATE_KEY: z.string().optional().default(""),
  VAPID_SUBJECT: z.string().optional().default(""),
});

export type EmailProviderKind = "resend" | "smtp";

export function getServerEnv() {
  return {
    ...getPublicEnv(),
    ...serverEnvSchema.parse({
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
      EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      EMAIL_FROM: process.env.EMAIL_FROM,
      CRON_SECRET: process.env.CRON_SECRET,
      RESEND_WEBHOOK_SECRET: process.env.RESEND_WEBHOOK_SECRET,
      EMAIL_WORKER_BATCH_SIZE: process.env.EMAIL_WORKER_BATCH_SIZE,
      ADMISSIONS_SECRETS_ENCRYPTION_KEY: process.env.ADMISSIONS_SECRETS_ENCRYPTION_KEY,
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      SMTP_SECURE: process.env.SMTP_SECURE,
      SMTP_USER: process.env.SMTP_USER,
      SMTP_PASSWORD: process.env.SMTP_PASSWORD,
      ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST: process.env.ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST,
      ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST:
        process.env.ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST,
      ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE:
        process.env.ADMISSIONS_WHATSAPP_QA_DIAGNOSTIC_ONLY_MODE,
      ADMISSIONS_WHATSAPP_EMBEDDED_SIGNUP_QA_ONLY:
        process.env.ADMISSIONS_WHATSAPP_EMBEDDED_SIGNUP_QA_ONLY,
      ISSM_DOCUMENT_RECOVERY_ENABLED: process.env.ISSM_DOCUMENT_RECOVERY_ENABLED,
      ISSM_DOCUMENT_RECOVERY_DATABASE_URL: process.env.ISSM_DOCUMENT_RECOVERY_DATABASE_URL,
      ISSM_RETENTION_GOVERNANCE_ENABLED: process.env.ISSM_RETENTION_GOVERNANCE_ENABLED,
      ISSM_DR_CENTER_ENABLED: process.env.ISSM_DR_CENTER_ENABLED,
      ISSM_NOTIFICATIONS_ENABLED: process.env.ISSM_NOTIFICATIONS_ENABLED,
      ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY:
        process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY,
      ISSM_WEB_PUSH_ENABLED: process.env.ISSM_WEB_PUSH_ENABLED,
      VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
      VAPID_SUBJECT: process.env.VAPID_SUBJECT,
    }),
  };
}

/** Parse SMTP_SECURE safely (`true`/`1`/`yes` → true; everything else → false). */
export function parseSmtpSecure(value: string | undefined | null): boolean {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

/**
 * Resolve configured email transport.
 * Missing EMAIL_PROVIDER defaults to resend (preserve existing deployments).
 * Does not silently choose SMTP.
 */
export function resolveEmailProviderKind(): EmailProviderKind | "invalid" {
  const raw = getServerEnv().EMAIL_PROVIDER.trim().toLowerCase();
  if (!raw || raw === "resend") return "resend";
  if (raw === "smtp") return "smtp";
  return "invalid";
}

export function isResendConfigured() {
  const env = getServerEnv();
  return env.RESEND_API_KEY.length > 0 && env.EMAIL_FROM.includes("@");
}

export function isSmtpConfigured() {
  const env = getServerEnv();
  const port = Number(env.SMTP_PORT);
  return (
    env.SMTP_HOST.trim().length > 0 &&
    Number.isFinite(port) &&
    port > 0 &&
    env.SMTP_USER.trim().length > 0 &&
    env.SMTP_PASSWORD.length > 0 &&
    env.EMAIL_FROM.includes("@")
  );
}

/** True when the active EMAIL_PROVIDER has the credentials it needs. */
export function isOutboundEmailConfigured() {
  const kind = resolveEmailProviderKind();
  if (kind === "smtp") return isSmtpConfigured();
  if (kind === "resend") return isResendConfigured();
  return false;
}

export function getEmailWorkerBatchSize() {
  const parsed = Number(getServerEnv().EMAIL_WORKER_BATCH_SIZE);
  if (!Number.isFinite(parsed) || parsed < 1) return 25;
  return Math.min(50, Math.floor(parsed));
}

export function isCronAuthorized(header: string | null) {
  return matchesCronBearer(header, getServerEnv().CRON_SECRET);
}

export function assertSupabaseConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new Error("SUPABASE_NOT_CONFIGURED");
  }
}

export function assertServiceRoleConfigured() {
  if (!isServiceRoleConfigured()) {
    throw new Error("SUPABASE_SECRET_KEY_NOT_CONFIGURED");
  }
}

/** True when the server-only secret key is present. This key bypasses RLS. */
export function isServiceRoleConfigured() {
  return getServerEnv().SUPABASE_SECRET_KEY.length > 0;
}
