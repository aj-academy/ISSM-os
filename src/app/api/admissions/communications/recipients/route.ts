import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Shared CRM recipient selector for Email and WhatsApp Campaigns.
 * Authz stays inside Lead Ops services. Does not send messages.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "page";
    const service = await import(
      "@/server/services/admissions/communications/recipient-selector"
    );

    if (action === "catalogues") {
      const catalogues = await service.listCampaignRecipientCatalogues();
      return NextResponse.json({ ok: true as const, catalogues }, { headers: NO_STORE_HEADERS });
    }

    if (action === "evaluate") {
      const leadIds = Array.isArray(body.leadIds)
        ? body.leadIds.filter((id): id is string => typeof id === "string")
        : [];
      const channel = body.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL";
      const result = await service.evaluateCampaignRecipientSelection({ channel, leadIds });
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }

    if (action === "snapshot") {
      const result = await service.createCampaignRecipientSnapshot(body);
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }

    if (action === "revalidate") {
      const snapshotId = typeof body.snapshotId === "string" ? body.snapshotId : "";
      const result = await service.revalidateCampaignRecipientSnapshot(snapshotId);
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }

    if (action === "recordEmailConsent") {
      const leadIds = Array.isArray(body.leadIds)
        ? body.leadIds.filter((id): id is string => typeof id === "string")
        : [];
      const result = await service.recordSelectedEmailMarketingConsent({
        leadIds,
        snapshotId: typeof body.snapshotId === "string" ? body.snapshotId : null,
        evidenceNote: typeof body.evidenceNote === "string" ? body.evidenceNote : "",
      });
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }

    const includeCatalogues = body.includeCatalogues === true;
    const [page, catalogues] = await Promise.all([
      service.listCampaignRecipientPage(body),
      includeCatalogues ? service.listCampaignRecipientCatalogues() : Promise.resolve(null),
    ]);
    return NextResponse.json(
      { ok: true as const, ...page, catalogues },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Communications recipient selector API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, code: safe.code, message: safe.message },
      { status: safe.code === "INTERNAL_ERROR" ? 500 : status, headers: NO_STORE_HEADERS },
    );
  }
}
