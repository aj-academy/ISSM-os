import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const documentTypes = read("src/server/services/admissions/document-types.ts");
const requirements = read("src/server/services/admissions/document-requirements.ts");
const applicationDocs = read("src/server/services/admissions/application-documents.ts");
const actions = read("src/server/actions/admissions-documents.ts");
const authz = read("src/server/authz/admissions.ts");
const types = read("src/types/admissions.ts");

describe("admissions documents service contracts", () => {
  it("separates configurer, uploader and verifier authz", () => {
    expect(documentTypes).toContain("requireAdmissionsSetupManager");
    expect(requirements).toContain("requireAdmissionsSetupManager");
    expect(applicationDocs).toContain("requireAdmissionsDocumentsUploader");
    expect(applicationDocs).toContain("requireAdmissionsDocumentsVerifier");
    expect(authz).toContain("requireAdmissionsDocumentsUploader");
    expect(authz).toContain("requireAdmissionsDocumentsVerifier");
    expect(authz).toContain("canUploadDocuments");
    expect(authz).toContain("canVerifyDocuments");
  });

  it("uploads to private storage with institution-safe paths and compensation cleanup", () => {
    expect(applicationDocs).toContain("ADMISSION_DOCUMENTS_BUCKET");
    expect(applicationDocs).toContain("applications/");
    expect(applicationDocs).toContain("removeOrphanObject");
    expect(applicationDocs).toContain("createSignedUrl");
    // MIME sniffing lives in the shared policy so form uploads enforce the same rules.
    expect(applicationDocs).toContain("validateAdmissionUpload");
    expect(read("src/lib/admissions/document-file-policy.ts")).toContain("sniffAdmissionMime");
    expect(applicationDocs).not.toContain("getPublicUrl");
    expect(types).toContain('ADMISSION_DOCUMENTS_BUCKET = "admission-documents"');
  });

  it("supports versioning and retains prior versions", () => {
    expect(applicationDocs).toContain("is_current");
    expect(applicationDocs).toContain("nextVersion");
    expect(applicationDocs).toContain("APPLICATION_DOCUMENT_REPLACED");
    expect(applicationDocs).toContain("APPLICATION_DOCUMENT_UPLOADED");
    expect(applicationDocs).toContain("Verified documents cannot be replaced");
  });

  it("transitions verification through RPC and audits outcomes", () => {
    expect(applicationDocs).toContain('rpc("transition_admission_application_document"');
    expect(applicationDocs).toContain("verifyApplicationDocument");
    expect(applicationDocs).toContain("rejectApplicationDocument");
    expect(actions).toContain("verifyApplicationDocumentAction");
    expect(actions).toContain("rejectApplicationDocumentAction");
    expect(actions).toContain("uploadApplicationDocumentAction");
    expect(actions).toContain("getSecureDocumentUrlAction");
  });

  it("derives application checklist and completeness without mutating Phase 3A status", () => {
    expect(applicationDocs).toContain("getApplicationDocumentChecklist");
    expect(applicationDocs).toContain("computeAdmissionDocumentCompleteness");
    expect(applicationDocs).toContain("OPTIONAL_MISSING");
    expect(applicationDocs).not.toContain("submit_admission_application");
    expect(applicationDocs).not.toContain("cancel_admission_application");
    expect(types).toContain('state: "INCOMPLETE" | "UNDER_REVIEW" | "ACTION_REQUIRED" | "COMPLETE"');
  });

  it("prevents hard deletes and keeps services institution-scoped", () => {
    expect(documentTypes).toContain('.eq("institution_id", ctx.session.user.institution_id)');
    expect(requirements).toContain('.eq("institution_id", ctx.session.user.institution_id)');
    expect(applicationDocs).toContain("resolveInstitutionId");
    expect(documentTypes).not.toMatch(/\.delete\(/);
    expect(requirements).not.toMatch(/\.delete\(/);
    expect(applicationDocs).not.toMatch(/\.from\("admission_application_documents"\)[\s\S]*\.delete\(/);
  });
});
