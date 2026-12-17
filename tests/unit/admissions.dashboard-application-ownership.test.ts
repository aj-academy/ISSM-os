import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const INST_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_INST_ID = "22222222-2222-4222-8222-222222222222";
const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-000000000000";
const COUNSELLOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const COUNSELLOR_B = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
const COUNSELLOR_UNRELATED = "aaaaaaaa-aaaa-4aaa-8aaa-000000000003";

type ApplicationFixture = {
  id: string;
  institution_id: string;
  assigned_to_user_id: string | null;
  status: string;
  submitted_at: string | null;
  created_at: string;
  admission_program_offering_id: string;
  admission_program_offerings: {
    programme_id: string;
    admission_intakes: { admission_cycle_id: string };
  };
};

const NOW_ISO = new Date().toISOString();
const OFFERING_ID = "33333333-3333-4333-8333-333333333333";
const PROGRAMME_ID = "44444444-4444-4444-8444-444444444444";
const CYCLE_ID = "55555555-5555-4555-8555-555555555555";

const APPLICATION_FIXTURES: ApplicationFixture[] = [
  {
    id: "app-counsellor-a",
    institution_id: INST_ID,
    assigned_to_user_id: COUNSELLOR_A,
    status: "SUBMITTED",
    submitted_at: NOW_ISO,
    created_at: NOW_ISO,
    admission_program_offering_id: OFFERING_ID,
    admission_program_offerings: {
      programme_id: PROGRAMME_ID,
      admission_intakes: { admission_cycle_id: CYCLE_ID },
    },
  },
  {
    id: "app-counsellor-b",
    institution_id: INST_ID,
    assigned_to_user_id: COUNSELLOR_B,
    status: "SUBMITTED",
    submitted_at: NOW_ISO,
    created_at: NOW_ISO,
    admission_program_offering_id: OFFERING_ID,
    admission_program_offerings: {
      programme_id: PROGRAMME_ID,
      admission_intakes: { admission_cycle_id: CYCLE_ID },
    },
  },
  // Another institution's application — must never leak across institution boundary.
  {
    id: "app-other-institution",
    institution_id: OTHER_INST_ID,
    assigned_to_user_id: COUNSELLOR_A,
    status: "SUBMITTED",
    submitted_at: NOW_ISO,
    created_at: NOW_ISO,
    admission_program_offering_id: OFFERING_ID,
    admission_program_offerings: {
      programme_id: PROGRAMME_ID,
      admission_intakes: { admission_cycle_id: CYCLE_ID },
    },
  },
];

function createInMemorySupabase(applications: ApplicationFixture[]) {
  const from = (table: string) => {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let isHead = false;

    const getField = (row: Record<string, unknown>, col: string): unknown => {
      if (!col.includes(".")) return row[col];
      return col.split(".").reduce<unknown>((acc, key) => {
        if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
        return undefined;
      }, row);
    };

    const resolveRows = () => {
      let base: Array<Record<string, unknown>> = [];
      if (table === "admission_applications") {
        base = applications as unknown as Array<Record<string, unknown>>;
      } else if (table === "admission_program_offerings") {
        base = [
          {
            id: OFFERING_ID,
            institution_id: INST_ID,
            programme_id: PROGRAMME_ID,
            admission_intakes: { admission_cycle_id: CYCLE_ID },
          },
        ];
      }
      return base.filter((row) => filters.every((fn) => fn(row)));
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- fluent mock builder
    const builder: any = {
      select(_columns?: string, options?: { head?: boolean }) {
        isHead = Boolean(options?.head);
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((row) => getField(row, col) === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((row) => vals.includes(getField(row, col)));
        return builder;
      },
      not(col: string, op: string, val: unknown) {
        if (op === "is" && val === null) {
          filters.push((row) => getField(row, col) !== null && getField(row, col) !== undefined);
        } else if (op === "in" && typeof val === "string") {
          const excluded = val
            .replace(/^\(/, "")
            .replace(/\)$/, "")
            .split(",")
            .map((part) => part.replace(/^"|"$/g, "").trim());
          filters.push((row) => !excluded.includes(String(getField(row, col) ?? "")));
        }
        return builder;
      },
      is(col: string, val: unknown) {
        filters.push((row) => (getField(row, col) ?? null) === val);
        return builder;
      },
      gte(col: string, val: string) {
        filters.push((row) => {
          const v = getField(row, col);
          return typeof v === "string" && v >= val;
        });
        return builder;
      },
      lte(col: string, val: string) {
        filters.push((row) => {
          const v = getField(row, col);
          return typeof v === "string" && v <= val;
        });
        return builder;
      },
      lt(col: string, val: string) {
        filters.push((row) => {
          const v = getField(row, col);
          return typeof v === "string" && v < val;
        });
        return builder;
      },
      or() {
        return builder;
      },
      order() {
        return builder;
      },
      range() {
        return builder;
      },
      limit() {
        return builder;
      },
      then(resolve: (value: unknown) => unknown) {
        const matched = resolveRows();
        return Promise.resolve(
          isHead
            ? { count: matched.length, data: null, error: null }
            : { count: matched.length, data: matched, error: null },
        ).then(resolve);
      },
    };
    return builder;
  };

  return {
    from,
    rpc: vi.fn().mockResolvedValue({ data: 0, error: null }),
  };
}

let activeCtx: {
  session: { user: { id: string; institution_id: string }; roles: string[] };
  admissionsRole: string;
  canViewUnassignedLeads: boolean;
  canViewTeamReports: boolean;
  canManageLeadOps: boolean;
};

const mockSupabase = createInMemorySupabase(APPLICATION_FIXTURES);

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: vi.fn(async () => mockSupabase),
}));

vi.mock("@/server/db/service-role-client", () => ({
  isServiceRoleConfigured: () => true,
  createServiceRoleClient: vi.fn(() => mockSupabase),
}));

vi.mock("@/server/services/admissions/lead-read-access", () => ({
  loadServiceLeadReadAccess: vi.fn(async () => null),
  requireLeadReadSession: vi.fn(async () => ({ supabase: mockSupabase })),
  applyLeadReadAccess: (q: unknown) => q,
}));

vi.mock("@/server/services/admissions/leads", () => ({
  countLeadQueues: vi.fn(async () => ({
    ALL: 0,
    NEEDS_FOLLOW_UP: 0,
    OVERDUE: 0,
    UNASSIGNED: 0,
  })),
}));

vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: vi.fn(async () => "UTC"),
}));

vi.mock("@/server/services/admissions/business-journey-snapshots", () => ({
  loadBusinessJourneySnapshots: vi.fn(
    async ({ applications }: { applications: Array<{ id: string; status: string }> }) =>
      new Map(
        applications.map((app) => [
          app.id,
          {
            applicationId: app.id,
            status: app.status,
            isConfirmed: false,
            isRejected: false,
            isWithdrawn: false,
            isCancelled: false,
            confirmationStatus: null,
            selectionDecision: null,
            offerStatus: null,
            eligibilityStatus: null,
            handoverStatus: null,
            rounds: {
              ROUND_1_MET: "PENDING",
              ROUND_2_INTERVIEW: "NOT_STARTED",
              ROUND_3_SELECTION: "NOT_STARTED",
              ROUND_4_OFFER: "NOT_STARTED",
              ROUND_5_CONFIRMATION: "NOT_STARTED",
            },
          },
        ]),
      ),
  ),
}));

vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsReportsViewer: vi.fn(async () => activeCtx),
  requireAdmissionsUser: vi.fn(async () => activeCtx),
}));

import { resolveApplicationListOwnerFilter } from "@/server/services/admissions/application-access";
import { loadDashboardPrimaryIntelligence } from "@/server/services/admissions/dashboard-intelligence";
import { getDashboardPrimaryAnalytics } from "@/server/services/admissions/reporting";
import { resolveCommandCenterDrillDown } from "@/server/services/admissions/command-center-population";
import { EMPTY_COMMAND_CENTER_FILTERS } from "@/lib/admissions/command-center-filters";

function setActor(
  userId: string,
  options: { admin: boolean },
) {
  activeCtx = {
    session: {
      user: { id: userId, institution_id: INST_ID },
      roles: [options.admin ? "MODULE_ADMIN" : "COUNSELLOR"],
    },
    admissionsRole: options.admin ? "ADMISSIONS_ADMIN" : "COUNSELLOR",
    canViewUnassignedLeads: options.admin,
    canViewTeamReports: options.admin,
    canManageLeadOps: options.admin,
  };
}

describe("Admissions Dashboard application ownership count hotfix", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const scenarios = [
    { name: "Admissions Admin sees all 2 institution applications", userId: ADMIN_ID, admin: true, expected: 2 },
    { name: "Counsellor A sees only their 1 assigned application", userId: COUNSELLOR_A, admin: false, expected: 1 },
    { name: "Counsellor B sees only their 1 assigned application", userId: COUNSELLOR_B, admin: false, expected: 1 },
    { name: "Unrelated counsellor sees 0 applications", userId: COUNSELLOR_UNRELATED, admin: false, expected: 0 },
  ] as const;

  for (const scenario of scenarios) {
    it(`${scenario.name} across primary intelligence, primary analytics, and filtered drill-down`, async () => {
      setActor(scenario.userId, { admin: scenario.admin });
      const ownerScope = resolveApplicationListOwnerFilter(
        activeCtx as unknown as Parameters<typeof resolveApplicationListOwnerFilter>[0],
      );

      const primaryIntelligence = await loadDashboardPrimaryIntelligence({
        institutionId: INST_ID,
        timeZone: "UTC",
        datePreset: "LAST_30_DAYS",
        actorUserId: scenario.userId,
        canViewUnassignedLeads: scenario.admin,
        applicationOwnerScope: ownerScope,
      });
      expect(primaryIntelligence.periodActivity.submittedApplications).toBe(scenario.expected);

      const primaryAnalytics = await getDashboardPrimaryAnalytics({ datePreset: "LAST_30_DAYS" });
      expect(primaryAnalytics.intelligence.periodActivity.submittedApplications).toBe(scenario.expected);
      expect(primaryAnalytics.kpis.applications).toBe(scenario.expected);
      expect(primaryAnalytics.businessJourney.overview.applications).toBe(scenario.expected);

      const drillDown = await resolveCommandCenterDrillDown({
        ...EMPTY_COMMAND_CENTER_FILTERS,
        programmeIds: [PROGRAMME_ID],
      });
      expect(drillDown).not.toBeNull();
      expect(drillDown!.applicationIds).toHaveLength(scenario.expected);
      expect(drillDown!.journey.overview.applications).toBe(scenario.expected);
    });
  }

  it("fails closed when applicationOwnerScope is omitted for a non-admin caller", async () => {
    const result = await loadDashboardPrimaryIntelligence({
      institutionId: INST_ID,
      timeZone: "UTC",
      datePreset: "LAST_30_DAYS",
      actorUserId: COUNSELLOR_UNRELATED,
      canViewUnassignedLeads: false,
    });
    expect(result.periodActivity.submittedApplications).toBe(0);
  });
});
