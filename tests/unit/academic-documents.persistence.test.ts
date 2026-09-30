import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { ACADEMIC_DOCUMENTS_BUCKET } from "@/types/academic-documents";
import { validateAcademicDocumentUploadInput } from "@/lib/validation/academic-documents";
import { canArchiveAcademicDocuments } from "@/lib/academic/documents-service-contract";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION = "supabase/migrations/20260930150000_academics_documents_announcements.sql";

describe("Academic Documents persistence", () => {
  it("adds a unique academics documents+announcements migration after cron foundation", () => {
    const files = readdirSync(path.resolve(process.cwd(), "supabase/migrations")).filter((n) =>
      n.endsWith(".sql"),
    );
    expect(files).toContain("20260930150000_academics_documents_announcements.sql");
    const versions = files.map((n) => n.slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.filter((v) => v === "20260930150000")).toHaveLength(1);
    expect(versions.some((v) => v > "20260930140000")).toBe(true);
  });

  it("creates private academic-documents bucket and academic_documents with FORCE RLS", () => {
    const sql = read(MIGRATION);
    expect(sql).toContain("create table public.academic_documents");
    expect(sql).toContain("'academic-documents'");
    expect(sql).toContain("public = excluded.public");
    expect(sql).toMatch(/false/);
    expect(sql).toContain("alter table public.academic_documents enable row level security");
    expect(sql).toContain("alter table public.academic_documents force row level security");
    expect(sql).toContain("grant select on table public.academic_documents to authenticated");
    expect(sql).not.toMatch(/grant\s+(insert|update|delete)\s+on\s+table\s+public\.academic_documents/i);
    expect(sql).toContain("register_academic_document");
    expect(sql).toContain("archive_academic_document");
    expect(sql).toContain("ACADEMIC_DOCUMENT_UPLOAD");
    expect(sql).toContain("ACADEMIC_DOCUMENT_ARCHIVE");
    expect(ACADEMIC_DOCUMENTS_BUCKET).toBe("academic-documents");
    expect(ACADEMIC_DOCUMENTS_BUCKET).not.toBe("admission-documents");
  });

  it("enforces owner integrity and blocks storage delete for authenticated", () => {
    const sql = read(MIGRATION);
    expect(sql).toContain("academic_documents_owner_integrity_check");
    expect(sql).toContain("academic_documents_storage_select");
    expect(sql).toContain("academic_documents_storage_insert");
    expect(sql).not.toMatch(/create policy academic_documents_storage_delete/i);
    expect(canArchiveAcademicDocuments("STUDENT")).toBe(false);
    expect(canArchiveAcademicDocuments("FACULTY")).toBe(true);
  });

  it("wires documents service to READY without service-role upload path", () => {
    const service = read("src/server/services/academic-documents/service.ts");
    expect(service).toContain('return "READY"');
    expect(service).toContain("register_academic_document");
    expect(service).toContain("createSignedUrl");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toMatch(/createServiceRoleClient|SUPABASE_SECRET_KEY/);
    expect(validateAcademicDocumentUploadInput({
      ownerType: "STUDENT",
      ownerProfileId: "p1",
      category: "STUDENT_CERTIFICATE",
      title: "Cert",
      fileName: "a.pdf",
      mimeType: "application/pdf",
      byteSize: 100,
    })).toEqual([]);
  });
});
