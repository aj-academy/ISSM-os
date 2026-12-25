import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const team = read("src/components/admissions/team-workspace.tsx");
const setup = read("src/components/admissions/setup-workspace.tsx");
const integrations = read("src/components/admissions/integration-hub-workspace.tsx");
const integrationDetail = read("src/components/admissions/integration-detail-workspace.tsx");
const integrationPanel = read("src/components/admissions/integration-connection-panel.tsx");
const imports = read("src/components/admissions/lead-imports-workspace.tsx");
const automationPage = read("src/app/(protected)/admissions/communications/email-automation/page.tsx");
const documents = read("src/components/admissions/documents-setup-panel.tsx");

describe("admissions Group F premium operations chrome", () => {
  it("uses Group A primitives on Team without raw Card stacks", () => {
    expect(team).toContain("AdmissionsPageHeader");
    expect(team).toContain("AdmissionsSectionCard");
    expect(team).toContain("AdmissionsDataTable");
    expect(team).toContain("AdmissionsEmptyState");
    expect(team).toContain("AdmissionsErrorState");
    expect(team).toContain("No staff match these filters.");
    expect(team).not.toMatch(/from ["']@\/components\/ui\/card["']/);
  });

  it("uses SectionCard chrome on Settings masters and documents panel", () => {
    expect(setup).toContain("AdmissionsSectionCard");
    expect(setup).toContain("Admission Cycles");
    expect(setup).toContain("AdmissionsEmptyState");
    expect(setup).not.toMatch(/from ["']@\/components\/ui\/card["']/);
    expect(documents).toContain("AdmissionsSectionCard");
    expect(documents).not.toMatch(/from ["']@\/components\/ui\/card["']/);
  });

  it("presents Integration Hub readiness without inventing live health", () => {
    expect(integrations).toContain("Needs Attention");
    expect(integrations).toContain("COLLEGE_INTEGRATION_HUB_PROVIDERS");
    expect(integrations).not.toContain("Coming Soon");
    expect(integrations).toContain("AdmissionsErrorState");
    expect(integrationDetail).toContain("Vendor acknowledgement");
    expect(integrationPanel).toContain("Existing Matches");
    expect(integrationPanel).toContain("••••••••••••");
  });

  it("uses PageHeader and ErrorState on Imports", () => {
    expect(imports).toContain("AdmissionsPageHeader");
    expect(imports).toContain("AdmissionsErrorState");
    expect(imports).toContain("Download Sample CSV");
    expect(imports).not.toMatch(/from ["']@\/components\/ui\/card["']/);
  });

  it("uses EmptyState on Automation overview gates", () => {
    expect(automationPage).toContain("AdmissionsEmptyState");
    expect(automationPage).toContain("Automation management is restricted");
  });
});
