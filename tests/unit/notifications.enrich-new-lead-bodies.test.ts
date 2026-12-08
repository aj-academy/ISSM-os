import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("enrichNewLeadNotificationBodies", () => {
  it("rewrites stale NEW_LEAD_RECEIVED copy with Added BY + Source", async () => {
    const leadId = "33333333-3333-4333-8333-333333333301";
    const service = {
      from: (table: string) => {
        if (table === "admission_leads") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({
                  data: [
                    {
                      id: leadId,
                      source: "META_LEAD_ADS",
                      external_provider: "META_LEAD_ADS",
                      external_form_or_campaign: "camp",
                      primary_source_id: null,
                      created_by: null,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            in: async () => ({ data: [], error: null }),
            eq: () => ({
              in: async () => ({ data: [], error: null }),
            }),
          }),
        };
      },
    };

    const { enrichNewLeadNotificationBodies } = await import(
      "@/server/services/notifications/enrich-new-lead-bodies"
    );
    const [item] = await enrichNewLeadNotificationBodies(
      "11111111-1111-4111-8111-111111111111",
      [
        {
          id: "n1",
          title: "New Lead Added",
          bodyText: "A new admissions lead has been received. Open ISSM to review it.",
          ctaPath: `/admissions/leads/${leadId}`,
          importance: "NORMAL",
          eventType: "NEW_LEAD_RECEIVED",
          category: "ADMISSIONS_LEADS",
          priority: "NORMAL",
          targetType: "ADMISSION_LEAD",
          targetId: leadId,
          readAt: null,
          createdAt: "2026-12-08T11:10:00.000Z",
        },
      ],
      service as never,
    );

    expect(item?.bodyText).toContain("Added BY - Meta Lead Ads");
    expect(item?.bodyText).toContain("Source: Meta Lead Ads");
  });
});
