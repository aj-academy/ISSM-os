import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  callOutcomeLeadStatusOptions,
  initialCallOutcomeLeadStatus,
  leadCallOutcomeFormKey,
  LEAD_POST_CALL_MIN_AGE_MS,
  resolveLeadPostCallHostState,
  type LeadPostCallPending,
} from "@/lib/admissions/lead-post-call";
import {
  ADMISSION_LEAD_MANUAL_STATUSES,
  ADMISSION_LEAD_STATUSES,
  ADMISSION_LEAD_TRANSITIONS,
  type AdmissionLeadStatus,
} from "@/types/admissions";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

function pending(overrides: Partial<LeadPostCallPending> = {}): LeadPostCallPending {
  return {
    leadId: "lead-1",
    institutionId: "inst-1",
    leadLabel: "Asha Rao · 9876543210",
    leadStatus: "NEW",
    mobile: "9876543210",
    startedAt: 1_000_000,
    ...overrides,
  };
}

describe("lead list post-call host restore", () => {
  it("opens only when visible and dialer return is old enough", () => {
    const stored = pending({ startedAt: 1_000_000 });
    expect(
      resolveLeadPostCallHostState({
        pending: stored,
        now: 1_000_000 + LEAD_POST_CALL_MIN_AGE_MS,
        visibilityState: "visible",
      }),
    ).toEqual({ pending: stored, open: true });

    expect(
      resolveLeadPostCallHostState({
        pending: stored,
        now: 1_000_000 + LEAD_POST_CALL_MIN_AGE_MS - 1,
        visibilityState: "visible",
      }).open,
    ).toBe(false);

    expect(
      resolveLeadPostCallHostState({
        pending: stored,
        now: 1_000_000 + LEAD_POST_CALL_MIN_AGE_MS,
        visibilityState: "hidden",
      }).open,
    ).toBe(false);

    expect(
      resolveLeadPostCallHostState({
        pending: null,
        now: 1_000_000 + LEAD_POST_CALL_MIN_AGE_MS,
        visibilityState: "visible",
      }).open,
    ).toBe(false);
  });

  it("restores from sessionStorage via lazy host state, not mount-time setState", () => {
    const source = read("src/components/admissions/lead-list-call-outcome-modal.tsx");
    expect(source).toContain("useState(createInitialHostState)");
    expect(source).toContain("resolveLeadPostCallHostState");
    expect(source).toContain('document.addEventListener("visibilitychange", maybeOpen)');
    expect(source).toContain('window.addEventListener("focus", maybeOpen)');
    expect(source).not.toContain("setTimeout(maybeOpen");
    expect(source).not.toMatch(
      /useEffect\(\(\) => \{[\s\S]*setPending\([\s\S]*setOpen\(true\)[\s\S]*\}, \[\]\)/,
    );
  });
});

describe("lead list call outcome modal reset", () => {
  it("initializes status and remount key for each new call", () => {
    expect(initialCallOutcomeLeadStatus("NEW")).toBe("NEW");
    expect(initialCallOutcomeLeadStatus("CONTACTED")).toBe("CONTACTED");
    expect(initialCallOutcomeLeadStatus("CONVERTED")).toBe("CONTACTED");

    const first = pending({ leadId: "lead-a", startedAt: 10 });
    const second = pending({ leadId: "lead-a", startedAt: 20 });
    expect(leadCallOutcomeFormKey(first)).toBe("lead-a:10");
    expect(leadCallOutcomeFormKey(second)).toBe("lead-a:20");
    expect(leadCallOutcomeFormKey(first)).not.toBe(leadCallOutcomeFormKey(second));
  });

  it("resets form state by keyed remount instead of effect setState", () => {
    const source = read("src/components/admissions/lead-list-call-outcome-modal.tsx");
    expect(source).toContain("key={leadCallOutcomeFormKey(pending)}");
    expect(source).toContain("initialCallOutcomeLeadStatus(pending.leadStatus)");
    expect(source).not.toMatch(
      /useEffect\(\(\) => \{[\s\S]*setOutcome\(""\)[\s\S]*setNotes\(""\)[\s\S]*\}, \[open, pending\]\)/,
    );
    expect(source).toContain('label="Call outcome"');
    expect(source).toContain('label="Notes"');
    expect(source).toContain('label="Lead status"');
    expect(source).toContain('label="Priority"');
    expect(source).toContain("logLeadListCallOutcomeAction");
  });

  it("displays all configured manual lead status options regardless of current status and supports every pair transition", () => {
    const expectedManual = ADMISSION_LEAD_STATUSES.filter((s) => s !== "CONVERTED");
    expect([...ADMISSION_LEAD_MANUAL_STATUSES]).toEqual(expectedManual);
    expect(expectedManual).toEqual([
      "NEW",
      "CONTACTED",
      "FOLLOW_UP",
      "QUALIFIED",
      "NOT_INTERESTED",
      "CLOSED",
    ]);

    for (const start of expectedManual) {
      // Preselects current saved status on open / reopen.
      expect(initialCallOutcomeLeadStatus(start)).toBe(start);

      // Always shows every configured manual status in canonical order.
      const options = callOutcomeLeadStatusOptions(start);
      expect(options).toEqual(expectedManual);

      // Transition graph allows moving from start to every other manual status.
      const allowed = ADMISSION_LEAD_TRANSITIONS[start];
      for (const dest of expectedManual) {
        if (dest === start) {
          expect(allowed).not.toContain(dest);
        } else {
          expect(allowed).toContain(dest);
        }
      }
      expect(allowed).not.toContain("CONVERTED");
    }

    // Explicitly verify NOT_INTERESTED -> all other configured statuses and reopen behavior.
    const reopenedAfterNotInterested = pending({
      leadId: "lead-ni",
      leadStatus: "NOT_INTERESTED",
      startedAt: 2_000_000,
    });
    expect(initialCallOutcomeLeadStatus(reopenedAfterNotInterested.leadStatus)).toBe(
      "NOT_INTERESTED",
    );
    expect(callOutcomeLeadStatusOptions(reopenedAfterNotInterested.leadStatus)).toEqual(
      expectedManual,
    );

    // Business rule: CONVERTED remains immutable and outside manual transitions.
    expect(ADMISSION_LEAD_TRANSITIONS.CONVERTED).toEqual([]);
    expect(callOutcomeLeadStatusOptions("CONVERTED" as AdmissionLeadStatus)).toEqual(
      expectedManual,
    );
  });
});

describe("lead desk student email composer key", () => {
  it("keys the composer by lead id without an unused setter", () => {
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    expect(workspace).toContain("StudentEmailComposer");
    expect(workspace).toContain("key={`lead-email-${composeLead.id}`}");
    expect(workspace).not.toContain("emailComposerKey");
    expect(workspace).not.toContain("setEmailComposerKey");
    expect(workspace).toContain('open={composeChannel === "email"}');
  });
});
