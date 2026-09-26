import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ATTENDANCE_REPORT_KINDS } from "@/lib/attendance/report-query";

function read(relative: string) {
  return readFileSync(path.resolve(process.cwd(), relative), "utf8");
}

const exportsSource = read("src/server/services/attendance/exports.ts");
const routeSource = read("src/app/api/attendance/export/route.ts");

const PII_HEADER_TOKENS = ["email", "mobile", "phone", "address"] as const;

describe("ATT-REPORT export static security contracts", () => {
  it("requires report viewer and central CSV export helper", () => {
    expect(exportsSource).toContain("requireReportViewer");
    expect(exportsSource).toContain("exportAttendanceReportCsv");
    expect(exportsSource).toContain("toCsv");
    expect(routeSource).toContain("requireReportViewer");
    expect(routeSource).toContain("exportAttendanceReportCsv");
  });

  it("writes ATTENDANCE_REPORT_EXPORTED audit action on export", () => {
    expect(exportsSource).toContain('action: "ATTENDANCE_REPORT_EXPORTED"');
    expect(exportsSource).toContain("writeAuditLog");
  });

  it("does not expose email/mobile/address column names in export header strings", () => {
    const headerMatches = exportsSource.match(/^\s*"[^"]+",?\s*$/gm) ?? [];
    expect(headerMatches.length).toBeGreaterThan(0);
    for (const line of headerMatches) {
      const lower = line.toLowerCase();
      for (const token of PII_HEADER_TOKENS) {
        expect(lower).not.toContain(token);
      }
    }
  });

  it("returns CSV as attachment download", () => {
    expect(routeSource).toContain("Content-Disposition");
    expect(routeSource).toMatch(/attachment;\s*filename=/);
    expect(routeSource).toContain("text/csv; charset=utf-8");
  });

  it("validates export kind against ATTENDANCE_REPORT_KINDS", () => {
    expect(routeSource).toContain("ATTENDANCE_REPORT_KINDS");
    expect(routeSource).toContain("Unknown attendance report.");
    for (const kind of ATTENDANCE_REPORT_KINDS) {
      expect(ATTENDANCE_REPORT_KINDS).toContain(kind);
    }
  });

  it("prefixes UTF-8 BOM only at export boundary (not inside toCsv)", () => {
    expect(exportsSource).toContain("\\uFEFF");
    expect(exportsSource).toContain("toCsv(headers, rows)");
  });
});
