import { describe, expect, it } from "vitest";
import { versionHistoryPhase } from "@/components/academic-document-compliance/version-history";

describe("academic document version history phase", () => {
  it("stays loading while the history request is in flight and no rows have arrived", () => {
    expect(versionHistoryPhase({ pending: true, versionCount: 0, eventCount: 0 })).toBe("loading");
  });

  it("shows the empty state only after loading finishes with no rows", () => {
    expect(versionHistoryPhase({ pending: false, versionCount: 0, eventCount: 0 })).toBe("empty");
  });

  it("keeps prior versions visible once either versions or review events have loaded", () => {
    expect(versionHistoryPhase({ pending: false, versionCount: 2, eventCount: 1 })).toBe("ready");
    expect(versionHistoryPhase({ pending: true, versionCount: 2, eventCount: 0 })).toBe("ready");
  });
});
