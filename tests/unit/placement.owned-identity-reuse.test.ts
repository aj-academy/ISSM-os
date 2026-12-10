import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyQualificationInput } from "@/lib/placement/student-dataset";

const requirePlacementOperator = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/authz/modules", () => ({
  requirePlacementOperator,
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({ from, rpc }),
}));
vi.mock("@/server/services/placement/mentors", () => ({
  getPlacementMentorById: vi.fn(),
  resolveActiveMentorIdByName: vi.fn(),
}));
vi.mock("@/server/services/placement/campus-scope", () => ({
  resolvePlacementSelectedCampusContext: async () => ({
    campusId: "campus-alu",
    campusCode: "ALU",
  }),
}));

import { savePlacementStudentData } from "@/server/services/placement/student-dataset";

type OwnedRow = {
  placement_identity_id: string;
  full_name: string;
  campus: string;
  student_id: null;
};

const owned: OwnedRow[] = [];
const inserts: Array<Record<string, unknown>> = [];
const tables = new Set<string>();
let identityCount = 0;

function ownedKey(name: string) {
  return name.trim().toLowerCase();
}

function qualificationBuilder() {
  const state: {
    mode: "read" | "insert" | "update";
    payload: Record<string, unknown> | null;
    filters: Record<string, unknown>;
    nullColumns: Set<string>;
  } = { mode: "read", payload: null, filters: {}, nullColumns: new Set() };

  function execute() {
    if (state.mode === "insert") {
      const payload = state.payload ?? {};
      inserts.push(payload);
      const duplicate = owned.some(
        (row) =>
          ownedKey(row.full_name) === ownedKey(String(payload.full_name ?? "")) &&
          row.campus === payload.campus &&
          payload.student_id == null,
      );
      if (duplicate || payload.placement_identity_id) {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
      }
      identityCount += 1;
      const row: OwnedRow = {
        placement_identity_id: `identity-${identityCount}`,
        full_name: String(payload.full_name ?? ""),
        campus: String(payload.campus ?? ""),
        student_id: null,
      };
      owned.push(row);
      return { data: { placement_identity_id: row.placement_identity_id }, error: null };
    }
    if (state.mode === "update") {
      const identityId = String(state.filters.placement_identity_id ?? "");
      const row = owned.find((item) => item.placement_identity_id === identityId);
      if (!row || (state.nullColumns.has("student_id") && row.student_id != null)) {
        return { data: [], error: null };
      }
      if (typeof state.payload?.full_name === "string") row.full_name = state.payload.full_name;
      return { data: [{ id: "qualification-1" }], error: null };
    }
    const campus = state.filters.campus;
    const rows = owned.filter((row) => {
      if (state.nullColumns.has("student_id") && row.student_id != null) return false;
      if (campus != null && row.campus !== campus) return false;
      return true;
    });
    return { data: rows, error: null };
  }

  const builder = {
    select() {
      return builder;
    },
    insert(payload: Record<string, unknown>) {
      state.mode = "insert";
      state.payload = payload;
      return builder;
    },
    update(payload: Record<string, unknown>) {
      state.mode = "update";
      state.payload = payload;
      return builder;
    },
    eq(column: string, value: unknown) {
      state.filters[column] = value;
      return builder;
    },
    is(column: string, value: unknown) {
      if (value === null) state.nullColumns.add(column);
      return builder;
    },
    in() {
      return builder;
    },
    order() {
      return builder;
    },
    single() {
      return Promise.resolve(execute());
    },
    maybeSingle() {
      return Promise.resolve(execute());
    },
    then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.resolve(execute()).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

describe("placement owned identity reuse", () => {
  beforeEach(() => {
    owned.length = 0;
    inserts.length = 0;
    tables.clear();
    identityCount = 0;
    requirePlacementOperator.mockResolvedValue({
      user: { id: "operator-1", institution_id: "inst-1" },
      roles: ["PLACEMENT_COORDINATOR"],
    });
    rpc.mockResolvedValue({ data: [], error: null });
    from.mockImplementation((table: string) => {
      tables.add(table);
      if (table === "placement_student_qualifications") return qualificationBuilder();
      return qualificationBuilder();
    });
  });

  it("reuses one placement identity when the same owned student is inserted again unmatched", async () => {
    const fields = {
      ...emptyQualificationInput(),
      name: "Ada Lovelace",
      campus: "ALU",
      registerNumber: "REG-OWNED",
    };

    const first = await savePlacementStudentData({ studentId: null, fields });
    const second = await savePlacementStudentData({ studentId: null, fields });

    expect(first.status).toBe("UNMATCHED");
    expect(second.status).toBe("UNMATCHED");
    expect(first.studentId).toBe("identity-1");
    expect(second.studentId).toBe("identity-1");
    expect(identityCount).toBe(1);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.student_id).toBeNull();
    expect(inserts[0]?.placement_identity_id).toBeUndefined();
    expect(inserts[0]?.campus).toBe("ALU");
    expect(owned).toHaveLength(1);
    expect(owned[0]?.placement_identity_id).toBe("identity-1");
    expect(tables.has("placement_student_identities")).toBe(false);
    expect(tables.has("student_profiles")).toBe(false);
    expect(tables.has("users")).toBe(false);
  });
});
