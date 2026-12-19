import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260926130000_admissions_mis_reporting.sql";
const migration = read(migrationPath);

describe("admissions MIS reporting migration", () => {
  it("creates a durable CRM events table scoped to institution + lead", () => {
    expect(migration).toContain("create table if not exists public.admission_lead_crm_events");
    expect(migration).toContain("institution_id uuid not null references public.institutions");
    expect(migration).toContain("lead_id uuid not null");
  });

  it("constrains event_type to the full follow-up/call/task lifecycle, including FOLLOW_UP_RESCHEDULED", () => {
    expect(migration).toContain("admission_lead_crm_events_type_check");
    for (const eventType of [
      "FOLLOW_UP_CREATED",
      "FOLLOW_UP_RESCHEDULED",
      "FOLLOW_UP_COMPLETED",
      "FOLLOW_UP_CANCELLED",
      "CALL_LOGGED",
      "TASK_CREATED",
      "TASK_COMPLETED",
      "TASK_CANCELLED",
    ]) {
      expect(migration).toContain(`'${eventType}'`);
    }
  });

  it("enforces forced RLS with no anon access and no delete policy", () => {
    expect(migration).toContain(
      "alter table public.admission_lead_crm_events enable row level security",
    );
    expect(migration).toContain(
      "alter table public.admission_lead_crm_events force row level security",
    );
    expect(migration).toContain(
      "revoke all on table public.admission_lead_crm_events from public, anon",
    );
    expect(migration).not.toMatch(
      /create policy[\s\S]*admission_lead_crm_events[\s\S]*for delete/i,
    );
  });

  it("gates select on is_admissions_leads_reader and insert on is_admissions_leads_writer", () => {
    expect(migration).toContain("admission_lead_crm_events_select");
    expect(migration).toContain("is_admissions_leads_reader()");
    expect(migration).toContain("admission_lead_crm_events_insert");
    expect(migration).toContain("is_admissions_leads_writer()");
  });

  it("adds reporting indexes for leads, selection decisions, and assignment events", () => {
    expect(migration).toContain("admission_leads_institution_created_idx");
    expect(migration).toContain("admission_leads_institution_source_created_idx");
    expect(migration).toContain("admission_leads_institution_assignee_created_idx");
    expect(migration).toContain("admission_selection_decisions_inst_decision_idx");
    expect(migration).toContain("admission_lead_assignment_events_inst_performed_idx");
  });

  it("is additive only (no drops of existing tables/columns)", () => {
    expect(migration).not.toMatch(/drop table/i);
    expect(migration).not.toMatch(/drop column/i);
  });

  it("does not introduce Meta/WhatsApp/finance integrations", () => {
    expect(migration).not.toMatch(/whatsapp|meta_api|razorpay|stripe|payment/i);
  });
});

describe("follow-up reschedule records a durable FOLLOW_UP_RESCHEDULED CRM event", () => {
  const service = read("src/server/services/admissions/lead-followups.ts");
  const crmEvents = read("src/server/services/admissions/crm-events.ts");
  const leadDetail = read("src/components/admissions/lead-crm-workspace.tsx");

  it("rescheduleFollowup calls recordCrmEvent with eventType FOLLOW_UP_RESCHEDULED and the before/after due dates", () => {
    const idx = service.indexOf("export async function rescheduleFollowup");
    expect(idx).toBeGreaterThan(-1);
    const nextFnIdx = service.indexOf("\nexport async function", idx + 1);
    const body = service.slice(idx, nextFnIdx === -1 ? undefined : nextFnIdx);
    expect(body).toContain("recordCrmEvent(supabase");
    expect(body).toContain('eventType: "FOLLOW_UP_RESCHEDULED"');
    expect(body).toContain("fromValue: before.due_at");
    expect(body).toContain("toValue: dueAt");
  });

  it("createScheduledFollowup and completeFollowup and cancelFollowup also record their lifecycle events", () => {
    expect(service).toContain('eventType: "FOLLOW_UP_CREATED"');
    expect(service).toContain('eventType: "FOLLOW_UP_COMPLETED"');
    expect(service).toContain('eventType: "FOLLOW_UP_CANCELLED"');
  });

  it("recordCrmEvent is best-effort: it never throws back to the caller", () => {
    const idx = crmEvents.indexOf("export async function recordCrmEvent");
    expect(idx).toBeGreaterThan(-1);
    const body = crmEvents.slice(idx, idx + 800);
    expect(body).not.toMatch(/throw new AppError/);
    expect(body).toContain("logger.error");
  });

  it("the Lead 360 timeline distinguishes a rescheduled follow-up from other events", () => {
    const timeline = read("src/lib/admissions/lead-activity-timeline.ts");
    expect(leadDetail).toContain("crmEvents");
    expect(leadDetail).toContain("buildLeadActivityEntries");
    expect(timeline).toMatch(/FOLLOW_UP_RESCHEDULED/);
  });
});
