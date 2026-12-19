import { NextResponse } from "next/server";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Deferred GSA dashboard panels — platform data + storage after primary KPIs.
 */
export async function POST() {
  const receivedAt = Date.now();
  try {
    await requireGlobalSuperAdmin();
    const [{ getPlatformDataOverview }, { getPlatformStorageOverview }] = await Promise.all([
      import("@/server/services/global-admin/platform-data"),
      import("@/server/services/global-admin/platform-storage"),
    ]);

    const [platformSettled, storageSettled] = await Promise.allSettled([
      getPlatformDataOverview(),
      getPlatformStorageOverview(),
    ]);

    const platformData =
      platformSettled.status === "fulfilled" ? platformSettled.value : null;
    const storageOverview =
      storageSettled.status === "fulfilled" ? storageSettled.value : null;
    const platformDataError =
      platformSettled.status === "rejected"
        ? isAppError(platformSettled.reason)
          ? platformSettled.reason.safeMessage
          : "Platform data could not be loaded."
        : undefined;
    const storageError =
      storageSettled.status === "rejected"
        ? isAppError(storageSettled.reason)
          ? storageSettled.reason.safeMessage
          : "Storage could not be loaded."
        : undefined;

    return NextResponse.json(
      {
        ok: true as const,
        platformData,
        storageOverview,
        platformDataError,
        storageError,
        routeTotalMs: Date.now() - receivedAt,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("GSA dashboard secondary API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message, routeTotalMs: Date.now() - receivedAt },
      { status, headers: NO_STORE },
    );
  }
}
