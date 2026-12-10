import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  // Normalize CRLF → LF so multiline string assertions stay deterministic on Windows checkouts.
  return readFileSync(path.resolve(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
}

const migrationPath = "supabase/migrations/20260926120100_admissions_crm_operations.sql";
const migration = read(migrationPath);

describe("admissions CRM operations migration", () => {
  it("extends the existing follow-up log with an operational lifecycle instead of a parallel table", () => {
    expect(migration).toContain("alter table public.admission_lead_followups");
    expect(migration).toContain("add column if not exists status text");
    expect(migration).toContain("add column if not exists due_at timestamptz");
    expect(migration).not.toMatch(/create table public\.admission_lead_followup_schedules/i);
    expect(migration).not.toMatch(/create table public\.admission_(crm_)?follow_ups\b/i);
  });

  it("backfills existing rows as historical COMPLETED logs before enforcing NOT NULL", () => {
    expect(migration).toContain("status = coalesce(status, 'COMPLETED')");
    expect(migration).toContain("alter column status set not null");
    expect(migration).toContain("alter column status set default 'OPEN'");
  });

  it("constrains follow-up status to OPEN/COMPLETED/CANCELLED with terminal consistency", () => {
    expect(migration).toContain("status in ('OPEN', 'COMPLETED', 'CANCELLED')");
    expect(migration).toContain("admission_lead_followups_terminal_consistency_check");
    expect(migration).toContain(
      "(status = 'OPEN' and completed_at is null and cancelled_at is null)",
    );
  });

  it("allows writers to update follow-ups (reschedule / complete / cancel)", () => {
    expect(migration).toContain("grant update on table public.admission_lead_followups");
    expect(migration).toContain("admission_lead_followups_update_writer");
    expect(migration).toContain("is_admissions_leads_writer()");
  });

  it("creates a call-logging table with no telephony integration and an outcome enum", () => {
    expect(migration).toContain("create table public.admission_lead_calls");
    expect(migration).toContain(
      "outcome in ('ATTEMPTED', 'CONNECTED', 'NO_ANSWER', 'BUSY', 'CALLBACK_REQUESTED')",
    );
    expect(migration).not.toMatch(/twilio|whatsapp|meta|telephony_provider/i);
  });

  it("expands call outcomes for Lead Desk logging (voicemail, interested, switch off, …)", () => {
    const expand = read(
      "supabase/migrations/20261208170000_admissions_lead_call_outcomes_expand.sql",
    );
    expect(expand).toContain("VOICEMAIL");
    expect(expand).toContain("SWITCH_OFF");
    expect(expand).toContain("FOLLOW_UP_REQUIRED");
    expect(expand).toContain("INTERESTED");
  });

  it("enforces RLS on calls: readers can select, writers insert only their own calls", () => {
    expect(migration).toContain("alter table public.admission_lead_calls enable row level security");
    expect(migration).toContain("alter table public.admission_lead_calls force row level security");
    expect(migration).toContain("admission_lead_calls_select");
    expect(migration).toContain("admission_lead_calls_insert");
    expect(migration).toContain("staff_user_id = auth.uid()");
    expect(migration).not.toMatch(/create policy[\s\S]*admission_lead_calls[\s\S]*for delete/i);
  });

  it("creates a lightweight CRM task table scoped to assignee or lead-ops manager", () => {
    expect(migration).toContain("create table public.admission_crm_tasks");
    expect(migration).toContain(
      "status in ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')",
    );
    expect(migration).toContain("admission_crm_tasks_terminal_consistency_check");
    expect(migration).toContain("is_admissions_lead_ops_manager()");
    expect(migration).toContain("assigned_to_user_id = auth.uid()");
  });

  it("enables forced RLS on tasks with no anon/delete access", () => {
    expect(migration).toContain("alter table public.admission_crm_tasks enable row level security");
    expect(migration).toContain("alter table public.admission_crm_tasks force row level security");
    expect(migration).toContain("revoke all on table public.admission_crm_tasks from public, anon");
    expect(migration).not.toMatch(/create policy[\s\S]*admission_crm_tasks[\s\S]*for delete/i);
  });

  it("provides idempotent complete RPCs for follow-ups and tasks", () => {
    expect(migration).toContain("admissions_complete_lead_followup");
    expect(migration).toContain("admissions_complete_crm_task");
    expect(migration).toContain("if v_row.status = 'COMPLETED' then\n    return v_row;");
    expect(migration).toContain("only open follow-ups can be completed");
    expect(migration).toContain("only open tasks can be completed");
  });

  it("scopes complete-follow-up/task RPCs to the writer's institution with security definer", () => {
    expect(migration).toContain("security definer");
    expect(migration).toContain("v_inst uuid := public.current_app_user_institution_id()");
    expect(migration).toContain("ADMISSIONS_FORBIDDEN: you do not have access");
    expect(migration).toContain("ADMISSIONS_NOT_FOUND: follow-up was not found");
    expect(migration).toContain("ADMISSIONS_NOT_FOUND: task was not found");
  });

  it("does not introduce MIS/WhatsApp/email/Meta/Google/finance integrations", () => {
    expect(migration).not.toMatch(/whatsapp|meta_api|google_api|razorpay|stripe|payment/i);
  });
});
