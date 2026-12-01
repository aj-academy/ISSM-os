import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isValidTokenHash,
  parseAllowedOtpType,
  recoveryFailurePath,
  resolveRecoveryNext,
} from "@/lib/auth/recovery-callback";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";

type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

/**
 * POST-only recovery confirmation.
 * Email scanners that only GET the /auth/recover interstitial cannot consume the
 * one-time TokenHash. Cross-browser recovery works because verifyOtp does not
 * require a PKCE verifier from the Forgot Password browser.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const tokenHash = form ? String(form.get("token_hash") ?? "") : "";
  const otpType = parseAllowedOtpType(form ? String(form.get("type") ?? "") : null);
  const nextParam = form ? String(form.get("next") ?? "") || null : null;
  const redirectToParam = form ? String(form.get("redirect_to") ?? "") || null : null;

  const next = resolveRecoveryNext({
    nextParam,
    redirectToParam,
    allowedOrigins: [
      request.nextUrl.origin,
      "https://one.issm.in",
      "https://issm-os.vercel.app",
    ],
    otpType: otpType ?? "recovery",
  });

  if (!isPublicSupabaseConfigured() || !isValidTokenHash(tokenHash) || otpType === null) {
    return NextResponse.redirect(new URL(recoveryFailurePath(next), request.nextUrl.origin));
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

  const { error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash.trim(),
    type: otpType,
  });

  if (error) {
    return NextResponse.redirect(new URL(recoveryFailurePath(next), request.nextUrl.origin));
  }

  const response = NextResponse.redirect(new URL(next, request.nextUrl.origin));
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options);
  }
  return response;
}

export async function GET(request: NextRequest) {
  // Never verify on GET — send the user back to the interstitial with the same query.
  const url = request.nextUrl.clone();
  url.pathname = "/auth/recover";
  return NextResponse.redirect(url);
}
