import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const INST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ALU = "11111111-1111-4111-8111-111111111111";
const MUST = "22222222-2222-4222-8222-222222222222";
const APP_ALU = "33333333-3333-4333-8333-333333333333";
const APP_MUST = "44444444-4444-4444-8444-444444444444";
const APP_NULL = "55555555-5555-4555-8555-555555555555";
const OFFERING = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const UNIVERSITY = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PROGRAMME = "15151515-1515-4151-8151-151515151515";
const BATCH_ALU = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const SECTION_ALU = "13131313-1313-4131-8131-131313131313";
const SECTION_MUST = "12121212-1212-4121-8121-121212121212";
const SEMESTER = "14141414-1414-4141-8141-141414141414";

const h = vi.hoisted(() => ({
  campusId: "11111111-1111-4111-8111-111111111111",
  failCampus: null as "validation" | "forbidden" | null,
  client: null as unknown as {
    from: (table: string) => unknown;
    rpc: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
  },
  rpcNames: [] as string[],
  inserts: [] as string[],
}));

vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId: async () => {
    if (h.failCampus === "validation") {
      const { AppError: Err } = await import("@/lib/errors/app-error");
      throw new Err("VALIDATION_ERROR", "Select a campus before creating campus-scoped users.");
    }
    if (h.failCampus === "forbidden") {
      const { AppError: Err } = await import("@/lib/errors/app-error");
      throw new Err("FORBIDDEN", "Your campus assignment is required before creating users.");
    }
    return h.campusId;
  },
}));

vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsUser: async () => ({
    session: { user: { id: USER, institution_id: INST }, roles: ["MODULE_ADMIN"] },
  }),
  requireAdmissionsApplicationsWriter: async () => ({
    session: { user: { id: USER, institution_id: INST }, roles: ["MODULE_ADMIN"] },
  }),
  requireAdmissionsConfirmationManager: async () => ({
    session: { user: { id: USER, institution_id: INST }, roles: ["MODULE_ADMIN"] },
  }),
  requireAdmissionsSetupManager: async () => ({
    session: { user: { id: USER, institution_id: INST }, roles: ["MODULE_ADMIN"] },
  }),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));

vi.mock("@/server/services/admissions/business-journey-snapshots", () => ({
  loadBusinessJourneySnapshots: async () => new Map(),
  presentBusinessJourneyForList: () => ({
    currentStage: "—",
    nextAction: "Open application",
    roundId: null,
    roundStatus: "—",
  }),
}));

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function applicationRow(id: string, campusId: string | null) {
  return {
    id,
    institution_id: INST,
    applicant_id: "16161616-1616-4161-8161-161616161616",
    admission_program_offering_id: OFFERING,
    awarding_university_id: UNIVERSITY,
    application_number: `ISSM-${id.slice(0, 4)}`,
    status: "SUBMITTED",
    submitted_at: "2026-01-02T00:00:00.000Z",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-02T00:00:00.000Z",
    created_by: USER,
    updated_by: USER,
    campus_id: campusId,
    admission_applicants: {
      first_name: "Asha",
      middle_name: null,
      last_name: "Rao",
      email: "asha@example.com",
      mobile: "9000000000",
      alternate_mobile: null,
      date_of_birth: null,
      status: "ACTIVE",
    },
    admission_awarding_universities: { code: "UM", name: "University of Malaya" },
    admission_program_offerings: {
      id: OFFERING,
      status: "OPEN",
      programme_id: PROGRAMME,
      admission_intake_id: "17171717-1717-4171-8171-171717171717",
      programmes: { id: PROGRAMME, code: "BBA", name: "Business" },
      admission_intakes: {
        id: "17171717-1717-4171-8171-171717171717",
        code: "IN",
        name: "Intake",
        admission_cycle_id: "18181818-1818-4181-8181-181818181818",
        admission_cycles: {
          id: "18181818-1818-4181-8181-181818181818",
          code: "CY",
          name: "Cycle",
        },
      },
    },
  };
}

function queryBuilder(row: unknown) {
  const api = {
    select() {
      return api;
    },
    eq() {
      return api;
    },
    order() {
      return api;
    },
    in() {
      return api;
    },
    is() {
      return api;
    },
    neq() {
      return api;
    },
    maybeSingle: async () => ({ data: row, error: null }),
    single: async () => ({ data: row, error: null }),
    insert() {
      h.inserts.push("insert");
      return api;
    },
    update() {
      h.inserts.push("update");
      return api;
    },
  };
  return api;
}

function listClient(rows: unknown[]) {
  const payload = { data: rows, error: null, count: rows.length };
  const api: Record<string, unknown> = {
    then(onFulfilled: (value: unknown) => unknown) {
      return Promise.resolve(payload).then(onFulfilled);
    },
  };
  const chain = () => api;
  for (const name of ["select", "eq", "order", "range", "in", "is", "ilike", "neq", "not"]) {
    api[name] = chain;
  }
  return {
    from() {
      return api;
    },
    rpc: async (name: string) => {
      h.rpcNames.push(name);
      return { data: null, error: null };
    },
  };
}

beforeEach(() => {
  h.campusId = ALU;
  h.failCampus = null;
  h.rpcNames = [];
  h.inserts = [];
  h.client = {
    from() {
      return queryBuilder(null);
    },
    rpc: async (name: string) => {
      h.rpcNames.push(name);
      return { data: null, error: { message: "rpc should not run" } };
    },
  };
});

describe("admissions campus application scope", () => {
  it("lists and loads applications institution-wide without campus filters", async () => {
    const { getApplication, listApplications } = await import(
      "@/server/services/admissions/applications"
    );
    const apps = read("src/server/services/admissions/applications.ts");
    expect(apps).not.toContain("rowsForCampus");
    expect(apps).not.toMatch(/listApplications[\s\S]*?\.eq\("campus_id"/);

    h.client = {
      from() {
        return queryBuilder(applicationRow(APP_MUST, MUST));
      },
      rpc: async () => ({ data: null, error: null }),
    };
    const mustApp = await getApplication(APP_MUST);
    expect(mustApp.id).toBe(APP_MUST);

    h.failCampus = "validation";
    h.client = {
      from() {
        return queryBuilder(applicationRow(APP_ALU, ALU));
      },
      rpc: async () => ({ data: null, error: null }),
    };
    const aluApp = await getApplication(APP_ALU);
    expect(aluApp.id).toBe(APP_ALU);

    h.failCampus = null;
    h.client = listClient([
      applicationRow(APP_ALU, ALU),
      applicationRow(APP_MUST, MUST),
      applicationRow(APP_NULL, null),
    ]);
    const listed = await listApplications({});
    expect(listed.rows.map((row) => row.id)).toEqual([APP_ALU, APP_MUST, APP_NULL]);
  });

  it("denies a client-supplied campus that is not the actor campus", async () => {
    const { createApplication } = await import("@/server/services/admissions/applications");
    await expect(
      createApplication(
        {
          applicantId: "16161616-1616-4161-8161-161616161616",
          admissionProgramOfferingId: OFFERING,
          awardingUniversityId: UNIVERSITY,
          campusId: MUST,
        },
        INST,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.rpcNames).toEqual([]);
  });

  it("does not require a selected campus for institution-wide application reads", async () => {
    const { getApplication } = await import("@/server/services/admissions/applications");
    h.failCampus = "validation";
    h.client = {
      from() {
        return queryBuilder(applicationRow(APP_ALU, ALU));
      },
      rpc: async () => ({ data: null, error: null }),
    };
    await expect(getApplication(APP_ALU)).resolves.toMatchObject({ id: APP_ALU });
  });
});

describe("admissions campus confirmation and mapping", () => {
  it("refuses confirmation when destination university is missing", async () => {
    const { confirmAdmission } = await import(
      "@/server/services/admissions/admission-confirmations"
    );
    h.client = {
      from(table: string) {
        if (table === "admission_applications") {
          return queryBuilder({
            id: APP_NULL,
            campus_id: null,
            awarding_university_id: null,
            admission_program_offering_id: OFFERING,
          });
        }
        return queryBuilder(null);
      },
      rpc: async (name: string) => {
        h.rpcNames.push(name);
        return { data: null, error: null };
      },
    };
    await expect(
      confirmAdmission({ applicationId: APP_NULL, remarks: null }, INST),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage:
        "Select and confirm the awarding university before confirming admission.",
    });
    expect(h.rpcNames).not.toContain("confirm_admission");
    expect(h.rpcNames).not.toContain("admissions_resolve_destination_campus");
  });

  it("resolves destination campus from academic mapping, never actor campus", async () => {
    const { confirmAdmission } = await import(
      "@/server/services/admissions/admission-confirmations"
    );
    h.failCampus = "validation";
    h.campusId = ALU;
    h.client = {
      from(table: string) {
        if (table === "admission_applications") {
          return queryBuilder({
            id: APP_NULL,
            campus_id: null,
            awarding_university_id: UNIVERSITY,
            admission_program_offering_id: OFFERING,
          });
        }
        return queryBuilder(null);
      },
      rpc: async (name: string, args?: Record<string, unknown>) => {
        h.rpcNames.push(name);
        if (name === "admissions_resolve_destination_campus") {
          expect(args?.p_awarding_university_id).toBe(UNIVERSITY);
          expect(args?.p_offering_id).toBe(OFFERING);
          return { data: MUST, error: null };
        }
        return {
          data: {
            id: "99999999-9999-4999-8999-999999999999",
            status: "CONFIRMED",
            application_id: APP_NULL,
            campus_id: MUST,
          },
          error: null,
        };
      },
    };
    const confirmation = await confirmAdmission(
      { applicationId: APP_NULL, remarks: null },
      INST,
    );
    expect(h.rpcNames).toContain("admissions_resolve_destination_campus");
    expect(h.rpcNames).toContain("confirm_admission");
    expect(confirmation.status).toBe("CONFIRMED");
    expect(confirmation.campus_id).toBe(MUST);
  });

  it("denies a section whose campus does not match the mapping campus", async () => {
    const { upsertOfferingAcademicMapping } = await import(
      "@/server/services/admissions/academic-handover-mapping"
    );
    h.client = {
      from(table: string) {
        if (table === "admission_program_offerings") {
          return queryBuilder({ id: OFFERING, programme_id: PROGRAMME });
        }
        if (table === "batches") {
          return queryBuilder({ id: BATCH_ALU, campus_id: ALU, programme_id: PROGRAMME });
        }
        if (table === "sections") {
          return queryBuilder({
            id: SECTION_MUST,
            campus_id: MUST,
            batch_id: BATCH_ALU,
            semester_id: SEMESTER,
          });
        }
        return queryBuilder(null);
      },
      rpc: async (name: string) => {
        h.rpcNames.push(name);
        return { data: null, error: null };
      },
    };
    await expect(
      upsertOfferingAcademicMapping(
        {
          admissionProgramOfferingId: OFFERING,
          awardingUniversityId: UNIVERSITY,
          programmeId: PROGRAMME,
          batchId: BATCH_ALU,
          semesterId: SEMESTER,
          sectionId: SECTION_MUST,
        },
        INST,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.inserts).not.toContain("insert");
  });

  it("maps a CAMPUS_MISMATCH trigger to a forbidden error", async () => {
    const { upsertOfferingAcademicMapping } = await import(
      "@/server/services/admissions/academic-handover-mapping"
    );
    h.client = {
      from(table: string) {
        if (table === "admission_program_offerings") {
          return queryBuilder({ id: OFFERING, programme_id: PROGRAMME });
        }
        if (table === "batches") {
          return queryBuilder({ id: BATCH_ALU, campus_id: ALU, programme_id: PROGRAMME });
        }
        if (table === "sections") {
          return queryBuilder({
            id: SECTION_ALU,
            campus_id: ALU,
            batch_id: BATCH_ALU,
            semester_id: SEMESTER,
          });
        }
        if (table === "admission_offering_academic_mappings") {
          const api = queryBuilder(null);
          api.insert = (() => {
            h.inserts.push("insert");
            return {
              select() {
                return {
                  single: async () => ({
                    data: null,
                    error: { message: "CAMPUS_MISMATCH", code: "P0001" },
                  }),
                };
              },
            };
          }) as unknown as typeof api.insert;
          return api;
        }
        return queryBuilder(null);
      },
      rpc: async () => ({ data: null, error: null }),
    };
    await expect(
      upsertOfferingAcademicMapping(
        {
          admissionProgramOfferingId: OFFERING,
          awardingUniversityId: UNIVERSITY,
          programmeId: PROGRAMME,
          batchId: BATCH_ALU,
          semesterId: SEMESTER,
          sectionId: SECTION_ALU,
        },
        INST,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows confirmation campus from the snapshot, separate from awarding university", async () => {
    const { confirmationCampusSnapshotLabel } = await import(
      "@/server/services/admissions/admission-confirmations"
    );
    expect(
      confirmationCampusSnapshotLabel({
        snapshot_campus_name: "Alagappa",
        snapshot_campus_code: "ALU",
      }),
    ).toBe("Alagappa");
    expect(
      confirmationCampusSnapshotLabel({
        snapshot_campus_name: "   ",
        snapshot_campus_code: "MUST",
      }),
    ).toBe("MUST");
    expect(confirmationCampusSnapshotLabel.toString()).not.toContain("awarding");

    const workspace = read("src/components/admissions/confirmed-admissions-workspace.tsx");
    const detail = read("src/app/(protected)/admissions/confirmed/[confirmationId]/page.tsx");
    const detailWorkspace = read(
      "src/components/admissions/admission-confirmation-detail-workspace.tsx",
    );
    const service = read("src/server/services/admissions/admission-confirmations.ts");
    expect(workspace).toContain("confirmationCampusSnapshotLabel");
    expect(workspace).toContain("snapshot_campus_name");
    expect(workspace).toContain("snapshot_awarding_university_name");
    expect(workspace).toContain("Awarding University");
    expect(detailWorkspace).toContain('label="Admission campus"');
    expect(detailWorkspace).toContain('label="Awarding university"');
    expect(detail).toContain("admissionCampus");
    expect(detail).toContain("awardingUniversity");
    expect(detail).toContain("snapshot_campus_name");
    expect(detail).toContain("snapshot_awarding_university_name");
    expect(detailWorkspace).toMatch(/Awarding University/i);
    expect(detailWorkspace).toContain("admissionCampus");
    expect(service).not.toMatch(/update\(\{[^}]*snapshot_campus_name/);
    expect(workspace).not.toMatch(/snapshot_campus_name\s*[:=]/);
  });
});

describe("admissions campus form labels", () => {
  it("shows campus as a read-only label on application create and edit", () => {
    const createForm = read("src/components/admissions/applications-workspace.tsx");
    const editForm = read("src/components/admissions/application-detail.tsx");
    const mapping = read("src/components/admissions/academic-handover-mapping-panel.tsx");
    expect(createForm).toContain('data-campus-readonly="true"');
    expect(createForm).toContain("Campus");
    expect(createForm).not.toContain('name="campusId"');
    expect(editForm).toContain('data-campus-readonly="true"');
    expect(editForm).toContain("Awarding University");
    expect(mapping).toContain('data-campus-readonly="true"');
    expect(mapping).toContain("readOnly");
    expect(mapping).not.toContain('name="campusId"');
    // Programme offering and awarding university remain selectable. Campus does not.
    expect(mapping).toContain("Programme offering");
    expect(mapping).toContain("Awarding University");
    expect(mapping).toContain("Batch");
    expect(mapping).toContain("Semester");
    expect(mapping).toContain("Section");
  });
});
