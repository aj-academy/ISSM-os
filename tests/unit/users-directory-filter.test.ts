import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OS_MODULES } from "@/lib/modules/catalog";
import { compareUsersDirectoryRows, compareUsersDirectoryStorageOrder } from "@/lib/super-admin/users-directory-page";
import {
  DIRECTORY_FILTER_QUERY_CAP,
  directoryClauseFilters,
  directoryRelationshipSelect,
  mergeOrderedDirectoryRows,
  planDirectoryFilter,
  prepareDirectoryClauses,
  type DirectoryRelationClause,
  type SignedDirectoryQuery,
} from "@/lib/super-admin/users-directory-filter";

type Sample = {
  id: string;
  staffCampusId: string | null;
  studentCampusId: string | null;
  modules: string[];
  platformRoles: string[];
  admissionsRoles: string[];
  moduleRoles: { module: string; role: string }[];
};

function matchesClause(person: Sample, clause: DirectoryRelationClause): boolean {
  switch (clause.kind) {
    case "module":
      return person.modules.includes(clause.module);
    case "campus-staff":
      return person.staffCampusId === clause.campusId;
    case "campus-student":
      return person.studentCampusId === clause.campusId;
    case "platform-role":
      return person.platformRoles.includes(clause.code);
    case "admissions-role":
      return person.admissionsRoles.includes(clause.code);
    case "module-role":
      return person.moduleRoles.some((item) => item.module === clause.module && item.role === clause.code);
  }
}

function matchesAll(person: Sample, clauses: readonly DirectoryRelationClause[]): boolean {
  return clauses.every((clause) => matchesClause(person, clause));
}

function matchedIds(people: readonly Sample[], branches: readonly (readonly DirectoryRelationClause[])[]): string[] {
  return people
    .filter((person) => branches.some((clauses) => matchesAll(person, clauses)))
    .map((person) => person.id)
    .sort();
}

function signedTotal(people: readonly Sample[], counts: readonly SignedDirectoryQuery[]): number {
  return counts.reduce((total, query) => {
    const count = people.filter((person) => matchesAll(person, query.clauses)).length;
    return total + query.sign * count;
  }, 0);
}

const people: Sample[] = [
  {
    id: "both-campuses-faculty",
    staffCampusId: "campus-a",
    studentCampusId: "campus-a",
    modules: ["ACADEMICS", "ADMISSIONS"],
    platformRoles: ["FACULTY"],
    admissionsRoles: [],
    moduleRoles: [
      { module: "ACADEMICS", role: "FACULTY" },
      { module: "ADMISSIONS", role: "FACULTY" },
    ],
  },
  {
    id: "platform-and-academics",
    staffCampusId: "campus-a",
    studentCampusId: null,
    modules: ["ACADEMICS"],
    platformRoles: ["FACULTY"],
    admissionsRoles: [],
    moduleRoles: [{ module: "ACADEMICS", role: "FACULTY" }],
  },
  {
    id: "platform-and-admissions-role",
    staffCampusId: null,
    studentCampusId: "campus-a",
    modules: ["ADMISSIONS"],
    platformRoles: ["FACULTY"],
    admissionsRoles: [],
    moduleRoles: [{ module: "ADMISSIONS", role: "FACULTY" }],
  },
  {
    id: "two-module-roles-only",
    staffCampusId: "campus-b",
    studentCampusId: null,
    modules: ["ACADEMICS", "ADMISSIONS"],
    platformRoles: [],
    admissionsRoles: [],
    moduleRoles: [
      { module: "ACADEMICS", role: "FACULTY" },
      { module: "ADMISSIONS", role: "FACULTY" },
    ],
  },
  {
    id: "admissions-staff",
    staffCampusId: "campus-a",
    studentCampusId: null,
    modules: ["ADMISSIONS"],
    platformRoles: [],
    admissionsRoles: ["COUNSELLOR"],
    moduleRoles: [],
  },
  {
    id: "student-only",
    staffCampusId: null,
    studentCampusId: "campus-b",
    modules: ["ACADEMICS"],
    platformRoles: ["STUDENT"],
    admissionsRoles: [],
    moduleRoles: [],
  },
  {
    id: "other-campus-faculty",
    staffCampusId: "campus-b",
    studentCampusId: null,
    modules: ["ACADEMICS"],
    platformRoles: ["FACULTY"],
    admissionsRoles: [],
    moduleRoles: [],
  },
  {
    id: "no-role",
    staffCampusId: "campus-a",
    studentCampusId: null,
    modules: ["PLACEMENTS"],
    platformRoles: [],
    admissionsRoles: [],
    moduleRoles: [],
  },
];

function expectExactCount(input: { campusIds?: string[]; module?: string; role?: string }) {
  const plan = planDirectoryFilter({
    campusIds: input.campusIds ?? [],
    module: input.module ?? "ALL",
    role: input.role ?? "ALL",
    moduleCodes: OS_MODULES,
  });
  const ids = matchedIds(people, plan.branches);
  expect(plan.counts.length).toBeLessThanOrEqual(DIRECTORY_FILTER_QUERY_CAP);
  expect(signedTotal(people, plan.counts)).toBe(ids.length);
  return ids;
}

describe("Users directory relationship filters", () => {
  it("keeps an unfiltered and module-only directory on one ranged query", () => {
    const open = planDirectoryFilter({
      campusIds: [],
      module: "ALL",
      role: "ALL",
      moduleCodes: OS_MODULES,
    });
    expect(open.branches).toEqual([[]]);
    expect(open.counts).toEqual([{ sign: 1, clauses: [] }]);

    const modulePlan = planDirectoryFilter({
      campusIds: [],
      module: "ADMISSIONS",
      role: "ALL",
      moduleCodes: OS_MODULES,
    });
    expect(modulePlan.branches).toEqual([[{ kind: "module", module: "ADMISSIONS" }]]);
    expect(modulePlan.counts).toHaveLength(1);
  });

  it("splits campus and role into 1:1 branches under the count cap", () => {
    const campus = planDirectoryFilter({
      campusIds: ["campus-a"],
      module: "ALL",
      role: "ALL",
      moduleCodes: OS_MODULES,
    });
    expect(campus.branches).toHaveLength(2);
    expect(campus.counts).toHaveLength(3);

    const role = planDirectoryFilter({
      campusIds: [],
      module: "ALL",
      role: "FACULTY",
      moduleCodes: OS_MODULES,
    });
    expect(role.branches).toHaveLength(2 + OS_MODULES.length);
    expect(role.counts).toHaveLength(2 ** (2 + OS_MODULES.length) - 1);

    const combined = planDirectoryFilter({
      campusIds: ["campus-a"],
      module: "ADMISSIONS",
      role: "FACULTY",
      moduleCodes: OS_MODULES,
    });
    expect(combined.branches.length).toBeGreaterThan(1);
    expect(combined.counts.length).toBeLessThanOrEqual(DIRECTORY_FILTER_QUERY_CAP);
    expect(combined.counts.every((query) => query.clauses.some((clause) => clause.kind === "module"))).toBe(true);

    const twoCampuses = planDirectoryFilter({
      campusIds: ["campus-a", "campus-b"],
      module: "ALL",
      role: "FACULTY",
      moduleCodes: OS_MODULES,
    });
    expect(twoCampuses.counts.length).toBeLessThanOrEqual(DIRECTORY_FILTER_QUERY_CAP);
    expect(twoCampuses.counts.length).toBeLessThan(279);
  });

  it("counts overlapping campus, role, and module filters exactly once", () => {
    expect(expectExactCount({})).toHaveLength(people.length);
    expect(expectExactCount({ campusIds: ["campus-a"] })).toEqual(
      [
        "admissions-staff",
        "both-campuses-faculty",
        "no-role",
        "platform-and-academics",
        "platform-and-admissions-role",
      ].sort(),
    );
    expect(expectExactCount({ role: "FACULTY" })).toEqual(
      [
        "both-campuses-faculty",
        "other-campus-faculty",
        "platform-and-academics",
        "platform-and-admissions-role",
        "two-module-roles-only",
      ].sort(),
    );
    expect(expectExactCount({ campusIds: ["campus-a"], role: "FACULTY" })).toEqual(
      ["both-campuses-faculty", "platform-and-academics", "platform-and-admissions-role"].sort(),
    );
    expect(expectExactCount({ campusIds: ["campus-a"], module: "ADMISSIONS" })).toEqual(
      ["admissions-staff", "both-campuses-faculty", "platform-and-admissions-role"].sort(),
    );
    expect(expectExactCount({ campusIds: ["campus-a"], module: "ADMISSIONS", role: "FACULTY" })).toEqual(
      ["both-campuses-faculty", "platform-and-admissions-role"].sort(),
    );
    expect(expectExactCount({ role: "COUNSELLOR" })).toEqual(["admissions-staff"]);
    expect(expectExactCount({ campusIds: ["campus-a", "campus-b"] })).toEqual([]);
  });

  it("treats two active campus ids on one relationship as empty", () => {
    expect(
      prepareDirectoryClauses([
        { kind: "campus-staff", campusId: "campus-a" },
        { kind: "campus-staff", campusId: "campus-b" },
      ]),
    ).toBeNull();
    const kept = prepareDirectoryClauses([
      { kind: "module-role", module: "ACADEMICS", code: "FACULTY" },
      { kind: "module-role", module: "ADMISSIONS", code: "FACULTY" },
    ]);
    expect(kept).toHaveLength(2);
  });

  it("names the user-id foreign keys so embeds do not follow granted_by or assigned_by", () => {
    const clauses: DirectoryRelationClause[] = [
      { kind: "module", module: "ADMISSIONS" },
      { kind: "campus-staff", campusId: "campus-a" },
      { kind: "campus-student", campusId: "campus-a" },
      { kind: "platform-role", code: "FACULTY" },
      { kind: "admissions-role", code: "COUNSELLOR" },
      { kind: "module-role", module: "ACADEMICS", code: "FACULTY" },
    ];
    const select = directoryRelationshipSelect(clauses, "id");
    expect(select).toContain("c0:user_module_access!user_module_access_user_id_fkey!inner(user_id)");
    expect(select).toContain("c1:user_campus_access!user_campus_access_user_id_fkey!inner(user_id)");
    expect(select).toContain("c2:student_profiles!student_profiles_user_id_fkey!inner(user_id)");
    expect(select).toContain("c3:user_roles!user_roles_user_id_fkey!inner(user_id, roles!inner(code))");
    expect(select).toContain(
      "c4:admissions_staff_memberships!admissions_staff_memberships_user_id_fkey!inner(user_id)",
    );
    expect(select).toContain(
      "c5:user_module_roles!user_module_roles_user_id_fkey!inner(user_id, modules!inner(code), roles!inner(code))",
    );
    expect(directoryClauseFilters(clauses, "inst-a")).toEqual(
      expect.arrayContaining([
        { column: "c0.module", value: "ADMISSIONS" },
        { column: "c0.status", value: "ACTIVE" },
        { column: "c1.campus_id", value: "campus-a" },
        { column: "c2.current_campus_id", value: "campus-a" },
        { column: "c3.roles.code", value: "FACULTY" },
        { column: "c4.role_code", value: "COUNSELLOR" },
        { column: "c5.modules.code", value: "ACADEMICS" },
        { column: "c5.roles.code", value: "FACULTY" },
        { column: "c0.institution_id", value: "inst-a" },
      ]),
    );
  });

  it("merges overlapping ordered branches for the first, middle, and last page", () => {
    const row = (id: string, fullName: string) => ({
      id,
      full_name: fullName,
      email: `${id}@example.edu`,
      status: "ACTIVE",
    });
    const compare = (left: ReturnType<typeof row>, right: ReturnType<typeof row>) =>
      compareUsersDirectoryRows(left, right, { key: "full_name", direction: "asc" });
    const sort = (rows: Array<ReturnType<typeof row>>) => rows.sort(compare);
    const left = sort([row("u2", "User 2"), row("u10", "User 10"), row("shared", "Cara"), row("eve", "Eve")]);
    const right = sort([row("bob", "Bob"), row("shared", "Cara"), row("dana", "Dana")]);
    const union = sort([
      row("u2", "User 2"),
      row("u10", "User 10"),
      row("shared", "Cara"),
      row("eve", "Eve"),
      row("bob", "Bob"),
      row("dana", "Dana"),
    ]);

    expect(mergeOrderedDirectoryRows([left, right], compare, 2).map((item) => item.id)).toEqual(
      union.slice(0, 2).map((item) => item.id),
    );
    expect(mergeOrderedDirectoryRows([left, right], compare, 4).slice(2, 4).map((item) => item.id)).toEqual(
      union.slice(2, 4).map((item) => item.id),
    );
    const last = mergeOrderedDirectoryRows([left, right], compare, union.length);
    expect(last).toHaveLength(union.length);
    expect(last.slice(4, 6).map((item) => item.id)).toEqual(union.slice(4, 6).map((item) => item.id));
    expect(new Set(last.map((item) => item.id)).size).toBe(last.length);
  });

  it("keeps a deep fallback page in storage order", () => {
    const row = (id: string, fullName: string) => ({
      id,
      full_name: fullName,
      email: `${id}@example.edu`,
      status: "ACTIVE",
    });
    const storage = (left: ReturnType<typeof row>, right: ReturnType<typeof row>) =>
      compareUsersDirectoryStorageOrder(left, right, { key: "full_name", direction: "asc" });
    const natural = (left: ReturnType<typeof row>, right: ReturnType<typeof row>) =>
      compareUsersDirectoryRows(left, right, { key: "full_name", direction: "asc" });
    const branchA = [row("a10", "User 10"), row("a2", "User 2")].sort(storage);
    const branchB = [row("a3", "User 3")].sort(storage);
    const union = [...branchA, ...branchB].sort(storage);
    const pageSize = 1;
    const page = 2;
    const limit = page * pageSize;
    const prefixes = [branchA, branchB].map((group) => group.slice(0, limit));
    const merged = mergeOrderedDirectoryRows(prefixes, storage, limit);
    const start = pageSize;
    expect(merged.slice(start, start + pageSize).map((item) => item.id)).toEqual(
      union.slice(start, start + pageSize).map((item) => item.id),
    );
    const resortedPrefix = prefixes[0]?.slice().sort(natural) ?? [];
    expect(resortedPrefix.slice(start, start + pageSize).map((item) => item.id)).not.toEqual(
      union.slice(start, start + pageSize).map((item) => item.id),
    );
    expect(new Set(merged.map((item) => item.id)).size).toBe(merged.length);
  });

  it("pages campus, role, and module in SQL instead of materializing every match", () => {
    const service = readFileSync("src/server/services/global-admin/platform-access.ts", "utf8");
    const relationship = service.slice(
      service.indexOf("async function pageRelationshipDirectory"),
      service.indexOf("export async function listOperationalPlatformUsers"),
    );
    expect(relationship).toContain("pageDirectoryThroughRpc");
    expect(relationship).toContain("planDirectoryFilter");
    expect(relationship).toContain("mergeOrderedDirectoryRows");
    expect(relationship).toContain("compareUsersDirectoryStorageOrder");
    expect(relationship).not.toContain("compareUsersDirectoryRows");
    expect(relationship).toContain("sumDirectoryFilterCount");
    expect(relationship).toContain("loadDirectoryWindow");
    expect(service).toContain('mode === "count" ? { count: "exact", head: true }');
    expect(service).toContain("page_operational_users_directory");
    const prefix = service.slice(
      service.indexOf("async function fetchDirectoryPrefix"),
      service.indexOf("function missingDirectoryPageRpc"),
    );
    expect(prefix).toContain('.order("id", { ascending: true })');
    expect(prefix).not.toContain("compareUsersDirectoryRows");
    expect(prefix).not.toContain(".sort(");
    expect(service).toContain('error.code === "PGRST202"');
    expect(relationship).not.toContain("collectPagedIds");
    expect(relationship).not.toContain("matched.push");

    const list = service.slice(service.indexOf("export async function listOperationalPlatformUsers"));
    const categoryAt = list.indexOf('category === "all"');
    const collectAt = list.indexOf("collectPagedIds");
    expect(categoryAt).toBeGreaterThan(-1);
    expect(collectAt).toBeGreaterThan(categoryAt);
  });
});
