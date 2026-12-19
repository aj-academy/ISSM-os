import { NextResponse } from "next/server";
import { CAMPUS_ALL_VALUE, CAMPUS_COOKIE } from "@/lib/campus/view-context";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isGlobalSuperAdminRole } from "@/types/roles";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Fast server-validated campus switcher for GSA and multi-campus staff.
 * Validates live membership/institution/ACTIVE status without 4-layout revalidatePath overhead.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { campusId?: unknown };
    const campusId = typeof body.campusId === "string" ? body.campusId.trim() : "";

    if (campusId.toUpperCase() === CAMPUS_ALL_VALUE) {
      const session = await requireActiveUser();
      if (!isGlobalSuperAdminRole(session.roles)) {
        return NextResponse.json(
          { ok: false as const, message: "Only Global Super Admin can view all campuses." },
          { status: 403, headers: NO_STORE },
        );
      }
      const response = NextResponse.json(
        {
          ok: true as const,
          campusId: null,
          campusCode: CAMPUS_ALL_VALUE,
          campusName: "All",
        },
        { status: 200, headers: NO_STORE },
      );
      response.cookies.set(CAMPUS_COOKIE, "", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
        secure: process.env.NODE_ENV === "production",
      });
      return response;
    }

    if (!UUID_RE.test(campusId)) {
      return NextResponse.json(
        { ok: false as const, message: "Choose an active campus in your institution." },
        { status: 400, headers: NO_STORE },
      );
    }

    const supabase = await createAuthenticatedServerClient();
    const [session, campusRes] = await Promise.all([
      requireActiveUser(),
      supabase
        .from("campuses")
        .select("id, code, name, status, institution_id")
        .eq("id", campusId)
        .eq("status", "ACTIVE")
        .maybeSingle(),
    ]);

    const isGsa = isGlobalSuperAdminRole(session.roles);
    if (!isGsa) {
      let authorizedIds: string[] = [];
      if (Array.isArray(session.activeCampusIds)) {
        authorizedIds = session.activeCampusIds.filter(Boolean);
      } else {
        const { loadActiveCampusAccessRowsForUser } = await import(
          "@/server/services/campuses/session-campus-prefetch"
        );
        const prefetched = await loadActiveCampusAccessRowsForUser(session.user.id);
        authorizedIds = prefetched.rows
          .filter((row) => row.institution_id === session.user.institution_id)
          .map((row) => row.campus_id)
          .filter(Boolean);
      }
      if (authorizedIds.length <= 1) {
        return NextResponse.json(
          {
            ok: false as const,
            message: "Campus switching is only available for multi-campus staff.",
          },
          { status: 403, headers: NO_STORE },
        );
      }
      if (!authorizedIds.includes(campusId)) {
        return NextResponse.json(
          { ok: false as const, message: "That campus is not in your authorized campus set." },
          { status: 403, headers: NO_STORE },
        );
      }
    }

    const { data: campus, error } = campusRes;
    if (error || !campus?.id || campus.institution_id !== session.user.institution_id) {
      return NextResponse.json(
        { ok: false as const, message: "Choose an active campus in your institution." },
        { status: 403, headers: NO_STORE },
      );
    }

    const response = NextResponse.json(
      {
        ok: true as const,
        campusId: campus.id,
        campusCode: campus.code,
        campusName: campus.name,
      },
      { status: 200, headers: NO_STORE },
    );
    response.cookies.set(CAMPUS_COOKIE, campus.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
    });
    return response;
  } catch (error) {
    if (isAppError(error)) {
      const status = error.code === "UNAUTHENTICATED" ? 401 : error.code === "FORBIDDEN" ? 403 : 400;
      return NextResponse.json(
        { ok: false as const, message: error.safeMessage },
        { status, headers: NO_STORE },
      );
    }
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message },
      { status, headers: NO_STORE },
    );
  }
}

