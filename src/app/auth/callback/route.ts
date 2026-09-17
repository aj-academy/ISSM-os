import { NextResponse, type NextRequest } from "next/server";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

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

  if (code) {
    const supabase = await createAuthenticatedServerClient();
    await supabase.auth.exchangeCodeForSession(code);
  }

  // Use the request origin so production hosts stay correct even if
  // NEXT_PUBLIC_APP_URL was left as localhost during local development.
  return NextResponse.redirect(new URL(next, request.nextUrl.origin));
}
