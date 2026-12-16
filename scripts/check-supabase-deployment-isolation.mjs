#!/usr/bin/env node
/**
 * Build-time / CI guard: reject Preview builds that point at Production Supabase.
 *
 * Skips when NEXT_PUBLIC_SUPABASE_URL is empty (typical PR CI without secrets).
 * Errors never print tokens.
 *
 * Keep evaluation rules in sync with src/lib/env/supabase-deployment-isolation.ts
 *
 * Usage: node scripts/check-supabase-deployment-isolation.mjs
 */

const PRODUCTION_SUPABASE_PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const QA_SUPABASE_PROJECT_REF = "wfjfqrhrvfxhtehipnwv";

function resolveDeploymentSurface({ vercelEnv, vercel }) {
  const env = String(vercelEnv ?? "").trim().toLowerCase();
  if (env === "production") return "production";
  if (env === "preview") return "preview";
  if (env === "development") return "development";
  if (String(vercel ?? "").trim() === "1") return "preview";
  return "local";
}

function extractSupabaseProjectRefFromUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return null;
  let host = "";
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    const match = raw.toLowerCase().match(/https?:\/\/([^/]+)/);
    host = match?.[1] ?? "";
  }
  const hosted = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
  return hosted?.[1]?.toLowerCase() ?? null;
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64").toString("utf8");
}

function extractSupabaseProjectRefFromApiKey(key) {
  const raw = String(key ?? "").trim();
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(decodeBase64Url(parts[1] ?? ""));
    const ref = typeof payload.ref === "string" ? payload.ref.trim().toLowerCase() : "";
    return ref || null;
  } catch {
    return null;
  }
}

function evaluate(input) {
  const surface = resolveDeploymentSurface(input);
  const url = String(input.supabaseUrl ?? "").trim();
  const expected = String(input.expectedProjectRef ?? "").trim().toLowerCase();
  const projectRef = extractSupabaseProjectRefFromUrl(url);

  if (!url) {
    if (surface === "preview" || surface === "development") {
      return {
        ok: false,
        message:
          "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL is required on Vercel Preview/Development deployments.",
      };
    }
    return { ok: true, surface, skipped: true };
  }

  if (!projectRef) {
    return {
      ok: false,
      message:
        "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL must be a https://<project-ref>.supabase.co URL.",
    };
  }

  if (surface === "preview" || surface === "development") {
    if (projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        message:
          "Supabase isolation: Vercel Preview/Development cannot use the Production Supabase project.",
      };
    }
    if (!expected) {
      // Opaque publishable/secret keys skip JWT pairing. Require an explicit QA
      // expected-ref on every Preview build so a QA URL alone cannot mask
      // Production key fallbacks from shared Preview/Production scopes.
      return {
        ok: false,
        message:
          "Supabase isolation: set ISSM_EXPECTED_SUPABASE_REF=" +
          QA_SUPABASE_PROJECT_REF +
          " on Preview (required even when NEXT_PUBLIC_SUPABASE_URL is already QA).",
      };
    }
    if (expected === PRODUCTION_SUPABASE_PROJECT_REF || expected !== QA_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        message:
          "Supabase isolation: Preview ISSM_EXPECTED_SUPABASE_REF must be the QA project ref only.",
      };
    }
    if (projectRef !== expected) {
      return {
        ok: false,
        message:
          "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL does not match ISSM_EXPECTED_SUPABASE_REF.",
      };
    }
  } else if (surface === "production") {
    if (projectRef === QA_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        message: "Supabase isolation: Production cannot use the QA Supabase project.",
      };
    }
    if (expected) {
      if (expected !== PRODUCTION_SUPABASE_PROJECT_REF || projectRef !== expected) {
        return {
          ok: false,
          message:
            "Supabase isolation: Production URL/expected ref must be the Production project.",
        };
      }
    } else if (projectRef !== PRODUCTION_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        message:
          "Supabase isolation: Production URL is not the known Production project. Set ISSM_EXPECTED_SUPABASE_REF if intentional.",
      };
    }
  } else if (expected && projectRef !== expected) {
    return {
      ok: false,
      message:
        "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL does not match ISSM_EXPECTED_SUPABASE_REF.",
    };
  } else if (!expected && projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
    return {
      ok: false,
      message:
        "Supabase isolation: local Production Supabase requires ISSM_EXPECTED_SUPABASE_REF=" +
        PRODUCTION_SUPABASE_PROJECT_REF +
        ".",
    };
  }

  for (const [label, key] of [
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", input.publishableKey],
    ["SUPABASE_SECRET_KEY", input.secretKey],
  ]) {
    const raw = String(key ?? "").trim();
    if (!raw) continue;
    const keyRef = extractSupabaseProjectRefFromApiKey(raw);
    if (!keyRef) continue;
    if (keyRef !== projectRef) {
      return {
        ok: false,
        message: `Supabase isolation: ${label} JWT project ref does not match NEXT_PUBLIC_SUPABASE_URL.`,
      };
    }
    if (
      (surface === "preview" || surface === "development") &&
      keyRef === PRODUCTION_SUPABASE_PROJECT_REF
    ) {
      return {
        ok: false,
        message: `Supabase isolation: ${label} targets Production and cannot be used on Preview.`,
      };
    }
  }

  return { ok: true, surface, projectRef };
}

function main() {
  const result = evaluate({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: process.env.SUPABASE_SECRET_KEY,
    expectedProjectRef:
      process.env.ISSM_EXPECTED_SUPABASE_REF ||
      process.env.NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF ||
      "",
    vercelEnv: process.env.VERCEL_ENV,
    vercel: process.env.VERCEL,
  });

  if (!result.ok) {
    console.error(result.message);
    process.exit(1);
  }

  if (result.skipped) {
    console.log("supabase-deployment-isolation: skipped (no NEXT_PUBLIC_SUPABASE_URL)");
    return;
  }

  console.log(
    `supabase-deployment-isolation: ok surface=${result.surface} ref=${result.projectRef ?? "none"}`,
  );
}

main();
