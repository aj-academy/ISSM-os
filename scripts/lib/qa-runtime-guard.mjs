/**
 * Fail-closed QA runtime environment builder and validator.
 *
 * Ensures local Next.js QA runs ONLY against QA Supabase (`wfjfqrhrvfxhtehipnwv`),
 * never inherits Production `.env.local` values via Next.js `@next/env`, never
 * exposes `SUPABASE_ACCESS_TOKEN` (`sbp_*`) to runtime or browser bundles, and
 * rejects missing QA credentials, Production Auth settings, or live messaging /
 * payment credentials.
 *
 * Errors never print secret values.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const PRODUCTION_PROJECT_REF = "ulfpefapjpglqrqbmgxp";
export const QA_PROJECT_REF = "wfjfqrhrvfxhtehipnwv";
export const QA_SUPABASE_URL = `https://${QA_PROJECT_REF}.supabase.co`;
export const PRODUCTION_AUTH_HOSTS = ["issm-os.vercel.app", "issm.in"];

const LIVE_MESSAGING_TRUE_FLAGS = [
  "ISSM_EMAIL_INBOUND_ENABLED",
  "ISSM_ACADEMICS_ASSESSMENT_NOTIFICATIONS_ENABLED",
  "ISSM_ACADEMICS_ANNOUNCEMENT_EMAIL_ENABLED",
  "ISSM_PLACEMENTS_TRANSACTIONAL_EMAIL_ENABLED",
];

const FORBIDDEN_CREDENTIAL_KEYS = [
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "EMAIL_FROM",
  "ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST",
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_VERIFY_TOKEN",
  "META_WHATSAPP_ACCESS_TOKEN",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_PUBLISHABLE_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
  "PAYMENT_GATEWAY_SECRET",
];

export function parseEnvContent(content) {
  const map = {};
  for (const line of String(content ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    if (!key) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map[key] = value;
  }
  return map;
}

export function listDotEnvLocalKeys(root = process.cwd()) {
  const envLocalPath = path.join(root, ".env.local");
  if (!existsSync(envLocalPath)) return [];
  return Object.keys(parseEnvContent(readFileSync(envLocalPath, "utf8")));
}

export function loadQaOnlyEnvFiles(root = process.cwd()) {
  const storageQaPath = path.join(root, ".env.storage-qa.local");
  const runtimeQaPath = path.join(root, ".env.qa.local");
  const merged = {};
  const loadedFiles = [];

  for (const filePath of [storageQaPath, runtimeQaPath]) {
    if (!existsSync(filePath)) continue;
    loadedFiles.push(path.basename(filePath));
    const parsed = parseEnvContent(readFileSync(filePath, "utf8"));
    for (const [k, v] of Object.entries(parsed)) {
      if (v !== "" || merged[k] === undefined) {
        merged[k] = v;
      }
    }
  }

  return { env: merged, loadedFiles };
}

export function extractSupabaseRefFromUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return null;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    const match = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return match?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function decodeJwtPayload(token) {
  const raw = String(token ?? "").trim();
  const parts = raw.split(".");
  if (parts.length < 2) return null;
  try {
    const norm = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
    return JSON.parse(Buffer.from(norm + pad, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

export function isLocalhostOrigin(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

export function evaluateQaRuntimeEnvironment(env, options = {}) {
  const reasons = [];
  const missingCredentials = [];
  const val = (k) => String(env[k] ?? "").trim();

  // 1. Deployment surface check
  const vercelEnv = val("VERCEL_ENV").toLowerCase();
  const surface = val("ISSM_DEPLOYMENT_SURFACE").toLowerCase();
  const publicVercelEnv = val("NEXT_PUBLIC_VERCEL_ENV").toLowerCase();
  if (
    vercelEnv === "production" ||
    surface === "production" ||
    publicVercelEnv === "production"
  ) {
    reasons.push("PROHIBITED_SURFACE: production deployment surface rejected for QA runtime");
  }

  // 2. Reject Production project ref anywhere in Supabase/DB/expected-ref variables
  const refCheckedKeys = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DATABASE_URL",
    "SUPABASE_DB_URL",
    "ISSM_QA_DATABASE_URL",
    "ISSM_DOCUMENT_RECOVERY_DATABASE_URL",
    "ISSM_EXPECTED_SUPABASE_REF",
    "NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF",
    "ISSM_QA_PROJECT_REF",
  ];
  for (const key of refCheckedKeys) {
    const raw = val(key);
    if (!raw) continue;
    if (raw.toLowerCase().includes(PRODUCTION_PROJECT_REF)) {
      reasons.push(`PRODUCTION_REF_FORBIDDEN: ${key} references Production project ${PRODUCTION_PROJECT_REF}`);
    }
    const jwt = decodeJwtPayload(raw);
    if (jwt?.ref && String(jwt.ref).toLowerCase() === PRODUCTION_PROJECT_REF) {
      reasons.push(`PRODUCTION_KEY_FORBIDDEN: ${key} JWT targets Production project ${PRODUCTION_PROJECT_REF}`);
    }
  }

  // 3. Reject Management API PAT exposure in Next.js runtime env
  const managementToken = val("SUPABASE_ACCESS_TOKEN");
  if (managementToken) {
    reasons.push("MANAGEMENT_TOKEN_IN_RUNTIME_ENV: SUPABASE_ACCESS_TOKEN must not be exposed to Next.js runtime");
  }

  // 4. Required QA Supabase URL and expected project ref consistency
  const supabaseUrl = val("NEXT_PUBLIC_SUPABASE_URL");
  const urlRef = extractSupabaseRefFromUrl(supabaseUrl);
  if (!supabaseUrl) {
    missingCredentials.push("NEXT_PUBLIC_SUPABASE_URL");
    reasons.push("MISSING_CREDENTIAL: NEXT_PUBLIC_SUPABASE_URL is missing");
  } else if (urlRef !== QA_PROJECT_REF) {
    reasons.push(`INVALID_QA_URL: NEXT_PUBLIC_SUPABASE_URL must target QA (${QA_PROJECT_REF})`);
  }

  for (const expectedKey of [
    "ISSM_EXPECTED_SUPABASE_REF",
    "NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF",
    "ISSM_QA_PROJECT_REF",
  ]) {
    const expected = val(expectedKey).toLowerCase();
    if (expected && expected !== QA_PROJECT_REF) {
      reasons.push(`MIXED_REF_FORBIDDEN: ${expectedKey} must equal ${QA_PROJECT_REF}`);
    }
  }
  if (!val("ISSM_EXPECTED_SUPABASE_REF")) {
    reasons.push("MISSING_ISOLATION_LOCK: ISSM_EXPECTED_SUPABASE_REF must be set to QA ref");
  }
  if (!val("NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF")) {
    reasons.push("MISSING_ISOLATION_LOCK: NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF must be set to QA ref");
  }

  // 5. Required QA application keys (publishable + server secret)
  const publishableKey =
    val("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") || val("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const secretKey = val("SUPABASE_SECRET_KEY") || val("SUPABASE_SERVICE_ROLE_KEY");

  if (!publishableKey) {
    missingCredentials.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    reasons.push("MISSING_CREDENTIAL: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (QA publishable/anon key) is missing");
  } else {
    if (publishableKey.startsWith("sbp_")) {
      reasons.push("MANAGEMENT_TOKEN_AS_PUBLISHABLE_KEY: sbp_* PAT cannot be used as NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    }
    if (publishableKey.startsWith("sb_secret_")) {
      reasons.push("SECRET_KEY_IN_PUBLISHABLE_SLOT: sb_secret_* key cannot be placed in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    }
    const jwt = decodeJwtPayload(publishableKey);
    if (jwt) {
      if (jwt.ref && String(jwt.ref).toLowerCase() !== QA_PROJECT_REF) {
        reasons.push(`KEY_PROJECT_MISMATCH: publishable key ref (${jwt.ref}) does not match QA (${QA_PROJECT_REF})`);
      }
      if (jwt.role === "service_role") {
        reasons.push("PRIVILEGED_KEY_IN_BROWSER_VAR: service_role key cannot be placed in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
      }
    }
  }

  if (!secretKey) {
    missingCredentials.push("SUPABASE_SECRET_KEY");
    reasons.push("MISSING_CREDENTIAL: SUPABASE_SECRET_KEY (QA service-role/secret key) is missing");
  } else {
    if (secretKey.startsWith("sbp_")) {
      reasons.push("MANAGEMENT_TOKEN_AS_SECRET_KEY: sbp_* PAT cannot be used as SUPABASE_SECRET_KEY");
    }
    if (publishableKey && secretKey === publishableKey) {
      reasons.push("INVALID_SECRET_KEY: SUPABASE_SECRET_KEY must not equal publishable key");
    }
    const jwt = decodeJwtPayload(secretKey);
    if (jwt) {
      if (jwt.ref && String(jwt.ref).toLowerCase() !== QA_PROJECT_REF) {
        reasons.push(`KEY_PROJECT_MISMATCH: secret key ref (${jwt.ref}) does not match QA (${QA_PROJECT_REF})`);
      }
      if (jwt.role && jwt.role !== "service_role") {
        reasons.push("INVALID_SECRET_ROLE: SUPABASE_SECRET_KEY JWT must have role=service_role");
      }
    }
  }

  // 6. Reject Production Auth redirect / origin configuration
  const appUrl = val("NEXT_PUBLIC_APP_URL");
  if (!isLocalhostOrigin(appUrl)) {
    reasons.push("INVALID_LOCAL_AUTH_ORIGIN: NEXT_PUBLIC_APP_URL must be an http://localhost or http://127.0.0.1 origin");
  }
  const prodHost = val("VERCEL_PROJECT_PRODUCTION_URL").toLowerCase();
  if (prodHost || PRODUCTION_AUTH_HOSTS.some((h) => appUrl.toLowerCase().includes(h))) {
    reasons.push("PRODUCTION_AUTH_ORIGIN_FORBIDDEN: Production Auth origin/host cannot be configured in QA runtime");
  }

  // 7. Reject live messaging / payment credentials or enabled flags
  const emailProvider = val("EMAIL_PROVIDER").toLowerCase();
  if (emailProvider === "smtp") {
    reasons.push("LIVE_MESSAGING_FORBIDDEN: EMAIL_PROVIDER=smtp is forbidden in local QA runtime");
  }
  for (const key of FORBIDDEN_CREDENTIAL_KEYS) {
    if (val(key) !== "") {
      reasons.push(`FORBIDDEN_LIVE_CREDENTIAL: ${key} must be empty in local QA runtime`);
    }
  }
  for (const flag of LIVE_MESSAGING_TRUE_FLAGS) {
    const normalized = val(flag).toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") {
      reasons.push(`FORBIDDEN_LIVE_FLAG: ${flag} must remain disabled in local QA runtime`);
    }
  }

  // 8. Ensure every key from .env.local is explicitly present (shadowed) in runtime env so @next/env cannot load .env.local
  for (const localKey of options.dotEnvLocalKeys ?? []) {
    if (!Object.prototype.hasOwnProperty.call(env, localKey)) {
      reasons.push(`UNSHADOWED_DOTENV_LOCAL_KEY: ${localKey} from .env.local is not explicitly shadowed`);
    }
  }

  return {
    ok: reasons.length === 0,
    qaRef: QA_PROJECT_REF,
    urlRef,
    missingCredentials,
    reasons,
  };
}

export function buildSafeQaChildEnv({
  root = process.cwd(),
  qaFileEnv = null,
  dotEnvLocalKeys = null,
  baseEnv = {},
  port = "3015",
} = {}) {
  const loaded = qaFileEnv ? { env: qaFileEnv, loadedFiles: [] } : loadQaOnlyEnvFiles(root);
  const localKeys = dotEnvLocalKeys ?? listDotEnvLocalKeys(root);

  // Start from minimal safe system/Node process vars + explicitly shadow ALL .env.local keys to ""
  // so Next.js @next/env cannot silently read Production secrets/SMTP settings from .env.local on disk.
  const childEnv = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (v !== undefined) childEnv[k] = v;
  }
  for (const k of localKeys) {
    childEnv[k] = "";
  }
  // Never propagate Management PAT or DB URLs/passwords into the Next.js app runtime.
  for (const k of [
    "SUPABASE_ACCESS_TOKEN",
    "SUPABASE_DB_PASSWORD",
    "SUPABASE_DB_URL",
    "DATABASE_URL",
    "ISSM_QA_DATABASE_URL",
    "ISSM_DOCUMENT_RECOVERY_DATABASE_URL",
    "VERCEL",
    "VERCEL_ENV",
    "VERCEL_URL",
    "VERCEL_PROJECT_PRODUCTION_URL",
  ]) {
    childEnv[k] = "";
  }
  // Explicitly clear live messaging/payment keys and flags.
  for (const k of FORBIDDEN_CREDENTIAL_KEYS) {
    childEnv[k] = "";
  }
  for (const k of LIVE_MESSAGING_TRUE_FLAGS) {
    childEnv[k] = "false";
  }
  childEnv.EMAIL_PROVIDER = "";
  childEnv.EMAIL_FROM = "";

  const src = loaded.env;
  const publishable =
    String(src.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim() ||
    String(src.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  const secret =
    String(src.SUPABASE_SECRET_KEY ?? "").trim() ||
    String(src.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  childEnv.ISSM_QA_PROJECT_REF = String(src.ISSM_QA_PROJECT_REF ?? "").trim() || QA_PROJECT_REF;
  childEnv.ISSM_EXPECTED_SUPABASE_REF =
    String(src.ISSM_EXPECTED_SUPABASE_REF ?? "").trim() || QA_PROJECT_REF;
  childEnv.NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF =
    String(src.NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF ?? "").trim() || QA_PROJECT_REF;
  childEnv.NEXT_PUBLIC_SUPABASE_URL = String(src.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  childEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = publishable;
  childEnv.SUPABASE_SECRET_KEY = secret;
  childEnv.PORT = String(port);
  childEnv.NEXT_PUBLIC_APP_URL =
    String(src.NEXT_PUBLIC_APP_URL ?? "").trim() || `http://127.0.0.1:${port}`;
  childEnv.ISSM_DOCUMENT_RECOVERY_ENABLED = "false";
  childEnv.ISSM_RETENTION_GOVERNANCE_ENABLED = "false";
  childEnv.ISSM_DR_CENTER_ENABLED = "false";

  const check = evaluateQaRuntimeEnvironment(childEnv, { dotEnvLocalKeys: localKeys });
  return {
    ...check,
    loadedFiles: loaded.loadedFiles,
    shadowedLocalKeyCount: localKeys.length,
    childEnv,
  };
}

