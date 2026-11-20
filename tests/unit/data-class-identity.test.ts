import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyExcludeSyntheticEmails,
  evaluateAccountClassification,
  evaluateFirstRealAdminBootstrap,
  evaluateIdentityProfileRlsVisibility,
  isIdentityVisibleToActor,
  isRealDataClass,
  isSyntheticIdentityEmail,
  isTestDataClass,
  isUnknownDataClass,
  isUserIdDataClassVisibleToActor,
  resolveDataClass,
  resolveStoredDataClass,
  sameDataClass,
} from "@/lib/identity/data-class";
import { canReadScopedRecord } from "@/lib/identity/scope-access";

describe("data-class identity helpers", () => {
  it("classifies @issm.test emails as synthetic", () => {
    expect(isSyntheticIdentityEmail("dev.gsa@issm.test")).toBe(true);
    expect(isSyntheticIdentityEmail("student@college.edu")).toBe(false);
    expect(isSyntheticIdentityEmail("x@sub.issm.test")).toBe(true);
  });

  it("prefers stored data_class over email heuristic and preserves UNKNOWN", () => {
    expect(resolveDataClass({ dataClass: "REAL", email: "dev@issm.test" })).toBe("REAL");
    expect(resolveDataClass({ dataClass: "TEST", email: "real@college.edu" })).toBe("TEST");
    expect(resolveDataClass({ dataClass: "UNKNOWN", email: "dean@college.edu" })).toBe("UNKNOWN");
    expect(resolveDataClass({ email: "dev@issm.test" })).toBe("TEST");
    expect(isRealDataClass({ email: "dean@college.edu" })).toBe(true);
    expect(isTestDataClass({ email: "qa@issm.test" })).toBe(true);
    expect(resolveStoredDataClass(undefined)).toBe("UNKNOWN");
    expect(resolveStoredDataClass("UNKNOWN")).toBe("UNKNOWN");
    expect(isUnknownDataClass({ dataClass: null })).toBe(true);
  });

  it("requires provenance evidence to classify an account as REAL or TEST", () => {
    expect(evaluateAccountClassification({ proposedClass: "UNKNOWN" })).toEqual({
      ok: true,
      dataClass: "UNKNOWN",
      evidence: null,
    });
    expect(evaluateAccountClassification({ proposedClass: "REAL" }).ok).toBe(false);
    expect(evaluateAccountClassification({ proposedClass: "TEST" }).ok).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "REAL",
        evidence: "PROVISION_MANIFEST",
      }).ok,
    ).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "REAL",
        evidence: "ADMIN_VERIFIED",
        email: "gsa-ui@issm.test",
      }).ok,
    ).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "TEST",
        evidence: "INSTITUTIONAL_ROSTER",
      }).ok,
    ).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "REAL",
        evidence: "INSTITUTIONAL_ROSTER",
        email: "dean@issm.edu.in",
      }),
    ).toEqual({
      ok: true,
      dataClass: "REAL",
      evidence: "INSTITUTIONAL_ROSTER",
    });
    expect(
      evaluateAccountClassification({
        proposedClass: "TEST",
        evidence: "PROVISION_MANIFEST",
      }),
    ).toEqual({
      ok: true,
      dataClass: "TEST",
      evidence: "PROVISION_MANIFEST",
    });
  });

  it("enforces one-time privileged bootstrap rules for the first REAL Global Super Admin", () => {
    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: false,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "owner@issm.edu.in",
        evidence: "INSTITUTIONAL_ROSTER",
        reason: "Owner-approved initial GSA bootstrap",
      }),
    ).toMatchObject({ ok: false, code: "BOOTSTRAP_PRIVILEGED_CONTEXT_REQUIRED" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 1,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "owner2@issm.edu.in",
        evidence: "INSTITUTIONAL_ROSTER",
        reason: "Owner-approved initial GSA bootstrap",
      }),
    ).toMatchObject({ ok: false, code: "BOOTSTRAP_ALREADY_COMPLETED" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "gsa-ui@issm.test",
        evidence: "ADMIN_VERIFIED",
        reason: "Attempt to bootstrap synthetic GSA",
      }),
    ).toMatchObject({ ok: false, code: "SYNTHETIC_EMAIL_CANNOT_BE_REAL" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "TEST",
        targetHasGsaRole: true,
        targetEmail: "owner@issm.edu.in",
        evidence: "ADMIN_VERIFIED",
        reason: "Attempt to bootstrap TEST account",
      }),
    ).toMatchObject({ ok: false, code: "BOOTSTRAP_TARGET_MUST_BE_UNKNOWN" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "owner@issm.edu.in",
        evidence: "INSTITUTIONAL_ROSTER",
        reason: "Owner-approved initial GSA bootstrap",
      }),
    ).toEqual({
      ok: true,
      dataClass: "REAL",
      evidence: "INSTITUTIONAL_ROSTER",
    });
  });

  it("does not treat UNKNOWN as verified REAL or TEST, while keeping non-TEST identities visible to non-TEST sessions", () => {
    expect(sameDataClass("UNKNOWN", "REAL")).toBe(false);
    expect(sameDataClass("REAL", "UNKNOWN")).toBe(false);
    expect(sameDataClass("UNKNOWN", "UNKNOWN")).toBe(false);
    expect(isIdentityVisibleToActor("REAL", "UNKNOWN")).toBe(true);
    expect(isIdentityVisibleToActor("UNKNOWN", "REAL")).toBe(true);
    expect(isIdentityVisibleToActor("REAL", "TEST")).toBe(false);
    expect(isIdentityVisibleToActor("UNKNOWN", "TEST")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "REAL")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "UNKNOWN")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "TEST")).toBe(true);
    expect(isIdentityVisibleToActor("TEST", "REAL", true)).toBe(true);
  });

  it("applyExcludeSyntheticEmails chains .not for @issm.test", () => {
    const calls: Array<[string, string, string]> = [];
    const query = {
      not(column: string, operator: string, value: string) {
        calls.push([column, operator, value]);
        return this;
      },
    };
    applyExcludeSyntheticEmails(query);
    expect(calls).toEqual([
      ["email", "ilike", "%@issm.test"],
      ["email", "ilike", "%.issm.test"],
      ["email", "ilike", "%@issm.example"],
      ["email", "ilike", "%@pending-email.issm.invalid"],
    ]);
  });

  describe("QA RLS regression fix (20261118120000_identity_profile_owner_data_class_visibility)", () => {
    const INST_A = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
    const INST_B = "9f4302be-0000-4000-8000-000000000002";
    const CAMPUS_MAIN = "12dab9aa-25b9-4745-8583-d359077b04e2";
    const CAMPUS_OTHER = "326ac811-c9f5-40fd-a2f0-77fda284afa6";

    // Verified QA user UUIDs from wfjfqrhrvfxhtehipnwv
    const QA_USERS = {
      gsa: "6d88e4cc-e755-4117-9a03-c30bbe51b9b9", // gsa-ui@issm.test
      academicAdmin: "d802b7e3-a63e-480a-b5db-e98765f12b98", // academics-admin-ui@issm.test
      classTeacher: "beb3d61f-2441-4b3e-aeda-765af8867f63", // academics-class-teacher-ui@issm.test
      coordinator: "b187c501-38ee-4a5c-ad49-ccb9a6f252b9", // academics-coordinator-ui@issm.test
      faculty: "abb3cdb0-c15e-4fa4-bc5a-2c607cd2279e", // academics-faculty-ui@issm.test
      studentUi: "6bd3ee13-7dec-40e6-9ad5-88bd635c6125", // academics-student-ui@issm.test
      studentHandover: "afd8c510-0b0d-4325-bf60-7d9cff2380da", // p0.p010682301@issm-qa.test (no user_campus_access row)
      studentOtherInst: "790bed63-feeb-4af1-a2fa-5038ca413450", // xinst-b-student@xinst-qa-20261105.test
    };

    const migrationSql = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261118120000_identity_profile_owner_data_class_visibility.sql",
      ),
      "utf8",
    );

    it("enforces safe SECURITY DEFINER SQL contract without inline public.users subqueries or recursion", () => {
      expect(migrationSql).toContain(
        "create or replace function public.user_id_data_class_visible(target_user_id uuid)",
      );
      expect(migrationSql).toMatch(/security definer/i);
      expect(migrationSql).toMatch(/set search_path = pg_catalog, public/i);
      expect(migrationSql).toContain("when target_user_id is null or auth.uid() is null then false");
      expect(migrationSql).toContain("select public.identity_data_class_visible(u.data_class)");
      expect(migrationSql).toContain(
        "alter function public.user_id_data_class_visible(uuid) owner to postgres;",
      );
      expect(migrationSql).toContain(
        "revoke all on function public.user_id_data_class_visible(uuid) from public;",
      );
      expect(migrationSql).toContain(
        "revoke all on function public.user_id_data_class_visible(uuid) from anon;",
      );
      expect(migrationSql).toContain(
        "grant execute on function public.user_id_data_class_visible(uuid) to authenticated;",
      );

      // Restrictive policies on student_profiles and faculty_profiles must use the helper, not inline FROM public.users
      expect(migrationSql).toContain(
        "create policy student_profiles_restrict_same_data_class",
      );
      expect(migrationSql).toContain(
        "create policy faculty_profiles_restrict_same_data_class",
      );
      expect(migrationSql).toContain("or public.user_id_data_class_visible(user_id)");
      const nonCommentSql = migrationSql.replace(/--.*$/gm, "");
      expect(nonCommentSql).not.toMatch(/from\s+public\.users\s+owner/i);
      // Must not alter or drop any permissive policy
      expect(nonCommentSql).not.toContain("student_profiles_select_academic_admin");
      expect(nonCommentSql).not.toContain("student_profiles_select_class_teacher");
      expect(nonCommentSql).not.toContain("student_profiles_select_coordinator_scoped");
      expect(nonCommentSql).not.toContain("student_profiles_select_faculty_mapped");
    });

    it("handles NULL, unauthenticated, and missing user IDs safely without leaking user data", () => {
      expect(
        isUserIdDataClassVisibleToActor({
          actorAuthenticated: false,
          actorDataClass: "REAL",
          targetUserId: QA_USERS.studentUi,
          targetUserExists: true,
          targetDataClass: "REAL",
        }),
      ).toBe(false);
      expect(
        isUserIdDataClassVisibleToActor({
          actorAuthenticated: true,
          actorDataClass: "REAL",
          targetUserId: null,
          targetUserExists: false,
          targetDataClass: "REAL",
        }),
      ).toBe(false);
      expect(
        isUserIdDataClassVisibleToActor({
          actorAuthenticated: true,
          actorDataClass: "UNKNOWN",
          targetUserId: "00000000-0000-4000-8000-000000000999",
          targetUserExists: false,
          targetDataClass: null,
        }),
      ).toBe(false);
    });

    it("restores Academic Admin authorized student visibility (including handover students without user_campus_access)", () => {
      // Student on same campus with no user_campus_access row (campus stored on student_profiles.current_campus_id)
      const handoverVisible = evaluateIdentityProfileRlsVisibility({
        actorUserId: QA_USERS.academicAdmin,
        actorInstitutionId: INST_A,
        actorCampusId: CAMPUS_MAIN,
        actorDataClass: "UNKNOWN",
        actorRole: "ACADEMIC_ADMIN",
        profileUserId: QA_USERS.studentHandover,
        profileOwnerExists: true,
        profileOwnerDataClass: "UNKNOWN",
        profileInstitutionId: INST_A,
        profileCampusId: CAMPUS_MAIN,
      });
      expect(handoverVisible).toEqual({
        permissiveAllowed: true,
        restrictiveAllowed: true,
        visible: true,
      });
    });

    it("restores Academic Faculty, Faculty Coordinator, and Class Teacher authorized student visibility", () => {
      for (const [role, actorId] of [
        ["FACULTY", QA_USERS.faculty],
        ["FACULTY_COORDINATOR", QA_USERS.coordinator],
        ["CLASS_TEACHER", QA_USERS.classTeacher],
      ] as const) {
        const mappedStudent = evaluateIdentityProfileRlsVisibility({
          actorUserId: actorId,
          actorInstitutionId: INST_A,
          actorCampusId: CAMPUS_MAIN,
          actorDataClass: "UNKNOWN",
          actorRole: role,
          profileUserId: QA_USERS.studentUi,
          profileOwnerExists: true,
          profileOwnerDataClass: "UNKNOWN",
          profileInstitutionId: INST_A,
          profileCampusId: CAMPUS_MAIN,
          hasAcademicMapping: true,
        });
        expect(mappedStudent.visible).toBe(true);

        // Unmapped student in same campus/class remains blocked by permissive policy (no privilege escalation)
        const unmappedStudent = evaluateIdentityProfileRlsVisibility({
          actorUserId: actorId,
          actorInstitutionId: INST_A,
          actorCampusId: CAMPUS_MAIN,
          actorDataClass: "UNKNOWN",
          actorRole: role,
          profileUserId: QA_USERS.studentHandover,
          profileOwnerExists: true,
          profileOwnerDataClass: "UNKNOWN",
          profileInstitutionId: INST_A,
          profileCampusId: CAMPUS_MAIN,
          hasAcademicMapping: false,
        });
        expect(unmappedStudent.restrictiveAllowed).toBe(true);
        expect(unmappedStudent.permissiveAllowed).toBe(false);
        expect(unmappedStudent.visible).toBe(false);
      }
    });

    it("preserves cross-campus and cross-institution restrictions without privilege escalation", () => {
      // Cross-campus: Academic Admin on CAMPUS_MAIN cannot see student on CAMPUS_OTHER
      const crossCampus = evaluateIdentityProfileRlsVisibility({
        actorUserId: QA_USERS.academicAdmin,
        actorInstitutionId: INST_A,
        actorCampusId: CAMPUS_MAIN,
        actorDataClass: "REAL",
        actorRole: "ACADEMIC_ADMIN",
        profileUserId: QA_USERS.studentHandover,
        profileOwnerExists: true,
        profileOwnerDataClass: "REAL",
        profileInstitutionId: INST_A,
        profileCampusId: CAMPUS_OTHER,
      });
      expect(crossCampus.restrictiveAllowed).toBe(true);
      expect(crossCampus.permissiveAllowed).toBe(false);
      expect(crossCampus.visible).toBe(false);

      // Cross-institution: GSA or Academic Admin in INST_A cannot see student in INST_B
      const crossInstitution = evaluateIdentityProfileRlsVisibility({
        actorUserId: QA_USERS.gsa,
        actorInstitutionId: INST_A,
        actorCampusId: null,
        actorDataClass: "UNKNOWN",
        actorRole: "GLOBAL_SUPER_ADMIN",
        profileUserId: QA_USERS.studentOtherInst,
        profileOwnerExists: true,
        profileOwnerDataClass: "UNKNOWN",
        profileInstitutionId: INST_B,
        profileCampusId: CAMPUS_MAIN,
      });
      expect(crossInstitution.restrictiveAllowed).toBe(true);
      expect(crossInstitution.permissiveAllowed).toBe(false);
      expect(crossInstitution.visible).toBe(false);
    });

    it("enforces REAL/TEST isolation, UNKNOWN transitional compatibility, and Developer A vs Developer B scope isolation", () => {
      // REAL cannot access TEST even when permissive policy (e.g. GSA in same institution) allows
      expect(
        evaluateIdentityProfileRlsVisibility({
          actorUserId: QA_USERS.gsa,
          actorInstitutionId: INST_A,
          actorDataClass: "REAL",
          actorRole: "GLOBAL_SUPER_ADMIN",
          profileUserId: QA_USERS.studentUi,
          profileOwnerExists: true,
          profileOwnerDataClass: "TEST",
          profileInstitutionId: INST_A,
          profileCampusId: CAMPUS_MAIN,
        }),
      ).toEqual({
        permissiveAllowed: true,
        restrictiveAllowed: false,
        visible: false,
      });

      // TEST cannot access REAL or UNKNOWN
      for (const targetClass of ["REAL", "UNKNOWN"] as const) {
        expect(
          evaluateIdentityProfileRlsVisibility({
            actorUserId: QA_USERS.academicAdmin,
            actorInstitutionId: INST_A,
            actorCampusId: CAMPUS_MAIN,
            actorDataClass: "TEST",
            actorRole: "ACADEMIC_ADMIN",
            profileUserId: QA_USERS.studentUi,
            profileOwnerExists: true,
            profileOwnerDataClass: targetClass,
            profileInstitutionId: INST_A,
            profileCampusId: CAMPUS_MAIN,
          }),
        ).toEqual({
          permissiveAllowed: true,
          restrictiveAllowed: false,
          visible: false,
        });
      }

      // UNKNOWN transitional compatibility: REAL <-> UNKNOWN and UNKNOWN <-> UNKNOWN are visible when permissive allows, while UNKNOWN cannot read TEST
      expect(
        evaluateIdentityProfileRlsVisibility({
          actorUserId: QA_USERS.academicAdmin,
          actorInstitutionId: INST_A,
          actorCampusId: CAMPUS_MAIN,
          actorDataClass: "REAL",
          actorRole: "ACADEMIC_ADMIN",
          profileUserId: QA_USERS.studentUi,
          profileOwnerExists: true,
          profileOwnerDataClass: "UNKNOWN",
          profileInstitutionId: INST_A,
          profileCampusId: CAMPUS_MAIN,
        }).visible,
      ).toBe(true);

      expect(
        evaluateIdentityProfileRlsVisibility({
          actorUserId: QA_USERS.academicAdmin,
          actorInstitutionId: INST_A,
          actorCampusId: CAMPUS_MAIN,
          actorDataClass: "UNKNOWN",
          actorRole: "ACADEMIC_ADMIN",
          profileUserId: QA_USERS.studentUi,
          profileOwnerExists: true,
          profileOwnerDataClass: "TEST",
          profileInstitutionId: INST_A,
          profileCampusId: CAMPUS_MAIN,
        }).visible,
      ).toBe(false);

      // Developer A cannot access Developer B operational scope
      expect(
        canReadScopedRecord({
          actorKind: "TEST",
          actorScopeIds: ["scope-dev-a"],
          recordScopeId: "scope-dev-b",
          recordKind: "TEST",
        }),
      ).toBe(false);
    });
  });
});
