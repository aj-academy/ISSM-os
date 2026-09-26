import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isFollowupOverdue } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/lead-followups.ts");
const leads = read("src/server/services/admissions/leads.ts");
const actions = read("src/server/actions/admissions-crm.ts");
const authz = read("src/server/authz/admissions.ts");

describe("admissions CRM follow-up lifecycle contracts", () => {
  it("extends the existing follow-up log instead of creating a parallel system", () => {
    expect(service).toContain("admission_lead_followups");
    expect(service).not.toMatch(/create table|admission_lead_followup_schedules/i);
    expect(service).toContain("requireAdmissionsCrmWriter");
    expect(authz).toContain("requireAdmissionsCrmWriter");
  });

  it("creates OPEN scheduled follow-ups with a required due date", () => {
    expect(service).toContain("export async function createScheduledFollowup");
    expect(service).toContain('status: "OPEN"');
    expect(service).toContain("due_at: dueAt");
  });

  it("completes via the idempotent RPC, and reschedule/cancel only apply to OPEN rows", () => {
    expect(service).toContain("export async function completeFollowup");
    expect(service).toContain('rpc("admissions_complete_lead_followup"');
    expect(service).toContain("export async function rescheduleFollowup");
    expect(service).toContain("export async function cancelFollowup");
    expect(service).toContain('if (before.status !== "OPEN")');
    expect(service).toContain("Only open follow-ups can be rescheduled.");
    expect(service).toContain("Only open follow-ups can be cancelled.");
  });

  it("keeps addLeadFollowup as a COMPLETED historical activity log", () => {
    expect(leads).toContain('status: "COMPLETED"');
    expect(leads).toContain("completed_at: occurredAt");
  });

  it("lists follow-ups with bucket (today/overdue/upcoming/completed) and scope (mine/team) filters", () => {
    expect(service).toContain("export async function listFollowups");
    expect(service).toContain('query.bucket === "OVERDUE"');
    expect(service).toContain('query.bucket === "UPCOMING"');
    expect(service).toContain('query.bucket === "COMPLETED"');
    expect(service).toContain("canManageLeadOps");
  });

  it("wires server actions with revalidatePath for work queue, leads and dashboard", () => {
    expect(actions).toContain("createScheduledFollowupAction");
    expect(actions).toContain("completeFollowupAction");
    expect(actions).toContain("rescheduleFollowupAction");
    expect(actions).toContain("cancelFollowupAction");
    expect(actions).toContain('"/admissions/work"');
    expect(actions).toContain('"/admissions/dashboard"');
  });

  it("does not hard-delete follow-ups", () => {
    expect(service).not.toMatch(/\.delete\(/);
  });
});

describe("isFollowupOverdue contract", () => {
  const now = Date.parse("2026-06-15T12:00:00.000Z");

  it("is overdue only when OPEN and due_at is strictly before now", () => {
    expect(
      isFollowupOverdue({ status: "OPEN", due_at: "2026-06-15T11:00:00.000Z" }, now),
    ).toBe(true);
    expect(
      isFollowupOverdue({ status: "OPEN", due_at: "2026-06-15T13:00:00.000Z" }, now),
    ).toBe(false);
  });

  it("is never overdue when completed or cancelled, regardless of due_at", () => {
    expect(
      isFollowupOverdue({ status: "COMPLETED", due_at: "2020-01-01T00:00:00.000Z" }, now),
    ).toBe(false);
    expect(
      isFollowupOverdue({ status: "CANCELLED", due_at: "2020-01-01T00:00:00.000Z" }, now),
    ).toBe(false);
  });

  it("is never overdue without a due_at", () => {
    expect(isFollowupOverdue({ status: "OPEN", due_at: null }, now)).toBe(false);
  });
});
