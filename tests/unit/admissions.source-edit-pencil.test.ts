import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("primary source pencil edit", () => {
  it("exposes pencil → dropdown → Save for admins", () => {
    const editor = read("src/components/admissions/change-primary-source-editor.tsx");
    expect(editor).toContain("Pencil");
    expect(editor).toContain("changeLeadPrimarySourceAction");
    expect(editor).toContain('name="newSourceId"');
    expect(editor).toContain("Save");
    expect(editor).toContain('data-testid="edit-primary-source"');
    expect(editor).toContain("AdmissionsModal");
    expect(editor).toContain("Change primary source");
    expect(editor).toContain("onSuccess");
    expect(editor).toContain("refreshOnSuccess");
  });

  it("wires application, lead detail, and Lead Desk for canManageLeadSources", () => {
    const page = read("src/app/(protected)/admissions/applications/[applicationId]/page.tsx");
    expect(page).toContain("canManageLeadSources");
    expect(page).toContain("listLeadSources");
    expect(page).toContain("canChangePrimarySource");

    const detail = read("src/components/admissions/application-detail.tsx");
    expect(detail).toContain("canChangePrimary={canChangePrimarySource}");
    expect(detail).toContain("sourceOptions={leadSourceOptions}");

    const panel = read("src/components/admissions/source-attribution-panel.tsx");
    expect(panel).toContain("ChangePrimarySourceEditor");

    const card = read("src/components/admissions/source-intelligence-card.tsx");
    expect(card).toContain("ChangePrimarySourceEditor");
    expect(card).toContain("canChangePrimary");

    const lead = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(lead).toContain("canChangePrimary={canManageLeadSources}");

    const desk = read("src/components/admissions/lead-desk-data-table.tsx");
    expect(desk).toContain("ChangePrimarySourceEditor");
    expect(desk).toContain("canManageLeadSources");

    const leadsPage = read("src/app/(protected)/admissions/leads/page.tsx");
    expect(leadsPage).toContain("canManageLeadSources={ctx.canManageLeadSources}");
  });
});

