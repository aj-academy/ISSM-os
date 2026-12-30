import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAcademicStaffDirectory,
  parseAcademicStaffView,
} from "@/lib/academics/academic-staff-directory";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const ALU_CAMPUS_ID = "11111111-1111-4111-8111-111111111111";
const MUST_CAMPUS_ID = "22222222-2222-4222-8222-222222222222";

const HEAD_ID = "10000000-0000-4000-8000-000000000001";
const COORD_ALU_ID = "10000000-0000-4000-8000-000000000002";
const TRANSITION_FAC_ID = "10000000-0000-4000-8000-000000000003";

const ALU_FACULTY_FIXTURES = [
  { id: "fp-alu-1", user_id: "20000000-0000-4000-8000-000000000001", name: "QA Alu Faculty 1", email: "alu-faculty-1@issm.test", emp: "TST-ALU-01" },
  { id: "fp-alu-2", user_id: "20000000-0000-4000-8000-000000000002", name: "QA Alu Faculty 2", email: "alu-faculty-2@issm.test", emp: "TST-ALU-02" },
  { id: "fp-alu-3", user_id: "20000000-0000-4000-8000-000000000003", name: "QA Alu Faculty 3", email: "alu-faculty-3@issm.test", emp: "TST-ALU-03" },
  { id: "fp-alu-4", user_id: "20000000-0000-4000-8000-000000000004", name: "QA Alu Faculty 4", email: "alu-faculty-4@issm.test", emp: "TST-ALU-04" },
  { id: "fp-alu-5", user_id: "20000000-0000-4000-8000-000000000005", name: "QA Alu Faculty 5", email: "alu-faculty-5@issm.test", emp: "TST-ALU-05" },
  { id: "fp-alu-6", user_id: TRANSITION_FAC_ID, name: "QA Reconciled Faculty", email: "reconciled-faculty@issm.test", emp: "TST-ALU-06" },
] as const;

const MUST_FACULTY_FIXTURES = [
  { id: "fp-must-1", user_id: "30000000-0000-4000-8000-000000000001", name: "QA Must Faculty 1", email: "must-faculty-1@issm.test", emp: "TST-MUST-01" },
  { id: "fp-must-2", user_id: "30000000-0000-4000-8000-000000000002", name: "QA Must Faculty 2", email: "must-faculty-2@issm.test", emp: "TST-MUST-02" },
  { id: "fp-must-3", user_id: "30000000-0000-4000-8000-000000000003", name: "QA Must Faculty 3", email: "must-faculty-3@issm.test", emp: "TST-MUST-03" },
  { id: "fp-must-4", user_id: "30000000-0000-4000-8000-000000000004", name: "QA Must Faculty 4", email: "must-faculty-4@issm.test", emp: "TST-MUST-04" },
] as const;

describe("Academic Staff Directory (Option A) reconciliation and isolation", () => {
  const effectiveAlu = new Map<string, string[]>([
    [HEAD_ID, [ALU_CAMPUS_ID]],
    [COORD_ALU_ID, [ALU_CAMPUS_ID]],
    ["40000000-0000-4000-8000-000000000001", [ALU_CAMPUS_ID]],
    ["40000000-0000-4000-8000-000000000002", [ALU_CAMPUS_ID]],
    ...ALU_FACULTY_FIXTURES.map((f): [string, string[]] => [f.user_id, [ALU_CAMPUS_ID]]),
  ]);

  const effectiveMust = new Map<string, string[]>([
    [HEAD_ID, [MUST_CAMPUS_ID]],
    ...MUST_FACULTY_FIXTURES.map((f): [string, string[]] => [f.user_id, [MUST_CAMPUS_ID]]),
  ]);

  const leadershipUsers = [
    {
      user_id: HEAD_ID,
      full_name: "QA Dual Campus Head",
      email: "academic-head@issm.test",
      phone: null,
      status: "ACTIVE",
    },
    {
      user_id: "40000000-0000-4000-8000-000000000002",
      full_name: "QA Additional Academics Admin",
      email: "extra-admin-alu@issm.test",
      phone: null,
      status: "ACTIVE",
    },
  ];

  const coordinatorUsers = [
    {
      user_id: COORD_ALU_ID,
      full_name: "QA Alu Coordinator",
      email: "coordinator-alu@issm.test",
      phone: null,
      status: "ACTIVE",
    },
  ];

  const aluFacultyProfiles = [
    ...ALU_FACULTY_FIXTURES.map((f) => ({
      id: f.id,
      user_id: f.user_id,
      employee_id: f.emp,
      full_name: f.name,
      official_email: f.email,
      phone: null,
      department: "Academics",
      designation: "Assistant Professor",
      status: "ACTIVE",
      created_at: null,
      updated_at: null,
    })),
    {
      id: "fp-extra-alu",
      user_id: "40000000-0000-4000-8000-000000000001",
      employee_id: "TST-ALU-EX",
      full_name: "QA Additional Alu Faculty",
      official_email: "extra-faculty-alu@issm.test",
      phone: null,
      department: "Academics",
      designation: "Assistant Professor",
      status: "ACTIVE",
      created_at: null,
      updated_at: null,
    },
  ];

  const mustFacultyProfiles = MUST_FACULTY_FIXTURES.map((f) => ({
    id: f.id,
    user_id: f.user_id,
    employee_id: f.emp,
    full_name: f.name,
    official_email: f.email,
    phone: null,
    department: "Academics",
    designation: "Assistant Professor",
    status: "ACTIVE",
    created_at: null,
    updated_at: null,
  }));

  it("shows ALU deduplicated All Staff, Teaching Faculty, and Leadership & Coordinators without hiding additional operational users", () => {
    const allView = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "all",
      search: "",
      page: 1,
      pageSize: 25,
    });

    // 8 core roster (6 Faculty + 1 Academic Head + 1 Coordinator) + 2 additional operational staff = 10 unique ALU active staff
    expect(allView.counts).toEqual({
      allStaff: 10,
      teachingFaculty: 7,
      leadershipAndCoordinators: 3,
    });
    expect(allView.total).toBe(10);

    // Reconciled faculty appears once as Teaching Faculty ONLY (no Coordinator role)
    const reconciledMatches = allView.items.filter((row) => row.user_id === TRANSITION_FAC_ID);
    expect(reconciledMatches).toHaveLength(1);
    expect(reconciledMatches[0].id).toBe("fp-alu-6");
    expect(reconciledMatches[0].has_teaching_profile).toBe(true);
    expect(reconciledMatches[0].staff_category).toBe("TEACHING_FACULTY");
    expect(reconciledMatches[0].role_labels).toEqual(["Faculty"]);
    expect(reconciledMatches[0].primary_role_label).toBe("Assistant Professor");

    // Academic Head & Coordinator appear as directory-only non-teaching entries
    const head = allView.items.find((row) => row.user_id === HEAD_ID);
    expect(head?.has_teaching_profile).toBe(false);
    expect(head?.id).toBe(`staff:${HEAD_ID}`);
    expect(head?.role_labels).toEqual(["Academic Head"]);

    const coordinator = allView.items.find((row) => row.user_id === COORD_ALU_ID);
    expect(coordinator?.has_teaching_profile).toBe(false);
    expect(coordinator?.role_labels).toEqual(["Academic Coordinator"]);
  });

  it("excludes non-teaching Academic Head and Coordinator from Teaching Faculty view", () => {
    const teachingView = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "teaching",
      search: "",
      page: 1,
      pageSize: 25,
    });

    expect(teachingView.total).toBe(7);
    expect(teachingView.items.every((row) => row.has_teaching_profile)).toBe(true);
    expect(teachingView.items.some((row) => row.user_id === HEAD_ID)).toBe(false);
    expect(teachingView.items.some((row) => row.user_id === COORD_ALU_ID)).toBe(false);
    expect(teachingView.items.some((row) => row.user_id === TRANSITION_FAC_ID)).toBe(true);
  });

  it("models Coordinator-to-Faculty role correction before vs after accurately", () => {
    const preRepairProfiles = aluFacultyProfiles.filter((fp) => fp.user_id !== TRANSITION_FAC_ID);
    const preRepairCoordinators = [
      ...coordinatorUsers,
      {
        user_id: TRANSITION_FAC_ID,
        full_name: "QA Reconciled Faculty",
        email: "reconciled-faculty@issm.test",
        phone: null,
        status: "ACTIVE",
      },
    ];

    const before = buildAcademicStaffDirectory({
      facultyProfiles: preRepairProfiles,
      leadershipUsers,
      coordinatorUsers: preRepairCoordinators,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "all",
      search: "",
      page: 1,
      pageSize: 25,
    });
    expect(before.counts).toEqual({
      allStaff: 10,
      teachingFaculty: 6,
      leadershipAndCoordinators: 4,
    });
    const targetBefore = before.items.find((row) => row.user_id === TRANSITION_FAC_ID);
    expect(targetBefore?.has_teaching_profile).toBe(false);
    expect(targetBefore?.role_labels).toEqual(["Academic Coordinator"]);

    const after = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "leadership",
      search: "",
      page: 1,
      pageSize: 25,
    });
    expect(after.counts).toEqual({
      allStaff: 10,
      teachingFaculty: 7,
      leadershipAndCoordinators: 3,
    });
    expect(after.items.some((row) => row.user_id === TRANSITION_FAC_ID)).toBe(false);
  });

  it("deduplicates any genuine dual-role user holding both Coordinator and Teaching Faculty", () => {
    const dualRole = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers: [
        ...coordinatorUsers,
        {
          user_id: TRANSITION_FAC_ID,
          full_name: "QA Reconciled Faculty",
          email: "reconciled-faculty@issm.test",
          phone: null,
          status: "ACTIVE",
        },
      ],
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "all",
      search: "",
      page: 1,
      pageSize: 25,
    });
    const matches = dualRole.items.filter((row) => row.user_id === TRANSITION_FAC_ID);
    expect(matches).toHaveLength(1);
    expect(matches[0].staff_category).toBe("DUAL_ROLE");
    expect(matches[0].role_labels).toEqual(["Academic Coordinator", "Faculty"]);
  });

  it("shows dual-campus Academic Head in MUST without duplicating or mixing ALU staff", () => {
    const mustAll = buildAcademicStaffDirectory({
      facultyProfiles: [...aluFacultyProfiles, ...mustFacultyProfiles],
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveMust,
      statusFilter: "ACTIVE",
      view: "all",
      search: "",
      page: 1,
      pageSize: 25,
    });

    // 4 MUST Assistant Professors + 1 dual-campus Head = 5
    expect(mustAll.counts).toEqual({
      allStaff: 5,
      teachingFaculty: 4,
      leadershipAndCoordinators: 1,
    });
    expect(mustAll.items.some((row) => row.user_id === HEAD_ID)).toBe(true);
    expect(mustAll.items.some((row) => row.user_id === COORD_ALU_ID)).toBe(false);
    expect(mustAll.items.some((row) => row.user_id === TRANSITION_FAC_ID)).toBe(false);
  });

  it("keeps teaching faculty, academic heads, and coordinators accessible in All Academic Staff", () => {
    const allView = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "all",
      search: "",
      page: 1,
      pageSize: 25,
    });
    const teachingView = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "teaching",
      search: "",
      page: 1,
      pageSize: 25,
    });
    const leadershipView = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "leadership",
      search: "",
      page: 1,
      pageSize: 25,
    });

    const allUserIds = new Set(allView.items.map((row) => row.user_id));
    for (const row of [...teachingView.items, ...leadershipView.items]) {
      expect(allUserIds.has(row.user_id)).toBe(true);
    }
    expect(allView.items.some((row) => row.user_id === TRANSITION_FAC_ID)).toBe(true);
    expect(allView.items.some((row) => row.user_id === HEAD_ID)).toBe(true);
    expect(allView.items.some((row) => row.user_id === COORD_ALU_ID)).toBe(true);
  });

  it("supports search, pagination, and view normalization", () => {
    expect(parseAcademicStaffView("teaching")).toBe("all");
    expect(parseAcademicStaffView("LEADERSHIP")).toBe("all");
    expect(parseAcademicStaffView("invalid")).toBe("all");
    expect(parseAcademicStaffView("all")).toBe("all");

    const searched = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "leadership",
      search: "coordinator",
      page: 1,
      pageSize: 1,
    });
    expect(searched.total).toBe(1);
    expect(searched.items).toHaveLength(1);
    expect(searched.items[0].user_id).toBe(COORD_ALU_ID);

    const paged = buildAcademicStaffDirectory({
      facultyProfiles: aluFacultyProfiles,
      leadershipUsers,
      coordinatorUsers,
      effectiveCampusByUser: effectiveAlu,
      statusFilter: "ACTIVE",
      view: "all",
      search: "",
      page: 2,
      pageSize: 4,
    });
    expect(paged.items).toHaveLength(4);
    expect(paged.total).toBe(10);
  });

  it("renders a single All Academic Staff directory without category tabs", () => {
    const people = read("src/components/people/people-workspace.tsx");
    const peopleTable = read("src/components/academics/desk/people-desk-data-table.tsx");
    const facultyPage = read("src/app/(protected)/academics/admin/faculty/page.tsx");
    const facultyApi = read("src/app/api/academics/admin/faculty/page/route.ts");

    expect(people).toContain('kind === "students" ? "Students" : "All Academic Staff"');
    expect(people).not.toContain("Teaching Faculty");
    expect(people).not.toContain("Academic Leadership & Coordinators");
    expect(people).not.toContain('aria-label="Academic staff directory views"');
    expect(people).toContain("PeopleDeskDataTable");
    expect(people).toContain("onEditAssignments");
    expect(peopleTable).toContain("EDIT_ASSIGNMENTS");
    expect(peopleTable).toContain('data-action="VIEW"');
    expect(peopleTable).toContain('data-action="EDIT"');
    expect(facultyPage).toContain('requestedView === "teaching" || requestedView === "leadership"');
    expect(facultyPage).toContain('view: "all"');
    expect(facultyApi).toContain('view: "all"');
    expect(facultyApi).not.toContain("parseAcademicStaffView");
  });
});
