import { NextResponse, type NextRequest } from "next/server";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getPublicEnv } from "@/lib/env/public";

function safeRedirectPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }
  return value;
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const next = safeRedirectPath(url.searchParams.get("next"));
  const env = getPublicEnv();

  if (code) {
    const supabase = await createAuthenticatedServerClient();
    await supabase.auth.exchangeCodeForSession(code);
  }

  return NextResponse.redirect(new URL(next, env.NEXT_PUBLIC_APP_URL));
}
