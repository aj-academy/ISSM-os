import { describe, expect, it } from "vitest";
import {
  buildRankedSources,
  buildSourceIntelligenceView,
} from "@/lib/admissions/source-intelligence";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("source intelligence dimensions", () => {
  it("keeps first, latest, closing and application channel independent", () => {
    const view = buildSourceIntelligenceView({
      lead: {
        id: "aaaaaaaa-1111-4111-8111-111111111111",
        lead_number: "LEAD-1",
        source: "META_LEAD_ADS",
        external_provider: "META_LEAD_ADS",
        external_form_or_campaign: "MBA Chennai",
        converted_application_id: "aaaaaaaa-2222-4222-8222-222222222222",
        closing_source_id: "src-vendor",
        closing_source_set_at: "2026-09-01T10:00:00.000Z",
        closing_source_note: "Vendor closed the lead",
      },
      attributions: [
        {
          id: "a1",
          institution_id: "inst",
          lead_id: "aaaaaaaa-1111-4111-8111-111111111111",
          source_id: "src-meta",
          origin: "INTEGRATION",
          is_primary: true,
          first_seen_at: "2026-01-01T10:00:00.000Z",
          last_seen_at: "2026-01-01T10:00:00.000Z",
          import_batch_id: null,
          form_or_campaign: "MBA Chennai",
          source_code: "META_LEAD_ADS",
          source_name: "Meta Ads",
        },
        {
          id: "a2",
          institution_id: "inst",
          lead_id: "aaaaaaaa-1111-4111-8111-111111111111",
          source_id: "src-vendor",
          origin: "IMPORT",
          is_primary: false,
          first_seen_at: "2026-06-08T16:21:00.000Z",
          last_seen_at: "2026-06-08T16:21:00.000Z",
          import_batch_id: "batch-1",
          form_or_campaign: "Vendor Alpha upload",
          source_code: "VENDOR_ALPHA",
          source_name: "Vendor Alpha",
        },
        {
          id: "a3",
          institution_id: "inst",
          lead_id: "aaaaaaaa-1111-4111-8111-111111111111",
          source_id: "src-ref",
          origin: "MANUAL",
          is_primary: false,
          first_seen_at: "2026-07-21T18:17:00.000Z",
          last_seen_at: "2026-07-21T18:17:00.000Z",
          import_batch_id: null,
          form_or_campaign: null,
          source_code: "REFERRAL",
          source_name: "Referral",
        },
        {
          id: "a4",
          institution_id: "inst",
          lead_id: "aaaaaaaa-1111-4111-8111-111111111111",
          source_id: "src-web",
          origin: "APPLICATION",
          is_primary: false,
          first_seen_at: "2026-08-01T09:00:00.000Z",
          last_seen_at: "2026-08-01T09:00:00.000Z",
          import_batch_id: null,
          form_or_campaign: null,
          source_code: "WEBSITE",
          source_name: "Website",
        },
      ],
      closingSourceLabel: "Vendor Alpha",
      primaryChanges: [
        {
          id: "c1",
          fromLabel: "Meta Ads",
          toLabel: "Vendor Alpha",
          reason: "Manual correction",
          changedBy: "Admin User",
          changedAt: "2026-09-01T09:00:00.000Z",
        },
      ],
    });

    expect(view.primarySourceLabel).toBe("Meta Ads");
    expect(view.latestTouchpointLabel).toBe("Referral");
    expect(view.closingSourceLabel).toBe("Vendor Alpha");
    expect(view.applicationChannelLabel).toBe("Website");
    expect(view.touchpointCount).toBe(4);
    expect(view.enrollmentAttributionLabel).toBe("Meta Ads");
    expect(view.rankedSources.map((row) => row.rankLabel)).toEqual([
      "Primary",
      "Secondary",
      "Tertiary",
    ]);
    expect(view.rankedSources.map((row) => row.label)).toEqual([
      "Meta Ads",
      "Vendor Alpha",
      "Referral",
    ]);
    expect(view.primaryChanges[0]?.changedBy).toBe("Admin User");
  });

  it("keeps first-added as Primary until a manual change flips is_primary", () => {
    const beforeChange = buildRankedSources([
      {
        id: "a1",
        institution_id: "inst",
        lead_id: "lead-1",
        source_id: "src-social",
        origin: "MANUAL",
        is_primary: true,
        first_seen_at: "2026-12-03T15:19:00.000Z",
        last_seen_at: "2026-12-03T15:19:00.000Z",
        import_batch_id: null,
        form_or_campaign: null,
        captured_by_name: "User One",
        source_code: "SOCIAL_MEDIA",
        source_name: "Social media",
      },
      {
        id: "a2",
        institution_id: "inst",
        lead_id: "lead-1",
        source_id: "src-cd",
        origin: "OTHER",
        is_primary: false,
        first_seen_at: "2026-12-09T10:02:00.000Z",
        last_seen_at: "2026-12-09T10:02:00.000Z",
        import_batch_id: null,
        form_or_campaign: null,
        captured_by_name: "User Two",
        source_code: "COLLEGEDUNIA",
        source_name: "Collegedunia",
      },
    ]);
    expect(beforeChange.map((row) => row.label)).toEqual(["Social media", "Collegedunia"]);

    const afterManualChange = buildRankedSources([
      {
        id: "a1",
        institution_id: "inst",
        lead_id: "lead-1",
        source_id: "src-social",
        origin: "MANUAL",
        is_primary: false,
        first_seen_at: "2026-12-03T15:19:00.000Z",
        last_seen_at: "2026-12-03T15:19:00.000Z",
        import_batch_id: null,
        form_or_campaign: null,
        captured_by_name: "User One",
        source_code: "SOCIAL_MEDIA",
        source_name: "Social media",
      },
      {
        id: "a2",
        institution_id: "inst",
        lead_id: "lead-1",
        source_id: "src-cd",
        origin: "OTHER",
        is_primary: true,
        first_seen_at: "2026-12-09T10:02:00.000Z",
        last_seen_at: "2026-12-09T10:02:00.000Z",
        import_batch_id: null,
        form_or_campaign: null,
        captured_by_name: "Admin User",
        source_code: "COLLEGEDUNIA",
        source_name: "Collegedunia",
      },
    ]);
    expect(afterManualChange.map((row) => row.label)).toEqual([
      "Collegedunia",
      "Social media",
    ]);
    expect(afterManualChange[0]?.addedBy).toBe("Admin User");
  });

  it("wires Lead Desk Source Intelligence and Duplicate Inbox surfaces", () => {
    const detail = read("src/components/admissions/lead-crm-workspace.tsx");
    const card = read("src/components/admissions/source-intelligence-card.tsx");
    const inbox = read("src/components/admissions/duplicate-inbox-workspace.tsx");
    const page = read("src/app/(protected)/admissions/duplicates/page.tsx");
    const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
    const engine = read("src/server/services/admissions/intake/engine.ts");
    const leads = read("src/server/services/admissions/leads.ts");
    const nav = read("src/lib/navigation/module-links.ts");

    expect(detail).toContain("SourceIntelligenceCard");
    expect(card).toContain("Source ranks");
    expect(card).toContain("Primary");
    expect(card).toContain("Added ");
    expect(card).toContain("Primary source changes");
    expect(card).toContain("Closing Source");
    expect(card).toContain("rankedSources");
    expect(card).toContain("View details");
    expect(inbox).not.toContain("Duplicate / Existing Lead Submissions");
    expect(inbox).not.toContain(
      "Vendor, import and integration submissions that matched an existing canonical lead.",
    );
    expect(inbox).toContain("IssmDataTable");
    expect(inbox).toContain("LeadDeskDateRangeBar");
    expect(inbox).toContain("duplicate-inbox-queue-badges");
    expect(inbox).toContain("/api/admissions/duplicates/inbox-page");
    expect(inbox).toContain("/api/admissions/duplicates/queue-counts");
    expect(inbox).toContain("All types");
    expect(inbox).toContain("Open Existing Lead");
    expect(inbox).toContain("Mark Reviewed");
    expect(inbox).toContain("bg-[var(--issm-brand)]");
    expect(page).toContain("listDuplicateInbox");
    expect(page).toContain("bootstrapQueueCounts");
    expect(page).not.toContain("countDuplicateInboxQueues");
    expect(page).toContain("pageSize");
    expect(chunks).toContain("processPreviewDuplicateRows");
    expect(engine).toContain("attributeIntakeSource");
    expect(leads).toContain("VENDOR_USER");
    expect(nav).toContain("/admissions/duplicates");
    expect(nav).toContain('roleLabel !== "Vendor User"');
  });
});
