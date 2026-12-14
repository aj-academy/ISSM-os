import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Admissions production schema compatibility guard", () => {
  it("never selects non-existent full_name or programme_label from admission_leads", () => {
    const emailSvc = read(
      "src/server/services/admissions/communications/student-record-email.ts",
    );
    const whatsappSvc = read(
      "src/server/services/admissions/communications/whatsapp-inbox.ts",
    );

    const emailLeadSelectStart = emailSvc.indexOf('.from("admission_leads")');
    const emailLeadSelect = emailSvc.slice(emailLeadSelectStart, emailLeadSelectStart + 260);
    expect(emailLeadSelect).not.toContain("full_name");
    expect(emailLeadSelect).toContain("first_name");
    expect(emailLeadSelect).toContain("last_name");

    const waLeadSelectStart = whatsappSvc.indexOf('.from("admission_leads")');
    const waLeadSelect = whatsappSvc.slice(waLeadSelectStart, waLeadSelectStart + 320);
    expect(waLeadSelect).not.toContain("full_name");
    expect(waLeadSelect).not.toContain("programme_label");
    expect(waLeadSelect).toContain("first_name");
    expect(waLeadSelect).toContain("last_name");
  });

  it("never queries or inserts non-existent recorded_by and blocks STAFF: vendor_label spoofing", () => {
    const dupInbox = read("src/server/services/admissions/lead-duplicate-inbox.ts");
    expect(dupInbox).not.toContain('query.eq("recorded_by"');
    expect(dupInbox).not.toContain("recorded_by:");
    expect(dupInbox).toContain('query.eq("vendor_label", `STAFF:${actorUserId}`)');
    expect(dupInbox).toContain("sanitizeDuplicateVendorLabel");
    expect(dupInbox).toContain("/^staff:/i");
  });

  it("keeps college migrations and RPC grant lockdown allowlisted for controlled Production apply", () => {
    const allowlist = read("scripts/production-migration-allowlist.txt");
    expect(allowlist).toContain("20261212183000_admissions_lead_college_name_degree.sql");
    expect(allowlist).toContain(
      "20261214130000_admissions_bulk_import_stamp_college_fields.sql",
    );
    expect(allowlist).toContain(
      "20261214163000_admissions_bulk_import_stamp_college_fields_grants_lockdown.sql",
    );
  });

  it("degrades Lead Desk countsOnly KPI failures cleanly without hiding lead rows or weakening authz", () => {
    const bootstrap = read("src/app/api/admissions/leads/desk-bootstrap/route.ts");
    const countsOnlyStart = bootstrap.indexOf("if (countsOnly)");
    const countsOnlyBlock = bootstrap.slice(countsOnlyStart, countsOnlyStart + 1400);
    expect(countsOnlyBlock).toContain("queueCountsUnavailable: true");
    expect(countsOnlyBlock).toContain('safe.code === "UNAUTHENTICATED"');
    expect(countsOnlyBlock).toContain('safe.code === "FORBIDDEN"');
  });

  it("provides a read-only release schema compatibility check script for required columns and RPCs", () => {
    const checker = read("scripts/check-admissions-schema-compat.mjs");
    expect(checker).toContain("college_name");
    expect(checker).toContain("college_degree");
    expect(checker).toContain("count_admission_lead_queues_scoped");
    expect(checker).toContain("admissions_bulk_import_stamp_college_fields");
  });
});
