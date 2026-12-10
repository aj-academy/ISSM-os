import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const panel = read("src/components/admissions/application-documents-panel.tsx");
const setup = read("src/components/admissions/documents-setup-panel.tsx");
const detail = read("src/components/admissions/application-detail.tsx");
const detailPage = read("src/app/(protected)/admissions/applications/[applicationId]/page.tsx");
const tabLoader = read("src/server/services/admissions/application-detail-tab.ts");
const settingsPage = read("src/app/(protected)/admissions/settings/page.tsx");

describe("admissions documents UI contracts", () => {
  it("shows checklist, secure download and verification actions on application detail", () => {
    expect(detailPage).toContain("deferTabPanels");
    expect(detailPage).toContain("loadApplicationDetailShellJourney");
    expect(detailPage).toContain("canUploadDocuments");
    expect(detailPage).toContain("canVerifyDocuments");
    expect(tabLoader).toContain("getApplicationDocumentChecklist");
    expect(detail).toContain("ApplicationDocumentsPanel");
    expect(panel).toContain("View / Download");
    expect(panel).toContain("Verify");
    expect(panel).toContain("Reject / request resubmission");
    expect(panel).toContain("Rejection reason");
    expect(panel).toContain("getSecureDocumentUrlAction");
    expect(panel).not.toMatch(/dummy|mock document|fake upload/i);
  });

  it("configures document types and offering requirements in settings", () => {
    expect(settingsPage).toContain("DocumentsSetupPanel");
    expect(settingsPage).toContain("listDocumentTypes");
    expect(settingsPage).toContain("listDocumentRequirementsForOffering");
    expect(setup).toContain("Document types");
    expect(setup).toContain("Programme offering requirements");
    expect(setup).toContain("requirementLevel");
    expect(setup).toContain("Create document type");
  });
});
