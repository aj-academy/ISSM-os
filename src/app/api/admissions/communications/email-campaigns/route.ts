import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "list";
    const service = await import("@/server/services/admissions/communications/email-campaigns");

    if (action === "list" || action === "workspace") {
      const workspace = await service.getEmailCampaignWorkspace();
      return NextResponse.json({ ok: true as const, ...workspace }, { headers: NO_STORE_HEADERS });
    }
    if (action === "report") {
      const { getCampaignReport } = await import("@/server/services/admissions/communications/campaign-reports");
      const report = await getCampaignReport({
        channel: "EMAIL",
        campaignId: String(body.campaignId ?? ""),
        page: Number(body.page ?? 1) || 1,
      });
      return NextResponse.json({ ok: true as const, report }, { headers: NO_STORE_HEADERS });
    }
    if (action === "draft") {
      const result = await service.saveEmailCampaignDraft(body);
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }
    if (action === "preview") {
      const result = await service.previewEmailCampaign(body);
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }
    if (action === "queue") {
      const result = await service.queueEmailCampaign(body);
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }
    if (action === "test") {
      const result = await service.sendEmailCampaignTest(body);
      return NextResponse.json({ ok: true as const, ...result }, { headers: NO_STORE_HEADERS });
    }
    if (action === "pause") {
      await service.pauseEmailCampaign(String(body.campaignId ?? ""));
      return NextResponse.json({ ok: true as const }, { headers: NO_STORE_HEADERS });
    }
    if (action === "resume") {
      await service.resumeEmailCampaign(String(body.campaignId ?? ""));
      return NextResponse.json({ ok: true as const }, { headers: NO_STORE_HEADERS });
    }
    if (action === "cancel") {
      await service.cancelEmailCampaign(String(body.campaignId ?? ""));
      return NextResponse.json({ ok: true as const }, { headers: NO_STORE_HEADERS });
    }

    return NextResponse.json(
      { ok: false as const, message: "Unknown campaign action." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Email campaigns API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, code: safe.code, message: safe.message },
      { status: safe.code === "INTERNAL_ERROR" ? 500 : status, headers: NO_STORE_HEADERS },
    );
  }
}
