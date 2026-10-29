import "server-only";

import { randomUUID } from "crypto";
import * as XLSX from "xlsx";
import { AppError } from "@/lib/errors/app-error";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireVendorPortalUser,
  type VendorPortalContext,
} from "@/server/authz/vendor-portal";
import { submitVendorPortalLead } from "@/server/services/admissions/vendor-portal/submit-lead";
import type { VendorSubmitOutcome } from "@/types/vendor-portal";

export type VendorBulkRowResult = {
  rowNumber: number;
  studentName: string;
  mobile: string;
  outcome: VendorSubmitOutcome | "INVALID";
  message: string;
  receiptCode: string | null;
};

const MAX_ROWS = 500;

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "");
}

function pick(row: Record<string, unknown>, aliases: string[]): string {
  const map = new Map<string, unknown>();
  for (const [key, value] of Object.entries(row)) {
    map.set(normalizeHeader(key), value);
  }
  for (const alias of aliases) {
    const value = map.get(normalizeHeader(alias));
    if (value != null && String(value).trim()) return String(value).trim();
  }
  return "";
}

export function parseVendorBulkFile(buffer: ArrayBuffer | Buffer): Array<Record<string, unknown>> {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
}

export function buildVendorBulkTemplateCsv(): string {
  return [
    "Name,Mobile,Email,Programme,Vendor Reference,City,State",
    "Asha Kumar,9876543210,asha@example.com,MBA,REF-001,Mumbai,Maharashtra",
  ].join("\n");
}

export async function processVendorBulkImport(input: {
  fileName: string;
  bytes: ArrayBuffer | Buffer;
  ctx?: VendorPortalContext;
}) {
  const portal = input.ctx ?? (await requireVendorPortalUser());
  const lower = input.fileName.toLowerCase();
  if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx") && !lower.endsWith(".xls")) {
    throw new AppError("VALIDATION_ERROR", "Upload a CSV or XLSX file.");
  }

  const rows = parseVendorBulkFile(input.bytes);
  if (rows.length === 0) {
    throw new AppError("VALIDATION_ERROR", "The file has no data rows.");
  }
  if (rows.length > MAX_ROWS) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Too many rows. Maximum ${MAX_ROWS} leads per upload.`,
    );
  }

  const results: VendorBulkRowResult[] = [];
  let valid = 0;
  let invalid = 0;
  let duplicates = 0;
  let accepted = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] ?? {};
    const studentName = pick(row, ["name", "studentname", "student name", "fullname"]);
    const mobile = pick(row, ["mobile", "phone", "phonenumber", "mobile number"]);
    const email = pick(row, ["email", "emailid"]);
    const programme = pick(row, ["programme", "program", "programme code", "offering"]);
    const vendorReference = pick(row, ["vendorreference", "vendor reference", "reference", "ref"]);
    const city = pick(row, ["city"]);
    const state = pick(row, ["state"]);

    const rowNumber = i + 2; // header + 1-based
    if (!studentName || !mobile) {
      invalid += 1;
      results.push({
        rowNumber,
        studentName: studentName || "",
        mobile: mobile || "",
        outcome: "INVALID",
        message: "Name and Mobile are required.",
        receiptCode: null,
      });
      continue;
    }

    try {
      const submitted = await submitVendorPortalLead(
        {
          studentName,
          mobile,
          email,
          programmeCode: programme || null,
          vendorReference: vendorReference || `bulk-${randomUUID()}`,
          city: city || null,
          state: state || null,
        },
        portal,
      );
      valid += 1;
      if (submitted.outcome === "DUPLICATE") duplicates += 1;
      if (submitted.outcome === "ACCEPTED") accepted += 1;
      results.push({
        rowNumber,
        studentName,
        mobile,
        outcome: submitted.outcome,
        message: submitted.message,
        receiptCode: submitted.receiptCode,
      });
    } catch (error) {
      invalid += 1;
      results.push({
        rowNumber,
        studentName,
        mobile,
        outcome: "INVALID",
        message: error instanceof AppError ? error.message : "Row failed.",
        receiptCode: null,
      });
    }
  }

  await writeAuditLog({
    institutionId: portal.institutionId,
    actorUserId: portal.session.user.id,
    action: "VENDOR_BULK_IMPORT_SUBMITTED",
    entityType: "ADMISSION_VENDOR",
    entityId: portal.vendor.id,
    after: {
      file_name: input.fileName,
      row_count: rows.length,
      valid,
      invalid,
      duplicates,
      accepted,
    },
  });

  return {
    rowCount: rows.length,
    valid,
    invalid,
    duplicates,
    accepted,
    results,
  };
}

export function vendorBulkErrorsCsv(results: VendorBulkRowResult[]): string {
  return vendorBulkResultsCsv(results);
}

/** Full row result CSV: ADDED / DUPLICATE / INVALID (and other outcomes). */
export function vendorBulkResultsCsv(results: VendorBulkRowResult[]): string {
  const lines = ["Row,Name,Mobile,Outcome,Message,Receipt"];
  for (const row of results) {
    const outcome =
      row.outcome === "ACCEPTED"
        ? "ADDED"
        : row.outcome === "DUPLICATE"
          ? "DUPLICATE"
          : row.outcome === "INVALID" || row.outcome === "REJECTED"
            ? "INVALID"
            : row.outcome;
    lines.push(
      [
        row.rowNumber,
        csv(row.studentName),
        csv(row.mobile),
        outcome,
        csv(row.message),
        csv(row.receiptCode),
      ].join(","),
    );
  }
  return lines.join("\n");
}

function csv(value: string | null | undefined) {
  const raw = value ?? "";
  if (/[",\n]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}
