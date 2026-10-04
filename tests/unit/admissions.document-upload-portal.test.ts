import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST,
  renderTemplate,
} from "@/lib/admissions/domain-event-policy";
import {
  ADMISSION_DEFAULT_TEMPLATES,
  unknownVariablesInDefaultTemplate,
} from "@/lib/admissions/communications/default-templates";
import {
  DOCUMENT_UPLOAD_DEFAULT_EXPIRY_HOURS,
  DOCUMENT_UPLOAD_MAX_EXPIRY_HOURS,
  buildDocumentsPortalUrl,
  clampDocumentUploadExpiryHours,
  documentUploadExpiresAt,
  hashDocumentUploadToken,
  mintDocumentUploadRawToken,
  normalizeDocumentUploadToken,
} from "@/lib/admissions/document-upload-token";
import {
  canStudentUploadForStatus,
  portalAllowedExtensions,
  safePortalRejectionReason,
  sortPortalItems,
} from "@/lib/admissions/document-upload-portal";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("document upload token hashing", () => {
  it("mints high-entropy URL-safe tokens that are unique", () => {
    const a = mintDocumentUploadRawToken();
    const b = mintDocumentUploadRawToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(normalizeDocumentUploadToken(a)).toBe(a);
  });

  it("hashes with SHA-256 hex and never stores/returns the raw token", () => {
    const raw = "abcdefghijklmnopqrstuvwxyz012345";
    const hash = hashDocumentUploadToken(raw);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(raw);
    expect(hashDocumentUploadToken(raw)).toBe(hash);
    expect(hashDocumentUploadToken(`${raw}x`)).not.toBe(hash);
  });

  it("rejects malformed tokens before any lookup", () => {
    expect(normalizeDocumentUploadToken("short")).toBeNull();
    expect(normalizeDocumentUploadToken("a".repeat(201))).toBeNull();
    expect(normalizeDocumentUploadToken("has spaces and ../ chars!!!!!!")).toBeNull();
    expect(normalizeDocumentUploadToken(undefined)).toBeNull();
    expect(normalizeDocumentUploadToken({})).toBeNull();
  });

  it("clamps expiry and builds the portal URL", () => {
    expect(clampDocumentUploadExpiryHours(undefined)).toBe(DOCUMENT_UPLOAD_DEFAULT_EXPIRY_HOURS);
    expect(clampDocumentUploadExpiryHours(Number.NaN)).toBe(DOCUMENT_UPLOAD_DEFAULT_EXPIRY_HOURS);
    expect(clampDocumentUploadExpiryHours(0)).toBe(1);
    expect(clampDocumentUploadExpiryHours(10_000)).toBe(DOCUMENT_UPLOAD_MAX_EXPIRY_HOURS);
    expect(documentUploadExpiresAt(2, 0)).toBe(new Date(2 * 3_600_000).toISOString());
    expect(buildDocumentsPortalUrl("https://os.example.edu/", "tok")).toBe(
      "https://os.example.edu/documents/tok",
    );
  });
});

describe("document portal contract (pure helpers)", () => {
  it("only lets students upload missing or rejected documents", () => {
    expect(canStudentUploadForStatus("MISSING")).toBe(true);
    expect(canStudentUploadForStatus("REJECTED")).toBe(true);
    expect(canStudentUploadForStatus("UPLOADED")).toBe(false);
    expect(canStudentUploadForStatus("UNDER_REVIEW")).toBe(false);
    expect(canStudentUploadForStatus("VERIFIED")).toBe(false);
  });

  it("sanitises staff rejection reasons for students", () => {
    expect(safePortalRejectionReason(null)).toBeNull();
    expect(safePortalRejectionReason("   ")).toBeNull();
    expect(safePortalRejectionReason("Image  is\nblurry")).toBe("Image is blurry");
    expect(safePortalRejectionReason("see https://internal.example/x or mail a@b.co")).toBe(
      "see [link removed] or mail [email removed]",
    );
    expect(safePortalRejectionReason("x".repeat(500))!.length).toBeLessThanOrEqual(240);
  });

  it("maps mime types to extensions and orders required before optional", () => {
    expect(portalAllowedExtensions(["application/pdf", "image/jpeg"])).toEqual([".pdf", ".jpg", ".jpeg"]);
    expect(portalAllowedExtensions(null)).toEqual([]);
    const sorted = sortPortalItems([
      { requirementLevel: "OPTIONAL", name: "o" },
      { requirementLevel: "REQUIRED", name: "r1" },
      { requirementLevel: "REQUIRED", name: "r2" },
    ]);
    expect(sorted.map((i) => i.name)).toEqual(["r1", "r2", "o"]);
  });
});

describe("documents_url template variable", () => {
  it("is allowlisted and rendered", () => {
    expect(ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST).toContain("documents_url");
    expect(renderTemplate("Go: {{documents_url}}", { documents_url: "https://x/documents/t" })).toBe(
      "Go: https://x/documents/t",
    );
  });

  it("DOCUMENTS_REQUIRED default includes the link and stays allowlisted", () => {
    const template = ADMISSION_DEFAULT_TEMPLATES.find((t) => t.code === "DOCUMENTS_REQUIRED")!;
    expect(template.bodyText).toContain("{{documents_url}}");
    expect(template.bodyText).toContain("{{missing_documents}}");
    expect(unknownVariablesInDefaultTemplate(template)).toEqual([]);
  });
});

describe("document portal security wiring", () => {
  const migration = read("supabase/migrations/20261005120000_admissions_document_upload_tokens.sql");
  const service = read("src/server/services/admissions/document-upload-portal.ts");
  const requests = read("src/server/services/admissions/document-requests.ts");
  const actions = read("src/server/actions/admissions-document-portal.ts");
  const client = read("src/components/admissions/document-upload-portal.tsx");
  const page = read("src/app/documents/[token]/page.tsx");
  const lib = read("src/lib/admissions/document-upload-portal.ts");

  it("migration: hashed token table with composite FKs, FORCE RLS and no authenticated writes", () => {
    expect(migration).toContain("create table if not exists public.admission_document_upload_tokens");
    expect(migration).toContain("token_hash text not null");
    expect(migration).toContain("status in ('PENDING', 'USED', 'REVOKED', 'EXPIRED')");
    expect(migration).toContain("requested_document_type_ids uuid[]");
    expect(migration).toContain("foreign key (application_id, institution_id)");
    expect(migration).toContain("foreign key (applicant_id, institution_id)");
    expect(migration).toContain("create unique index if not exists admission_document_upload_tokens_token_hash_uidx");
    expect(migration).toContain("alter table public.admission_document_upload_tokens force row level security");
    expect(migration).toContain(
      "revoke all on table public.admission_document_upload_tokens from public, anon, authenticated;",
    );
    expect(migration).toContain("grant select on table public.admission_document_upload_tokens to authenticated;");
    expect(migration).not.toMatch(/grant[^;]*(insert|update|delete|all)[^;]*admission_document_upload_tokens[^;]*to authenticated/i);
    expect(migration).not.toMatch(/for (insert|update|delete|all) to authenticated/i);
    expect(migration).toContain("is_admissions_applications_writer()");
    expect(migration).toContain("is_admissions_lead_ops_manager()");
  });

  it("service is server-only, hashes tokens and uses the service role", () => {
    expect(service.startsWith('import "server-only";')).toBe(true);
    expect(service).toContain("hashDocumentUploadToken");
    expect(service).toContain("createServiceRoleClient");
    expect(service).toContain("token_hash: hashDocumentUploadToken(rawToken)");
    expect(service).toContain('throw new AppError("NOT_FOUND", INVALID_LINK)');
    expect(service).toContain("validateAdmissionUpload");
    expect(service).toContain("requireSniffedContent: true");
    expect(service).toContain("buildAdmissionDocumentStoragePath");
  });

  it("scopes every portal read by institution/application and omits staff fields", () => {
    expect(service).toContain('.eq("institution_id", application.institution_id)');
    expect(service).toContain('.eq("applicant_id", applicantId)');
    expect(service).not.toMatch(/lead_source|source_id|admission_leads/);
    expect(service).toContain(
      '.select("id, document_type_id, document_status, version, rejection_reason, original_file_name, submitted_at")',
    );
    const libCode = lib.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(libCode).not.toMatch(/remarks|lead_source|storage_path|token_hash|verified_by/);
    expect(client).not.toMatch(/remarks|lead_source|storage_path|token_hash/);
  });

  it("request documents mints a link and passes documents_url as an override", () => {
    expect(requests).toContain("createDocumentUploadAccess");
    expect(requests).toContain("variableOverrides: { documents_url: access.documentsUrl }");
  });

  it("public page has no staff shell, noindex and no-referrer", () => {
    expect(page).toContain("index: false");
    expect(page).toContain('referrer: "no-referrer"');
    expect(page).not.toContain("ShellPageChrome");
    expect(page).not.toContain("guardAdmissionsStaffRoute");
    expect(actions.startsWith('"use server";')).toBe(true);
    expect(actions).not.toContain("requireAdmissions");
  });
});
