import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isPasswordResetDestination,
  recoveryFailurePath,
} from "@/lib/auth/recovery-callback";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";

function safeRedirectPath(value: string | null) {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(value, "http://local.invalid");
    if (
      parsed.origin !== "http://local.invalid" ||
      parsed.pathname === "/auth/callback" ||
      parsed.pathname.startsWith("/auth/callback/")
    ) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

type AllowedOtpType = "invite" | "recovery";

function parseAllowedOtpType(value: string | null): AllowedOtpType | null {
  if (value === "invite" || value === "recovery") {
    return value;
  }
  return null;
}

function isValidTokenHash(value: string | null): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return false;
  return !/[\s\u0000-\u001f\u007f]/.test(trimmed);
}

type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

/**
 * Auth code exchange and token-hash verification must write session cookies onto
 * the redirect response. Setting cookies only via next/headers (or discarding them
 * on a bare redirect) leaves the browser without a durable session after
 * invitation / password-reset / OAuth flows.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const hasCode = url.searchParams.has("code");
  const hasTokenHash = url.searchParams.has("token_hash");
  const hasOtpType = url.searchParams.has("type");
  const code = url.searchParams.get("code")?.trim() || null;
  const rawTokenHash = url.searchParams.get("token_hash");
  const otpType = parseAllowedOtpType(url.searchParams.get("type"));
  const next = safeRedirectPath(url.searchParams.get("next"));
  const cookiesToSet: SessionCookie[] = [];
  let exchangeSucceeded = false;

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

      const { error } = canExchangeCode
        ? await supabase.auth.exchangeCodeForSession(code!)
        : await supabase.auth.verifyOtp({
            token_hash: rawTokenHash!.trim(),
            type: otpType!,
          });

      if (error) {
        // Do not propagate partial/invalid session cookies after a failed exchange/verification.
        cookiesToSet.length = 0;
        exchangeSucceeded = false;
      } else {
        exchangeSucceeded = true;
      }
    }
  }

  const resetDestination = isPasswordResetDestination(next);
  const hasAuthAttempt = hasCode || hasTokenHash || hasOtpType;
  const exchangeFailed = hasAuthAttempt && !exchangeSucceeded;
  const missingCodeForReset = !hasAuthAttempt && resetDestination;

  if (exchangeFailed || missingCodeForReset) {
    const failureUrl = new URL(recoveryFailurePath(next), request.nextUrl.origin);
    return NextResponse.redirect(failureUrl);
  }

  const redirectUrl = new URL(next, request.nextUrl.origin);
  const response = NextResponse.redirect(redirectUrl);
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options);
  }
  return response;
}
