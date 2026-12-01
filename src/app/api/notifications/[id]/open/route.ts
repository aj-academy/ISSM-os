import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors/app-error";
import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import {
  isNotificationsEnabledForCurrentUser,
  resolveAuthorizedNotificationTarget,
} from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const url = new URL(request.url);
  if (!isNotificationsEnabled()) {
    return NextResponse.redirect(new URL("/admissions/dashboard", url.origin), { status: 302 });
  }
  try {
    if (!(await isNotificationsEnabledForCurrentUser({ throwAuthErrors: true }))) {
      return NextResponse.redirect(new URL("/admissions/dashboard", url.origin), { status: 302 });
    }
    const { id } = await context.params;
    const resolution = await resolveAuthorizedNotificationTarget(id);
    return NextResponse.redirect(new URL(resolution.targetPath, url.origin), {
      status: 302,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "UNAUTHENTICATED") {
      const loginUrl = new URL("/admissions/login", url.origin);
      return NextResponse.redirect(loginUrl, { status: 302 });
    }
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return NextResponse.redirect(new URL("/unauthorized", url.origin), { status: 302 });
    }
    return NextResponse.redirect(new URL("/admissions/notifications?notice=unavailable", url.origin), {
      status: 302,
    });
  }
}
