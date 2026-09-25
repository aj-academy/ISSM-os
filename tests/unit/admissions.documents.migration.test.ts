import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925140000_admissions_documents_verification.sql";
const migration = read(migrationPath);
const phase3a = read(
  "supabase/migrations/20260925120000_admissions_applicant_application_foundation.sql",
);

describe("admissions documents + verification migration", () => {
  it("creates document type, requirement, application document and verification tables", () => {
    expect(migration).toContain("create table public.admission_document_types");
    expect(migration).toContain("create table public.admission_document_requirements");
    expect(migration).toContain("create table public.admission_application_documents");
    expect(migration).toContain("create table public.admission_document_verification_events");
    expect(phase3a).toContain("admission_applications");
  });

  it("enforces categories, requirement levels, statuses and uniqueness", () => {
    expect(migration).toContain("'IDENTITY', 'ACADEMIC', 'ADDRESS', 'TRANSFER'");
    expect(migration).toContain("requirement_level in ('REQUIRED', 'OPTIONAL')");
    expect(migration).toContain(
      "document_status in ('UPLOADED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED')",
    );
    expect(migration).toContain("admission_document_types_institution_code_uidx");
    expect(migration).toContain("admission_document_requirements_active_offering_type_uidx");
    expect(migration).toContain("where status = 'ACTIVE'");
    expect(migration).toContain("admission_application_documents_current_uidx");
    expect(migration).toContain("where is_current = true");
  });

  it("wires institution composite FKs and storage path integrity", () => {
    expect(migration).toContain("admission_document_requirements_offering_institution_fkey");
    expect(migration).toContain("admission_document_requirements_type_institution_fkey");
    expect(migration).toContain("admission_application_documents_application_institution_fkey");
    expect(migration).toContain("admission_application_documents_type_institution_fkey");
    expect(migration).toContain("storage path must be institution-scoped");
    expect(migration).toContain("rejection reason is required");
  });

  it("enables forced RLS with reader/uploader/verifier/configurer helpers and no anon access", () => {
    expect(migration).toContain("is_admissions_documents_reader()");
    expect(migration).toContain("is_admissions_documents_uploader()");
    expect(migration).toContain("is_admissions_documents_verifier()");
    expect(migration).toContain("is_admissions_documents_configurer()");
    expect(migration).toContain("APPLICATION_REVIEWER");
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/grant delete on table public\.admission_application_documents/i);
  });

  it("creates private admission-documents bucket and transition RPC", () => {
    expect(migration).toContain("'admission-documents'");
    expect(migration).toContain("public = excluded.public");
    expect(migration).toContain("false,");
    expect(migration).toContain("transition_admission_application_document");
    expect(migration).toContain("DOCUMENT_VERIFIED");
    expect(migration).toContain("DOCUMENT_REJECTED");
    expect(migration).toContain("admission_documents_storage_select");
    expect(migration).toContain("No delete policy for authenticated");
  });
});
