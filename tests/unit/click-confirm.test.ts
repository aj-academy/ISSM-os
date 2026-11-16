import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { clickConfirmKind, handleConfirmedClick } from "@/lib/feedback/click-confirm";
import { planMutationToast } from "@/lib/feedback/mutation-toast";

describe("click confirmation", () => {
  it("confirms Edit openers and leaves confirmed form submits alone", () => {
    expect(clickConfirmKind({ ariaLabel: "Edit Ada", type: "button" })).toBe("EDIT");
    expect(clickConfirmKind({ dataAction: "EDIT", type: "button" })).toBe("EDIT");
    expect(clickConfirmKind({ text: "Edit", type: "button" })).toBe("EDIT");
    expect(clickConfirmKind({ ariaLabel: "View Ada", type: "button" })).toBeNull();
    expect(clickConfirmKind({ ariaLabel: "Edit columns", type: "button" })).toBeNull();
    expect(clickConfirmKind({ dataIssmClick: "off", ariaLabel: "Edit Ada" })).toBeNull();
    expect(clickConfirmKind({ disabled: true, ariaLabel: "Edit Ada" })).toBeNull();
    expect(
      clickConfirmKind({
        type: "submit",
        text: "Save",
        dataIssmClick: "save",
        formConfirm: "save",
      }),
    ).toBeNull();
    expect(clickConfirmKind({ type: "button", dataIssmClick: "delete" })).toBe("DELETE");
  });

  it("cancels without replaying and replays a confirmed edit once", async () => {
    let clicks = 0;
    const cancelled = await handleConfirmedClick({
      kind: "EDIT",
      bypass: false,
      locked: false,
      confirm: async () => false,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
      replay: () => {
        clicks += 1;
      },
    });
    expect(cancelled).toBe("cancelled");
    expect(clicks).toBe(0);

    const opened = await handleConfirmedClick({
      kind: "EDIT",
      bypass: false,
      locked: false,
      confirm: async () => true,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
      replay: () => {
        clicks += 1;
      },
    });
    expect(opened).toBe("opened");
    expect(clicks).toBe(1);

    const blocked = await handleConfirmedClick({
      kind: "EDIT",
      bypass: false,
      locked: true,
      confirm: async () => true,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
      replay: () => {
        clicks += 1;
      },
    });
    expect(blocked).toBe("blocked");
    expect(clicks).toBe(1);

    const bypassed = await handleConfirmedClick({
      kind: "EDIT",
      bypass: true,
      locked: false,
      confirm: async () => true,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
      replay: () => {
        clicks += 1;
      },
    });
    expect(bypassed).toBe("ignored");
    expect(clicks).toBe(1);
  });

  it("does not toast success for a failed or missing result", () => {
    expect(planMutationToast(null).tone).toBe("error");
    expect(planMutationToast({ ok: false, message: "Not authorized." }).tone).toBe("error");
    expect(planMutationToast({ ok: false, message: "Not authorized." }).message).toContain("authorized");
    expect(planMutationToast(null, { error: "Network interrupted." }).message).toBe("Network interrupted.");
    expect(planMutationToast({ ok: true }, { partial: true }).tone).toBe("warning");
    expect(planMutationToast({ ok: true, message: "Saved." }).tone).toBe("success");
  });

  it("mounts the click listener beside the form listener", () => {
    const provider = readFileSync(
      path.resolve(process.cwd(), "src/components/feedback/issm-confirm-provider.tsx"),
      "utf8",
    );
    expect(provider).toContain("IssmClickConfirmListener");
    expect(provider).toContain("pendingRef");
  });
});
