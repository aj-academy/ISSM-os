import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  requestHasSupabaseAuthCookie,
  resolveAuthProbe,
  type AuthProbeResult,
} from "@/lib/auth/proxy-auth-probe";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";

export type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

export type { AuthProbeResult };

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

/**
 * Refresh/validate the Auth user for edge routing.
 * Uses getUser() (not getSession) for security decisions.
 * Transient Auth/network failures with existing auth cookies must not
 * be reported as a verified missing user, and must not clear cookies.
 */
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

  const hasAuthCookie = requestHasSupabaseAuthCookie(request.cookies.getAll());

  let user: Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"] = null;
  let error: unknown | null = null;

  try {
    const result = await supabase.auth.getUser();
    user = result.data.user;
    error = result.error ?? null;
  } catch (thrown) {
    // Transport/runtime failure contacting Auth — never invent a logout.
    error = thrown;
    user = null;
  }

  const authProbe = resolveAuthProbe({
    userId: user?.id ?? null,
    error,
    hasAuthCookie,
  });

  if (user && authProbe === "ok") {
    return { response, user, supabase, cookiesToSet, authProbe };
  }

  if (authProbe === "unreachable") {
    // Do not propagate failed-refresh cookie clears — keep the request cookies intact.
    const clean = NextResponse.next({
      request: { headers: requestHeaders },
    });
    clean.headers.set("x-issm-auth-probe", "unreachable");
    return {
      response: clean,
      user: null,
      supabase,
      cookiesToSet: [],
      authProbe,
    };
  }

  return {
    response,
    user: null,
    supabase,
    cookiesToSet,
    authProbe: "missing" as AuthProbeResult,
  };
}
