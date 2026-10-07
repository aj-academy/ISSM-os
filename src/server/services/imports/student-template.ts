import "server-only";

import { STUDENT_IMPORT_HEADERS } from "@/lib/imports/student-template-headers";

export { STUDENT_IMPORT_HEADERS };

export function getStudentImportTemplateCsv(): string {
  const header = STUDENT_IMPORT_HEADERS.join(",");
  const example =
    "MBA2026-001,Demo Student One,demo.student1@issm.example,9876500001,ACTIVE,MBA,MBA-2026,Semester 1,A,";
  return `${header}\n${example}\n`;
}

export async function getStudentImportTemplateXlsx(): Promise<Uint8Array> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const students = XLSX.utils.aoa_to_sheet([
    [...STUDENT_IMPORT_HEADERS],
    [
      "MBA2026-001",
      "Demo Student One",
      "demo.student1@issm.example",
      "9876500001",
      "ACTIVE",
      "MBA",
      "MBA-2026",
      "Semester 1",
      "A",
      "",
    ],
    [
      "PGPM2026-001",
      "Demo Student Two",
      "demo.student2@issm.example",
      "9876500002",
      "ACTIVE",
      "PGPM",
      "PGPM-2026",
      "Semester 1",
      "A",
      "",
    ],
  ]);
  XLSX.utils.book_append_sheet(workbook, students, "Student Import");

  const instructions = XLSX.utils.aoa_to_sheet([
    ["ISSM Student Bulk Import — Instructions"],
    [],
    ["Required identity fields"],
    ["register_number", "Unique student code / register number"],
    ["full_name", "Student full name"],
    ["official_email", "Official college email (unique)"],
    [],
    ["Optional identity fields"],
    ["mobile", "Mobile number"],
    ["status", "ACTIVE or INACTIVE (default ACTIVE)"],
    [],
    ["Optional academic placement columns"],
    ["If any academic column is filled, programme/batch/semester/section must resolve."],
    ["programme_code", "e.g. MBA or PGPM"],
    ["batch_code / batch name", "Programme cohort linked to the academic year"],
    ["semester_name", "e.g. Semester 1"],
    ["section_name", "e.g. A"],
    ["specialization_code", "Optional; typically Semester 3+"],
    [],
    ["Rules"],
    ["- Do not invent programmes outside MBA / PGPM masters."],
    ["- Duplicate register numbers or emails in the file are rejected."],
    ["- Invalid rows are never imported silently."],
    ["- After import, complete pending academic placements if academic columns were provided."],
  ]);
  XLSX.utils.book_append_sheet(workbook, instructions, "Instructions");

  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Uint8Array(buffer);
}
