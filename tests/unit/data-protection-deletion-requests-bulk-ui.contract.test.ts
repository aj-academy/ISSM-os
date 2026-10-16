import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const staffUi = read("src/components/admissions/deletion-requests-workspace.tsx");
const gsaUi = read("src/components/super-admin/data-protection-requests-workspace.tsx");

describe("bulk deletion review UI contracts", () => {
  it("uses single-click accordion expand without double-click", () => {
    expect(staffUi).toContain("aria-expanded");
    expect(staffUi).toContain("onClick={() => toggleGroup(group)}");
    expect(staffUi).not.toMatch(/onDoubleClick/i);
  });

  it("supports multi-select, select all eligible, and bulk request modal", () => {
    expect(staffUi).toContain("Select all eligible");
    expect(staffUi).toContain("Request review (");
    expect(staffUi).toContain("Submit deletion review");
    expect(staffUi).toContain("createDeletionRequestBatchAction");
    expect(staffUi).toContain("createDeletionRequestAction");
    expect(staffUi).toContain("disabled={!selectable}");
  });

  it("exposes Super Admin batch list and mixed decision controls", () => {
    expect(gsaUi).toContain("Pending batches");
    expect(gsaUi).toContain("Review batch");
    expect(gsaUi).toContain("Approve all eligible");
    expect(gsaUi).toContain("Reject all eligible");
    expect(gsaUi).toContain("decideDeletionRequestBatchAction");
    expect(gsaUi).toContain("Type ${batchRow.batchReference} to confirm approval");
  });
});
