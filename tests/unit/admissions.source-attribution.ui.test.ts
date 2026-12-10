import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildSourceAttributionView } from "@/lib/admissions/source-attribution";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const detail = read("src/components/admissions/application-detail.tsx");
const detailMoreMenu = read("src/components/admissions/application-detail-more-menu.tsx");
const detailPage = read("src/app/(protected)/admissions/applications/[applicationId]/page.tsx");
const panel = read("src/components/admissions/source-attribution-panel.tsx");
const leadDetail = read("src/components/admissions/lead-crm-workspace.tsx");

describe("admissions source attribution parity", () => {
  it("surfaces Source Attribution in Application Workspace before the journey", () => {
    expect(detail).toContain("SourceAttributionPanel");
    expect(detail).toContain("sourceAttribution");
    expect(detail).toContain("summaryOnly");
    expect(detail).toContain('openWorkflowOverlay("journey")');
    expect(detailMoreMenu).toContain("View journey");
    expect(detailPage).toContain("getLeadByConvertedApplicationId");
    expect(detailPage).toContain("listIntakeReceiptsForLead");
    expect(detailPage).toContain("buildSourceAttributionView");
    expect(panel).toContain("Primary Acquisition");
    expect(panel).toContain("Enrollment Attribution");
    expect(panel).toContain("Additional sources");
    expect(panel).toContain("Source history");
    expect(panel).toContain("View source details");
    expect(panel).not.toMatch(/Primary acquisition source is first-valid/);
    expect(panel).not.toMatch(/Add source touchpoint|Add Touchpoint/);
  });

  it("keeps Lead Workspace on Source Intelligence with independent dimensions", () => {
    expect(leadDetail).toContain("SourceIntelligenceCard");
    expect(leadDetail).toContain("buildSourceIntelligenceView");
  });

  it("maps primary / enrollment / latest from existing lead + receipts", () => {
    const view = buildSourceAttributionView({
      lead: {
        id: "aaaaaaaa-1111-4111-8111-111111111111",
        lead_number: "LEAD-1",
        source: "GOOGLE_ADS",
        external_provider: "GOOGLE_ADS_LEAD_FORMS",
        external_form_or_campaign: "Spring campaign",
        converted_application_id: "aaaaaaaa-2222-4222-8222-222222222222",
      },
      intakeReceipts: [
        {
          provider: "META_LEAD_ADS",
          form_or_campaign: "Retarget form",
          received_at: "2026-03-02T10:00:00.000Z",
          relation: "DUPLICATE",
        },
      ],
    });
    expect(view.primarySourceLabel).toBe("Google Ads");
    expect(view.enrollmentAttributionLabel).toBe("Google Ads");
    expect(view.latestTouchpointLabel).toBe("META LEAD ADS");
    expect(view.latestTouchpointDetail).toBe("Retarget form");
    expect(view.hasLinkedLead).toBe(true);
  });

  it("presents a meaningful missing-data state when no lead is linked", () => {
    const view = buildSourceAttributionView({ lead: null });
    expect(view.hasLinkedLead).toBe(false);
    expect(view.primarySourceLabel).toBeNull();
    expect(view.enrollmentAttributionLabel).toBeNull();
    expect(view.latestTouchpointLabel).toBeNull();
    expect(panel).toContain("Primary source not recorded");
    expect(panel).toContain("Enrollment attribution not yet available");
    expect(panel).toContain("No additional vendor/source encounters");
  });

  it("does not introduce unauthorized mutation controls in Application Workspace", () => {
    expect(detail).not.toMatch(/addSourceTouchpoint|saveSourceTouchpoint|Add source touchpoint/i);
    expect(panel).not.toMatch(/addSourceTouchpoint|saveSourceTouchpoint|Add source touchpoint/i);
    expect(panel).toContain("canChangePrimary");
    expect(panel).toContain("ChangePrimarySourceEditor"); expect(panel).toContain("canChangePrimary && Boolean(attribution.leadId)"); expect(detail).toContain("canChangePrimary={canChangePrimarySource}"); expect(detailPage).toContain("canChangePrimarySource={ctx.canManageLeadSources"); const service = read("src/server/services/admissions/lead-sources.ts"); expect(service).toMatch(/export async function changeLeadPrimarySource[\s\S]*?assertCanManageAdmissionsLeadSources\(ctx.canManageLeadSources\)/);
  });
});
