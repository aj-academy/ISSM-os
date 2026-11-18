import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertCanAssignLeads,
  assertCanManageAdmissionsLeadOps,
  assertCanReassignLeads,
  canManageAdmissionsLeadOps,
} from "@/lib/admissions/access";
import {
  admissionLeadBulkAssignSchema,
  admissionLeadReassignSchema,
  admissionsLeadAssignmentProgrammeRuleInputSchema,
  admissionsLeadAssignmentSettingsUpdateSchema,
} from "@/lib/validation/admissions";
import { AppError } from "@/lib/errors/app-error";
import {
  ACTIVE_WORKLOAD_STATUSES,
  ADMISSION_LEAD_ASSIGNMENT_MODES,
  ADMISSIONS_STAFF_ROLES,
} from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/lead-assignment.ts");
const authz = read("src/server/authz/admissions.ts");
const access = read("src/lib/admissions/access.ts");

const UUID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("admissions lead assignment engine — validation & authz", () => {
  it("restricts lead-ops management to admins/managers, excluding counsellors", () => {
    expect(canManageAdmissionsLeadOps(["SUPER_ADMIN"], true)).toBe(true);
    expect(canManageAdmissionsLeadOps(["MODULE_ADMIN"], true, [], "ADMISSIONS_ADMIN")).toBe(true);
    expect(canManageAdmissionsLeadOps([], true, [], "ADMISSIONS_ADMIN")).toBe(true);
    expect(canManageAdmissionsLeadOps([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    expect(canManageAdmissionsLeadOps([], true, [], "COUNSELLOR")).toBe(false);
    for (const role of ADMISSIONS_STAFF_ROLES) {
      if (role === "ADMISSIONS_ADMIN" || role === "ADMISSIONS_MANAGER") continue;
      expect(canManageAdmissionsLeadOps([], true, [], role)).toBe(false);
    }
    expect(() => assertCanManageAdmissionsLeadOps(false)).toThrow(AppError);
    expect(() => assertCanAssignLeads(false)).toThrow(
      "Only a Global Super Admin, Admissions Admin, or Admissions Manager can assign or reassign leads.",
    );
    expect(() => assertCanReassignLeads(false)).toThrow(
      "Only a Global Super Admin, Admissions Admin, or Admissions Manager can assign or reassign leads.",
    );
  });

  it("documents the four assignment modes and the active workload statuses", () => {
    expect(ADMISSION_LEAD_ASSIGNMENT_MODES).toEqual([
      "MANUAL",
      "ROUND_ROBIN",
      "LOAD_BALANCED",
      "PROGRAMME_BASED",
    ]);
    expect(ACTIVE_WORKLOAD_STATUSES).toEqual(["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"]);
    expect(ACTIVE_WORKLOAD_STATUSES).not.toContain("CONVERTED");
    expect(ACTIVE_WORKLOAD_STATUSES).not.toContain("CLOSED");
    expect(ACTIVE_WORKLOAD_STATUSES).not.toContain("NOT_INTERESTED");
  });

  it("validates assignment settings, programme rules, reassignment, and bulk assign payloads", () => {
    expect(
      admissionsLeadAssignmentSettingsUpdateSchema.safeParse({
        mode: "ROUND_ROBIN",
        fallbackMode: "MANUAL",
      }).success,
    ).toBe(true);
    expect(
      admissionsLeadAssignmentSettingsUpdateSchema.safeParse({
        mode: "BOGUS",
        fallbackMode: "MANUAL",
      }).success,
    ).toBe(false);

    expect(
      admissionsLeadAssignmentProgrammeRuleInputSchema.safeParse({
        programmeId: UUID_A,
        assigneeUserId: UUID_B,
      }).success,
    ).toBe(true);
    expect(
      admissionsLeadAssignmentProgrammeRuleInputSchema.safeParse({
        assigneeUserId: UUID_B,
      }).success,
    ).toBe(false);
    expect(
      admissionsLeadAssignmentProgrammeRuleInputSchema.safeParse({
        programmeId: UUID_A,
        admissionProgramOfferingId: UUID_B,
        assigneeUserId: UUID_B,
      }).success,
    ).toBe(false);

    expect(
      admissionLeadReassignSchema.safeParse({
        leadId: UUID_A,
        newAssigneeUserId: UUID_B,
        reason: "Balancing counsellor workload.",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadReassignSchema.safeParse({
        leadId: UUID_A,
        newAssigneeUserId: UUID_B,
        reason: "",
      }).success,
    ).toBe(false);

    expect(
      admissionLeadBulkAssignSchema.safeParse({
        leadIds: [UUID_A, UUID_B],
        assigneeUserId: UUID_B,
      }).success,
    ).toBe(true);
    expect(
      admissionLeadBulkAssignSchema.safeParse({
        leadIds: [UUID_A, UUID_B],
        assigneeUserId: UUID_B,
        reason: "Portfolio rebalance for inactive leads.",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadBulkAssignSchema.safeParse({
        leadIds: [UUID_A],
      }).success,
    ).toBe(false);
    expect(
      admissionLeadBulkAssignSchema.safeParse({
        leadIds: [UUID_A],
        useEngine: "true",
      }).success,
    ).toBe(true);
    expect(
      admissionLeadReassignSchema.safeParse({
        leadId: UUID_A,
        newAssigneeUserId: UUID_B,
        reason: "   ",
      }).success,
    ).toBe(false);
  });

  it("rejects silent bulk reassignment fallbacks and persists operator reasons", () => {
    expect(service).not.toContain("Bulk reassignment by lead-ops manager.");
    expect(service).not.toContain('reason: "Bulk assignment."');
    expect(service).toContain("A reason is required when reassigning one or more leads.");
    expect(service).toContain("System: bulk first assignment.");
    expect(service).toContain("operation_batch_id: operationBatchId");
    expect(service).toContain("operatorReason");
  });

  it("resolves assignment modes per the documented engine rules", () => {
    expect(service).toContain('settings.mode === "MANUAL"');
    expect(service).toContain('settings.mode === "ROUND_ROBIN"');
    expect(service).toContain('settings.mode === "LOAD_BALANCED"');
    expect(service).toContain("admissions_next_round_robin_assignee");
    expect(service).toContain("pickLoadBalanced");
    expect(service).toContain("findProgrammeRuleAssignee");
    expect(service).toContain("fallback_mode");
  });

  it("uses the claim RPC for unassigned leads and requires a reason to reassign owned leads", () => {
    expect(service).toContain("admissions_claim_unassigned_lead");
    expect(service).toContain("A reason is required to reassign this lead.");
    expect(service).toContain("Only a lead-ops manager can reassign a lead that already has an owner.");
    expect(service).toContain("LEAD_REASSIGNED");
  });

  it("gates settings and rules behind lead-ops manager and assign/reassign behind dedicated guards", () => {
    expect(authz).toContain("requireAdmissionsLeadOpsManager");
    expect(authz).toContain("requireAdmissionsAssignLeads");
    expect(authz).toContain("requireAdmissionsReassignLeads");
    expect(access).toContain("canManageAdmissionsLeadOps");
    expect(service).toContain("requireAdmissionsLeadOpsManager");
    const expectedGuards: Array<[string, string]> = [
      ["upsertAssignmentSettings", "requireAdmissionsLeadOpsManager"],
      ["upsertProgrammeAssignmentRule", "requireAdmissionsLeadOpsManager"],
      ["deactivateProgrammeAssignmentRule", "requireAdmissionsLeadOpsManager"],
      ["reassignLeadInternal", "requireAdmissionsReassignLeads"],
      ["bulkAssignLeads", "requireAdmissionsAssignLeads"],
    ];
    for (const [fn, guard] of expectedGuards) {
      const fnStart = service.indexOf(`function ${fn}`);
      expect(fnStart).toBeGreaterThan(-1);
      const fnBody = service.slice(fnStart, fnStart + 500);
      expect(fnBody).toContain(guard);
    }
  });

  it("verifies assignees are eligible, same-institution staff before assigning", () => {
    expect(service).toContain("assertAssigneeEligible");
    expect(service).toContain('.eq("institution_id", institutionId)');
    expect(service).toContain("role_code");
    expect(service).toContain("ELIGIBLE_ROLE_CODES");
  });

  it("assignable staff listing includes COUNSELLOR and relies on lead-ops directory RLS", () => {
    const leadsService = read("src/server/services/admissions/leads.ts");
    const core = read("src/server/services/admissions/lead-assignment-core.ts");
    const migration = read(
      "supabase/migrations/20261114150000_admissions_staff_assignee_directory_lead_ops.sql",
    );
    expect(leadsService).toContain("listAssignableLeadStaff");
    expect(leadsService).toContain('"COUNSELLOR"');
    expect(leadsService).toContain("assigned_lead_count");
    expect(core).toContain("ASSIGNMENT_ELIGIBLE_ROLE_CODES");
    expect(core).toContain("COUNSELLOR");
    expect(migration).toContain("admissions_staff_memberships_select_lead_ops");
    expect(migration).toContain("users_select_admissions_lead_ops_staff");
    expect(migration).toContain("is_admissions_lead_ops_manager()");
    expect(migration).toContain("status = 'ACTIVE'");
    expect(migration).toContain("institution_id = public.current_app_user_institution_id()");
  });

  it("never hard-deletes assignment history and audits mutations", () => {
    expect(service).not.toMatch(/\.delete\(/);
    expect(service).toContain("writeAuditLog");
  });
});
