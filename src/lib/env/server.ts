import "server-only";

import { z } from "zod";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";

const serverEnvSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().optional().default(""),
  RESEND_API_KEY: z.string().optional().default(""),
  EMAIL_FROM: z.string().optional().default(""),
  CRON_SECRET: z.string().optional().default(""),
  RESEND_WEBHOOK_SECRET: z.string().optional().default(""),
  EMAIL_WORKER_BATCH_SIZE: z.string().optional().default("25"),
  ADMISSIONS_SECRETS_ENCRYPTION_KEY: z.string().optional().default(""),
});

export function getServerEnv() {
  return {
    ...getPublicEnv(),
    ...serverEnvSchema.parse({
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      EMAIL_FROM: process.env.EMAIL_FROM,
      CRON_SECRET: process.env.CRON_SECRET,
      RESEND_WEBHOOK_SECRET: process.env.RESEND_WEBHOOK_SECRET,
      EMAIL_WORKER_BATCH_SIZE: process.env.EMAIL_WORKER_BATCH_SIZE,
      ADMISSIONS_SECRETS_ENCRYPTION_KEY: process.env.ADMISSIONS_SECRETS_ENCRYPTION_KEY,
    }),
  };
}

export function isResendConfigured() {
  const env = getServerEnv();
  return env.RESEND_API_KEY.length > 0 && env.EMAIL_FROM.includes("@");
}

export function getEmailWorkerBatchSize() {
  const parsed = Number(getServerEnv().EMAIL_WORKER_BATCH_SIZE);
  if (!Number.isFinite(parsed) || parsed < 1) return 25;
  return Math.min(50, Math.floor(parsed));
}

export function isCronAuthorized(header: string | null) {
  const secret = getServerEnv().CRON_SECRET;
  if (!secret || secret.length < 16) {
    return false;
  }
  const expected = `Bearer ${secret}`;
  return header === expected;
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
