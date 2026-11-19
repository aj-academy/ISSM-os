import assert from "node:assert/strict";
import test from "node:test";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  QA_SUPABASE_URL,
  buildSafeQaChildEnv,
  evaluateQaRuntimeEnvironment,
} from "../../scripts/lib/qa-runtime-guard.mjs";

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function makeValidQaEnv() {
  return {
    ISSM_QA_PROJECT_REF: QA_PROJECT_REF,
    ISSM_EXPECTED_SUPABASE_REF: QA_PROJECT_REF,
    NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF: QA_PROJECT_REF,
    NEXT_PUBLIC_SUPABASE_URL: QA_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: makeJwt({ ref: QA_PROJECT_REF, role: "anon" }),
    SUPABASE_SECRET_KEY: makeJwt({ ref: QA_PROJECT_REF, role: "service_role" }),
    NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3015",
    EMAIL_PROVIDER: "",
    EMAIL_FROM: "",
    SMTP_HOST: "",
    SMTP_USER: "",
    SMTP_PASSWORD: "",
    RESEND_API_KEY: "",
    ISSM_EMAIL_INBOUND_ENABLED: "false",
    ISSM_ACADEMICS_ASSESSMENT_NOTIFICATIONS_ENABLED: "false",
    ISSM_ACADEMICS_ANNOUNCEMENT_EMAIL_ENABLED: "false",
    ISSM_PLACEMENTS_TRANSACTIONAL_EMAIL_ENABLED: "false",
    SUPABASE_ACCESS_TOKEN: "",
  };
}

test("accepts clean QA-only runtime environment", () => {
  const result = evaluateQaRuntimeEnvironment(makeValidQaEnv());
  assert.equal(result.ok, true);
  assert.deepEqual(result.missingCredentials, []);
  assert.deepEqual(result.reasons, []);
});

test("rejects missing QA publishable and secret keys", () => {
  const env = makeValidQaEnv();
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "";
  env.SUPABASE_SECRET_KEY = "";
  const result = evaluateQaRuntimeEnvironment(env);
  assert.equal(result.ok, false);
  assert.deepEqual(result.missingCredentials, [
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SECRET_KEY",
  ]);
});

test("rejects Production Supabase URL or JWT keys", () => {
  const envUrl = makeValidQaEnv();
  envUrl.NEXT_PUBLIC_SUPABASE_URL = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
  assert.equal(evaluateQaRuntimeEnvironment(envUrl).ok, false);

  const envPubKey = makeValidQaEnv();
  envPubKey.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = makeJwt({
    ref: PRODUCTION_PROJECT_REF,
    role: "anon",
  });
  assert.equal(evaluateQaRuntimeEnvironment(envPubKey).ok, false);

  const envSecretKey = makeValidQaEnv();
  envSecretKey.SUPABASE_SECRET_KEY = makeJwt({
    ref: PRODUCTION_PROJECT_REF,
    role: "service_role",
  });
  assert.equal(evaluateQaRuntimeEnvironment(envSecretKey).ok, false);
});

test("rejects Management PAT exposure or misuse as auth key", () => {
  const envPatRuntime = makeValidQaEnv();
  envPatRuntime.SUPABASE_ACCESS_TOKEN = "sbp_example_management_token";
  assert.equal(evaluateQaRuntimeEnvironment(envPatRuntime).ok, false);

  const envPatInPublishable = makeValidQaEnv();
  envPatInPublishable.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sbp_example_management_token";
  assert.equal(evaluateQaRuntimeEnvironment(envPatInPublishable).ok, false);

  const envPatInSecret = makeValidQaEnv();
  envPatInSecret.SUPABASE_SECRET_KEY = "sbp_example_management_token";
  assert.equal(evaluateQaRuntimeEnvironment(envPatInSecret).ok, false);
});

test("rejects Production Auth origin, live messaging, or payment credentials", () => {
  const envProdAuth = makeValidQaEnv();
  envProdAuth.NEXT_PUBLIC_APP_URL = "https://issm-os.vercel.app";
  assert.equal(evaluateQaRuntimeEnvironment(envProdAuth).ok, false);

  const envSmtp = makeValidQaEnv();
  envSmtp.EMAIL_PROVIDER = "smtp";
  envSmtp.SMTP_HOST = "smtp.gmail.com";
  assert.equal(evaluateQaRuntimeEnvironment(envSmtp).ok, false);

  const envEmailFlag = makeValidQaEnv();
  envEmailFlag.ISSM_ACADEMICS_ANNOUNCEMENT_EMAIL_ENABLED = "true";
  assert.equal(evaluateQaRuntimeEnvironment(envEmailFlag).ok, false);

  const envPayment = makeValidQaEnv();
  envPayment.RAZORPAY_KEY_SECRET = "rzp_live_example";
  assert.equal(evaluateQaRuntimeEnvironment(envPayment).ok, false);
});

test("rejects mixed QA/Production ref or unshadowed .env.local keys", () => {
  const envMixed = makeValidQaEnv();
  envMixed.ISSM_EXPECTED_SUPABASE_REF = PRODUCTION_PROJECT_REF;
  assert.equal(evaluateQaRuntimeEnvironment(envMixed).ok, false);

  const envUnshadowed = makeValidQaEnv();
  delete envUnshadowed.SMTP_USER;
  const result = evaluateQaRuntimeEnvironment(envUnshadowed, {
    dotEnvLocalKeys: ["SMTP_USER"],
  });
  assert.equal(result.ok, false);
  assert.ok(result.reasons.some((r) => r.includes("UNSHADOWED_DOTENV_LOCAL_KEY")));
});

test("buildSafeQaChildEnv shadows .env.local keys and strips PAT before launching", () => {
  const built = buildSafeQaChildEnv({
    qaFileEnv: {
      ISSM_QA_PROJECT_REF: QA_PROJECT_REF,
      NEXT_PUBLIC_SUPABASE_URL: QA_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: makeJwt({ ref: QA_PROJECT_REF, role: "anon" }),
      SUPABASE_SECRET_KEY: makeJwt({ ref: QA_PROJECT_REF, role: "service_role" }),
      SUPABASE_ACCESS_TOKEN: "sbp_should_be_stripped",
    },
    dotEnvLocalKeys: ["NEXT_PUBLIC_SUPABASE_URL", "SMTP_HOST", "EMAIL_FROM", "SUPABASE_DB_URL"],
    baseEnv: {
      PATH: process.env.PATH,
      SMTP_HOST: "smtp.gmail.com",
      SUPABASE_ACCESS_TOKEN: "sbp_ambient_token",
    },
    port: "3015",
  });

  assert.equal(built.ok, true);
  assert.equal(built.childEnv.SUPABASE_ACCESS_TOKEN, "");
  assert.equal(built.childEnv.SMTP_HOST, "");
  assert.equal(built.childEnv.EMAIL_FROM, "");
  assert.equal(built.childEnv.SUPABASE_DB_URL, "");
  assert.equal(built.childEnv.NEXT_PUBLIC_APP_URL, "http://127.0.0.1:3015");
});

test("buildSafeQaChildEnv fails closed when QA publishable/secret keys are absent", () => {
  const built = buildSafeQaChildEnv({
    qaFileEnv: {
      ISSM_QA_PROJECT_REF: QA_PROJECT_REF,
      NEXT_PUBLIC_SUPABASE_URL: QA_SUPABASE_URL,
      SUPABASE_ACCESS_TOKEN: "sbp_migration_only_token",
    },
    dotEnvLocalKeys: ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"],
    baseEnv: {},
    port: "3015",
  });
  assert.equal(built.ok, false);
  assert.ok(built.missingCredentials.includes("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"));
  assert.ok(built.missingCredentials.includes("SUPABASE_SECRET_KEY"));
  assert.equal(built.childEnv.SUPABASE_ACCESS_TOKEN, "");
});

