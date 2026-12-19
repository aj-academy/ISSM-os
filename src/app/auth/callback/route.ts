import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isPasswordResetDestination,
  isValidTokenHash,
  parseAllowedOtpType,
  recoveryFailurePath,
  resolveRecoveryNext,
  resolveSafeRequestOrigin,
} from "@/lib/auth/recovery-callback";
import { resolveAppUrl } from "@/lib/env/app-url";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";
import {
  clearRecoveryStateOnResponse,
  issueRecoveryStateOnResponse,
} from "@/server/auth/recovery-state-cookies";

type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

function allowedCallbackOrigins(requestOrigin: string): string[] {
  const origins = [requestOrigin, "https://one.issm.in", "https://issm-os.vercel.app"];
  try {
    origins.push(resolveAppUrl());
  } catch {
    // Ignore when Preview URL is unavailable.
  }
  return [...new Set(origins)];
}

/**
 * Auth code exchange and token-hash verification must write session cookies onto
 * the redirect response. Setting cookies only via next/headers (or discarding them
 * on a bare redirect) leaves the browser without a durable session after
 * invitation / password-reset / OAuth flows.
 *
 * Recovery emails should prefer TokenHash → /auth/recover (confirm POST) so the
 * flow works cross-browser without a PKCE verifier and survives email scanners.
 * This route still accepts TokenHash GET and PKCE ?code= for invite/compat.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const hasCode = url.searchParams.has("code");
  const hasTokenHash = url.searchParams.has("token_hash");
  const hasOtpType = url.searchParams.has("type");
  const code = url.searchParams.get("code")?.trim() || null;
  const rawTokenHash = url.searchParams.get("token_hash");
  const otpType = parseAllowedOtpType(url.searchParams.get("type"));
  const requestOrigin = resolveSafeRequestOrigin(request);
  const next = resolveRecoveryNext({
    nextParam: url.searchParams.get("next"),
    redirectToParam: url.searchParams.get("redirect_to"),
    allowedOrigins: allowedCallbackOrigins(requestOrigin),
    otpType,
  });
  const cookiesToSet: SessionCookie[] = [];
  let exchangeSucceeded = false;
  let verifiedUserId: string | null = null;
  let accessToken: string | null = null;

  const mixedAuthFlow = hasCode && (hasTokenHash || hasOtpType);

  if (!mixedAuthFlow && isPublicSupabaseConfigured()) {
    const canExchangeCode = hasCode && !hasTokenHash && !hasOtpType && Boolean(code);
    const canVerifyTokenHash =
      !hasCode && (hasTokenHash || hasOtpType) && isValidTokenHash(rawTokenHash) && otpType !== null;

    if (canExchangeCode || canVerifyTokenHash) {
      assertPublicSupabaseDeploymentIsolationFromEnv();
      const env = getPublicEnv();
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

      const result = canExchangeCode
        ? await supabase.auth.exchangeCodeForSession(code!)
        : await supabase.auth.verifyOtp({
            token_hash: rawTokenHash!.trim(),
            type: otpType!,
          });

      if (result.error) {
        // Do not propagate partial/invalid session cookies after a failed exchange/verification.
        cookiesToSet.length = 0;
        exchangeSucceeded = false;
      } else {
        exchangeSucceeded = true;
        const resultData = (result as {
          data?: {
            user?: { id?: string } | null;
            session?: { access_token?: string; user?: { id?: string } | null } | null;
          } | null;
        }).data;
        verifiedUserId = resultData?.user?.id ?? resultData?.session?.user?.id ?? null;
        accessToken = resultData?.session?.access_token ?? null;

        if (!verifiedUserId && typeof supabase.auth.getUser === "function") {
          const userResult = await supabase.auth.getUser().catch(() => null);
          verifiedUserId = userResult?.data?.user?.id ?? null;
        }
        if (!accessToken && typeof supabase.auth.getSession === "function") {
          const sessionResult = await supabase.auth.getSession().catch(() => null);
          accessToken = sessionResult?.data?.session?.access_token ?? null;
          verifiedUserId = verifiedUserId ?? sessionResult?.data?.session?.user?.id ?? null;
        }
      }
    }
  }

  const resetDestination = isPasswordResetDestination(next);
  const hasAuthAttempt = hasCode || hasTokenHash || hasOtpType;
  const exchangeFailed = hasAuthAttempt && !exchangeSucceeded;
  const missingCodeForReset = !hasAuthAttempt && resetDestination;
  // Recovery/invite OTP without a successful session must never fall through to "/".
  const recoveryWithoutDestination =
    !hasAuthAttempt && (otpType === "recovery" || otpType === "invite");

  if (exchangeFailed || missingCodeForReset || recoveryWithoutDestination) {
    const failureUrl = new URL(recoveryFailurePath(next), requestOrigin);
    const failureResponse = NextResponse.redirect(failureUrl);
    clearRecoveryStateOnResponse(failureResponse);
    return failureResponse;
  }

  const redirectUrl = new URL(next, requestOrigin);
  const response = NextResponse.redirect(redirectUrl);
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options);
  }

  if (exchangeSucceeded && (resetDestination || otpType === "recovery" || otpType === "invite")) {
    const flow = otpType === "invite" ? "invite" : "recovery";
    if (verifiedUserId) {
      try {
        issueRecoveryStateOnResponse(response, {
          userId: verifiedUserId,
          accessToken,
          flow,
        });
      } catch {
        const failureUrl = new URL(recoveryFailurePath(next), requestOrigin);
        const failureResponse = NextResponse.redirect(failureUrl);
        clearRecoveryStateOnResponse(failureResponse);
        return failureResponse;
      }
    }
  }

  return response;
}
