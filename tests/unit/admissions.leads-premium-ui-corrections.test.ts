import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatInstitutionDisplayLabel } from "@/lib/admissions/institution-display";
import {
  encodeFilterCsv,
  parseLeadSourceFilter,
  parseLeadStatusFilter,
  parseUuidFilterList,
  splitFilterCsv,
} from "@/lib/admissions/lead-filter-multi";
import { admissionsLeadsListQuerySchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("leads premium UI corrections", () => {
  it("removes redundant ISSM (ISSM) institution labels", () => {
    expect(formatInstitutionDisplayLabel("ISSM", "ISSM")).toBe("ISSM");
    expect(formatInstitutionDisplayLabel("ISSM College", "ISSM")).toBe("ISSM College (ISSM)");
    expect(formatInstitutionDisplayLabel("ISSM", null)).toBe("ISSM");
  });

  it("parses multi-select CSV filters with single-value backward compatibility", () => {
    expect(splitFilterCsv("NEW,CONTACTED")).toEqual(["NEW", "CONTACTED"]);
    expect(parseLeadStatusFilter("QUALIFIED").statusValues).toEqual(["QUALIFIED"]);
    expect(parseLeadStatusFilter("NEW,FOLLOW_UP").statusValues).toEqual(["NEW", "FOLLOW_UP"]);
    expect(parseLeadSourceFilter("WEBSITE,WALK_IN").sourceValues.length).toBeGreaterThan(0);
    expect(parseUuidFilterList("not-a-uuid").values).toEqual([]);
    expect(encodeFilterCsv(["a", "b"])).toBe("a,b");

    const multi = admissionsLeadsListQuerySchema.parse({
      status: "NEW,CONTACTED",
      source: "WEBSITE",
      assignedToUserId: "11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222",
      programmeId: "33333333-3333-4333-8333-333333333333",
    });
    expect(multi.statusValues).toEqual(["NEW", "CONTACTED"]);
    expect(multi.sourceValues).toContain("WEBSITE");
    expect(multi.assignedToUserIds).toHaveLength(2);
    expect(multi.programmeIds).toEqual(["33333333-3333-4333-8333-333333333333"]);
  });

  it("wires KPI cards, compact quick filters, multi-select sheet, and icon card actions", () => {
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    const filters = read("src/components/admissions/leads-filter-panel.tsx");
    const contacts = read("src/components/admissions/lead-list-contact-actions.tsx");
    const profile = read("src/components/admissions/lead-crm-workspace.tsx");
    const service = read("src/server/services/admissions/leads.ts");

    expect(workspace).not.toContain("aria-hidden>→</span>");
    expect(workspace).not.toContain('aria-label="Quick lead filters"');
    expect(workspace).toContain("LeadDeskDateRangeBar");
    expect(workspace).toContain("queueOptions={quickQueues}");
    // Counselors see "My Assigned Leads"; admins retain All + Unassigned.
    expect(workspace).toContain('canManageLeadOps ? "All" : "My Assigned Leads"');
    expect(workspace).toContain('label: "My Leads"');
    expect(workspace).toContain('key: "UNASSIGNED"');
    expect(workspace).toContain('label: "Unassigned Leads"');
    expect(workspace).toContain("if (canManageLeadOps)");
    expect(workspace).toContain("canViewUnassignedLeads");
    expect(workspace).toContain('key: "UNASSIGNED"');
    expect(workspace).toContain('layout="mobile-priority"');
    expect(workspace).toContain("LeadCommunicationComposerShell");
    expect(workspace).toContain("StudentEmailComposer");
    expect(workspace).toContain("deskListTotal");
    expect(workspace).toContain("goToDeskPage");
    expect(workspace).not.toContain("· ${roleLabel}");

    expect(filters).toContain("AdmissionsFilterMultiSelect");
    expect(filters).toContain('label="Source"');
    expect(filters).toContain("LEAD_SOURCE_UNASSIGNED_FILTER");
    expect(filters).toContain("encodeFilterCsv");
    expect(service).toContain("assignedToUserIds");
    expect(service).toContain("statusValues");
    expect(service).toContain("programmeIds");
    expect(service).toContain('.in("status", statusValues)');

    expect(contacts).toContain("onWhatsAppCompose");
    expect(contacts).toContain("onEmailCompose");
    expect(contacts).toContain('sr-only');

    expect(profile).toContain('title="Lead actions"');
    expect(profile).toContain("AdmissionsModal");
    expect(profile).not.toContain("absolute right-0 z-50 mt-1 min-w-[13rem]");
    expect(profile).toContain("setWhatsAppComposerOpen(true)");
  });
});
