import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { handleConfirmedFormSubmit, type SubmitGuardForm } from "@/lib/feedback/form-submit-guard";
import { planMutationToast } from "@/lib/feedback/mutation-toast";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function createHarness(options?: {
  valid?: boolean;
  kind?: string;
  reenter?: boolean;
  throwOnSubmitter?: boolean;
  consumeBypass?: boolean;
}) {
  const calls: Array<object | null | undefined> = [];
  let confirmCount = 0;
  const values = { name: "Ada", file: "marks.csv" };
  const form: SubmitGuardForm = {
    dataset: { issmConfirm: options?.kind ?? "save" },
    reportValidity: () => options?.valid !== false,
    requestSubmit(submitter) {
      calls.push(submitter);
      if (options?.throwOnSubmitter && submitter) {
        throw new Error("submitter rejected");
      }
      if (options?.consumeBypass !== false && form.dataset.issmConfirmBypass === "1") {
        void handleConfirmedFormSubmit({
          form,
          submitter: null,
          confirm: async () => {
            confirmCount += 1;
            return true;
          },
          preventDefault() {
            prevented += 1;
          },
          stopPropagation() {
            stopped += 1;
          },
        });
      }
    },
  };
  let prevented = 0;
  let stopped = 0;
  return {
    form,
    values,
    calls,
    get confirmCount() {
      return confirmCount;
    },
    get prevented() {
      return prevented;
    },
    get stopped() {
      return stopped;
    },
    run(submitter: object | null = null, accept = true) {
      return handleConfirmedFormSubmit({
        form,
        submitter: submitter as EventTarget | null,
        confirm: async () => {
          confirmCount += 1;
          return accept;
        },
        preventDefault() {
          prevented += 1;
        },
        stopPropagation() {
          stopped += 1;
        },
      });
    },
  };
}

describe("confirmed form submit", () => {
  it("validates before confirming and does not submit an invalid form", async () => {
    const harness = createHarness({ valid: false });
    const result = await harness.run();
    expect(result).toBe("invalid");
    expect(harness.confirmCount).toBe(0);
    expect(harness.calls).toEqual([]);
    expect(harness.prevented).toBe(1);
    expect(harness.values).toEqual({ name: "Ada", file: "marks.csv" });
  });

  it("cancels without submitting or clearing form values", async () => {
    const harness = createHarness();
    const result = await harness.run(null, false);
    expect(result).toBe("cancelled");
    expect(harness.calls).toEqual([]);
    expect(harness.form.dataset.issmConfirmLock).toBeUndefined();
    expect(harness.values.file).toBe("marks.csv");
  });

  it("submits once and keeps the clicked submitter", async () => {
    const harness = createHarness();
    const submitter = { tagName: "BUTTON", type: "submit", form: harness.form, name: "decision", value: "confirm" };
    const result = await harness.run(submitter);
    expect(result).toBe("submitted");
    expect(harness.confirmCount).toBe(1);
    expect(harness.calls).toEqual([submitter]);
    expect(harness.form.dataset.issmConfirmBypass).toBeUndefined();
    expect(harness.form.dataset.issmConfirmLock).toBeUndefined();
  });

  it("submits from Enter when there is no submitter", async () => {
    const harness = createHarness();
    await harness.run(null);
    expect(harness.calls).toEqual([null]);
    expect(harness.confirmCount).toBe(1);
  });

  it("does not confirm a second time while the first dialog is open", async () => {
    const harness = createHarness();
    harness.form.dataset.issmConfirmLock = "1";
    const result = await harness.run();
    expect(result).toBe("blocked");
    expect(harness.confirmCount).toBe(0);
    expect(harness.calls).toEqual([]);
  });

  it("ignores search and unmarked forms", async () => {
    const search = createHarness({ kind: "search" });
    expect(await search.run()).toBe("ignored");
    expect(search.prevented).toBe(0);
    const plain = createHarness({ kind: "" });
    plain.form.dataset.issmConfirm = undefined;
    expect(await plain.run()).toBe("ignored");
    expect(plain.prevented).toBe(0);
  });

  it("clears a leftover bypass when the browser does not emit the second submit", async () => {
    const harness = createHarness({ consumeBypass: false });
    await harness.run();
    expect(harness.form.dataset.issmConfirmBypass).toBeUndefined();
    const second = await harness.run();
    expect(second).toBe("submitted");
    expect(harness.confirmCount).toBe(2);
  });

  it("falls back when the original submitter cannot be requested", async () => {
    const harness = createHarness({ throwOnSubmitter: true });
    const submitter = { tagName: "BUTTON", type: "submit", form: harness.form };
    await harness.run(submitter);
    expect(harness.calls.map((call) => call ?? null)).toEqual([submitter, null]);
    expect(harness.confirmCount).toBe(1);
  });
});

describe("mutation toasts", () => {
  it("plans success only after ok, and error for failure or a dropped request", () => {
    expect(planMutationToast({ ok: true, message: "Profile updated successfully." })).toEqual({
      tone: "success",
      message: "Profile updated successfully.",
    });
    expect(planMutationToast({ ok: false, message: "permission denied" }).tone).toBe("error");
    expect(planMutationToast(null)).toEqual({
      tone: "error",
      message: "Unable to save changes. Please try again.",
    });
    expect(planMutationToast({ ok: false, message: "Saved the draft, but scheduling failed." }, { partial: true }).tone).toBe(
      "warning",
    );
  });

  it("does not plan two success toasts for one failed result", () => {
    const plan = planMutationToast({ ok: false, message: "Server error" });
    expect(plan.tone).not.toBe("success");
  });
});

describe("confirmation wiring regressions", () => {
  it("keeps the shared listener, dialog labels, and toast announcements", () => {
    expect(read("src/components/feedback/issm-form-confirm.tsx")).toContain("handleConfirmedFormSubmit");
    expect(read("src/components/feedback/confirm-submit-button.tsx")).toContain("reportValidity");
    expect(read("src/components/feedback/issm-confirm-dialog.tsx")).toContain('role="alertdialog"');
    expect(read("src/components/feedback/issm-confirm-dialog.tsx")).toContain("aria-modal");
    expect(read("src/components/academic/academic-toast.tsx")).toContain('aria-live="polite"');
    expect(read("src/components/admissions/met-runner.tsx")).not.toContain("data-issm-confirm");
    expect(read("src/components/academic-assessments/assessment-actions.tsx")).not.toContain(
      "data-issm-confirm",
    );
  });
});
