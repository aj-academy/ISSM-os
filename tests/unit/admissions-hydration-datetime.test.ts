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
  it("formats the same Asia/Kolkata text on every host timezone", () => {
    const iso = "2026-10-24T00:30:00.000Z";
    expect(formatAdmissionDateTime(iso)).toBe("24/10/26, 06:00");
    expect(formatAdmissionDate(iso)).toBe("24/10/26");
    expect(formatAdmissionClock(iso)).toBe("06:00");
    expect(formatAdmissionDateTime(null)).toBe("—");
    expect(formatAdmissionClock("")).toBeNull();
  });

  it("formats the institution zone and falls back to Asia/Kolkata for invalid zones", () => {
    const iso = "2026-10-23T18:30:00.000Z";
    expect(formatAdmissionDateTime(iso, "Asia/Kolkata")).toBe("24/10/26, 00:00");
    expect(formatAdmissionDate(iso, "Asia/Kolkata")).toBe("24/10/26");
    expect(formatAdmissionClock(iso, "Asia/Kolkata")).toBe("00:00");
    expect(formatAdmissionDateTime(iso, "America/Los_Angeles")).toBe("23/10/26, 11:30");
    expect(formatAdmissionDateTime(iso, "Europe/Paris")).toBe("23/10/26, 20:30");
    expect(formatAdmissionDateTime(iso, "Pacific/Auckland")).toBe("24/10/26, 07:30");
    expect(formatAdmissionDateTime(iso, "Not/AZone")).toBe("24/10/26, 00:00");
    expect(formatAdmissionDateTime(iso, "  ")).toBe("24/10/26, 00:00");
  });

  it("normalizes midnight hour 24 to 00 so server and client text match", () => {
    expect(formatAdmissionDateTime("2026-10-24T00:00:00.000Z")).toBe("24/10/26, 05:30");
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
      "src/components/admissions/lead-desk-data-table.tsx",
      "src/components/admissions/lead-reassignment-history-panel.tsx",
      "src/components/admissions/lead-workspace-drawer.tsx",
      "src/components/admissions/applications-workspace.tsx",
      "src/components/admissions/intake-history-workspace.tsx",
    ];
    for (const file of files) {
      const source = read(file);
      expect(source, file).toContain("display-datetime");
      expect(source, file).toContain("timeZone");
      // Number formatting via toLocaleString is fine; ban browser-local date/time clocks only.
      expect(source, file).not.toMatch(/toLocale(?:Date|Time)String\(/);
      expect(source, file).not.toMatch(/\.getHours\(\)/);
      expect(source, file).not.toMatch(/\.getDate\(\)/);
    }
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    expect(workspace).toContain("timeZone");
    expect(workspace).not.toMatch(/toLocale(?:Date|Time)String\(/);
    expect(workspace).not.toMatch(/\.getHours\(\)/);
    expect(workspace).not.toMatch(/\.getDate\(\)/);
  });

  it("loads the institution timezone for the four admissions surfaces", () => {
    // Lead Desk still bootstraps catalogues on the client, and the shell passes
    // the institution timezone so the first date paint is not UTC.
    const leadsPage = read("src/app/(protected)/admissions/leads/page.tsx");
    expect(leadsPage).toContain("bootstrapClient");
    expect(leadsPage).toContain("getInstitutionTimezone(ctx.session.user.institution_id)");
    expect(leadsPage).toContain("timeZone={timeZone}");
    expect(leadsPage).not.toMatch(/params\.(timeZone|timezone)/);
    const deskBootstrap = read("src/app/api/admissions/leads/desk-bootstrap/route.ts");
    expect(deskBootstrap).toContain("getInstitutionTimezone");

    for (const file of [
      "src/app/(protected)/admissions/leads/[leadId]/page.tsx",
      "src/app/(protected)/admissions/applications/page.tsx",
      "src/app/(protected)/admissions/integrations/history/page.tsx",
    ]) {
      const source = read(file);
      expect(source, file).toContain("ctx.session.user.institution_id");
      expect(source, file).toMatch(
        /getInstitutionTimezone\((?:ctx\.session\.user\.institution_id|institutionId)\)/,
      );
      expect(source, file).toContain("timeZone={timeZone}");
      expect(source, file).not.toMatch(/params\.(timeZone|timezone)/);
    }
    const intake = read("src/app/(protected)/admissions/integrations/history/page.tsx");
    expect(intake).toContain("resolveDateRangePreset(datePreset, from || null, to || null);");
  });
});
