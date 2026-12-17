import { NextResponse } from "next/server";
import { getPublicEnv, isPublicSupabaseConfigured } from "@/lib/env/public";
import { toSafeClientError } from "@/lib/errors/app-error";
import { isNotificationsEnabled, realtimeTopicForUser } from "@/lib/notifications/v1-config";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isUserNotificationPilotEligible } from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

/**
 * Issues the authenticated user's own Realtime connection config + access token
 * for their private user/institution broadcast channel.
 * Never exposes service-role keys or another user's topic.
 */
export async function GET() {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, code: "FEATURE_DISABLED" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const session = await requireActiveUser();
    const supabase = await createAuthenticatedServerClient();
    if (
      !(await isUserNotificationPilotEligible(
        supabase,
        session.user.id,
        session.user.institution_id,
        session.dataClass,
      ))
    ) {
      return NextResponse.json(
        { ok: false, code: "FEATURE_DISABLED" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    const { data, error } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token ?? null;
    const sessionUserId = data.session?.user?.id ?? null;
    if (error || !accessToken || (sessionUserId && sessionUserId !== session.user.id)) {
      return NextResponse.json(
        { ok: false, message: "Authentication required." },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }

    const env = getPublicEnv();
    const baseUrl = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "");
    return NextResponse.json(
      {
        ok: true,
        realtimeUrl: `${baseUrl}/realtime/v1`,
        apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        topic: realtimeTopicForUser(session.user.institution_id, session.user.id),
        accessToken,
        userId: session.user.id,
        institutionId: session.user.institution_id,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}
