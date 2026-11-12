import { describe, expect, it } from "vitest";
import { buildPayrollDraft } from "@/lib/hr/payroll-foundation";

describe("HR payroll foundation anti-double-LOP", () => {
  it("does not apply a separate LOP deduction when payable days already reflect LOP", () => {
    const draft = buildPayrollDraft({
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      calendarDaysInPeriod: 30,
      components: [
        { code: "BASIC", label: "Basic", kind: "EARNING", amountPaise: 300_000_0 },
        { code: "LOP", label: "Loss of pay", kind: "DEDUCTION", amountPaise: 50_000_0 },
      ],
      attendance: {
        payableDays: 28,
        lopDays: 2,
        presentDays: 28,
        leavePaidDays: 0,
      },
      lopAlreadyAppliedViaPayableDays: true,
    });

    expect(draft.lines.some((line) => line.code === "LOP")).toBe(false);
    expect(draft.warnings.some((warning) => /Skipped LOP deduction/i.test(warning))).toBe(true);
    expect(draft.statutory.pf).toBe("NOT_IMPLEMENTED");
    expect(draft.netPaise).toBe(draft.grossPaise - draft.deductionPaise);
  });

  it("prorates earnings for mid-month joiners", () => {
    const draft = buildPayrollDraft({
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      calendarDaysInPeriod: 30,
      joinedOn: "2026-11-16",
      components: [{ code: "BASIC", label: "Basic", kind: "EARNING", amountPaise: 300_000_0 }],
      attendance: {
        payableDays: 15,
        lopDays: 0,
        presentDays: 15,
        leavePaidDays: 0,
      },
      lopAlreadyAppliedViaPayableDays: true,
    });

    expect(draft.grossPaise).toBe(150_000_0);
    expect(draft.warnings.some((warning) => /Joiner\/leaver proration/i.test(warning))).toBe(true);
  });
});
