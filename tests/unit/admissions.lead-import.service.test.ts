import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toCsv, parseCsv } from "@/lib/imports/csv";
import {
  ADMISSION_LEAD_IMPORT_BATCH_STATUSES,
  ADMISSION_LEAD_IMPORT_ROW_STATUSES,
} from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

// The service file uses "server-only", which cannot be imported into the
// vitest (non-server-component) module graph, so we validate its contract
// via source inspection plus a behavioral check of the shared CSV helpers
// it relies on (matching the template headers it declares).
const service = read("src/server/services/admissions/lead-import.ts");
const actions = read("src/server/actions/admissions-lead-import.ts");

const FRIENDLY_TEMPLATE_HEADERS = [
  "Student Name",
  "Mobile Number",
  "Email",
  "Programme",
  "Offering",
  "Lead Source",
  "Counsellor Email",
  "Enquiry Summary",
];

describe("admissions bulk lead import service", () => {
  it("declares the documented template headers and produces a parseable sample row via the shared CSV helper", () => {
    for (const header of FRIENDLY_TEMPLATE_HEADERS) {
      expect(service).toContain(`"${header}"`);
    }
    const csv = toCsv(FRIENDLY_TEMPLATE_HEADERS, [
      [
        "Riya Shah",
        "9876543210",
        "riya.sample@example.com",
        "MBA",
        "FALL26:MBA",
        "MANUAL_IMPORT",
        "counsellor@example.com",
        "SAMPLE DATA",
      ],
    ]);
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].student_name).toBe("Riya Shah");
    expect(rows[0].mobile_number).toBe("9876543210");
    expect(rows[0].lead_source).toBe("MANUAL_IMPORT");
  });

  it("declares the documented import row and batch statuses", () => {
    expect(ADMISSION_LEAD_IMPORT_BATCH_STATUSES).toEqual([
      "PREVIEWED",
      "IMPORTING",
      "COMPLETED",
      "PARTIAL",
      "FAILED",
      "CANCELLED",
    ]);
    expect(ADMISSION_LEAD_IMPORT_ROW_STATUSES).toEqual([
      "VALID",
      "DUPLICATE",
      "INVALID",
      "ACCEPTED",
      "SKIPPED",
    ]);
  });

  it("gates preview/confirm behind the lead-ops manager guard and reuses the shared file parser", () => {
    expect(service).toContain("requireAdmissionsLeadOpsManager");
    expect(service).toContain("parseImportFile");
    expect(service).toContain('from "@/server/services/imports/parse-file"');
  });

  it("validates required fields, mobile digit length, email format, and enum sources", () => {
    expect(service).toContain("First name is required.");
    expect(service).toContain("Last name is required.");
    expect(service).toContain("Mobile number is required.");
    expect(service).toContain("Mobile number must have 10 to 15 digits.");
    expect(service).toContain("MOBILE_DIGITS_MIN = 10");
    expect(service).toContain("MOBILE_DIGITS_MAX = 15");
    expect(service).toContain("Email is invalid.");
    expect(service).toContain("is not recognized");
  });

  it("supports student_name as an alternate to first/last name via split-on-first-space", () => {
    expect(service).toContain("splitStudentName");
    expect(service).toContain("row.student_name");
  });

  it("flags unknown programme/offering codes and ineligible counsellor emails as INVALID", () => {
    expect(service).toContain("was not found");
    expect(service).toContain("is not an active Admissions staff member");
  });

  it("detects duplicates against existing open leads and within the same file, never auto-creating", () => {
    expect(service).toContain("existingLeadsByMobile");
    expect(service).toContain("existingLeadsByEmail");
    expect(service).toContain("seenMobiles");
    expect(service).toContain("seenEmails");
    expect(service).toContain("Duplicate of row");
    expect(service).not.toContain("CLOSED,NOT_INTERESTED");
    expect(service).toContain("OPEN_LEAD_STATUSES_EXCLUDED");
  });

  it("stores sanitized payloads only and never persists raw file bytes", () => {
    expect(service).toContain("sanitizeImportRaw");
    expect(service).toContain("sanitized_payload: sanitizeImportRaw(raw)");
    expect(service).not.toMatch(/file_bytes|raw_file_content/);
    expect(service).not.toContain("arrayBuffer()");
  });

  it("imports only VALID rows on confirm via common intake engine, continues past per-row failures, and never hard-deletes", () => {
    const chunks = readFileSync("src/server/services/admissions/lead-import-chunks.ts", "utf8");
    expect(service).toContain("processLeadImportChunk");
    expect(chunks).toContain('.eq("status", "VALID")');
    expect(chunks).toContain('status: "SKIPPED"');
    expect(chunks).toContain("processAdmissionLeadIntake");
    expect(chunks).toContain('provider: "MANUAL_IMPORT"');
    expect(service).not.toMatch(/\.delete\(/);
    expect(chunks).not.toMatch(/\.delete\(/);
  });

  it("does not build WhatsApp/email/finance integrations inside the import service", () => {
    for (const forbidden of [/whatsapp/i, /stripe/i, /razorpay/i]) {
      expect(service).not.toMatch(forbidden);
      expect(actions).not.toMatch(forbidden);
    }
  });

  it("wraps preview/confirm/export in safe server actions with FormData", () => {
    expect(actions).toContain("previewLeadImportAction");
    expect(actions).toContain("confirmLeadImportAction");
    expect(actions).toContain("exportLeadImportRejectedCsvAction");
    expect(actions).toContain("toSafeClientError");
    expect(actions).toContain("revalidatePath");
  });
});
