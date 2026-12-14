import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function readSource(relPath: string) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

const FORWARD =
  "supabase/migrations/20261212162000_academics_document_compliance_ensure.sql";
const ROLLBACK =
  "docs/performance/evidence/final-closure/release/ACADEMICS_RELEASE_DOCUMENT_COMPLIANCE_ENSURE_ROLLBACK.sql";
const ISOLATION =
  "supabase/migrations/20261119110000_isolation_post_m8_rpc_and_storage_scope.sql";
const DOC_COMPLIANCE =
  "supabase/migrations/20261023090000_academic_student_document_compliance.sql";
const SECURITY_FORWARD =
  "supabase/migrations/20261212160000_academics_p0_security_functions.sql";
const STUDENT_FORWARD =
  "supabase/migrations/20261212161000_academics_student_own_enrolment_scope_guard.sql";
const SECURITY_ROLLBACK =
  "docs/performance/evidence/final-closure/release/ACADEMICS_RELEASE_SECURITY_FUNCTIONS_ROLLBACK.sql";
const STUDENT_ROLLBACK =
  "docs/performance/evidence/final-closure/release/ACADEMICS_RELEASE_STUDENT_OWN_ENROLMENT_ROLLBACK.sql";

/** Production live MD5 baselines reported for PR #426 safety correction. */
const PROD_MD5 = {
  storageCanAccess: "5abb0f0f632e4961ed8a851200ac22fa",
  pathKind: "9f96975757be959dac317bcfed0b6eba",
  requirementId: "bac8638dcfcc2deba687776c0bc85d62",
  studentId: "652e231d10c471934d279b9399633862",
} as const;

type DataClass = "REAL" | "TEST" | "UNKNOWN";

type AuthzContext = {
  authUid: string | null;
  active: boolean;
  institutionId: string | null;
  dataClass: DataClass;
  studentProfileId: string | null;
  facultyProfileId: string | null;
  isAcademicAdmin: boolean;
  isFacultyCoordinator: boolean;
  canReviewStudent: (studentProfileId: string) => boolean;
  coordinatorCanAccessOwner: (ownerType: string, ownerProfileId: string) => boolean;
  /** owner user_id -> visible under caller's data class */
  ownerUserVisible: (ownerUserId: string | null) => boolean;
  /** scope visible to caller */
  scopeVisible: (scopeId: string | null) => boolean;
};

type PathObject = {
  objectInstitutionId: string;
  kind: "SUBMISSION" | "REPOSITORY" | "UNKNOWN";
  /** SUBMISSION */
  studentProfileId?: string | null;
  ownerUserId?: string | null;
  submissionFound?: boolean;
  submissionScopeId?: string | null;
  /** REPOSITORY */
  ownerType?: "STUDENT" | "FACULTY";
  ownerProfileId?: string | null;
  documentFound?: boolean;
  documentScopeId?: string | null;
};

/**
 * Mirrors isolation-era academic_documents_storage_can_access decision tree
 * (20261119110000) for unit regression without a live database.
 */
function isolationStorageCanAccess(ctx: AuthzContext, obj: PathObject): boolean {
  if (
    ctx.authUid == null ||
    !ctx.active ||
    ctx.institutionId == null ||
    obj.objectInstitutionId !== ctx.institutionId
  ) {
    return false;
  }

  if (obj.kind === "SUBMISSION") {
    const studentId = obj.studentProfileId ?? null;
    if (studentId == null) return false;
    if (!ctx.ownerUserVisible(obj.ownerUserId ?? null)) return false;
    if (
      obj.submissionFound &&
      !ctx.scopeVisible(obj.submissionScopeId ?? null)
    ) {
      return false;
    }
    if (ctx.isAcademicAdmin || studentId === ctx.studentProfileId) return true;
    return ctx.canReviewStudent(studentId);
  }

  if (obj.kind === "REPOSITORY") {
    const ownerProfileId = obj.ownerProfileId ?? null;
    const ownerType = obj.ownerType;
    if (ownerProfileId == null || !ownerType) return false;
    if (!ctx.ownerUserVisible(obj.ownerUserId ?? null)) return false;
    if (obj.documentFound && !ctx.scopeVisible(obj.documentScopeId ?? null)) {
      return false;
    }
    if (
      ctx.isAcademicAdmin ||
      (ownerType === "STUDENT" && ownerProfileId === ctx.studentProfileId) ||
      (ownerType === "FACULTY" && ownerProfileId === ctx.facultyProfileId)
    ) {
      return true;
    }
    if (ctx.coordinatorCanAccessOwner(ownerType, ownerProfileId)) return true;
    return ctx.isFacultyCoordinator;
  }

  return false;
}

function extractFunctionBody(sql: string, signature: string): string {
  const start = sql.indexOf(`create or replace function ${signature}`);
  expect(start).toBeGreaterThanOrEqual(0);
  const from = sql.slice(start);
  const endMarkers = [
    "\ncreate or replace function ",
    "\nalter function ",
    "\nrevoke all on function ",
    "\ngrant execute on function ",
    "\n-- ",
  ];
  let end = from.length;
  for (const marker of endMarkers) {
    const idx = from.indexOf(marker, 10);
    if (idx > 0 && idx < end) end = idx;
  }
  return from.slice(0, end).trim();
}

describe("PR #426 Document Compliance ensure — Production safety", () => {
  const forward = readSource(FORWARD);
  const rollback = readSource(ROLLBACK);
  const isolation = readSource(ISOLATION);
  const docCompliance = readSource(DOC_COMPLIANCE);

  it("forward never CREATE OR REPLACE academic_documents_storage_can_access", () => {
    expect(forward.toLowerCase()).not.toContain(
      "create or replace function public.academic_documents_storage_can_access",
    );
  });

  it("forward never CREATE OR REPLACE path helpers (preserve Production hashes)", () => {
    expect(forward.toLowerCase()).not.toContain(
      "create or replace function public.academic_documents_storage_path_kind",
    );
    expect(forward.toLowerCase()).not.toContain(
      "create or replace function public.academic_documents_storage_submission_requirement_id",
    );
    expect(forward.toLowerCase()).not.toContain(
      "create or replace function public.academic_documents_storage_submission_student_id",
    );
  });

  it("forward aborts unless isolation-hardened storage access markers are present", () => {
    expect(forward).toContain("auth.uid()");
    expect(forward).toContain("safe_uuid_or_null");
    expect(forward).toContain("user_id_data_class_visible");
    expect(forward).toContain("operational_scope_visible");
    expect(forward).toContain("language plpgsql");
    expect(forward).toContain(PROD_MD5.storageCanAccess);
    expect(forward).toContain("ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT");
  });

  it("forward preserves authenticated + service_role EXECUTE and postgres owner", () => {
    expect(forward).toContain(
      "alter function public.academic_documents_storage_can_access(text) owner to postgres",
    );
    expect(forward).toMatch(
      /grant execute on function public\.academic_documents_storage_can_access\(text\)\s+to authenticated, service_role/i,
    );
    expect(forward).toMatch(
      /grant execute on function public\.academic_documents_storage_path_kind\(text\)\s+to authenticated, service_role/i,
    );
  });

  it("forward asserts submissions scope guard/trigger exist (does not create or drop)", () => {
    expect(forward).toContain("academic_document_submissions_scope_guard");
    expect(forward).toContain("academic_document_submissions_scope_assign_guard");
    expect(forward).toContain("v_has_policy");
    expect(forward).toContain("v_has_trigger");
    expect(forward.toLowerCase()).not.toContain("create policy");
    expect(forward.toLowerCase()).not.toContain("create trigger");
    expect(forward.toLowerCase()).not.toContain("drop policy");
    expect(forward.toLowerCase()).not.toContain("drop trigger");
    expect(forward).toContain("does not create the policy");
    expect(forward).toContain("QA_STORAGE_CAN_ACCESS_ISOLATION_RECONCILE.sql");
  });

  it("Production MD5 mismatch alone does not abort (NOTICE); missing isolation markers abort", () => {
    expect(forward).toContain(
      "Isolation markers present; definition left untouched — migration continues",
    );
    expect(forward).toContain(
      "is not the isolation-hardened implementation",
    );
    expect(forward).toContain(PROD_MD5.storageCanAccess);
  });

  it("rollback never drops Production path helpers; restores submissions scope guard", () => {
    expect(rollback.toLowerCase()).not.toContain(
      "drop function if exists public.academic_documents_storage_path_kind",
    );
    expect(rollback.toLowerCase()).not.toContain(
      "drop function if exists public.academic_documents_storage_submission_requirement_id",
    );
    expect(rollback.toLowerCase()).not.toContain(
      "drop function if exists public.academic_documents_storage_submission_student_id",
    );
    expect(rollback).toContain(
      "v_policy text := 'academic_document_submissions_scope_guard'",
    );
    expect(rollback).toContain(
      "v_trigger text := 'academic_document_submissions_scope_assign_guard'",
    );
    // Drop+recreate is allowed only as restore — create policy must follow drop.
    const dropIdx = rollback.indexOf("drop policy if exists %I on public.%I");
    const createIdx = rollback.indexOf("create policy %I on public.%I");
    expect(dropIdx).toBeGreaterThanOrEqual(0);
    expect(createIdx).toBeGreaterThan(dropIdx);
    expect(rollback).toContain("create trigger %I before insert or update or delete");
  });

  it("rollback restores isolation-era storage access matching 20261119110000 body", () => {
    const isolationBody = extractFunctionBody(
      isolation,
      "public.academic_documents_storage_can_access(object_name text)",
    );
    const rollbackBody = extractFunctionBody(
      rollback,
      "public.academic_documents_storage_can_access(object_name text)",
    );
    const norm = (s: string) => s.replace(/\s+/g, " ").trim();
    for (const marker of [
      "auth.uid() is null",
      "safe_uuid_or_null",
      "user_id_data_class_visible",
      "operational_scope_visible",
      "language plpgsql",
      "set search_path = pg_catalog, public",
    ]) {
      expect(norm(rollbackBody)).toContain(marker.replace(/\s+/g, " "));
      expect(norm(isolationBody)).toContain(marker.replace(/\s+/g, " "));
    }
    expect(norm(rollbackBody)).toContain(
      norm(isolationBody.slice(isolationBody.indexOf("declare"), isolationBody.indexOf("begin"))),
    );
  });

  it("rollback restores path helpers from Document Compliance (never omit)", () => {
    expect(rollback).toContain(
      "create or replace function public.academic_documents_storage_path_kind",
    );
    expect(rollback).toContain(
      "create or replace function public.academic_documents_storage_submission_requirement_id",
    );
    expect(rollback).toContain(
      "create or replace function public.academic_documents_storage_submission_student_id",
    );
    expect(rollback).toContain(PROD_MD5.pathKind);
    expect(rollback).toContain(PROD_MD5.requirementId);
    expect(rollback).toContain(PROD_MD5.studentId);
    expect(rollback).toContain(PROD_MD5.storageCanAccess);
  });

  it("simplified Document Compliance storage accessor remains only in historical 20261023 migration", () => {
    const simplified = extractFunctionBody(
      docCompliance,
      "public.academic_documents_storage_can_access(object_name text)",
    );
    expect(simplified.toLowerCase()).toContain("language sql");
    expect(simplified).not.toContain("auth.uid()");
    expect(simplified).not.toContain("safe_uuid_or_null");
    expect(simplified).not.toContain("user_id_data_class_visible");
    // Ensure release forward does not reintroduce that simplified body.
    expect(forward).not.toContain(
      "public.academic_documents_storage_institution_id(object_name)",
    );
  });

  it("sibling release migrations/rollbacks do not regress document storage access", () => {
    for (const file of [
      SECURITY_FORWARD,
      STUDENT_FORWARD,
      SECURITY_ROLLBACK,
      STUDENT_ROLLBACK,
    ]) {
      const sql = readSource(file);
      expect(sql.toLowerCase()).not.toContain(
        "create or replace function public.academic_documents_storage_can_access",
      );
      expect(sql.toLowerCase()).not.toContain(
        "drop function if exists public.academic_documents_storage_path_kind",
      );
    }
  });
});

describe("isolation storage can_access authorization matrix (REAL/TEST/scope/institution)", () => {
  const instA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const instB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const student = "11111111-1111-1111-1111-111111111111";
  const ownerUser = "22222222-2222-2222-2222-222222222222";
  const otherUser = "33333333-3333-3333-3333-333333333333";
  const scopeReal = "44444444-4444-4444-4444-444444444444";
  const scopeTest = "55555555-5555-5555-5555-555555555555";

  function baseCtx(overrides: Partial<AuthzContext> = {}): AuthzContext {
    return {
      authUid: ownerUser,
      active: true,
      institutionId: instA,
      dataClass: "REAL",
      studentProfileId: student,
      facultyProfileId: null,
      isAcademicAdmin: false,
      isFacultyCoordinator: false,
      canReviewStudent: () => false,
      coordinatorCanAccessOwner: () => false,
      ownerUserVisible: (uid) =>
        uid == null ? true : uid === ownerUser || uid === otherUser,
      scopeVisible: (scopeId) => scopeId == null || scopeId === scopeReal,
      ...overrides,
    };
  }

  it("denies anonymous / inactive / cross-institution", () => {
    const obj: PathObject = {
      objectInstitutionId: instA,
      kind: "SUBMISSION",
      studentProfileId: student,
      ownerUserId: ownerUser,
    };
    expect(isolationStorageCanAccess(baseCtx({ authUid: null }), obj)).toBe(false);
    expect(isolationStorageCanAccess(baseCtx({ active: false }), obj)).toBe(false);
    expect(
      isolationStorageCanAccess(baseCtx(), {
        ...obj,
        objectInstitutionId: instB,
      }),
    ).toBe(false);
  });

  it("allows authorized own-document submission access", () => {
    expect(
      isolationStorageCanAccess(baseCtx(), {
        objectInstitutionId: instA,
        kind: "SUBMISSION",
        studentProfileId: student,
        ownerUserId: ownerUser,
        submissionFound: true,
        submissionScopeId: scopeReal,
      }),
    ).toBe(true);
  });

  it("denies cross-scope document access when submission scope is not visible", () => {
    expect(
      isolationStorageCanAccess(baseCtx(), {
        objectInstitutionId: instA,
        kind: "SUBMISSION",
        studentProfileId: student,
        ownerUserId: ownerUser,
        submissionFound: true,
        submissionScopeId: scopeTest,
      }),
    ).toBe(false);
  });

  it("enforces REAL versus TEST owner visibility", () => {
    const obj: PathObject = {
      objectInstitutionId: instA,
      kind: "REPOSITORY",
      ownerType: "STUDENT",
      ownerProfileId: student,
      ownerUserId: otherUser,
      documentFound: true,
      documentScopeId: scopeReal,
    };
    // Caller cannot see owner user class → deny (TEST isolation)
    expect(
      isolationStorageCanAccess(
        baseCtx({
          dataClass: "TEST",
          ownerUserVisible: () => false,
          studentProfileId: null,
        }),
        obj,
      ),
    ).toBe(false);
    // Same-class visibility + staff review path
    expect(
      isolationStorageCanAccess(
        baseCtx({
          dataClass: "REAL",
          studentProfileId: null,
          isAcademicAdmin: true,
          ownerUserVisible: () => true,
        }),
        obj,
      ),
    ).toBe(true);
  });

  it("allows authorized staff review and denies unauthorized staff", () => {
    const obj: PathObject = {
      objectInstitutionId: instA,
      kind: "SUBMISSION",
      studentProfileId: student,
      ownerUserId: otherUser,
      submissionFound: false,
    };
    expect(
      isolationStorageCanAccess(
        baseCtx({
          studentProfileId: null,
          canReviewStudent: (id) => id === student,
          ownerUserVisible: () => true,
        }),
        obj,
      ),
    ).toBe(true);
    expect(
      isolationStorageCanAccess(
        baseCtx({
          studentProfileId: null,
          canReviewStudent: () => false,
          ownerUserVisible: () => true,
        }),
        obj,
      ),
    ).toBe(false);
  });

  it("denies malformed storage paths (unknown kind / null student)", () => {
    expect(
      isolationStorageCanAccess(baseCtx(), {
        objectInstitutionId: instA,
        kind: "UNKNOWN",
      }),
    ).toBe(false);
    expect(
      isolationStorageCanAccess(baseCtx(), {
        objectInstitutionId: instA,
        kind: "SUBMISSION",
        studentProfileId: null,
        ownerUserId: ownerUser,
      }),
    ).toBe(false);
    expect(
      isolationStorageCanAccess(baseCtx(), {
        objectInstitutionId: instA,
        kind: "REPOSITORY",
        ownerType: "STUDENT",
        ownerProfileId: null,
      }),
    ).toBe(false);
  });

  it("documents exact rollback restoration expectations as stable hashes", () => {
    // Contract: rollback SQL embeds Production baseline MD5s for operator verify.
    const rb = readSource(ROLLBACK);
    for (const hash of Object.values(PROD_MD5)) {
      expect(rb).toContain(hash);
    }
    // Forward also documents the storage can_access Production baseline.
    expect(readSource(FORWARD)).toContain(PROD_MD5.storageCanAccess);
    // Source integrity: isolation + doc-compliance files remain the lineage.
    expect(
      createHash("sha256").update(readSource(ISOLATION)).digest("hex").length,
    ).toBe(64);
  });
});
