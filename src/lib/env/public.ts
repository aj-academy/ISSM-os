import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().optional().default(""),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().optional().default(""),
  NEXT_PUBLIC_APP_URL: z.string().optional().default("http://localhost:3000"),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function getPublicEnv(): PublicEnv {
  return publicEnvSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });
}

export function isPublicSupabaseConfigured(): boolean {
  const env = getPublicEnv();
  return env.NEXT_PUBLIC_SUPABASE_URL.startsWith("https://") && env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.length > 0;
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
  "ISSM_DOCUMENT_RECOVERY_ENABLED",
  "ISSM_DOCUMENT_RECOVERY_DATABASE_URL",
  "ISSM_RETENTION_GOVERNANCE_ENABLED",
  "ISSM_DR_CENTER_ENABLED",
  "ISSM_BACKUP_ENCRYPTION_KEY",
  "ISSM_BACKUP_DATABASE_URL",
  "ISSM_BACKUP_SCHEDULE_ENABLED",
  "ISSM_BACKUP_WORKER_ENABLED",
  "ISSM_BACKUP_OFFSITE_PROVIDER",
  "ISSM_BACKUP_S3_ACCESS_KEY_ID",
  "ISSM_BACKUP_S3_SECRET_ACCESS_KEY",
  "ISSM_BACKUP_STORAGE_SERVICE_KEY",
  "ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON",
] as const;
