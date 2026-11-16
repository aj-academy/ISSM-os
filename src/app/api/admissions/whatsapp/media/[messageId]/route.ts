import { NextResponse } from "next/server";
import { isAppError } from "@/lib/errors/app-error";
import { fetchWhatsAppMediaForStaff } from "@/server/services/admissions/communications/whatsapp-media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Authenticated media proxy. Never exposes Meta access tokens or permanent
 * signed URLs — streams bytes after institution/conversation authorization.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ messageId: string }> },
) {
  try {
    const { messageId } = await context.params;
    const media = await fetchWhatsAppMediaForStaff({ messageId });
    const headers = new Headers();
    headers.set("Content-Type", media.contentType);
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("X-Content-Type-Options", "nosniff");
    if (media.filename) {
      headers.set(
        "Content-Disposition",
        `inline; filename="${media.filename.replace(/[^\w.\-]+/g, "_").slice(0, 180)}"`,
      );
    }
    return new NextResponse(media.bytes, { status: 200, headers });
  } catch (error) {
    if (isAppError(error)) {
      const status =
        error.code === "UNAUTHENTICATED"
          ? 401
          : error.code === "FORBIDDEN"
            ? 403
            : error.code === "NOT_FOUND"
              ? 404
              : error.code === "VALIDATION_ERROR"
                ? 400
                : 500;
      return NextResponse.json({ error: error.safeMessage }, { status });
    }
    return NextResponse.json({ error: "Media could not be loaded." }, { status: 500 });
  }
}
