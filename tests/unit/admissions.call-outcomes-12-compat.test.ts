import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCallsSummary } from "@/lib/admissions/calls-summary";
import { callVisualStateFromOutcome } from "@/lib/admissions/lead-communication-status";
import { leadListJourney, toneForLeadCallOutcome } from "@/lib/admissions/lead-list-presentation";
import { admissionLeadCallLogSchema } from "@/lib/validation/admissions";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_CALL_OUTCOMES,
  type AdmissionLeadCallOutcome,
} from "@/types/admissions";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
}

const mockLogCall = vi.fn();
const mockChangeLeadStatus = vi.fn();
const mockRevalidatePath = vi.fn();

vi.mock("server-only", () => ({}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("@/server/services/admissions/lead-calls", () => ({
  logCall: (...args: unknown[]) => mockLogCall(...args),
}));

vi.mock("@/server/services/admissions/leads", () => ({
  changeLeadStatus: (...args: unknown[]) => mockChangeLeadStatus(...args),
}));

describe("P0 admissions 12-outcome compatibility hotfix", () => {
  const migrationPath =
    "supabase/migrations/20261216120000_admissions_call_outcomes_12_compat_hotfix.sql";
  const migration = read(migrationPath);

  it("expands DB constraint and RPC validation to all 12 canonical outcomes while preserving security and idempotency", () => {
    for (const outcome of ADMISSION_LEAD_CALL_OUTCOMES) {
      expect(migration).toContain(`'${outcome}'`);
    }
    expect(migration).toContain("drop constraint if exists admission_lead_calls_outcome_check");
    expect(migration).toContain("add constraint admission_lead_calls_outcome_check check");
    expect(migration).toContain("create or replace function public.admissions_crm_log_call(");
    expect(migration).toContain("security definer");
    expect(migration).toContain("set search_path = pg_catalog, public");
    expect(migration).toContain("public._admissions_crm_resolve_actor_scope()");
    expect(migration).toContain("public._admissions_crm_lock_visible_lead(p_lead_id)");
    expect(migration).toContain("p_outcome in ('CALLBACK_REQUESTED', 'FOLLOW_UP_REQUIRED')");
    expect(migration).toContain("p_outcome in ('CONNECTED', 'INTERESTED') and v_lead.status = 'NEW'");
    expect(migration).toContain("'idempotent_replay', true");
    expect(migration).toContain("admissions_crm_write_required_audit");
    expect(migration).toContain("revoke all on function public.admissions_crm_log_call");
    expect(migration).toContain("grant execute on function public.admissions_crm_log_call");
  });

  it("validates all 12 canonical outcomes in admissionLeadCallLogSchema and enforces follow-up due time for callback/follow-up outcomes", () => {
    const leadId = "11111111-1111-4111-8111-111111111111";
    const dueAt = "2026-12-20T10:00:00.000Z";

    for (const outcome of ADMISSION_LEAD_CALL_OUTCOMES) {
      const requiresFollowup =
        outcome === "CALLBACK_REQUESTED" || outcome === "FOLLOW_UP_REQUIRED";

      if (requiresFollowup) {
        expect(
          admissionLeadCallLogSchema.safeParse({ leadId, outcome }).success,
        ).toBe(false);
        expect(
          admissionLeadCallLogSchema.safeParse({
            leadId,
            outcome,
            followupDueAt: dueAt,
            createFollowupAfterCall: true,
          }).success,
        ).toBe(true);
      } else {
        expect(
          admissionLeadCallLogSchema.safeParse({ leadId, outcome }).success,
        ).toBe(true);
      }
    }
  });

  it("aggregates all 12 outcomes in Calls KPI summary and maps visual states and Journey tones", () => {
    const rows = ADMISSION_LEAD_CALL_OUTCOMES.map((outcome, idx) => ({
      outcome,
      duration_seconds: 60,
      lead_id: `lead-${idx}`,
      staff_user_id: "staff-1",
      staff_name: "Nikhilesh",
      called_at: "2026-12-16T09:00:00.000Z",
    }));

    const summary = buildCallsSummary(rows);
    expect(summary.totalCalls).toBe(12);
    expect(summary.connected).toBe(2); // CONNECTED + INTERESTED
    expect(summary.callbackRequired).toBe(2); // CALLBACK_REQUESTED + FOLLOW_UP_REQUIRED
    for (const outcome of ADMISSION_LEAD_CALL_OUTCOMES) {
      expect(summary.outcomeBreakdown[outcome]).toBe(1);
      expect(callVisualStateFromOutcome(outcome)).not.toBe("NONE");
      expect(toneForLeadCallOutcome(outcome)).toBeTruthy();
      expect(
        leadListJourney({
          converted_application_id: null,
          status: "NEW",
          last_call_outcome: outcome,
        }).label,
      ).toBe(ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome]);
    }
  });

  it("removes legacy WRONG_NUMBER -> ATTEMPTED rewrite in lead-crm-workspace and covers all 12 outcomes in reporting", () => {
    const crmWorkspace = read("src/components/admissions/lead-crm-workspace.tsx");
    expect(crmWorkspace).not.toContain('if (value === "WRONG_NUMBER") return { outcome: "ATTEMPTED"');
    expect(crmWorkspace).toContain("FOLLOW_UP_REQUIRED");
    expect(crmWorkspace).toContain("CALL_DISCONNECTED");
    expect(crmWorkspace).toContain("SWITCH_OFF");
    expect(crmWorkspace).toContain(
      'outcomeUi === "CALLBACK_REQUESTED" || outcomeUi === "FOLLOW_UP_REQUIRED"',
    );

    const reporting = read("src/server/services/admissions/reporting/index.ts");
    expect(reporting).toContain("ADMISSION_LEAD_CALL_OUTCOMES.map");
    expect(reporting).toContain("isSuccessfulCallOutcome");

    const modal = read("src/components/admissions/lead-list-call-outcome-modal.tsx");
    expect(modal).toContain("callSavedRef");
    expect(modal).toContain("result.callSaved");
  });

  describe("logLeadListCallOutcomeAction partial-failure & transition safety", () => {
    beforeEach(() => {
      mockLogCall.mockReset();
      mockChangeLeadStatus.mockReset();
      mockRevalidatePath.mockReset();
    });

    it("does not redundantly call changeLeadStatus when logCall already auto-advanced NEW -> CONTACTED", async () => {
      const { logLeadListCallOutcomeAction } = await import("@/server/actions/admissions-crm");
      mockLogCall.mockResolvedValueOnce({
        id: "call-1",
        outcome: "INTERESTED" as AdmissionLeadCallOutcome,
        called_at: "2026-12-16T09:00:00.000Z",
        staff_name: "Nikhilesh",
        leadStatus: "CONTACTED",
        idempotentReplay: false,
      });

      const form = new FormData();
      form.set("institutionId", "22222222-2222-4222-8222-222222222222");
      form.set("leadId", "11111111-1111-4111-8111-111111111111");
      form.set("outcome", "INTERESTED");
      form.set("currentStatus", "NEW");
      form.set("leadStatus", "CONTACTED");
      form.set("clientManaged", "true");
      form.set("clientRequestId", "req-interested-1");

      const res = await logLeadListCallOutcomeAction(form);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.leadStatus).toBe("CONTACTED");
        expect(res.callOutcome).toBe("INTERESTED");
      }
      expect(mockChangeLeadStatus).not.toHaveBeenCalled();
    });

    it("reports partial failure accurately with callSaved=true when status update fails after call log", async () => {
      const { logLeadListCallOutcomeAction } = await import("@/server/actions/admissions-crm");
      const { AppError } = await import("@/lib/errors/app-error");
      mockLogCall.mockResolvedValueOnce({
        id: "call-2",
        outcome: "CALL_DISCONNECTED" as AdmissionLeadCallOutcome,
        called_at: "2026-12-16T09:05:00.000Z",
        staff_name: "Nikhilesh",
        leadStatus: "NEW",
        idempotentReplay: false,
      });
      mockChangeLeadStatus.mockRejectedValueOnce(
        new AppError("VALIDATION_ERROR", "Lead cannot move from NEW to QUALIFIED."),
      );

      const form = new FormData();
      form.set("institutionId", "22222222-2222-4222-8222-222222222222");
      form.set("leadId", "11111111-1111-4111-8111-111111111111");
      form.set("outcome", "CALL_DISCONNECTED");
      form.set("currentStatus", "NEW");
      form.set("leadStatus", "QUALIFIED");
      form.set("clientManaged", "true");
      form.set("clientRequestId", "req-partial-1");

      const res = await logLeadListCallOutcomeAction(form);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.callSaved).toBe(true);
        expect(res.callOutcome).toBe("CALL_DISCONNECTED");
        expect(res.leadStatus).toBe("NEW");
        expect(res.message).toContain("Call was logged, but lead status could not be updated");
      }
    });

    it("supports NEW -> NOT_INTERESTED and NOT_INTERESTED -> every other manual status", async () => {
      const { logLeadListCallOutcomeAction } = await import("@/server/actions/admissions-crm");
      const transitions: Array<[string, string, AdmissionLeadCallOutcome]> = [
        ["NEW", "NOT_INTERESTED", "NOT_INTERESTED"],
        ["NOT_INTERESTED", "NEW", "CONNECTED"],
        ["NOT_INTERESTED", "CONTACTED", "CONNECTED"],
        ["NOT_INTERESTED", "FOLLOW_UP", "INTERESTED"],
        ["NOT_INTERESTED", "QUALIFIED", "INTERESTED"],
        ["NOT_INTERESTED", "CLOSED", "WRONG_NUMBER"],
      ];

      for (const [fromStatus, toStatus, outcome] of transitions) {
        mockLogCall.mockReset();
        mockChangeLeadStatus.mockReset();
        mockLogCall.mockResolvedValueOnce({
          id: `call-${fromStatus}-${toStatus}`,
          outcome,
          called_at: "2026-12-19T09:00:00.000Z",
          staff_name: "Counsellor A",
          leadStatus: fromStatus,
          idempotentReplay: false,
        });
        mockChangeLeadStatus.mockResolvedValueOnce({
          id: "11111111-1111-4111-8111-111111111111",
          status: toStatus,
        });

        const form = new FormData();
        form.set("institutionId", "22222222-2222-4222-8222-222222222222");
        form.set("leadId", "11111111-1111-4111-8111-111111111111");
        form.set("outcome", outcome);
        form.set("currentStatus", fromStatus);
        form.set("leadStatus", toStatus);
        form.set("clientManaged", "true");
        form.set("clientRequestId", `req-${fromStatus}-${toStatus}`);

        const res = await logLeadListCallOutcomeAction(form);
        expect(res.ok).toBe(true);
        if (res.ok) {
          expect(res.leadStatus).toBe(toStatus);
          expect(res.callOutcome).toBe(outcome);
        }
        expect(mockChangeLeadStatus).toHaveBeenCalledWith(
          { id: "11111111-1111-4111-8111-111111111111", status: toStatus },
          "22222222-2222-4222-8222-222222222222",
        );
      }
    });

    it("reactivates NOT_INTERESTED lead before logCall when outcome schedules a follow-up", async () => {
      const { logLeadListCallOutcomeAction } = await import("@/server/actions/admissions-crm");
      const order: string[] = [];
      mockChangeLeadStatus.mockImplementationOnce(async () => {
        order.push("changeLeadStatus");
        return {
          id: "11111111-1111-4111-8111-111111111111",
          status: "FOLLOW_UP",
        };
      });
      mockLogCall.mockImplementationOnce(async () => {
        order.push("logCall");
        return {
          id: "call-reactivate-fu",
          outcome: "CALLBACK_REQUESTED" as AdmissionLeadCallOutcome,
          called_at: "2026-12-19T10:00:00.000Z",
          staff_name: "Counsellor A",
          leadStatus: "FOLLOW_UP",
          idempotentReplay: false,
        };
      });

      const form = new FormData();
      form.set("institutionId", "22222222-2222-4222-8222-222222222222");
      form.set("leadId", "11111111-1111-4111-8111-111111111111");
      form.set("outcome", "CALLBACK_REQUESTED");
      form.set("currentStatus", "NOT_INTERESTED");
      form.set("leadStatus", "FOLLOW_UP");
      form.set("createFollowupAfterCall", "true");
      form.set("followupDueAt", "2026-12-20T10:00:00.000Z");
      form.set("clientManaged", "true");
      form.set("clientRequestId", "req-reactivate-fu");

      const res = await logLeadListCallOutcomeAction(form);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.leadStatus).toBe("FOLLOW_UP");
        expect(res.message).toBe("Call logged and status updated.");
      }
      expect(order).toEqual(["changeLeadStatus", "logCall"]);
      expect(mockChangeLeadStatus).toHaveBeenCalledTimes(1);
    });
  });
});
