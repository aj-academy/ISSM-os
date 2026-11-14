import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { assertPublicSupabaseDeploymentIsolationFromEnv } from "@/lib/env/supabase-deployment-isolation";

export type SessionCookie = {
  name: string;
  value: string;
  options?: CookieOptions;
};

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
    return { response, user: null, cookiesToSet };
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
  } = await supabase.auth.getUser();

  return { response, user, supabase, cookiesToSet };
}
