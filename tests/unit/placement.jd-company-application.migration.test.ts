import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20261007180000_placement_jd_company_application.sql";
const migration = read(migrationPath);
const drivesMigration = read("supabase/migrations/20260916120000_placements_drives.sql");
const registrationsMigration = read("supabase/migrations/20260916140000_placement_registrations.sql");
const journeyIdentity = read("supabase/migrations/20261006150000_placement_journey_identity.sql");
const finalResultIndependent = read(
  "supabase/migrations/20261006160000_placement_final_result_independent.sql",
);

function constraintBody(source: string, name: string) {
  const marker = `constraint ${name}`;
  const start = source.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const checkAt = source.indexOf("check (", start);
  expect(checkAt).toBeGreaterThan(start);
  let depth = 0;
  for (let i = checkAt + "check (".length - 1; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "(") depth += 1;
    if (ch === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(checkAt, i + 1);
    }
  }
  throw new Error(`Could not parse constraint ${name}`);
}

describe("placement JD + company application foundation migration", () => {
  it("is a new additive file after final-result independence and does not rewrite applied migrations", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
    expect(migrationPath).toContain("20261007180000");
    expect(finalResultIndependent).not.toContain("jd_source");
    expect(finalResultIndependent).not.toContain("application_method");
    expect(finalResultIndependent).not.toContain("company_form_opened_at");
    expect(drivesMigration).not.toContain("jd_source");
    expect(registrationsMigration).not.toContain("company_form_opened_at");
    expect(migration).not.toMatch(/\bdrop table\b/i);
    expect(migration).not.toMatch(/\bdelete from public\.placement_/i);
    expect(migration).not.toContain("update public.placement_drives");
    expect(migration).not.toContain("update public.placement_registrations");
  });

  it("defaults existing drives to TYPED JD and ISSM application without touching job_description", () => {
    expect(migration).toContain("add column jd_source text not null default 'TYPED'");
    expect(migration).toContain("add column application_method text not null default 'ISSM'");
    expect(migration).toContain("placement_drives_jd_source_check");
    expect(migration).toContain("placement_drives_application_method_check");
    expect(constraintBody(migration, "placement_drives_jd_source_check")).toContain("'TYPED'");
    expect(constraintBody(migration, "placement_drives_jd_source_check")).toContain("'PDF'");
    expect(constraintBody(migration, "placement_drives_application_method_check")).toContain(
      "'ISSM'",
    );
    expect(constraintBody(migration, "placement_drives_application_method_check")).toContain(
      "'COMPANY_FORM'",
    );
    expect(drivesMigration).toContain("job_description text");
    expect(migration).not.toContain("job_description =");
    expect(migration).not.toContain("drop column job_description");
  });

  it("adds nullable PDF metadata and enforces PDF source consistency safely", () => {
    expect(migration).toContain("add column jd_pdf_storage_bucket text");
    expect(migration).toContain("add column jd_pdf_storage_path text");
    expect(migration).toContain("add column jd_pdf_file_name text");
    expect(migration).toContain("add column jd_pdf_mime_type text");
    expect(migration).toContain("add column jd_pdf_size_bytes bigint");
    const pdfSource = constraintBody(migration, "placement_drives_jd_pdf_source_check");
    expect(pdfSource).toContain("jd_source <> 'PDF'");
    expect(pdfSource).toContain("jd_pdf_storage_bucket");
    expect(pdfSource).toContain("jd_pdf_storage_path");
    expect(constraintBody(migration, "placement_drives_jd_pdf_mime_check")).toContain(
      "application/pdf",
    );
  });

  it("requires company_application_url only for COMPANY_FORM", () => {
    expect(migration).toContain("add column company_application_url text");
    const urlCheck = constraintBody(migration, "placement_drives_company_application_url_check");
    expect(urlCheck).toContain("application_method <> 'COMPANY_FORM'");
    expect(urlCheck).toContain("company_application_url");
    expect(urlCheck).not.toContain("application_method = 'ISSM'");
  });

  it("tracks company form open on canonical placement_registrations without a second table", () => {
    expect(migration).toContain("alter table public.placement_registrations");
    expect(migration).toContain("add column company_form_opened_at timestamptz");
    expect(migration).toContain("first continued to the drive company_application_url");
    expect(migration).toContain("Not proof of external form submission");
    expect(migration).toContain("Prefer preserving first-open");
    expect(migration).not.toContain("create table public.placement_company_form");
    expect(migration).not.toContain("create table public.external_applications");
    expect(registrationsMigration).toContain("placement_registrations_drive_student_uidx");
    expect(migration).not.toContain("drop index");
    expect(migration).not.toContain("placement_registrations_drive_student_uidx");
  });

  it("keeps Placement journey identity and does not touch Hiring Journey / notifications", () => {
    expect(journeyIdentity).toContain("resolve_placement_journey_identity");
    expect(migration).not.toContain("resolve_placement_journey_identity");
    expect(migration).not.toContain("placement_selection_stages");
    expect(migration).not.toContain("placement_final_selection");
    expect(migration).not.toContain("placement_drive_attendance");
    expect(migration).not.toContain("placement_offers");
    expect(migration).not.toContain("notification_events");
    expect(migration).not.toContain("enqueueNotification");
    expect(migration).not.toContain("ANNOUNCEMENT_PUBLISHED");
  });

  it("creates a private institution-scoped placement-documents bucket with operator-only write", () => {
    expect(migration).toContain("'placement-documents'");
    expect(migration).toContain("false");
    expect(migration).toContain("array['application/pdf']");
    expect(migration).toContain("10485760");
    expect(migration).toContain("{institution_id}/drives/{drive_id}/jd/");
    expect(migration).toContain("placement_documents_storage_can_manage");
    expect(migration).toContain("is_placement_operator()");
    expect(migration).toContain("current_app_user_institution_id()");
    expect(migration).toContain("placement_documents_storage_insert");
    expect(migration).toContain("placement_documents_storage_update");
    expect(migration).toContain("placement_documents_storage_select");
    expect(migration).not.toMatch(
      /create policy[\s\S]*placement_documents_storage_delete[\s\S]*for delete/i,
    );
    expect(migration).not.toContain("is_student()");
    expect(migration).not.toContain("current_student_profile_id()");
    expect(migration).toContain("No student SELECT/INSERT/UPDATE policies");
    expect(migration).toContain("server-authorized signed URL");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on storage\.objects[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });
});
