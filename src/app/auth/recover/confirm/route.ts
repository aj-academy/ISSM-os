import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isValidTokenHash,
  parseAllowedOtpType,
  recoveryFailurePath,
  resolveRecoveryNext,
  resolveSafeRequestOrigin,
} from "@/lib/auth/recovery-callback";
import { resolveAppUrl } from "@/lib/env/app-url";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";
import { logger } from "@/lib/logger/logger";
import {
  clearRecoveryStateOnResponse,
  issueRecoveryStateOnResponse,
} from "@/server/auth/recovery-state-cookies";

type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

function allowedRecoveryOrigins(requestOrigin: string): string[] {
  const origins = [requestOrigin, "https://one.issm.in", "https://issm-os.vercel.app"];
  try {
    origins.push(resolveAppUrl());
  } catch {
    // Preview fallback without VERCEL_URL still retains requestOrigin.
  }
  return [...new Set(origins)];
}

/**
 * POST-only recovery confirmation.
 * Email scanners that only GET the /auth/recover interstitial cannot consume the
 * one-time TokenHash. Cross-browser recovery works because verifyOtp does not
 * require a PKCE verifier from the Forgot Password browser.
 *
 * All redirects from POST use HTTP 303 See Other so the browser transitions
 * from POST to GET on /reset-password or /forgot-password instead of re-POSTing
 * (HTTP 307), which causes Next.js App Router to return 405 Method Not Allowed.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const tokenHash = form ? String(form.get("token_hash") ?? "") : "";
  const otpType = parseAllowedOtpType(form ? String(form.get("type") ?? "") : null);
  const nextParam = form ? String(form.get("next") ?? "") || null : null;
  const redirectToParam = form ? String(form.get("redirect_to") ?? "") || null : null;

  const requestOrigin = resolveSafeRequestOrigin(request);
  const next = resolveRecoveryNext({
    nextParam,
    redirectToParam,
    allowedOrigins: allowedRecoveryOrigins(requestOrigin),
    otpType: otpType ?? "recovery",
  });

  if (!isPublicSupabaseConfigured() || !isValidTokenHash(tokenHash) || otpType === null) {
    logger.warn("Recovery confirm rejected malformed request", {
      reason: !isPublicSupabaseConfigured()
        ? "AUTH_NOT_CONFIGURED"
        : otpType === null
          ? "INVALID_OTP_TYPE"
          : "INVALID_TOKEN_HASH",
    });
    const failureResponse = NextResponse.redirect(
      new URL(recoveryFailurePath(next), requestOrigin),
      303,
    );
    clearRecoveryStateOnResponse(failureResponse);
    return failureResponse;
  }

  assertPublicSupabaseDeploymentIsolationFromEnv();
  const env = getPublicEnv();
  const cookiesToSet: SessionCookie[] = [];

  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(nextCookies) {
          cookiesToSet.length = 0;
          for (const cookie of nextCookies) {
            cookiesToSet.push(cookie);
            request.cookies.set(cookie.name, cookie.value);
          }
        },
      },
    },
  );

  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash.trim(),
    type: otpType,
  });

  if (error) {
    // Never propagate partial or invalid session cookies on failed verification.
    cookiesToSet.length = 0;
    logger.warn("Recovery verifyOtp failed", {
      reason: "VERIFY_OTP_FAILED",
      status: error.status ?? null,
    });
    const failureResponse = NextResponse.redirect(
      new URL(recoveryFailurePath(next), requestOrigin),
      303,
    );
    clearRecoveryStateOnResponse(failureResponse);
    return failureResponse;
  }

  let verifiedUserId = data?.user?.id ?? data?.session?.user?.id ?? null;
  let accessToken = data?.session?.access_token ?? null;

  if (!verifiedUserId && typeof supabase.auth.getUser === "function") {
    const userResult = await supabase.auth.getUser().catch(() => null);
    verifiedUserId = userResult?.data?.user?.id ?? null;
  }
  if (!accessToken && typeof supabase.auth.getSession === "function") {
    const sessionResult = await supabase.auth.getSession().catch(() => null);
    accessToken = sessionResult?.data?.session?.access_token ?? null;
    verifiedUserId = verifiedUserId ?? sessionResult?.data?.session?.user?.id ?? null;
  }

  if (!verifiedUserId || !accessToken) {
    cookiesToSet.length = 0;
    logger.warn("Recovery verifyOtp succeeded without verified session", {
      reason: !verifiedUserId ? "MISSING_VERIFIED_USER" : "MISSING_ACCESS_TOKEN",
    });
    const failureResponse = NextResponse.redirect(
      new URL(recoveryFailurePath(next), requestOrigin),
      303,
    );
    clearRecoveryStateOnResponse(failureResponse);
    return failureResponse;
  }

  const response = NextResponse.redirect(new URL(next, requestOrigin), 303);
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options);
  }

  try {
    issueRecoveryStateOnResponse(response, {
      userId: verifiedUserId,
      accessToken,
      flow: otpType,
    });
  } catch {
    logger.error("Recovery state signing unavailable", {
      reason: "RECOVERY_STATE_SIGNING_FAILED",
    });
    const failResponse = NextResponse.redirect(
      new URL(recoveryFailurePath(next), requestOrigin),
      303,
    );
    clearRecoveryStateOnResponse(failResponse);
    return failResponse;
  }

  return response;
}

export async function GET(request: NextRequest) {
  // Never verify on GET — send the user back to the interstitial with the same query.
  const url = request.nextUrl.clone();
  url.pathname = "/auth/recover";
  return NextResponse.redirect(url);
}
