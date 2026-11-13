import { describe, expect, it } from "vitest";
import { createRecordRequestGate } from "@/lib/academic/record-request";

describe("createRecordRequestGate", () => {
  it("ignores a response after a newer row was opened", () => {
    const gate = createRecordRequestGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
  });

  it("drops a response after the panel is closed", () => {
    const gate = createRecordRequestGate();
    const open = gate.begin();
    gate.begin();
    expect(gate.isCurrent(open)).toBe(false);
  });
});
