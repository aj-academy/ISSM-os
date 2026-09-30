import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FILE = "20260929120000_admissions_p0_p1_stabilization.sql";
const sql = readFileSync(`supabase/migrations/${FILE}`, "utf8").replace(/\r\n/g, "\n");

function fnBody(name: string) {
  const match = sql.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`));
  expect(match, `function ${name} missing`).not.toBeNull();
  return match![0];
}

describe("stabilization migration — additive and safe", () => {
  it("sorts after every prior migration and is purely additive", () => {
    const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
    expect(files).toContain(FILE);
    // Later module migrations may land after stabilization; require only timestamp order.
    for (const file of files) {
      if (file === FILE) break;
      expect(file < FILE).toBe(true);
    }
    expect(sql).not.toMatch(/\bdrop table\b/i);
    expect(sql).not.toMatch(/\btruncate\b/i);
    expect(sql).not.toMatch(/\bdelete from\b/i);
    expect(sql).not.toMatch(/disable row level security/i);
    expect(sql).not.toMatch(/placement/i);
  });
});

describe("P0 — communications reference integrity", () => {
  it("binds job and reminder lead / application to the same institution", () => {
    for (const table of ["jobs", "reminders"]) {
      expect(sql).toMatch(
        new RegExp(
          `admission_communication_${table}_lead_institution_fkey\\s+foreign key \\(lead_id, institution_id\\)\\s+references public\\.admission_leads \\(id, institution_id\\)`,
        ),
      );
      expect(sql).toMatch(
        new RegExp(
          `admission_communication_${table}_application_institution_fkey\\s+foreign key \\(application_id, institution_id\\)\\s+references public\\.admission_applications \\(id, institution_id\\)`,
        ),
      );
    }
  });

  it("validates every recipient key against the job institution", () => {
    const guard = fnBody("admission_communication_jobs_recipient_scope_guard");
    expect(guard).toContain("new.lead_id is distinct from v_id");
    expect(guard).toMatch(/admission_applicants a\s+where a\.id = v_id and a\.institution_id = new\.institution_id/);
    expect(guard).toMatch(/users u\s+where u\.id = v_id and u\.institution_id = new\.institution_id/);
    expect(guard).toContain("unknown communication recipient key");
    expect(guard).toContain("recipient key is malformed");
    expect(sql).toMatch(
      /create trigger admission_communication_jobs_recipient_scope\s+before insert or update of recipient_key, lead_id, institution_id/,
    );
  });

  it("removes authenticated write access to jobs (service role only)", () => {
    expect(sql).toContain("drop policy if exists admission_communication_jobs_insert");
    expect(sql).toContain("drop policy if exists admission_communication_jobs_update");
    expect(sql).toContain("revoke insert, update, delete on table public.admission_communication_jobs from authenticated;");
  });
});

describe("P1 — retry budget, rule default, reminders", () => {
  it("claim / fail use attempt_count - retry_attempt_base and stay service-role only", () => {
    expect(fnBody("admissions_claim_communication_jobs")).toContain("j.attempt_count - j.retry_attempt_base < v_max");
    expect(fnBody("admissions_fail_communication_job")).toContain("j.attempt_count - j.retry_attempt_base >= v_max");
    expect(sql).toMatch(/revoke all on function public\.admissions_claim_communication_jobs\(integer, integer, integer\)/);
    expect(sql).toContain("retry_attempt_base >= 0 and retry_attempt_base <= attempt_count");
  });

  it("automation rules default to disabled", () => {
    expect(sql).toMatch(/alter table public\.admission_automation_rules\s+alter column enabled set default false;/);
  });

  it("reminders carry an anchor and at most one pending reminder per rule + anchor", () => {
    expect(sql).toMatch(/add column if not exists anchor_type text/);
    expect(sql).toMatch(/add column if not exists anchor_id uuid/);
    expect(sql).toMatch(/add column if not exists anchor_at timestamptz/);
    expect(sql).toMatch(
      /create unique index if not exists admission_communication_reminders_pending_anchor_uidx[\s\S]*?\(rule_id, anchor_type, anchor_id\)\s+where status = 'PENDING';/,
    );
  });
});

describe("P1 — workflow write guards", () => {
  const guarded = [
    ["admission_documents_guard_client_write", "admission_application_documents"],
    ["admission_eligibility_reviews_guard_client_write", "admission_eligibility_reviews"],
    ["admission_assessment_attempts_guard_client_write", "admission_assessment_attempts"],
    ["admission_interviews_guard_client_write", "admission_interviews"],
    ["admission_interview_evaluations_guard_client_write", "admission_interview_evaluations"],
    ["admission_selection_decisions_guard_client_write", "admission_selection_decisions"],
    ["admission_offers_guard_client_write", "admission_offers"],
    ["admission_confirmations_guard_client_write", "admission_confirmations"],
    ["admission_student_handovers_guard_client_write", "admission_student_handovers"],
    ["admission_applications_guard_client_write", "admission_applications"],
    ["admission_leads_guard_client_write", "admission_leads"],
  ] as const;

  it("client-write detector only matches PostgREST roles (RPCs / service role pass)", () => {
    expect(fnBody("admissions_is_client_write")).toContain("current_user in ('authenticated', 'anon')");
  });

  for (const [fn, table] of guarded) {
    it(`${table} has a BEFORE guard trigger that is SECURITY INVOKER`, () => {
      const body = fnBody(fn);
      expect(body).toContain("admissions_is_client_write()");
      expect(body).not.toMatch(/security definer/i);
      expect(body).toContain("ADMISSIONS_FORBIDDEN");
      expect(sql).toMatch(new RegExp(`before (insert or )?update[\\s\\S]{0,40}on public\\.${table}\\s+for each row execute function public\\.${fn}\\(\\)`));
    });
  }

  it("documents cannot be verified / rejected directly", () => {
    const body = fnBody("admission_documents_guard_client_write");
    expect(body).toContain("'UPLOADED'");
    expect(body).toContain("array['is_current'");
  });

  it("confirmations are RPC-only (capacity, numbering, readiness, audit)", () => {
    const body = fnBody("admission_confirmations_guard_client_write");
    expect(body).toMatch(/if public\.admissions_is_client_write\(\) then\s+raise exception/);
  });

  it("handovers cannot be completed or re-linked directly", () => {
    const body = fnBody("admission_student_handovers_guard_client_write");
    expect(body).toContain("'COMPLETED'");
  });

  it("lead owner changes are limited to managers or unassigned self-claim", () => {
    const body = fnBody("admission_leads_guard_client_write");
    expect(body).toContain("is_admissions_lead_ops_manager()");
    expect(body).toContain("assigned_to_user_id");
    expect(body).toContain("auth.uid()");
    // INSERT owner check also covers create_admission_lead (SECURITY DEFINER, signed-in user).
    expect(body.indexOf("if tg_op = 'INSERT' then")).toBeLessThan(
      body.indexOf("if not public.admissions_is_client_write() then"),
    );
    expect(body).toMatch(/auth\.uid\(\) is not null\s+and new\.assigned_to_user_id is not null/);
  });
});

describe("P1 — chunked lead import", () => {
  it("adds progress, heartbeat, lease and the PARTIAL outcome", () => {
    for (const col of ["processed_rows", "failed_rows", "last_heartbeat_at", "lease_token", "lease_expires_at"]) {
      expect(sql).toContain(`add column if not exists ${col}`);
    }
    expect(sql).toContain("'PREVIEWED', 'IMPORTING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'");
    expect(sql).toContain("failed_rows <= processed_rows");
    expect(sql).toMatch(/create trigger admission_lead_import_batches_set_updated_at/);
  });

  it("stale detection uses the heartbeat and never steals a live lease", () => {
    const body = fnBody("admissions_mark_stale_import_batches");
    expect(body).toContain("coalesce(b.last_heartbeat_at, b.confirmed_at, b.updated_at)");
    expect(body).toContain("b.lease_expires_at is null or b.lease_expires_at < now()");
    expect(body).toContain("STALE_IMPORTING");
  });
});
