/**
 * Browser-safe / shared Supabase project isolation for Vercel deployments.
 *
 * This module must remain importable from Client Components.
 * It must never read privileged secrets (service-role, encryption keys, cron).
 * Server-only secret pairing lives in `supabase-deployment-isolation.server.ts`.
 *
 * Production project: ulfpefapjpglqrqbmgxp
 * QA project:         wfjfqrhrvfxhtehipnwv
 *
 * Rules (summary):
 * - Preview must never target Production.
 * - Approved Preview must target QA (and ISSM_EXPECTED_SUPABASE_REF=QA).
 * - Production may omit ISSM_EXPECTED_SUPABASE_REF only when the URL is already Production.
 * - Production must never target QA.
 * - No Preview→Production override switch exists.
 *
 * Errors never include tokens, JWTs, or full connection strings.
 */

export const PRODUCTION_SUPABASE_PROJECT_REF = "ulfpefapjpglqrqbmgxp";
export const QA_SUPABASE_PROJECT_REF = "wfjfqrhrvfxhtehipnwv";

export type DeploymentSurface = "production" | "preview" | "development" | "local";

export type SupabaseIsolationInput = {
  supabaseUrl?: string | null;
  publishableKey?: string | null;
  secretKey?: string | null;
  expectedProjectRef?: string | null;
  vercelEnv?: string | null;
  vercel?: string | null;
  /** When true, also validate secret-key JWT `ref` if decodable. */
  checkSecretKey?: boolean;
};

export type SupabaseIsolationResult =
  | { ok: true; surface: DeploymentSurface; projectRef: string | null }
  | { ok: false; surface: DeploymentSurface; code: string; message: string };

export class SupabaseDeploymentIsolationError extends Error {
  readonly code: string;
  readonly surface: DeploymentSurface;

  constructor(code: string, message: string, surface: DeploymentSurface) {
    super(message);
    this.name = "SupabaseDeploymentIsolationError";
    this.code = code;
    this.surface = surface;
  }
}

export function resolveDeploymentSurface(input: {
  vercelEnv?: string | null;
  vercel?: string | null;
}): DeploymentSurface {
  const vercelEnv = String(input.vercelEnv ?? "").trim().toLowerCase();
  if (vercelEnv === "production") return "production";
  if (vercelEnv === "preview") return "preview";
  if (vercelEnv === "development") return "development";
  if (String(input.vercel ?? "").trim() === "1") {
    // Vercel set without VERCEL_ENV — treat as deployed, fail closed like preview.
    return "preview";
  }
  return "local";
}

/** Extract `<ref>` from `https://<ref>.supabase.co` (and similar hosts). */
export function extractSupabaseProjectRefFromUrl(url: string | null | undefined): string | null {
  const raw = String(url ?? "").trim();
  if (!raw) return null;
  let host = "";
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    const match = raw.toLowerCase().match(/https?:\/\/([^/]+)/);
    host = match?.[1] ?? "";
  }
  if (!host) return null;

  const hosted = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
  if (hosted?.[1]) return hosted[1].toLowerCase();

  // Rare custom domain: allow explicit ref query/path markers only via expected env.
  return null;
}

/**
 * Best-effort unsigned JWT payload decode for Supabase API keys.
 * Does not verify signatures. Returns null when the value is not a JWT or has no `ref`.
 */
export function extractSupabaseProjectRefFromApiKey(key: string | null | undefined): string | null {
  const raw = String(key ?? "").trim();
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length < 2) return null;
  try {
    const json = decodeBase64Url(parts[1] ?? "");
    const payload = JSON.parse(json) as { ref?: unknown };
    const ref = typeof payload.ref === "string" ? payload.ref.trim().toLowerCase() : "";
    return ref || null;
  } catch {
    return null;
  }
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const b64 = normalized + pad;
  if (typeof atob === "function") {
    return atob(b64);
  }
  // Node / Edge with Buffer
  const Buf = (globalThis as { Buffer?: { from(data: string, enc: string): { toString(enc: string): string } } })
    .Buffer;
  if (Buf) return Buf.from(b64, "base64").toString("utf8");
  throw new Error("base64_unavailable");
}

function normalizeExpectedRef(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

export function evaluateSupabaseDeploymentIsolation(
  input: SupabaseIsolationInput,
): SupabaseIsolationResult {
  const surface = resolveDeploymentSurface({
    vercelEnv: input.vercelEnv,
    vercel: input.vercel,
  });
  const url = String(input.supabaseUrl ?? "").trim();
  const expected = normalizeExpectedRef(input.expectedProjectRef);
  const projectRef = extractSupabaseProjectRefFromUrl(url);

  // Unconfigured URL: callers that require Supabase still fail via isPublicSupabaseConfigured.
  if (!url) {
    if (surface === "preview" || surface === "development") {
      return {
        ok: false,
        surface,
        code: "SUPABASE_URL_REQUIRED",
        message:
          "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL is required on Vercel Preview/Development deployments.",
      };
    }
    return { ok: true, surface, projectRef: null };
  }

  if (!projectRef) {
    return {
      ok: false,
      surface,
      code: "SUPABASE_PROJECT_REF_UNPARSEABLE",
      message:
        "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL must be a https://<project-ref>.supabase.co URL.",
    };
  }

  if (surface === "preview" || surface === "development") {
    if (projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        surface,
        code: "PREVIEW_PRODUCTION_SUPABASE_FORBIDDEN",
        message:
          "Supabase isolation: Vercel Preview/Development cannot use the Production Supabase project. Point Preview at QA (wfjfqrhrvfxhtehipnwv) or leave the branch undeployed.",
      };
    }
    if (!expected) {
      // Preview already bound to QA is fail-closed enough without a duplicate env mirror.
      if (projectRef === QA_SUPABASE_PROJECT_REF) {
        return {
          ok: true,
          surface,
          code: "OK",
          projectRef,
          expected: QA_SUPABASE_PROJECT_REF,
        };
      }
      return {
        ok: false,
        surface,
        code: "EXPECTED_SUPABASE_REF_REQUIRED",
        message:
          "Supabase isolation: set ISSM_EXPECTED_SUPABASE_REF to the QA project ref on Preview deployments (wfjfqrhrvfxhtehipnwv).",
      };
    }
    if (expected === PRODUCTION_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        surface,
        code: "PREVIEW_EXPECTED_PRODUCTION_FORBIDDEN",
        message:
          "Supabase isolation: ISSM_EXPECTED_SUPABASE_REF must not be Production on Preview. Use the QA project ref.",
      };
    }
    if (expected !== QA_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        surface,
        code: "PREVIEW_EXPECTED_REF_NOT_QA",
        message:
          "Supabase isolation: approved Preview must set ISSM_EXPECTED_SUPABASE_REF to the QA project ref only.",
      };
    }
    if (projectRef !== expected) {
      return {
        ok: false,
        surface,
        code: "EXPECTED_SUPABASE_REF_MISMATCH",
        message:
          "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL project ref does not match ISSM_EXPECTED_SUPABASE_REF.",
      };
    }
  } else if (surface === "production") {
    if (projectRef === QA_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        surface,
        code: "PRODUCTION_QA_SUPABASE_FORBIDDEN",
        message:
          "Supabase isolation: Production deployment cannot use the QA Supabase project.",
      };
    }
    if (expected) {
      if (expected !== PRODUCTION_SUPABASE_PROJECT_REF) {
        return {
          ok: false,
          surface,
          code: "PRODUCTION_EXPECTED_REF_INVALID",
          message:
            "Supabase isolation: ISSM_EXPECTED_SUPABASE_REF on Production must be the Production project ref.",
        };
      }
      if (projectRef !== expected) {
        return {
          ok: false,
          surface,
          code: "EXPECTED_SUPABASE_REF_MISMATCH",
          message:
            "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL project ref does not match ISSM_EXPECTED_SUPABASE_REF.",
        };
      }
    } else if (projectRef !== PRODUCTION_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        surface,
        code: "PRODUCTION_SUPABASE_REF_UNEXPECTED",
        message:
          "Supabase isolation: Production deployment URL is not the known Production Supabase project. Set ISSM_EXPECTED_SUPABASE_REF explicitly if this is intentional.",
      };
    }
  } else {
    // local
    if (expected && projectRef !== expected) {
      return {
        ok: false,
        surface,
        code: "EXPECTED_SUPABASE_REF_MISMATCH",
        message:
          "Supabase isolation: NEXT_PUBLIC_SUPABASE_URL project ref does not match ISSM_EXPECTED_SUPABASE_REF.",
      };
    }
    if (!expected && projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
      return {
        ok: false,
        surface,
        code: "LOCAL_PRODUCTION_SUPABASE_REQUIRES_EXPECTED_REF",
        message:
          "Supabase isolation: local use of the Production Supabase project requires ISSM_EXPECTED_SUPABASE_REF set to the Production project ref. Prefer QA (wfjfqrhrvfxhtehipnwv) for day-to-day work.",
      };
    }
  }

  const keyChecks: Array<{ label: string; key: string | null | undefined }> = [
    { label: "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key: input.publishableKey },
  ];
  if (input.checkSecretKey) {
    keyChecks.push({ label: "SUPABASE_SECRET_KEY", key: input.secretKey });
  }

  for (const { label, key } of keyChecks) {
    const raw = String(key ?? "").trim();
    if (!raw) continue;
    const keyRef = extractSupabaseProjectRefFromApiKey(raw);
    if (!keyRef) {
      // Opaque / non-JWT keys cannot be statically paired; do not invent a guarantee.
      continue;
    }
    if (keyRef !== projectRef) {
      return {
        ok: false,
        surface,
        code: "SUPABASE_KEY_URL_REF_MISMATCH",
        message: `Supabase isolation: ${label} JWT project ref does not match NEXT_PUBLIC_SUPABASE_URL.`,
      };
    }
    if (surface === "preview" || surface === "development") {
      if (keyRef === PRODUCTION_SUPABASE_PROJECT_REF) {
        return {
          ok: false,
          surface,
          code: "PREVIEW_PRODUCTION_KEY_FORBIDDEN",
          message: `Supabase isolation: ${label} targets Production and cannot be used on Preview.`,
        };
      }
    }
  }

  return { ok: true, surface, projectRef };
}

export function assertSupabaseDeploymentIsolation(input: SupabaseIsolationInput): void {
  const result = evaluateSupabaseDeploymentIsolation(input);
  if (!result.ok) {
    throw new SupabaseDeploymentIsolationError(result.code, result.message, result.surface);
  }
}

/**
 * Public/browser-safe env assert. Never reads service-role or other privileged secrets.
 * For secret-key JWT pairing, use `assertSupabaseDeploymentIsolationFromEnv` in
 * `supabase-deployment-isolation.server.ts`.
 *
 * Surface detection order:
 * 1. VERCEL_ENV (server / build)
 * 2. ISSM_DEPLOYMENT_SURFACE (inlined from next.config at build time for client bundles)
 * 3. NEXT_PUBLIC_VERCEL_ENV (optional operator-set)
 * 4. VERCEL=1 → treat as preview (fail closed)
 */
export function assertPublicSupabaseDeploymentIsolationFromEnv(): void {
  const expectedProjectRef =
    process.env.ISSM_EXPECTED_SUPABASE_REF ||
    process.env.NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF ||
    process.env.ISSM_EXPECTED_SUPABASE_REF_BUILD ||
    "";

  const vercelEnv =
    process.env.VERCEL_ENV ||
    process.env.ISSM_DEPLOYMENT_SURFACE ||
    process.env.NEXT_PUBLIC_VERCEL_ENV ||
    "";

  assertSupabaseDeploymentIsolation({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    expectedProjectRef,
    vercelEnv,
    vercel: process.env.VERCEL,
    checkSecretKey: false,
  });
}

/** @deprecated Prefer assertPublicSupabaseDeploymentIsolationFromEnv in shared/browser code. */
export function assertSupabaseDeploymentIsolationFromEnv(): void {
  assertPublicSupabaseDeploymentIsolationFromEnv();
}
