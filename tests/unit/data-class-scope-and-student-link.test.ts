import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sameDataClass } from "@/lib/identity/data-class";
import { evaluateStudentLoginLink } from "@/lib/identity/student-login-link";

describe("REAL/TEST scope guard", () => {
  it("allows same class and rejects cross class", () => {
    expect(sameDataClass("REAL", "REAL")).toBe(true);
    expect(sameDataClass("TEST", "TEST")).toBe(true);
    expect(sameDataClass("REAL", "TEST")).toBe(false);
    expect(sameDataClass("TEST", "REAL")).toBe(false);
    const guard = readFileSync(
      path.resolve(process.cwd(), "src/server/identity/scope-guard.ts"),
      "utf8",
    );
    expect(guard).toContain("assertSameDataClass");
    expect(guard).toContain("FORBIDDEN");
  });
});

describe("student login link evidence", () => {
  it("allows a shared institution and register number", () => {
    expect(
      evaluateStudentLoginLink({ sameInstitution: true, sameRegisterNumber: true }),
    ).toEqual({ allowed: true, evidence: "REGISTER_NUMBER" });
  });

  it("rejects name or email matches without a register number", () => {
    const decision = evaluateStudentLoginLink({
      sameInstitution: true,
      sameRegisterNumber: false,
      sameName: true,
      sameEmail: true,
    });
    expect(decision.allowed).toBe(false);
  });
});

describe("privileged service-role operational scope guards", () => {
  it("carries parent offer scope_id onto offer letter documents when available", () => {
    const offerLetters = readFileSync(
      path.resolve(process.cwd(), "src/server/services/placement/offer-letters.ts"),
      "utf8",
    );
    expect(offerLetters).toContain("select(\"id, institution_id, campus_id, status, scope_id\")");
    expect(offerLetters).toContain("...(offerScopeId ? { scope_id: offerScopeId } : {})");
  });

  it("enforces authenticated application RLS visibility before creating upload portal tokens", () => {
    const portal = readFileSync(
      path.resolve(process.cwd(), "src/server/services/admissions/document-upload-portal.ts"),
      "utf8",
    );
    const authedIdx = portal.indexOf("createAuthenticatedServerClient");
    const serviceLoadIdx = portal.indexOf("loadPortalApplication(service");
    expect(authedIdx).toBeGreaterThan(-1);
    expect(serviceLoadIdx).toBeGreaterThan(authedIdx);
  });

  it("enforces authenticated parent draft visibility before signing manual attachment download URLs", () => {
    const manualAttachments = readFileSync(
      path.resolve(process.cwd(), "src/server/services/email/manual-attachments.ts"),
      "utf8",
    );
    const fnStart = manualAttachments.indexOf("export async function createManualAttachmentDownloadUrl");
    const fnBody = manualAttachments.slice(fnStart);
    const draftCheckIdx = fnBody.indexOf('.from("institution_email_drafts")');
    const signedUrlIdx = fnBody.indexOf(".createSignedUrl(");
    expect(fnBody).toContain("await createAuthenticatedServerClient()");
    expect(draftCheckIdx).toBeGreaterThan(-1);
    expect(signedUrlIdx).toBeGreaterThan(draftCheckIdx);
  });
});
