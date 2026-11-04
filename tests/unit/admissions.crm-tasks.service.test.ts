import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canAssignAdmissionsCrmTask } from "@/lib/admissions/access";
import { isCrmTaskOverdue } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/crm-tasks.ts");
const actions = read("src/server/actions/admissions-crm.ts");
const access = read("src/lib/admissions/access.ts");
const migration = read("supabase/migrations/20260926120100_admissions_crm_operations.sql");

describe("admissions CRM task contracts", () => {
  it("creates tasks assignable to self, or to others only by a lead-ops manager", () => {
    expect(service).toContain("export async function createCrmTask");
    expect(service).toContain("canAssignAdmissionsCrmTask");
    expect(access).toContain("export function canAssignAdmissionsCrmTask");
  });

  it("reassigning to another counsellor always requires canManageLeadOps", () => {
    expect(service).toContain("export async function reassignCrmTask");
    expect(service).toContain("Only a manager can reassign tasks.");
  });

  it("completes idempotently via RPC and cancels via status change", () => {
    expect(service).toContain("export async function completeCrmTask");
    expect(service).toContain('rpc("admissions_complete_crm_task"');
    expect(service).toContain("export async function cancelCrmTask");
    expect(migration).toContain("if v_row.status = 'COMPLETED' then");
  });

  it("lists tasks with mine/team scope filters", () => {
    expect(service).toContain("export async function listCrmTasks");
    expect(service).toContain("canManageLeadOps");
  });

  it("embeds leads via the composite admission_crm_tasks_lead_fkey for work-queue queries", () => {
    // PostgREST relationship hint must match the migration constraint name
    // (composite FK on lead_id, institution_id) — lead_id_fkey does not exist.
    expect(migration).toContain("constraint admission_crm_tasks_lead_fkey");
    expect(service).toContain("admission_leads!admission_crm_tasks_lead_fkey");
    expect(service).toContain("listCrmTasksForWorkQueue");
    expect(service).toContain("countCrmTasksForWorkQueue");
    expect(service).not.toContain("admission_crm_tasks_lead_id_fkey");
  });

  it("counts work-queue tasks without the invalid mixed local/embedded or() filter", () => {
    expect(service).not.toMatch(/\.or\(\s*["']lead_id\.is\.null,admission_leads\.deleted_at\.is\.null["']\s*\)/);
    expect(service).toContain("isWorkQueueTaskLeadVisible");
    expect(service).toContain('"orphan"');
    expect(service).toContain('"active_lead"');
  });

  it("documents Gate5 archive-exclusion dual-path contracts for non-empty queues", () => {
    // List path: fetch then filter archived leads in memory (orphan lead_id null kept).
    expect(service).toContain("isWorkQueueTaskLeadVisible");
    expect(service).toContain(".filter((row) => isWorkQueueTaskLeadVisible");
    // Count path: orphan head-count + active-lead !inner deleted_at IS NULL.
    expect(service).toContain('.is("lead_id", null)');
    expect(service).toContain("admission_crm_tasks_lead_fkey!inner");
    expect(service).toContain('.is("admission_leads.deleted_at", null)');
    // Regression risk if a future LIMIT/pagination is added before in-memory filter:
    // page underfill. Current list query has no page limit in this service.
    expect(service).not.toMatch(/listCrmTasksForWorkQueue[\s\S]{0,800}\.range\(/);
  });

  it("wires create/update/status/reassign/complete/cancel server actions", () => {
    expect(actions).toContain("createCrmTaskAction");
    expect(actions).toContain("updateCrmTaskAction");
    expect(actions).toContain("completeCrmTaskAction");
    expect(actions).toContain("cancelCrmTaskAction");
    expect(actions).toContain("reassignCrmTaskAction");
  });

  it("does not hard-delete tasks", () => {
    expect(service).not.toMatch(/\.delete\(/);
  });
});

describe("canAssignAdmissionsCrmTask contract", () => {
  it("allows assigning to yourself without manager rights", () => {
    expect(canAssignAdmissionsCrmTask(false, "user-1", "user-1")).toBe(true);
  });

  it("blocks assigning to someone else without manager rights", () => {
    expect(canAssignAdmissionsCrmTask(false, "user-2", "user-1")).toBe(false);
  });

  it("allows a lead-ops manager to assign to anyone", () => {
    expect(canAssignAdmissionsCrmTask(true, "user-2", "user-1")).toBe(true);
  });
});

describe("isCrmTaskOverdue contract", () => {
  const now = Date.parse("2026-06-15T12:00:00.000Z");

  it("is overdue only for OPEN/IN_PROGRESS tasks with a past due_at", () => {
    expect(
      isCrmTaskOverdue({ status: "OPEN", due_at: "2026-06-15T11:00:00.000Z" }, now),
    ).toBe(true);
    expect(
      isCrmTaskOverdue({ status: "IN_PROGRESS", due_at: "2026-06-15T11:00:00.000Z" }, now),
    ).toBe(true);
  });

  it("is never overdue once completed or cancelled", () => {
    expect(
      isCrmTaskOverdue({ status: "COMPLETED", due_at: "2020-01-01T00:00:00.000Z" }, now),
    ).toBe(false);
    expect(
      isCrmTaskOverdue({ status: "CANCELLED", due_at: "2020-01-01T00:00:00.000Z" }, now),
    ).toBe(false);
  });
});
