import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

const envFile = path.resolve(".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const root = path.resolve(".next/static");
const forbiddenNames = [
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "CRON_SECRET",
  "RESEND_WEBHOOK_SECRET",
  "ADMISSIONS_SECRETS_ENCRYPTION_KEY",
  "SMTP_PASSWORD",
  "SMTP_USER",
  "ISSM_DOCUMENT_RECOVERY_DATABASE_URL",
  "ISSM_BACKUP_ENCRYPTION_KEY",
  "ISSM_BACKUP_DATABASE_URL",
  "ISSM_BACKUP_S3_SECRET_ACCESS_KEY",
  "ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON",
  "VAPID_PRIVATE_KEY",
];
const forbiddenValues = [
  process.env.SUPABASE_SECRET_KEY,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  process.env.RESEND_API_KEY,
  process.env.CRON_SECRET,
  process.env.RESEND_WEBHOOK_SECRET,
  process.env.ADMISSIONS_SECRETS_ENCRYPTION_KEY,
  process.env.SMTP_PASSWORD,
  process.env.SMTP_USER,
  process.env.ISSM_DOCUMENT_RECOVERY_DATABASE_URL,
  process.env.ISSM_BACKUP_ENCRYPTION_KEY,
  process.env.ISSM_BACKUP_DATABASE_URL,
  process.env.ISSM_BACKUP_S3_SECRET_ACCESS_KEY,
  process.env.ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON,
  process.env.VAPID_PRIVATE_KEY,
].filter((value) => typeof value === "string" && value.length > 8);

function walk(dir) {
  if (!existsSync(dir)) {
    return [];
  }
  const entries = readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

if (!existsSync(root)) {
  console.error("AUTH-F10 FAIL: .next/static does not exist. Run npm run build first.");
  process.exit(1);
}

const files = walk(root);
let failed = false;

for (const file of files) {
  const contents = readFileSync(file, "utf8");
  const relative = path.relative(process.cwd(), file);
  for (const name of forbiddenNames) {
    if (contents.includes(name)) {
      console.error(`AUTH-F10 FAIL: found ${name} in ${relative}`);
      failed = true;
    }
  }
  // @supabase/supabase-js checks key kind with startsWith("sb_secret_"). That
  // detector is not a secret. Any other occurrence is.
  const withoutSdkKeyKindCheck = contents
    .replaceAll('startsWith("sb_secret_")', "")
    .replaceAll("startsWith('sb_secret_')", "");
  if (withoutSdkKeyKindCheck.includes("sb_secret_")) {
    console.error(`AUTH-F10 FAIL: found secret-key prefix in ${relative}`);
    failed = true;
  }
  for (const value of forbiddenValues) {
    if (contents.includes(value)) {
      console.error(`AUTH-F10 FAIL: found [REDACTED] secret material in ${relative}`);
      failed = true;
    }
  }
}

if (failed) {
  process.exit(1);
}

console.log("AUTH-F10 PASS: privileged secrets were not found in the client bundle.");
