import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  accessTokenStillFresh,
  isSessionCookieWriteFresher,
  readAccessTokenClaimsFromCookies,
} from "@/lib/auth/access-token-claims";
import {
  hasSupabaseAuthCookieName,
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

function isPublicAuthEntryGet(request: NextRequest): boolean {
  if (request.method !== "GET") return false;
  const pathname = request.nextUrl.pathname;
  return (
    pathname === "/login" ||
    pathname.endsWith("/login") ||
    pathname === "/forgot-password" ||
    pathname === "/offline"
  );
}

/**
 * Refresh and validate the Auth user for proxy routing.
 * Uses getUser() (not getSession) for security decisions.
 * Transient Auth/network failures with existing auth cookies must not
 * be reported as a verified missing user, and must not clear cookies.
 */
export async function refreshSession(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-issm-pathname", request.nextUrl.pathname);
  const search = request.nextUrl.search;
  requestHeaders.set("x-issm-search", search.length <= 512 ? search : "");
  const forward = () => NextResponse.next({ request: { headers: requestHeaders } });
  const incomingCookies = request.cookies.getAll();
  const hasAuthCookie = requestHasSupabaseAuthCookie(incomingCookies);

  if (isPublicAuthEntryGet(request) || !hasAuthCookie || !isPublicSupabaseConfigured()) {
    return { response: forward(), user: null, cookiesToSet: [], authProbe: "missing" as AuthProbeResult };
  }

  // Local JWT still fresh → skip Auth getUser/refresh. Cuts multi-tab + notification
  // refresh storms that produced HTTP 409 concurrent refresh conflicts in Production.
  const localClaims = readAccessTokenClaimsFromCookies(incomingCookies);
  if (accessTokenStillFresh(localClaims) && localClaims) {
    return {
      response: forward(),
      // Proxy only gates on presence; route handlers still call getUser/requireAuthenticatedUser.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- minimal routing identity
      user: { id: localClaims.sub } as any,
      cookiesToSet: [],
      authProbe: "ok" as AuthProbeResult,
    };
  }

  assertPublicSupabaseDeploymentIsolationFromEnv();

  const env = getPublicEnv();
  const pending = new Map<string, SessionCookie>();
  const storage = new Map(incomingCookies.map((cookie) => [cookie.name, cookie]));
  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return [...storage.values()];
        },
        setAll(nextCookies) {
          for (const cookie of nextCookies) {
            const incoming = storage.get(cookie.name)?.value;
            // Never let a slower concurrent refresh overwrite a newer rotated cookie.
            if (
              cookie.value &&
              cookie.options?.maxAge !== 0 &&
              hasSupabaseAuthCookieName(cookie.name) &&
              incoming &&
              !isSessionCookieWriteFresher(incoming, cookie.value)
            ) {
              continue;
            }
            pending.set(cookie.name, cookie);
            if (cookie.options?.maxAge === 0) storage.delete(cookie.name);
            else storage.set(cookie.name, { name: cookie.name, value: cookie.value });
          }
        },
      },
    },
  );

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

  const rotated = [...pending.values()].some(({ name, value, options }) =>
    hasSupabaseAuthCookieName(name) && value !== "" && options?.maxAge !== 0,
  );
  // A refresh can succeed before the user lookup fails. Keep the new token in that
  // case, including chunk removals. Drop clear-only writes from transient failures.
  const cookiesToSet = authProbe === "unreachable" && !rotated ? [] : [...pending.values()];
  if (cookiesToSet.length > 0) {
    for (const { name, value, options } of cookiesToSet) {
      if (options?.maxAge === 0) request.cookies.delete(name);
      else request.cookies.set(name, value);
    }
    const cookieHeader = request.headers.get("cookie");
    if (cookieHeader) requestHeaders.set("cookie", cookieHeader);
    else requestHeaders.delete("cookie");
  }

  const response = applySessionCookies(forward(), cookiesToSet);
  if (authProbe === "unreachable") response.headers.set("x-issm-auth-probe", "unreachable");
  return { response, user, cookiesToSet, authProbe };
}
