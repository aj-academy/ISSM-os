import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
const modal = read("src/components/admissions/edit-lead-modal.tsx");

describe("lead details edit UI", () => {
  it("adds Edit Lead without removing existing Lead Actions", () => {
    expect(workspace).toContain('label: "Edit Lead"');
    expect(workspace).toContain('label: "Log Call outcome"');
    expect(workspace).toContain('label: "Create Task"');
    expect(workspace).toContain('label: "Change status"');
    expect(workspace).toContain('label: "Add Note"');
    expect(workspace).toContain('label: "WhatsApp message"');
    expect(workspace).toContain("EditLeadModal");
    expect(workspace).toContain('lead.status !== "CONVERTED"');
    expect(workspace).not.toContain('aria-label="Edit contact"');
    expect(workspace).not.toContain('aria-label="Edit lead details"');
  });

  it("opens a prefilled modal for the requested fields", () => {
    expect(modal).toContain("Edit Lead");
    expect(modal).toContain('label="Name"');
    expect(modal).toContain('label="Email"');
    expect(modal).toContain('label="Mobile"');
    expect(modal).toContain('label="Alternate mobile"');
    expect(modal).toContain('label="Programme"');
    expect(modal).toContain('label="Offering"');
    expect(modal).toContain('label="College name"');
    expect(modal).toContain('label="College degree"');
    expect(modal).toContain("leadEditDraftFromLead");
    expect(modal).toContain("updateLeadDetailsAction");
    expect(modal).toContain("loadLeadEditCataloguesAction");
    expect(modal).toContain("loading={saving}");
  });

  it("updates the in-page lead so Communications composers use the new contact", () => {
    expect(workspace).toContain("setLead(result.delta.lead)");
    expect(workspace).toContain("recipientEmail={lead.email}");
    expect(workspace).toContain("mobile={lead.mobile}");
  });
});
