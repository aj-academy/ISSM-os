import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  classifySessionProbeError,
  isTransientSessionFailure,
} from "@/lib/auth/session-validation";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";

export type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

export type AuthProbeResult = "ok" | "missing" | "unreachable";

/** Apply refreshed auth cookies onto a response (e.g. redirects). */
export function applySessionCookies(response: NextResponse, cookiesToSet: SessionCookie[]) {
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options);
  }
  return response;
}

export function redirectWithSessionCookies(
  url: URL,
  cookiesToSet: SessionCookie[],
) {
  return applySessionCookies(NextResponse.redirect(url), cookiesToSet);
}

function hasSupabaseAuthCookie(request: NextRequest) {
  return request.cookies.getAll().some((cookie) => {
    const name = cookie.name.toLowerCase();
    return (
      name.includes("auth-token") ||
      (name.includes("sb-") && name.includes("auth")) ||
      (name.startsWith("sb-") && Boolean(cookie.value))
    );
  });
}

export async function refreshSession(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-issm-pathname", request.nextUrl.pathname);
  const search = request.nextUrl.search;
  requestHeaders.set("x-issm-search", search.length <= 512 ? search : "");
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  const cookiesToSet: SessionCookie[] = [];

  if (!isPublicSupabaseConfigured()) {
    return { response, user: null, cookiesToSet, authProbe: "missing" as AuthProbeResult };
  }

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
            response.cookies.set(cookie.name, cookie.value, cookie.options);
          }
        },
      },
    },
  );

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (user) {
    return { response, user, supabase, cookiesToSet, authProbe: "ok" as AuthProbeResult };
  }

  if (error && hasSupabaseAuthCookie(request)) {
    const status = classifySessionProbeError(error);
    if (isTransientSessionFailure(status)) {
      // Do not propagate failed-refresh cookie clears — keep the request cookies intact.
      const clean = NextResponse.next({
        request: { headers: requestHeaders },
      });
      return {
        response: clean,
        user: null,
        supabase,
        cookiesToSet: [],
        authProbe: "unreachable" as AuthProbeResult,
      };
    }
  }

  return {
    response,
    user: null,
    supabase,
    cookiesToSet,
    authProbe: "missing" as AuthProbeResult,
  };
}
