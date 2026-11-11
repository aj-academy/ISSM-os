import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("HR workspace daily-summary browser acceptance contracts", () => {
  const workspace = read("src/components/super-admin/hr-workspace.tsx");

  it("surfaces daily-summary preview counts and company/date review fields", () => {
    expect(workspace).toContain("Daily summaries");
    expect(workspace).toContain("Extractable punches");
    expect(workspace).toContain("Ambiguous events");
    expect(workspace).toContain("Missing OUT records");
    expect(workspace).toContain("Company labels");
    expect(workspace).toContain("not payroll-authoritative");
  });

  it("adds campus and employee filters beside department/date filters", () => {
    expect(workspace).toContain('aria-label="Campus filter"');
    expect(workspace).toContain('aria-label="Employee filter"');
    expect(workspace).toContain('aria-label="Department filter"');
    expect(workspace).toContain("campus: attCampus");
    expect(workspace).toContain("employeeId:");
  });

  it("keeps raw-punch import path available", () => {
    expect(workspace).toContain("raw-punch CSV and eSSL daily-summary CSV");
    expect(workspace).toContain("Confirm import");
  });
});
