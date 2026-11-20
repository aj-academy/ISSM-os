import { describe, expect, it } from "vitest";
import {
  decideActionResultToast,
  isActionResult,
  takeActionResultToast,
} from "@/lib/feedback/action-result-toast";
import { handleConfirmedClick } from "@/lib/feedback/click-confirm";
import { handleConfirmedFormSubmit } from "@/lib/feedback/form-submit-guard";
import { planMutationToast } from "@/lib/feedback/mutation-toast";

describe("action result toasts", () => {
  it("toasts success only for a verified ok result", () => {
    expect(decideActionResultToast({ ok: true, message: "Offer issued." }, undefined)).toEqual({
      tone: "success",
      message: "Offer issued.",
    });
  });

  it("toasts an error for a failed result and keeps field errors", () => {
    const result = {
      ok: false as const,
      message: "Title is required.",
      fieldErrors: { title: "Title is required." },
    };
    const plan = decideActionResultToast(result, undefined);
    expect(plan?.tone).toBe("error");
    expect(plan?.message).toContain("Title is required.");
    expect(result.fieldErrors.title).toBe("Title is required.");
  });

  it("does not toast the initial value, a repeated render, or the same stale result", () => {
    const initial = takeActionResultToast({
      result: null,
      seen: undefined,
      initialPending: true,
    });
    expect(initial.plan).toBeNull();

    const saved = { ok: true, message: "Saved." };
    const first = takeActionResultToast({
      result: saved,
      seen: initial.seen,
      initialPending: initial.initialPending,
    });
    expect(first.plan?.tone).toBe("success");

    const duplicate = takeActionResultToast({
      result: saved,
      seen: first.seen,
      initialPending: false,
    });
    expect(duplicate.plan).toBeNull();

    const stale = takeActionResultToast({
      result: saved,
      seen: first.seen,
      initialPending: false,
    });
    expect(stale.plan).toBeNull();
  });

  it("does not treat a missing, void, or thrown result as success", () => {
    expect(isActionResult(null)).toBe(false);
    expect(isActionResult(undefined)).toBe(false);
    expect(isActionResult("ok")).toBe(false);
    expect(isActionResult({ message: "Saved." })).toBe(false);
    expect(decideActionResultToast(null, undefined)).toBeNull();
    expect(decideActionResultToast(undefined, undefined)).toBeNull();
    expect(decideActionResultToast(new Error("Failed to fetch"), undefined)).toBeNull();
    expect(planMutationToast(null, { error: "Network interrupted." })).toEqual({
      tone: "error",
      message: "Network interrupted.",
    });
  });

  it("warns for a partial or duplicate server result", () => {
    expect(decideActionResultToast({ ok: true, message: "Imported.", partial: true }, undefined)?.tone).toBe(
      "warning",
    );
    expect(
      decideActionResultToast({ ok: true, message: "Already queued.", duplicate: true }, undefined)?.tone,
    ).toBe("warning");
  });

  it("ignores an initial success object until a later result arrives", () => {
    const mounted = { ok: true, message: "Already loaded." };
    const skipped = takeActionResultToast({
      result: mounted,
      seen: undefined,
      initialPending: true,
    });
    expect(skipped.plan).toBeNull();
    const next = { ok: false, message: "Not saved." };
    expect(
      takeActionResultToast({
        result: next,
        seen: skipped.seen,
        initialPending: skipped.initialPending,
      }).plan?.tone,
    ).toBe("error");
  });
});

describe("confirmation guards used by the result-toast screens", () => {
  it("cancels without submitting", async () => {
    let submitted = 0;
    const form = {
      dataset: { issmConfirm: "save" },
      reportValidity: () => true,
      requestSubmit: () => {
        submitted += 1;
      },
    };
    const result = await handleConfirmedFormSubmit({
      form,
      submitter: null,
      confirm: async () => false,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    });
    expect(result).toBe("cancelled");
    expect(submitted).toBe(0);
  });

  it("blocks a second submit while a confirmation is open", async () => {
    let submitted = 0;
    const form = {
      dataset: { issmConfirm: "delete", issmConfirmLock: "1" },
      reportValidity: () => true,
      requestSubmit: () => {
        submitted += 1;
      },
    };
    const result = await handleConfirmedFormSubmit({
      form,
      submitter: null,
      confirm: async () => true,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    });
    expect(result).toBe("blocked");
    expect(submitted).toBe(0);
  });

  it("checks validity before asking", async () => {
    let asked = 0;
    const form = {
      dataset: { issmConfirm: "save" },
      reportValidity: () => false,
      requestSubmit: () => undefined,
    };
    const result = await handleConfirmedFormSubmit({
      form,
      submitter: null,
      confirm: async () => {
        asked += 1;
        return true;
      },
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    });
    expect(result).toBe("invalid");
    expect(asked).toBe(0);
  });

  it("does not replay a cancelled edit or a locked click", async () => {
    let clicks = 0;
    const replay = () => {
      clicks += 1;
    };
    expect(
      await handleConfirmedClick({
        kind: "EDIT",
        bypass: false,
        locked: false,
        confirm: async () => false,
        preventDefault: () => undefined,
        stopPropagation: () => undefined,
        replay,
      }),
    ).toBe("cancelled");
    expect(
      await handleConfirmedClick({
        kind: "DELETE",
        bypass: false,
        locked: true,
        confirm: async () => true,
        preventDefault: () => undefined,
        stopPropagation: () => undefined,
        replay,
      }),
    ).toBe("blocked");
    expect(clicks).toBe(0);
  });
});
