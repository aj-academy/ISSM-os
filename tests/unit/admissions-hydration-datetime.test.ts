import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatAdmissionClock,
  formatAdmissionDate,
  formatAdmissionDateTime,
} from "@/lib/admissions/display-datetime";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions hydration datetime", () => {
  it("formats the same UTC text on every host timezone", () => {
    const iso = "2026-10-24T00:30:00.000Z";
    expect(formatAdmissionDateTime(iso)).toBe("24 Oct 2026, 00:30");
    expect(formatAdmissionDate(iso)).toBe("24 Oct 2026");
    expect(formatAdmissionClock(iso)).toBe("00:30");
    expect(formatAdmissionDateTime(null)).toBe("—");
    expect(formatAdmissionClock("")).toBeNull();
  });

  it("normalizes midnight hour 24 to 00 so server and client text match", () => {
    expect(formatAdmissionDateTime("2026-10-24T00:00:00.000Z")).toBe("24 Oct 2026, 00:00");
  });

  it("refuses assessment creation that skips the code allocator", () => {
    const service = read("src/server/services/admissions/met-tests.ts");
    const action = read("src/server/actions/admissions-met-tests.ts");
    expect(service).toContain("const code = await allocateAssessmentCode(institutionId, deliveryMode);");
    expect(service).not.toContain("supplied || (await allocateAssessmentCode");
    expect(action).not.toContain("code: String(payload.code");
    expect(service).toContain(
      "Assessment codes cannot be assigned until the assessment code migration is applied. Nothing was saved.",
    );
  });

  it("keeps lead, application, intake, and lead desk display off browser-local clocks", () => {
    const files = [
      "src/components/admissions/leads-workspace.tsx",
      "src/components/admissions/lead-workspace-drawer.tsx",
      "src/components/admissions/applications-workspace.tsx",
      "src/components/admissions/intake-history-workspace.tsx",
    ];
    for (const file of files) {
      const source = read(file);
      expect(source, file).toContain("display-datetime");
      expect(source, file).not.toMatch(/toLocale(Date|Time)?String\(/);
      expect(source, file).not.toMatch(/\.getHours\(\)/);
      expect(source, file).not.toMatch(/\.getDate\(\)/);
    }
  });
});
