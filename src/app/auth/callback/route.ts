import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";

function safeRedirectPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }
  return value;
}

type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

/**
 * Auth code exchange must write session cookies onto the redirect response.
 * Setting cookies only via next/headers (or discarding them on a bare redirect)
 * leaves the browser without a durable session after password-reset / OAuth flows.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const next = safeRedirectPath(url.searchParams.get("next"));
  const redirectUrl = new URL(next, request.nextUrl.origin);
  const cookiesToSet: SessionCookie[] = [];

  if (code && isPublicSupabaseConfigured()) {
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
    await supabase.auth.exchangeCodeForSession(code);
  }

  const response = NextResponse.redirect(redirectUrl);
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options);
  }
  return response;
}
