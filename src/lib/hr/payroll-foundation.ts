/**
 * Payroll calculation foundation contracts.
 * Statutory PF/ESI/PT/TDS are explicitly NOT IMPLEMENTED.
 * Never copy AJ LOP formulas that can double-deduct.
 */

export type PayrollComponentKind = "EARNING" | "DEDUCTION";

export type SalaryComponent = {
  code: string;
  label: string;
  kind: PayrollComponentKind;
  amountPaise: number;
};

export type PayrollAttendanceSnapshot = {
  payableDays: number;
  lopDays: number;
  presentDays: number;
  leavePaidDays: number;
};

export type PayrollDraftInput = {
  periodStart: string;
  periodEnd: string;
  calendarDaysInPeriod: number;
  joinedOn?: string | null;
  exitedOn?: string | null;
  components: SalaryComponent[];
  attendance: PayrollAttendanceSnapshot;
  /**
   * When true, LOP is already reflected by reducing payableDays / earnings proration.
   * A separate LOP deduction component must not be applied again.
   */
  lopAlreadyAppliedViaPayableDays: boolean;
  approvedAdjustmentsPaise?: number;
};

export type PayrollDraftLine = {
  code: string;
  label: string;
  kind: PayrollComponentKind;
  amountPaise: number;
};

export type PayrollDraftResult = {
  grossPaise: number;
  deductionPaise: number;
  netPaise: number;
  lines: PayrollDraftLine[];
  warnings: string[];
  statutory: {
    pf: "NOT_IMPLEMENTED";
    esi: "NOT_IMPLEMENTED";
    pt: "NOT_IMPLEMENTED";
    tds: "NOT_IMPLEMENTED";
  };
};

function clampDays(value: number) {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function prorateForServiceWindow(
  calendarDays: number,
  joinedOn: string | null | undefined,
  exitedOn: string | null | undefined,
  periodStart: string,
  periodEnd: string,
) {
  const start = new Date(periodStart);
  const end = new Date(periodEnd);
  const join = joinedOn ? new Date(joinedOn) : null;
  const exit = exitedOn ? new Date(exitedOn) : null;
  const effectiveStart = join && join > start ? join : start;
  const effectiveEnd = exit && exit < end ? exit : end;
  if (effectiveEnd < effectiveStart) return 0;
  const ms = effectiveEnd.getTime() - effectiveStart.getTime();
  const days = Math.floor(ms / (24 * 60 * 60 * 1000)) + 1;
  return Math.min(calendarDays, Math.max(0, days));
}

/**
 * Builds a draft payroll calculation with anti-double-LOP protection.
 * Earnings are prorated by payableDays / calendarDays.
 * If lopAlreadyAppliedViaPayableDays, any component coded LOP is ignored.
 */
export function buildPayrollDraft(input: PayrollDraftInput): PayrollDraftResult {
  const warnings: string[] = [];
  const calendarDays = Math.max(1, clampDays(input.calendarDaysInPeriod));
  const serviceDays = prorateForServiceWindow(
    calendarDays,
    input.joinedOn,
    input.exitedOn,
    input.periodStart,
    input.periodEnd,
  );
  if (serviceDays < calendarDays) {
    warnings.push("Joiner/leaver proration applied using service window within the period.");
  }

  const payableDays = Math.min(serviceDays, clampDays(input.attendance.payableDays));
  const ratio = payableDays / calendarDays;

  const lines: PayrollDraftLine[] = [];
  let gross = 0;
  let deductions = 0;

  for (const component of input.components) {
    if (component.code.toUpperCase() === "LOP") {
      if (input.lopAlreadyAppliedViaPayableDays) {
        warnings.push(
          "Skipped LOP deduction component because LOP was already applied through payable-day proration.",
        );
        continue;
      }
    }

    if (component.kind === "EARNING") {
      const amount = Math.round(component.amountPaise * ratio);
      lines.push({ ...component, amountPaise: amount });
      gross += amount;
    } else {
      lines.push(component);
      deductions += component.amountPaise;
    }
  }

  const adjustments = input.approvedAdjustmentsPaise ?? 0;
  if (adjustments !== 0) {
    lines.push({
      code: "ADJ",
      label: "Approved adjustment",
      kind: adjustments >= 0 ? "EARNING" : "DEDUCTION",
      amountPaise: Math.abs(adjustments),
    });
    if (adjustments >= 0) gross += adjustments;
    else deductions += Math.abs(adjustments);
  }

  return {
    grossPaise: gross,
    deductionPaise: deductions,
    netPaise: gross - deductions,
    lines,
    warnings,
    statutory: {
      pf: "NOT_IMPLEMENTED",
      esi: "NOT_IMPLEMENTED",
      pt: "NOT_IMPLEMENTED",
      tds: "NOT_IMPLEMENTED",
    },
  };
}
